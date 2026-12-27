import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { codeFor, PasskeyDevice } from './support/authenticator.ts';
import {
	emailOf,
	PASSWORD,
	startInstance,
	type Instance,
	type Visitor
} from './support/instance.ts';
import { MAIL_LOGIN, startMailServer } from './support/mail-server.ts';

let bub: Instance;
let root: Visitor;

beforeAll(async () => {
	bub = await startInstance();
	root = await bub.signUp('Root');
});
afterAll(() => bub.stop());

/** Submits a form on the account page the way its script does, and returns what the action says. */
async function act(visitor: Visitor, action: string, fields: Record<string, string> = {}) {
	const reply = await visitor.submit(`/account?/${action}`, fields, {
		accept: 'application/json',
		'x-sveltekit-action': 'true'
	});
	const { type, data } = JSON.parse(reply.body) as { type: string; data?: string };
	return { type, data: data ? (unflatten(data) as Record<string, unknown>) : {} };
}

/** SvelteKit sends a list of values that refer to each other by their position. */
function unflatten(data: string): unknown {
	const values = JSON.parse(data) as unknown[];
	const at = (index: number): unknown => {
		const value = values[index];
		if (Array.isArray(value)) return (value as number[]).map(at);
		if (typeof value !== 'object' || value === null) return value;
		return Object.fromEntries(
			Object.entries(value as Record<string, number>).map(([key, child]) => [key, at(child)])
		);
	};
	return at(0);
}

async function turnOn(visitor: Visitor) {
	const { data } = await act(visitor, 'setUpTwoFactor', { password: PASSWORD });
	const { key } = data.authenticator as { key: string };
	const confirmed = await act(visitor, 'confirmTwoFactor', { code: codeFor(key) });
	expect(confirmed.type).toBe('success');
	return { key, recoveryCodes: confirmed.data.recoveryCodes as string[] };
}

/** Logs in with the password only. */
async function logIn(name: string, instance = bub) {
	const visitor = instance.visitor();
	const reply = await visitor.submit('/login', { email: emailOf(name), password: PASSWORD });
	return { visitor, location: reply.location };
}

const wrongFor = (key: string) => (codeFor(key) === '000000' ? '111111' : '000000');

describe('two-factor authentication', () => {
	test('is on once a code from the app confirms it', async () => {
		const ann = await bub.signUp('Ann');
		expect(await act(ann, 'setUpTwoFactor', { password: 'wrong-password' })).toEqual({
			type: 'failure',
			data: { message: 'Your current password is wrong.' }
		});

		const { data } = await act(ann, 'setUpTwoFactor', { password: PASSWORD });
		const { key } = data.authenticator as { key: string };
		expect((await act(ann, 'confirmTwoFactor', { code: wrongFor(key) })).type).toBe('failure');
		// Someone who gives up halfway isn't locked out.
		expect(await (await logIn('Ann')).visitor.isSignedIn()).toBe(true);

		const confirmed = await act(ann, 'confirmTwoFactor', { code: codeFor(key) });
		expect(confirmed.data.recoveryCodes).toHaveLength(10);
		expect(await ann.isSignedIn()).toBe(true);
		expect((await ann.get('/account')).body).toMatch(/10\s+recovery codes left/);

		const { visitor, location } = await logIn('Ann');
		expect(location).toBe('/login/code');
		expect(await visitor.isSignedIn()).toBe(false);
		const wrong = await visitor.submit('/login/code', { code: wrongFor(key) });
		expect(wrong.status).toBe(401);
		expect(wrong.body).toContain('That code is wrong');
		expect(await visitor.isSignedIn()).toBe(false);

		const code = codeFor(key);
		const right = await visitor.submit('/login/code', {
			code: `${code.slice(0, 3)} ${code.slice(3)}`
		});
		expect(right).toMatchObject({ status: 303, location: '/o' });
		expect(await visitor.isSignedIn()).toBe(true);
	});

	test('keeps the invitation someone logs in with', async () => {
		const { key } = await turnOn(await bub.signUp('Ivy'));
		const slug = await bub.createOrganization(root, 'Market');
		const invite = await bub.invite(root, slug, emailOf('Ivy'));

		const visitor = bub.visitor();
		const credentials = { email: emailOf('Ivy'), password: PASSWORD };
		expect(await visitor.submit(`/login?invite=${invite}`, credentials)).toMatchObject({
			location: `/login/code?invite=${invite}`
		});
		expect(
			await visitor.submit(`/login/code?invite=${invite}`, { code: codeFor(key) })
		).toMatchObject({ location: `/invite/${invite}` });
	});

	test('takes each recovery code once', async () => {
		const { recoveryCodes } = await turnOn(await bub.signUp('Rae'));
		const recover = async (code: string) => {
			const { visitor } = await logIn('Rae');
			await visitor.submit('/login/code?recovery', { code });
			return visitor.isSignedIn();
		};
		expect(await recover('abcde-fghij')).toBe(false);
		expect(await recover(recoveryCodes[0])).toBe(true);
		expect(await recover(recoveryCodes[0])).toBe(false);
		expect(await recover(recoveryCodes[1])).toBe(true);
	});

	test('takes the password to replace the recovery codes', async () => {
		const rob = await bub.signUp('Rob');
		const { key, recoveryCodes } = await turnOn(rob);

		// Neither a stolen session nor a glimpse of the app is enough to see them.
		const again = await act(rob, 'confirmTwoFactor', { code: codeFor(key) });
		expect(again).toMatchObject({ type: 'failure' });
		const wrong = await act(rob, 'replaceRecoveryCodes', { password: 'wrong-password' });
		expect(wrong.type).toBe('failure');

		const { data } = await act(rob, 'replaceRecoveryCodes', { password: PASSWORD });
		expect(data.recoveryCodes).toHaveLength(10);
		const { visitor } = await logIn('Rob');
		const old = await visitor.submit('/login/code?recovery', { code: recoveryCodes[0] });
		expect(old.status).toBe(401);
	});

	test('takes the password to turn off', async () => {
		const tom = await bub.signUp('Tom');
		await turnOn(tom);
		const wrong = await tom.submit('/account?/turnOffTwoFactor', { password: 'wrong-password' });
		expect(wrong.status).toBe(400);
		expect((await logIn('Tom')).location).toBe('/login/code');

		const off = await tom.submit('/account?/turnOffTwoFactor', { password: PASSWORD });
		expect(off.status).toBe(200);
		expect(await (await logIn('Tom')).visitor.isSignedIn()).toBe(true);
	});

	test("can't be guessed", async () => {
		const { key } = await turnOn(await bub.signUp('Gus'));
		const { visitor } = await logIn('Gus');
		for (let attempt = 0; attempt < 5; attempt++) {
			await visitor.submit('/login/code', { code: wrongFor(key) });
		}
		const late = await visitor.submit('/login/code', { code: codeFor(key) });
		expect(late.body).toContain('Too many wrong codes. Log in again.');
		expect(await visitor.isSignedIn()).toBe(false);

		// Logging in again gives five more tries, but only once.
		const second = (await logIn('Gus')).visitor;
		for (let attempt = 0; attempt < 5; attempt++) {
			await second.submit('/login/code', { code: wrongFor(key) });
		}
		const third = (await logIn('Gus')).visitor;
		const locked = await third.submit('/login/code', { code: codeFor(key) });
		expect(locked.status).toBe(429);
		expect(locked.body).toContain('Try again in 15 minutes.');
	});

	test('still asks for a code after claiming to trust the device', async () => {
		const { key } = await turnOn(await bub.signUp('Dee'));
		const { visitor } = await logIn('Dee');
		await visitor.api('/two-factor/verify-totp', { code: codeFor(key), trustDevice: true });
		await visitor.submit('/logout');
		const again = await visitor.submit('/login', { email: emailOf('Dee'), password: PASSWORD });
		expect(again.location).toBe('/login/code');
	});

	test('can be turned off on the server', async () => {
		await turnOn(await bub.signUp('Lou'));
		const { status, output } = bub.disableTwoFactor(' Lou@Example.com ');
		expect(status).toBe(0);
		expect(output).toContain('is off for lou@example.com');
		expect(await (await logIn('Lou')).visitor.isSignedIn()).toBe(true);
		expect(bub.disableTwoFactor(emailOf('Lou')).output).toContain('already off');

		const unknown = bub.disableTwoFactor('ghost@example.com');
		expect(unknown).toMatchObject({ status: 1 });
		expect(unknown.output).toContain(emailOf('Root'));
	});
});

async function addPasskey(visitor: Visitor, name: string, instance = bub) {
	const { data } = await act(visitor, 'addPasskey', { password: PASSWORD });
	const { challenge } = data.passkeyOptions as { challenge: string };
	const device = new PasskeyDevice(instance.origin);
	const response = device.create(challenge);
	expect((await visitor.api('/passkey/verify-registration', { response, name })).status).toBe(200);
	return device;
}

async function logInWith(device: PasskeyDevice, instance = bub, options = {}) {
	const visitor = instance.visitor();
	const { body } = await visitor.get('/api/auth/passkey/generate-authenticate-options');
	const { challenge } = JSON.parse(body) as { challenge: string };
	const response = device.logIn(challenge, options);
	const reply = await visitor.api('/passkey/verify-authentication', { response });
	return { visitor, reply };
}

describe('passkeys', () => {
	test('log in without a password or a code', async () => {
		const pat = await bub.signUp('Pat');
		const device = await addPasskey(pat, 'Work laptop');
		await turnOn(pat);
		expect((await pat.get('/account')).body).toContain('Work laptop');

		const { visitor } = await logInWith(device);
		expect(await visitor.isSignedIn()).toBe(true);
		expect((await visitor.get('/account')).body).toContain(emailOf('Pat'));
		expect(await (await logInWith(new PasskeyDevice(bub.origin))).visitor.isSignedIn()).toBe(false);
	});

	test('have to check who is using the device', async () => {
		const device = await addPasskey(await bub.signUp('Uma'), 'Key');
		const { visitor, reply } = await logInWith(device, bub, { verified: false });
		expect(reply.status).toBe(400);
		expect(await visitor.isSignedIn()).toBe(false);
	});

	test('take the password to add, however old the session is', async () => {
		const pia = await bub.signUp('Pia');
		expect((await act(pia, 'addPasskey', { password: 'wrong-password' })).type).toBe('failure');
		expect((await pia.get('/api/auth/passkey/generate-register-options')).status).toBe(404);

		bub.db
			.prepare('UPDATE session SET created_at = ? WHERE user_id = ?')
			.run(Date.now() - 3 * 24 * 60 * 60 * 1000, bub.userId('Pia'));
		await addPasskey(pia, 'Phone');
	});

	test('stop working once their owner removes them', async () => {
		const ray = await bub.signUp('Ray');
		const device = await addPasskey(ray, 'Old phone');
		const { id } = bub.db
			.prepare<[string], { id: string }>('SELECT id FROM passkey WHERE user_id = ?')
			.get(bub.userId('Ray'))!;

		await root.submit('/account?/removePasskey', { passkey: id });
		expect(await (await logInWith(device)).visitor.isSignedIn()).toBe(true);
		await ray.submit('/account?/removePasskey', { passkey: id });
		expect(await (await logInWith(device)).visitor.isSignedIn()).toBe(false);
	});
});

test('unconfirmed addresses get around neither the code nor the confirmation', async () => {
	const [other, mail] = await Promise.all([startInstance(), startMailServer()]);
	try {
		const admin = await other.signUp('Ada');
		const { key } = await turnOn(await other.signUp('Cat'));
		const device = await addPasskey(await other.signUp('Ned'), 'Phone', other);

		const smtp = { provider: 'smtp', host: '127.0.0.1', port: String(mail.port), security: 'none' };
		const sender = { ...MAIL_LOGIN, fromName: 'bub', fromAddress: 'bub@example.com' };
		await admin.submit('/admin/email?/test', { ...smtp, ...sender });
		const code = await mail.find(emailOf('Ada'), /Enter (\d{6}) in/);
		expect((await admin.submit('/admin/email?/confirm', { code })).status).toBe(303);
		const link = (name: string) => mail.find(emailOf(name), /(http\S+\/verify-email\S+)/);

		// Confirming an address normally logs in, which would skip the code.
		await logIn('Cat', other);
		const cat = other.visitor();
		expect(await cat.get(await link('Cat'))).toMatchObject({ location: '/login?confirmed' });
		expect(await cat.isSignedIn()).toBe(false);
		const next = await logIn('Cat', other);
		expect(next.location).toBe('/login/code');
		await next.visitor.submit('/login/code', { code: codeFor(key) });
		expect(await next.visitor.isSignedIn()).toBe(true);

		const { visitor, reply } = await logInWith(device, other);
		expect(reply.status).toBe(403);
		expect(await visitor.isSignedIn()).toBe(false);
		await other.visitor().get(await link('Ned'));
		expect(await (await logInWith(device, other)).visitor.isSignedIn()).toBe(true);
	} finally {
		await Promise.all([other.stop(), mail.stop()]);
	}
});
