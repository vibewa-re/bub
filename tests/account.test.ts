import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import {
	emailOf,
	PASSWORD,
	startInstance,
	type Instance,
	type Visitor
} from './support/instance.ts';

let bub: Instance;
const NEW_PASSWORD = 'a-brand-new-password';

beforeAll(async () => {
	bub = await startInstance();
	await bub.signUp('Root');
});
afterAll(() => bub.stop());

async function login(name: string, password: string): Promise<Visitor | null> {
	const visitor = bub.visitor();
	await visitor.submit('/login', { email: emailOf(name), password });
	return (await visitor.isSignedIn()) ? visitor : null;
}

describe('changing your name', () => {
	test('shows the new one, but not a blank one', async () => {
		const visitor = await bub.signUp('Nam');
		expect((await visitor.submit('/account?/name', { name: '  Name Changed ' })).status).toBe(200);
		expect((await visitor.submit('/account?/name', { name: '   ' })).status).toBe(400);
		expect((await visitor.get('/account')).body).toContain('value="Name Changed"');
	});
});

test('there are no profile pictures until an administrator turns it on', async () => {
	const root = (await login('Root', PASSWORD))!;
	const visitor = await bub.signUp('Gravy');
	const pictured = await bub.signUp('Pictured');
	const avatar = (name: string) => `/avatar/${bub.userId(name)}`;
	const set = (fields: Record<string, string>) =>
		root.submit('/admin?/save', {
			signupMode: 'open',
			allowOrganizationCreation: 'on',
			...fields
		});
	const pages = async () => {
		const replies = [];
		for (const target of ['/', '/o', '/account']) replies.push((await visitor.get(target)).body);
		return replies.join();
	};

	expect(await pages()).not.toMatch(/gravatar|\/avatar\//i);
	expect((await visitor.get(avatar('Pictured'))).status).toBe(404);
	expect((await set({ showGravatars: 'on' })).status).toBe(200);

	const shown = await pages();
	expect(shown).toContain(`src="${avatar('Gravy')}"`);
	// Neither Gravatar nor the hash it needs, which would give away the email address.
	expect(shown).not.toMatch(/gravatar|[\da-f]{64}/i);
	expect(await visitor.get(avatar('Pictured'))).toMatchObject({ status: 200, body: 'a picture' });
	expect((await pictured.get(avatar('Gravy'))).status).toBe(404);
	expect((await visitor.get('/avatar/nobody')).status).toBe(404);
	for (const name of ['Odd', 'Unlucky']) {
		await bub.signUp(name);
		expect((await visitor.get(avatar(name))).status, name).toBe(404);
	}
	expect(await bub.visitor().get(avatar('Pictured'))).toMatchObject({ location: '/login' });

	expect((await set({})).status).toBe(200);
	expect(await pages()).not.toMatch(/gravatar|\/avatar\//i);
	expect((await visitor.get(avatar('Pictured'))).status).toBe(404);
});

describe('changing your email address without email set up', () => {
	const change = (visitor: Visitor, email: string, password = PASSWORD) =>
		visitor.submit('/account?/email', { email, password });

	test('takes effect immediately and keeps the account', async () => {
		const visitor = await bub.signUp('Eve');
		const id = bub.userId('Eve');
		const reply = await change(visitor, ' Evelyn@Example.com ');

		expect(reply.status).toBe(200);
		expect(reply.body).toContain('Email address changed.');
		expect(await visitor.isSignedIn()).toBe(true);
		expect(bub.userId('Evelyn')).toBe(id);
		expect(await login('Eve', PASSWORD)).toBeNull();
		expect(await login('Evelyn', PASSWORD)).not.toBeNull();
	});

	test('is refused with a wrong password, or an address that is taken, invalid or the same', async () => {
		const visitor = await bub.signUp('Ref');
		await bub.signUp('Owner');

		expect((await change(visitor, 'other@example.com', 'wrong-password')).body).toContain(
			'Your current password is wrong.'
		);
		expect((await change(visitor, 'OWNER@example.com')).body).toContain('already has an account');
		expect((await change(visitor, 'not-an-address')).body).toContain('Enter a valid email address');
		expect((await change(visitor, emailOf('Ref'))).body).toContain('already your email address');
		expect(await login('Ref', PASSWORD)).not.toBeNull();
	});

	test('stops working for a reset link that was sent to the old address', async () => {
		const visitor = await bub.signUp('Old');
		const link = linkIn(bub.resetPassword(emailOf('Old')).output);
		await change(visitor, emailOf('Young'));

		const reset = await bub.visitor().submit(link, { password: NEW_PASSWORD });
		expect(reset.status).toBe(400);
	});

	test('keeps people at the email domains that signups are limited to', async () => {
		const root = (await login('Root', PASSWORD))!;
		const insider = await bub.signUp('Ina');
		const guest = await bub.signUp('Guest');
		expect((await change(guest, 'guest@elsewhere.test')).status).toBe(200);
		const limit = (signupMode: string) =>
			root.submit('/admin?/save', {
				signupMode,
				signupDomains: 'example.com',
				allowOrganizationCreation: 'on'
			});
		expect((await limit('domains')).status).toBe(200);

		const outside = await change(insider, 'ina@elsewhere.test');
		const inside = await change(insider, 'ina.b@example.com');
		const elsewhere = await change(guest, 'guest@third.test');
		await limit('open');

		expect(outside.status).toBe(400);
		expect(bub.hasAccount('ina@elsewhere.test')).toBe(false);
		expect(inside.status).toBe(200);
		expect(elsewhere.status).toBe(200);
	});

	test("can't be done, or used to guess the password, through the API", async () => {
		await bub.signUp('Api');
		const visitor = bub.visitor('192.0.2.8');
		await visitor.submit('/login', { email: emailOf('Api'), password: PASSWORD });

		await visitor.api('/change-email', { newEmail: 'stolen@example.com' });
		await visitor.api('/update-user', { email: 'stolen@example.com' });
		expect(bub.hasAccount('stolen@example.com')).toBe(false);

		const statuses: number[] = [];
		for (let attempt = 0; attempt < 6; attempt++) {
			statuses.push((await visitor.api('/verify-password', { password: 'a-guess' })).status);
		}
		expect(statuses).toEqual([400, 400, 400, 400, 400, 429]);
	});
});

const linkIn = (output: string) => /\/reset\?token=\S+/.exec(output)![0];

describe('deleting your account', () => {
	const remove = (visitor: Visitor, password = PASSWORD) =>
		visitor.submit('/account?/delete', { password });
	const rows = (table: string, column: string, value: string) =>
		bub.db.prepare(`SELECT * FROM "${table}" WHERE "${column}" = ?`).all(value);
	/** Adds a new account to an organization. */
	const join = async (admin: Visitor, slug: string, name: string, role: string) => {
		const person = await bub.signUp(name);
		const invitation = await bub.invite(admin, slug, emailOf(name), role);
		expect((await person.submit(`/invite/${invitation}`)).status).toBe(303);
		return person;
	};

	test('removes the person everywhere, but not what the organization has', async () => {
		const owner = await bub.signUp('Olga');
		const slug = await bub.createOrganization(owner, 'Staying');
		const leaver = await join(owner, slug, 'Leaver', 'admin');
		const elsewhere = (await login('Leaver', PASSWORD))!;
		const id = bub.userId('Leaver');

		const added = await leaver.submit(`/o/${slug}/domains`, { hostname: 'staying.localhost' });
		await leaver.submit(`/o/${slug}/links/new`, {
			domain: added.location!.split('/').pop()!,
			destination: 'https://example.com/',
			path: '/menu'
		});
		const sent = await bub.invite(leaver, slug, emailOf('Guest-of-leaver'));
		const kept = await bub.invite(owner, slug, emailOf('Guest-of-olga'));
		const reset = linkIn(bub.resetPassword(emailOf('Leaver')).output);

		expect(await remove(leaver)).toMatchObject({ status: 303, location: '/' });

		expect(bub.hasAccount(emailOf('Leaver'))).toBe(false);
		for (const table of ['session', 'account', 'member']) {
			expect(rows(table, 'user_id', id), table).toEqual([]);
		}
		expect(rows('verification', 'value', id)).toEqual([]);
		expect(await leaver.isSignedIn()).toBe(false);
		expect(await elsewhere.isSignedIn()).toBe(false);
		expect(await login('Leaver', PASSWORD)).toBeNull();
		expect((await bub.visitor().submit(reset, { password: NEW_PASSWORD })).status).toBe(400);

		expect((await bub.open('staying.localhost', '/menu')).status).toBe(302);
		expect((await owner.get(`/o/${slug}/settings/members`)).body).not.toContain(emailOf('Leaver'));
		expect((await bub.visitor().get(`/invite/${sent}`)).status).toBe(404);
		expect((await bub.visitor().get(`/invite/${kept}`)).status).toBe(200);

		// The address is free again, and starts over without the old rights.
		const again = await bub.signUp('Leaver');
		expect((await again.get(`/o/${slug}`)).status).toBe(404);
	});

	test('needs the password, which it is no way to guess', async () => {
		await bub.signUp('Pia');
		const visitor = bub.visitor('192.0.2.9');
		await visitor.submit('/login', { email: emailOf('Pia'), password: PASSWORD });

		const wrong = await remove(visitor, 'a-guess');
		expect(wrong.status).toBe(400);
		const statuses: number[] = [];
		for (let attempt = 0; attempt < 5; attempt++) {
			statuses.push((await remove(visitor, 'a-guess')).status);
		}
		expect(statuses.at(-1)).toBe(429);
		expect(await visitor.isSignedIn()).toBe(true);
	});

	test('is refused for the only admin of an organization, until there is another', async () => {
		const admin = await bub.signUp('Solo');
		const slug = await bub.createOrganization(admin, 'Needs an admin');
		await join(admin, slug, 'Edgar', 'editor');

		expect((await admin.get('/account')).body).toContain(`/o/${slug}/settings/members`);
		expect((await remove(admin)).status).toBe(400);
		expect(bub.hasAccount(emailOf('Solo'))).toBe(true);

		const edgar = bub.db
			.prepare<[string], { id: string }>('SELECT id FROM member WHERE user_id = ?')
			.get(bub.userId('Edgar'))!.id;
		await admin.submit(`/o/${slug}/settings/members?/role`, { member: edgar, role: 'admin' });
		expect((await remove(admin)).status).toBe(303);
		expect((await (await login('Edgar', PASSWORD))!.get(`/o/${slug}/settings`)).status).toBe(200);
	});

	test('works after deleting the organization', async () => {
		const admin = await bub.signUp('Closer');
		const slug = await bub.createOrganization(admin, 'Closing');
		expect((await remove(admin)).status).toBe(400);
		await admin.submit(`/o/${slug}/settings?/delete`);
		expect((await remove(admin)).status).toBe(303);
	});

	test('is refused for the only administrator of the instance, until there is another', async () => {
		const root = (await login('Root', PASSWORD))!;
		const second = await bub.signUp('Second');
		expect((await root.get('/account')).body).toContain('only administrator of this instance');
		expect((await remove(root)).status).toBe(400);
		expect(await root.isSignedIn()).toBe(true);

		await root.submit('/admin?/add', { email: emailOf('Second') });
		expect((await remove(second)).status).toBe(303);
		expect((await remove(root)).status).toBe(400);
	});

	test("can't go around the rules through the API", async () => {
		const admin = await bub.signUp('Sly');
		const slug = await bub.createOrganization(admin, 'Held');
		const { id: organizationId } = bub.db
			.prepare<[string], { id: string }>('SELECT id FROM organization WHERE slug = ?')
			.get(slug)!;

		expect((await admin.api('/delete-user', { password: PASSWORD })).status).toBe(404);
		expect((await admin.api('/organization/leave', { organizationId })).status).toBe(400);
		expect((await remove(admin)).status).toBe(400);
		expect((await admin.get(`/o/${slug}/settings`)).status).toBe(200);
	});
});

describe('changing your password', () => {
	test('needs the current one, and logs out other devices', async () => {
		const here = await bub.signUp('Ann');
		const elsewhere = (await login('Ann', PASSWORD))!;

		const change = (current: string, password: string) =>
			here.submit('/account?/password', { current, new: password });

		const wrong = await change('wrong-password', NEW_PASSWORD);
		expect(wrong.status).toBe(400);
		expect(wrong.body).toContain('Your current password is wrong.');
		const short = await change(PASSWORD, 'short');
		expect(short.status).toBe(400);
		expect(await elsewhere.isSignedIn()).toBe(true);
		expect(await login('Ann', NEW_PASSWORD)).toBeNull();

		const changed = await change(PASSWORD, NEW_PASSWORD);
		expect(changed.status).toBe(200);
		expect(changed.body).toContain('Password changed.');
		expect(await here.isSignedIn()).toBe(true);
		expect(await elsewhere.isSignedIn()).toBe(false);
		expect(await login('Ann', PASSWORD)).toBeNull();
		expect(await login('Ann', NEW_PASSWORD)).not.toBeNull();
	});

	test('is only for people who are logged in, like everything on the page', async () => {
		const login = { status: 303, location: '/login' };
		expect(await bub.visitor().get('/account')).toMatchObject(login);
		const actions = [
			'name',
			'picture',
			'removePicture',
			'email',
			'password',
			'setUpTwoFactor',
			'confirmTwoFactor',
			'replaceRecoveryCodes',
			'turnOffTwoFactor',
			'addPasskey',
			'removePasskey',
			'delete'
		];
		for (const action of actions) {
			expect(await bub.visitor().submit(`/account?/${action}`)).toMatchObject(login);
		}
	});

	test("can't be used to guess the current one", async () => {
		await bub.signUp('Gus');
		const visitor = bub.visitor('192.0.2.7');
		await visitor.submit('/login', { email: emailOf('Gus'), password: PASSWORD });
		const statuses: number[] = [];
		for (let attempt = 0; attempt < 4; attempt++) {
			const guess = { current: 'a-guess', new: NEW_PASSWORD };
			statuses.push((await visitor.submit('/account?/password', guess)).status);
		}
		expect(statuses.at(-1)).toBe(429);
	});
});

describe('the reset-password command', () => {
	test('gives a link that sets a new password, once', async () => {
		const before = await bub.signUp('Lou');
		const { status, output } = bub.resetPassword(' Lou@Example.com ');
		expect(status).toBe(0);
		const link = linkIn(output);
		// Without email there is no way to ask for another link.
		expect((await bub.visitor().get(link)).body).not.toContain('/forgot');

		const reset = (password: string) => bub.visitor().submit(link, { password });
		expect(await reset(NEW_PASSWORD)).toMatchObject({ status: 303 });
		expect(await before.isSignedIn()).toBe(false);
		expect(await login('Lou', PASSWORD)).toBeNull();
		expect(await login('Lou', NEW_PASSWORD)).not.toBeNull();
		expect(await reset('yet-another-password')).toMatchObject({ status: 400 });
	});

	test('gives a link that expires', async () => {
		await bub.signUp('Max');
		const link = linkIn(bub.resetPassword(emailOf('Max')).output);
		const { expires } = bub.db
			.prepare<[string], { expires: number }>(
				'SELECT expires_at AS expires FROM verification WHERE identifier = ?'
			)
			.get(`reset-password:${link.split('=')[1]}`)!;
		expect(expires - Date.now()).toBeLessThanOrEqual(60 * 60 * 1000);

		bub.db.prepare('UPDATE verification SET expires_at = ?').run(Date.now() - 1000);
		const late = await bub.visitor().submit(link, { password: NEW_PASSWORD });
		expect(late.status).toBe(400);
	});

	test.each([{ parameters: [] }, { parameters: ['ghost@example.com'] }])(
		'lists the administrators when called with $parameters',
		({ parameters }) => {
			const { status, output } = bub.resetPassword(...parameters);
			expect(status).toBe(1);
			expect(output).toContain(emailOf('Root'));
			expect(output).not.toContain('token');
		}
	);
});
