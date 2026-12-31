import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import {
	emailOf,
	PASSWORD,
	startInstance,
	type Instance,
	type Visitor
} from './support/instance.ts';

let bub: Instance;
let admin: Visitor;
let slug: string;

beforeAll(async () => {
	bub = await startInstance();
	admin = await bub.signUp('Ada');
	slug = await bub.createOrganization(admin, 'Market');
});
afterAll(() => bub.stop());

const account = (email: string) => ({ name: 'Someone', email, password: PASSWORD });

async function allowSignups(mode: 'open' | 'invite' | 'domains', signupDomains = '') {
	const reply = await admin.submit('/admin?/save', {
		signupMode: mode,
		signupDomains,
		allowOrganizationCreation: 'on'
	});
	expect(reply.status).toBe(200);
}

/** Tries the page and the raw API, which have to agree, and reports who got an account. */
async function trySignup(email: string, invitation?: string) {
	const [local, domain] = email.split('@');
	const viaApi = `${local}.api@${domain}`;
	const page = await bub
		.visitor()
		.submit(invitation ? `/signup?invite=${invitation}` : '/signup', account(email));
	const api = await bub
		.visitor()
		.api('/sign-up/email', account(viaApi), invitation ? { 'x-bub-invite': invitation } : {});
	return {
		page: page.status,
		api: api.status,
		created: bub.hasAccount(email) || bub.hasAccount(viaApi)
	};
}

const refused = { page: 422, api: 422, created: false };
const accepted = { page: 303, api: 200, created: true };

describe('the first account', () => {
	test('administers the instance, later ones do not', async () => {
		const later = await bub.signUp('Later');

		expect(await admin.get('/admin')).toMatchObject({ status: 200 });
		expect(await later.get('/admin')).toMatchObject({ status: 404 });
	});

	test("can't be imitated by asking to be an administrator", async () => {
		const visitor = bub.visitor();
		await visitor.api('/sign-up/email', { ...account('climber@example.com'), isAdmin: true });
		await visitor.api('/update-user', { isAdmin: true });

		expect(await visitor.isSignedIn()).toBe(true);
		expect(await visitor.get('/admin')).toMatchObject({ status: 404 });
	});
});

test("signing up doesn't create or join an organization", async () => {
	const visitor = await bub.signUp('Newcomer');

	expect(await visitor.isSignedIn()).toBe(true);
	expect(
		bub.db.prepare('SELECT * FROM member WHERE user_id = ?').all(bub.userId('Newcomer'))
	).toEqual([]);
});

test('an address can only be used once, whatever its case', async () => {
	await bub.signUp('Unique');
	const visitor = bub.visitor();

	expect(await visitor.submit('/signup', account('UNIQUE@example.com'))).toMatchObject({
		status: 422
	});
	expect(await visitor.isSignedIn()).toBe(false);
});

test('open signups accept anyone', async () => {
	await allowSignups('open');
	expect(await trySignup('anyone@elsewhere.example')).toEqual(accepted);
});

describe('with signups by invitation only', () => {
	beforeEach(() => allowSignups('invite'));

	test('refuses people without an invitation', async () => {
		expect(await trySignup('stranger@example.com')).toEqual(refused);
		expect(await trySignup('stranger@example.com', 'made-up')).toEqual(refused);
	});

	test('accepts the recipient of an invitation', async () => {
		const invitation = await bub.invite(admin, slug, emailOf('Guest'));
		const guest = await bub.signUp('Guest', invitation);

		expect(await guest.isSignedIn()).toBe(true);
	});

	test("refuses someone using another person's invitation", async () => {
		const invitation = await bub.invite(admin, slug, 'intended@example.com');
		expect(await trySignup('thief@example.com', invitation)).toEqual(refused);
	});

	test('refuses cancelled and expired invitations', async () => {
		const cancelled = await bub.invite(admin, slug, 'cancelled@example.com');
		await admin.submit(`/o/${slug}/settings/members?/cancel`, { invitation: cancelled });
		const expired = await bub.invite(admin, slug, 'expired@example.com');
		bub.db
			.prepare('UPDATE invitation SET expires_at = ? WHERE id = ?')
			.run(Date.now() - 1000, expired);

		for (const [email, invitation] of [
			['cancelled@example.com', cancelled],
			['expired@example.com', expired]
		]) {
			const reply = await bub.visitor().submit(`/signup?invite=${invitation}`, account(email));
			expect(reply.status, email).toBe(422);
			expect(bub.hasAccount(email)).toBe(false);
		}
	});

	test('still lets existing accounts log in', async () => {
		const reply = await bub
			.visitor()
			.submit('/login', { email: emailOf('Ada'), password: PASSWORD });
		expect(reply.status).toBe(303);
	});
});

describe('with signups limited to email domains', () => {
	beforeEach(() => allowSignups('domains', '@Allowed.example, second.example'));

	test.each(['first@allowed.example', 'other@second.example', 'Shouting@ALLOWED.example'])(
		'accepts %s',
		async (email) => {
			const reply = await bub.visitor().submit('/signup', account(email));
			expect(reply.status).toBe(303);
			expect(bub.hasAccount(email.toLowerCase())).toBe(true);
		}
	);

	test.each([
		'someone@example.com',
		'someone@sub.allowed.example',
		'someone@notallowed.example',
		'someone@allowed.example.evil.example'
	])('refuses %s', async (email) => {
		expect(await trySignup(email)).toEqual(refused);
	});

	test('accepts invited people from elsewhere', async () => {
		const invitation = await bub.invite(admin, slug, emailOf('Outside'));
		const guest = await bub.signUp('Outside', invitation);

		expect(await guest.isSignedIn()).toBe(true);
	});
});
