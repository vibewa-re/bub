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

describe('changing your password', () => {
	test('needs the current one, and logs out other devices', async () => {
		const here = await bub.signUp('Ann');
		const elsewhere = (await login('Ann', PASSWORD))!;

		const wrong = await here.submit('/account', { current: 'wrong-password', new: NEW_PASSWORD });
		expect(wrong.status).toBe(400);
		expect(wrong.body).toContain('Your current password is wrong.');
		const short = await here.submit('/account', { current: PASSWORD, new: 'short' });
		expect(short.status).toBe(400);
		expect(await elsewhere.isSignedIn()).toBe(true);
		expect(await login('Ann', NEW_PASSWORD)).toBeNull();

		const changed = await here.submit('/account', { current: PASSWORD, new: NEW_PASSWORD });
		expect(changed.status).toBe(200);
		expect(changed.body).toContain('Password changed.');
		expect(await here.isSignedIn()).toBe(true);
		expect(await elsewhere.isSignedIn()).toBe(false);
		expect(await login('Ann', PASSWORD)).toBeNull();
		expect(await login('Ann', NEW_PASSWORD)).not.toBeNull();
	});

	test('is only for people who are logged in', async () => {
		const login = { status: 303, location: '/login' };
		const fields = { current: PASSWORD, new: NEW_PASSWORD };
		expect(await bub.visitor().get('/account')).toMatchObject(login);
		expect(await bub.visitor().submit('/account', fields)).toMatchObject(login);
	});

	test("can't be used to guess the current one", async () => {
		await bub.signUp('Gus');
		const visitor = bub.visitor('192.0.2.7');
		await visitor.submit('/login', { email: emailOf('Gus'), password: PASSWORD });
		const statuses: number[] = [];
		for (let attempt = 0; attempt < 4; attempt++) {
			const reply = await visitor.submit('/account', { current: 'a-guess', new: NEW_PASSWORD });
			statuses.push(reply.status);
		}
		expect(statuses.at(-1)).toBe(429);
	});
});

describe('the reset-password command', () => {
	const linkIn = (output: string) => /\/reset\?token=\S+/.exec(output)![0];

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
