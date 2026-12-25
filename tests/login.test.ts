import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { emailOf, PASSWORD, startInstance, type Instance } from './support/instance.ts';

let bub: Instance;

beforeAll(async () => {
	bub = await startInstance();
	await bub.signUp('Ada');
});
afterAll(() => bub.stop());

const credentials = { email: emailOf('Ada'), password: PASSWORD };

test('logs in with the right password only', async () => {
	const visitor = bub.visitor();

	expect(
		await visitor.submit('/login', { ...credentials, password: 'wrong-password' })
	).toMatchObject({ status: 401 });
	expect(await visitor.isSignedIn()).toBe(false);

	expect(await visitor.submit('/login', credentials)).toMatchObject({ status: 303 });
	expect(await visitor.isSignedIn()).toBe(true);
});

test('answers the same for an unknown address and a wrong password', async () => {
	const unknown = await bub
		.visitor()
		.api('/sign-in/email', { email: 'nobody@example.com', password: PASSWORD });
	const wrong = await bub
		.visitor()
		.api('/sign-in/email', { ...credentials, password: 'wrong-password' });

	expect(unknown).toEqual(wrong);
});

test('logging out ends the session, also for a copied cookie', async () => {
	const visitor = bub.visitor();
	await visitor.submit('/login', credentials);
	const before = bub.db.prepare('SELECT count(*) AS n FROM session').get();

	expect(await visitor.submit('/logout')).toMatchObject({ status: 303, location: '/' });

	expect(await visitor.isSignedIn()).toBe(false);
	const after = bub.db.prepare('SELECT count(*) AS n FROM session').get();
	expect(after).toEqual({ n: (before as { n: number }).n - 1 });
});

test.each(['/o', '/new', '/admin', '/admin/email', '/o/some-organization'])(
	'%s asks visitors to log in',
	async (page) => {
		expect(await bub.visitor().get(page)).toMatchObject({ status: 303, location: '/login' });
	}
);

test('refuses forms sent from another site', async () => {
	const visitor = bub.visitor();
	const reply = await visitor.submit('/login', credentials, { origin: 'https://evil.example' });

	expect(reply.status).toBe(403);
	expect(await visitor.isSignedIn()).toBe(false);
});

describe('rate limiting', () => {
	test('stops guessing through the form, even with the right password', async () => {
		const guesser = bub.visitor('192.0.2.1');
		const statuses: number[] = [];
		for (let attempt = 0; attempt < 4; attempt++) {
			const reply = await guesser.submit('/login', { ...credentials, password: 'wrong-password' });
			statuses.push(reply.status);
		}
		expect(statuses).toEqual([401, 401, 401, 429]);
		expect(await guesser.submit('/login', credentials)).toMatchObject({ status: 429 });

		// Other visitors aren't affected.
		expect(await bub.visitor('192.0.2.2').submit('/login', credentials)).toMatchObject({
			status: 303
		});
	});

	test("can't be dodged by claiming another address", async () => {
		const guesser = bub.visitor('192.0.2.3');
		const statuses: number[] = [];
		for (let attempt = 0; attempt < 4; attempt++) {
			const reply = await guesser.submit(
				'/login',
				{ ...credentials, password: 'wrong-password' },
				{ 'x-forwarded-for': `198.51.100.${attempt}`, 'x-bub-client-ip': `203.0.113.${attempt}` }
			);
			statuses.push(reply.status);
		}
		expect(statuses).toEqual([401, 401, 401, 429]);
	});
});

test.each(['', 'too-short'])('refuses to start with the secret "%s"', async (secret) => {
	await expect(startInstance({ BETTER_AUTH_SECRET: secret })).rejects.toThrow('BETTER_AUTH_SECRET');
});
