import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import {
	emailOf,
	PASSWORD,
	startInstance,
	type Instance,
	type Visitor
} from './support/instance.ts';
import { MAIL_LOGIN, startMailServer } from './support/mail-server.ts';

let bub: Instance;
let mail: Awaited<ReturnType<typeof startMailServer>>;
let admin: Visitor;
let slug: string;

beforeAll(async () => {
	[bub, mail] = await Promise.all([startInstance(), startMailServer()]);
	admin = await bub.signUp('Ada');
	slug = await bub.createOrganization(admin, 'Market');
});
afterAll(() => Promise.all([bub.stop(), mail.stop()]));

const smtp = (changes: Record<string, string> = {}) => ({
	provider: 'smtp',
	host: '127.0.0.1',
	port: String(mail.port),
	security: 'none',
	...MAIL_LOGIN,
	fromName: 'bub',
	fromAddress: 'bub@example.com',
	...changes
});

const isOn = async () => (await bub.visitor().get('/forgot')).status === 200;
const newestCode = () => mail.find(emailOf('Ada'), /Enter (\d{6}) in/);

async function turnOn() {
	expect((await admin.submit('/admin/email?/test', smtp())).status).toBe(200);
	const reply = await admin.submit('/admin/email?/confirm', { code: await newestCode() });
	expect(reply.status).toBe(303);
}

const verificationLink = (name: string) => mail.find(emailOf(name), /(http\S+\/verify-email\S+)/);

/** Signs up while email is on, and confirms the address. */
async function signUpConfirmed(name: string): Promise<Visitor> {
	const visitor = bub.visitor();
	await visitor.submit('/signup', { name, email: emailOf(name), password: PASSWORD });
	await visitor.get(await verificationLink(name));
	expect(await visitor.isSignedIn()).toBe(true);
	return visitor;
}

const login = (name: string, password = PASSWORD) => {
	const visitor = bub.visitor();
	return visitor
		.submit('/login', { email: emailOf(name), password })
		.then(({ status }) => ({ status, visitor }));
};

describe('setting up email', () => {
	test('takes effect once the administrator enters the code', async () => {
		const early = await bub.signUp('Early');

		expect((await admin.submit('/admin/email?/test', smtp())).status).toBe(200);
		const code = await newestCode();
		expect(await isOn()).toBe(false);

		const wrong = code === '000000' ? '111111' : '000000';
		expect((await admin.submit('/admin/email?/confirm', { code: wrong })).status).toBe(400);
		expect(await isOn()).toBe(false);

		expect((await admin.submit('/admin/email?/confirm', { code })).status).toBe(303);
		expect(await isOn()).toBe(true);

		// The code proved the administrator's address. Nobody else's is proven yet.
		expect(await admin.isSignedIn()).toBe(true);
		expect(await early.isSignedIn()).toBe(false);
	});

	test('changes nothing when the message cannot be sent', async () => {
		const before = bub.db.prepare('SELECT * FROM settings').all();
		const reply = await admin.submit('/admin/email?/test', smtp({ password: 'wrong' }));

		expect(reply.status).toBe(400);
		expect(bub.db.prepare('SELECT * FROM settings').all()).toEqual(before);
	});

	test('keeps the password secret', async () => {
		expect((await admin.get('/admin/email')).body).not.toContain(MAIL_LOGIN.password);
		expect(JSON.stringify(bub.db.prepare('SELECT * FROM settings').all())).not.toContain(
			MAIL_LOGIN.password
		);
	});

	test('reuses a saved password for the same server only', async () => {
		const same = await admin.submit('/admin/email?/test', smtp({ password: '' }));
		expect(same.status).toBe(200);

		const other = await startMailServer();
		const reply = await admin.submit(
			'/admin/email?/test',
			smtp({ password: '', port: String(other.port) })
		);
		await other.stop();

		expect(reply.status).toBe(400);
		expect(other.passwords).toEqual([]);
	});

	test('can only be confirmed by the administrator who got the code', async () => {
		const deputy = await signUpConfirmed('Deputy');
		await admin.submit('/admin?/add', { email: emailOf('Deputy') });
		await admin.submit('/admin/email?/test', smtp());

		const reply = await deputy.submit('/admin/email?/confirm', { code: await newestCode() });
		expect(reply.status).toBe(400);
	});
});

describe('while email is on', () => {
	beforeAll(turnOn);

	test('an account works once its address is confirmed', async () => {
		const visitor = bub.visitor();
		const signup = await visitor.submit('/signup', {
			name: 'Kim',
			email: emailOf('Kim'),
			password: PASSWORD
		});
		expect(signup.status).toBe(200);
		expect(await visitor.isSignedIn()).toBe(false);

		const early = await login('Kim');
		expect(early.status).toBe(403);
		expect(await early.visitor.isSignedIn()).toBe(false);
		const api = await visitor.api('/sign-in/email', { email: emailOf('Kim'), password: PASSWORD });
		expect(api.status).toBe(403);

		await visitor.get(await verificationLink('Kim'));
		expect(await visitor.isSignedIn()).toBe(true);
		expect((await login('Kim')).status).toBe(303);
	});

	test('a tampered confirmation link does nothing', async () => {
		const visitor = bub.visitor();
		await visitor.submit('/signup', { name: 'Tam', email: emailOf('Tam'), password: PASSWORD });
		const link = await verificationLink('Tam');
		await visitor.get(link.replace(/token=[^&]{12}/, 'token=AAAAAAAAAAAA'));

		expect(await visitor.isSignedIn()).toBe(false);
		expect((await login('Tam')).status).toBe(403);
	});

	test("signing up with a taken address doesn't reveal it, and changes nothing", async () => {
		await signUpConfirmed('Taken');
		const attempt = (email: string) =>
			bub.visitor().submit('/signup', { name: 'X', email, password: 'another-password' });

		const taken = await attempt(emailOf('Taken'));
		const fresh = await attempt(emailOf('Fresh'));

		expect(taken.status).toBe(fresh.status);
		expect(taken.body.replaceAll(emailOf('Taken'), '')).toBe(
			fresh.body.replaceAll(emailOf('Fresh'), '')
		);
		expect((await login('Taken', 'another-password')).status).toBe(401);
		expect((await login('Taken')).status).toBe(303);
	});

	test('refused signups are told so instead of waiting for an email', async () => {
		await admin.submit('/admin?/save', { signupMode: 'invite', allowOrganizationCreation: 'on' });
		const account = { name: 'X', email: 'refused@example.com', password: PASSWORD };
		const page = await bub.visitor().submit('/signup', account);
		const api = await bub.visitor().api('/sign-up/email', account);
		await admin.submit('/admin?/save', { signupMode: 'open', allowOrganizationCreation: 'on' });

		expect([page.status, api.status]).toEqual([422, 422]);
		expect(bub.hasAccount(account.email)).toBe(false);
	});

	test('one address can only trigger a few signup emails', async () => {
		const visitor = bub.visitor('192.0.2.10');
		const statuses: number[] = [];
		for (let attempt = 0; attempt < 6; attempt++) {
			const email = `flood${attempt}@example.com`;
			const reply = await visitor.submit('/signup', { name: 'X', email, password: PASSWORD });
			statuses.push(reply.status);
		}
		expect(statuses).toEqual([200, 200, 200, 200, 200, 429]);
	});

	test('invitations are emailed to their recipient', async () => {
		const invitation = await bub.invite(admin, slug, emailOf('Gil'));
		expect(await mail.find(emailOf('Gil'), /\/invite\/([\w-]+)/)).toBe(invitation);
	});
});

describe('resetting a password', () => {
	beforeAll(turnOn);

	const requestReset = (email: string) => bub.visitor().submit('/forgot', { email });
	const resetToken = (name: string) => mail.find(emailOf(name), /\/reset\?token=([\w-]+)/);

	test('replaces the password, ends every session and works once', async () => {
		const before = await signUpConfirmed('Res');
		await requestReset(emailOf('Res'));
		const token = await resetToken('Res');

		const reset = (password: string) => bub.visitor().submit(`/reset?token=${token}`, { password });
		expect((await reset('a-brand-new-password')).status).toBe(303);

		expect(await before.isSignedIn()).toBe(false);
		expect((await login('Res')).status).toBe(401);
		expect((await login('Res', 'a-brand-new-password')).status).toBe(303);

		expect((await reset('yet-another-password')).status).toBe(400);
		expect((await login('Res', 'yet-another-password')).status).toBe(401);
	});

	test('proves the address, because the link was sent there', async () => {
		await bub.visitor().submit('/signup', {
			name: 'Una',
			email: emailOf('Una'),
			password: PASSWORD
		});
		expect((await login('Una')).status).toBe(403);

		await requestReset(emailOf('Una'));
		await bub
			.visitor()
			.submit(`/reset?token=${await resetToken('Una')}`, { password: 'a-brand-new-password' });
		expect((await login('Una', 'a-brand-new-password')).status).toBe(303);
	});

	test("doesn't reveal whether an address has an account", async () => {
		const known = await requestReset(emailOf('Ada'));
		const unknown = await requestReset('ghost@example.com');

		expect(known.status).toBe(200);
		expect(unknown.status).toBe(200);
		expect(known.body.replaceAll(emailOf('Ada'), '')).toBe(
			unknown.body.replaceAll('ghost@example.com', '')
		);
	});

	test('refuses made-up tokens', async () => {
		const reply = await bub.visitor().submit('/reset?token=made-up', { password: PASSWORD });
		expect(reply.status).toBe(400);
	});
});

describe('changing an email address', () => {
	beforeAll(turnOn);

	const request = (visitor: Visitor, to: string) =>
		visitor.submit('/account?/email', { email: emailOf(to), password: PASSWORD });
	const changeLink = (to: string) => mail.find(emailOf(to), /(\/account\/confirm-email\?\S+)/);
	const changed = { status: 303, location: '/account?email=changed' };
	const failed = { status: 303, location: '/account?email=failed' };

	test('waits until the new address is confirmed, and works once', async () => {
		const visitor = await signUpConfirmed('Mia');
		expect((await request(visitor, 'Mia.New')).status).toBe(200);
		const link = await changeLink('Mia.New');
		await mail.find(emailOf('Mia'), /(mia\.new@example\.com)/);
		expect((await login('Mia')).status).toBe(303);
		expect(bub.hasAccount(emailOf('Mia.New'))).toBe(false);

		expect(await visitor.get(link)).toMatchObject(changed);
		expect(await visitor.isSignedIn()).toBe(true);
		expect((await login('Mia')).status).toBe(401);
		expect((await login('Mia.New')).status).toBe(303);
		expect(await visitor.get(link)).toMatchObject(failed);
	});

	test('takes the session of the account as well as the link', async () => {
		const visitor = await signUpConfirmed('Own');
		const stranger = await signUpConfirmed('Stranger');
		await request(visitor, 'Own.New');
		const link = await changeLink('Own.New');

		expect(await bub.visitor().get(link)).toMatchObject({ location: '/login?confirm' });
		expect(await stranger.get(link)).toMatchObject(failed);
		expect(await visitor.get('/account/confirm-email?token=made-up')).toMatchObject(failed);
		expect(bub.hasAccount(emailOf('Own.New'))).toBe(false);
		expect(await visitor.get(link)).toMatchObject(changed);
	});

	test('can be stopped by changing the password', async () => {
		const owner = await signUpConfirmed('Vic');
		const { visitor: intruder } = await login('Vic');
		await request(intruder, 'Intruder');
		const link = await changeLink('Intruder');

		await owner.submit('/account?/password', { current: PASSWORD, new: 'a-brand-new-password' });
		await intruder.get(link);
		expect(bub.hasAccount(emailOf('Intruder'))).toBe(false);
	});

	test('only works with the newest link, for an hour', async () => {
		const visitor = await signUpConfirmed('Twice');
		await request(visitor, 'First');
		const first = await changeLink('First');
		await request(visitor, 'Second');
		const second = await changeLink('Second');
		expect(await visitor.get(first)).toMatchObject(failed);

		bub.db
			.prepare("UPDATE verification SET expires_at = ? WHERE identifier LIKE 'change-email:%'")
			.run(Date.now() - 1000);
		expect(await visitor.get(second)).toMatchObject(failed);
		expect((await login('Twice')).status).toBe(303);
	});

	test("doesn't reveal a taken address, or take one that was claimed meanwhile", async () => {
		const visitor = await signUpConfirmed('Cur');
		await signUpConfirmed('Holder');
		const taken = await request(visitor, 'Holder');
		const free = await request(visitor, 'Vacant');
		expect(taken.status).toBe(free.status);
		expect(taken.body.replaceAll(emailOf('Holder'), '')).toBe(
			free.body.replaceAll(emailOf('Vacant'), '')
		);

		await signUpConfirmed('Vacant');
		expect(await visitor.get(await changeLink('Vacant'))).toMatchObject(failed);
	});
});

test('turning email off lets unconfirmed accounts in again', async () => {
	await turnOn();
	await bub.visitor().submit('/signup', { name: 'Off', email: emailOf('Off'), password: PASSWORD });
	expect((await login('Off')).status).toBe(403);

	expect((await admin.submit('/admin/email?/off')).status).toBe(303);

	expect(await isOn()).toBe(false);
	expect((await login('Off')).status).toBe(303);
});
