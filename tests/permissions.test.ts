import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import {
	emailOf,
	startInstance,
	type Instance,
	type Reply,
	type Visitor
} from './support/instance.ts';

let bub: Instance;
let owner: Visitor;
let slug: string;
const people = {} as Record<Role, Visitor>;

const roles = ['visitor', 'outsider', 'instance admin', 'viewer', 'editor', 'admin'] as const;
type Role = (typeof roles)[number];

beforeAll(async () => {
	bub = await startInstance();
	people['instance admin'] = await bub.signUp('Root');
	owner = await bub.signUp('Owner');
	slug = await bub.createOrganization(owner, 'Market');

	people.visitor = bub.visitor();
	people.outsider = await bub.signUp('Outsider');
	// Someone with every right elsewhere is still an outsider here.
	await bub.createOrganization(people.outsider, 'Elsewhere');
	for (const role of ['viewer', 'editor', 'admin'] as const) {
		people[role] = await join(role, role);
	}
});
afterAll(() => bub.stop());

/** Creates an account and adds it to the organization through an invitation. */
async function join(name: string, role: string): Promise<Visitor> {
	const person = await bub.signUp(name);
	const invitation = await bub.invite(owner, slug, emailOf(name), role);
	expect((await person.submit(`/invite/${invitation}`)).status).toBe(303);
	return person;
}

let counter = 0;
const unique = (prefix: string) => `${prefix}-${++counter}`;

function newest(table: 'domain' | 'link' | 'folder' | 'tag' | 'webhook'): string {
	return bub.db
		.prepare<[], { id: string }>(`SELECT id FROM "${table}" ORDER BY rowid DESC LIMIT 1`)
		.get()!.id;
}

async function addDomain(admin = owner, organization = slug): Promise<string> {
	const hostname = `${unique('domain')}.localhost`;
	expect((await admin.submit(`/o/${organization}/domains`, { hostname })).status).toBe(303);
	return newest('domain');
}

async function addLink(): Promise<string> {
	const reply = await owner.submit(`/o/${slug}/links/new`, {
		domain: await addDomain(),
		destination: 'https://example.com/',
		path: '/start'
	});
	expect(reply.status).toBe(303);
	return newest('link');
}

async function addFolder(): Promise<string> {
	const reply = await owner.submit(`/o/${slug}/folders?/add`, { name: unique('Folder') });
	expect(reply.status).toBe(200);
	return newest('folder');
}

async function addTag(): Promise<string> {
	const reply = await owner.submit(`/o/${slug}/tags?/add`, { name: unique('Tag'), color: 'red' });
	expect(reply.status).toBe(200);
	return newest('tag');
}

const webhookFields = () => ({
	name: unique('Webhook'),
	url: 'https://hooks.example/',
	'event-link.deleted': 'on'
});

/** An organization can only have so many of them, which these tests would get to. */
const clearWebhooks = () => bub.db.prepare('DELETE FROM webhook').run();

async function addWebhook(): Promise<string> {
	clearWebhooks();
	const reply = await owner.submit(`/o/${slug}/settings/webhooks?/create`, webhookFields());
	expect(reply.status).toBe(200);
	return newest('webhook');
}

async function addMember(): Promise<string> {
	const name = unique('member');
	await join(name, 'viewer');
	return bub.db
		.prepare<[string], { id: string }>('SELECT id FROM member WHERE user_id = ?')
		.get(bub.userId(name))!.id;
}

/** Everything an organization owns, to tell whether a refused request changed something anyway. */
const contents = () =>
	[
		'organization',
		'member',
		'invitation',
		'domain',
		'link',
		'link_path',
		'folder',
		'tag',
		'link_tag',
		'webhook'
	].map((table) => bub.db.prepare(`SELECT * FROM "${table}" ORDER BY rowid`).all());

type Action = {
	name: string;
	allowed: Role[];
	/** Creates what the action needs, then returns the request to make. */
	prepare: () => Promise<(person: Visitor) => Promise<Reply>>;
};

const members: Role[] = ['viewer', 'editor', 'admin'];
const editors: Role[] = ['editor', 'admin'];
const admins: Role[] = ['admin'];

const views: Action[] = [
	{
		name: 'see the links',
		allowed: members,
		prepare: () => Promise.resolve((person) => person.get(`/o/${slug}`))
	},
	{
		name: 'select all links',
		allowed: editors,
		prepare: () => Promise.resolve((person) => person.get(`/o/${slug}/links/matching`))
	},
	{
		name: 'see the analytics',
		allowed: members,
		prepare: () => Promise.resolve((person) => person.get(`/o/${slug}/analytics`))
	},
	{
		name: 'see a link',
		allowed: members,
		prepare: async () => {
			const link = await addLink();
			return (person) => person.get(`/o/${slug}/links/${link}`);
		}
	},
	{
		name: 'see the folders',
		allowed: members,
		prepare: () => Promise.resolve((person) => person.get(`/o/${slug}/folders`))
	},
	{
		name: 'see the tags',
		allowed: members,
		prepare: () => Promise.resolve((person) => person.get(`/o/${slug}/tags`))
	},
	{
		name: 'see the domains',
		allowed: members,
		prepare: () => Promise.resolve((person) => person.get(`/o/${slug}/domains`))
	},
	{
		name: 'see the members',
		allowed: members,
		prepare: () => Promise.resolve((person) => person.get(`/o/${slug}/settings/members`))
	},
	{
		name: 'open the settings of a domain',
		allowed: admins,
		prepare: async () => {
			const domain = await addDomain();
			return (person) => person.get(`/o/${slug}/domains/${domain}`);
		}
	},
	{
		name: 'open the settings of the organization',
		allowed: admins,
		prepare: () => Promise.resolve((person) => person.get(`/o/${slug}/settings`))
	},
	{
		name: 'see the webhooks',
		allowed: admins,
		prepare: () => Promise.resolve((person) => person.get(`/o/${slug}/settings/webhooks`))
	},
	{
		name: 'open a webhook',
		allowed: admins,
		prepare: async () => {
			const webhook = await addWebhook();
			return (person) => person.get(`/o/${slug}/settings/webhooks/${webhook}`);
		}
	}
];

/** Adds an organization with the same members, for changes that would break the other tests. */
async function addTwin(name: string): Promise<string> {
	const twin = await bub.createOrganization(owner, unique(name));
	bub.db
		.prepare(
			`INSERT INTO member (id, organization_id, user_id, role, created_at)
			SELECT member.id || ?, twin.id, member.user_id, member.role, member.created_at
			FROM member
			JOIN organization ON organization.id = member.organization_id AND organization.slug = ?
			JOIN organization twin ON twin.slug = ?
			WHERE member.user_id <> ?`
		)
		.run(twin, slug, twin, bub.userId('Owner'));
	return twin;
}

const changes: Action[] = [
	{
		name: 'create a link',
		allowed: editors,
		prepare: async () => {
			const domain = await addDomain();
			return (person) =>
				person.submit(`/o/${slug}/links/new`, {
					domain,
					destination: 'https://example.com/',
					path: '/new'
				});
		}
	},
	{
		name: 'edit a link',
		allowed: editors,
		prepare: async () => {
			const link = await addLink();
			return (person) =>
				person.submit(`/o/${slug}/links/${link}?/save`, {
					destination: 'https://example.com/changed',
					path: '/changed'
				});
		}
	},
	{
		name: 'archive a link',
		allowed: editors,
		prepare: async () => {
			const link = await addLink();
			return (person) => person.submit(`/o/${slug}/links/${link}?/archive`);
		}
	},
	{
		name: 'delete a link',
		allowed: editors,
		prepare: async () => {
			const link = await addLink();
			return (person) => person.submit(`/o/${slug}/links/${link}?/delete`);
		}
	},
	...(['move', 'tag', 'archive', 'delete'] as const).map((action): Action => ({
		name: `${action} selected links`,
		allowed: editors,
		prepare: async () => {
			const links = `${await addLink()},${await addLink()}`;
			const [folder, tag] = [await addFolder(), await addTag()];
			return (person) => person.submit(`/o/${slug}?/${action}`, { links, folder, add: tag });
		}
	})),
	{
		name: 'add a folder',
		allowed: editors,
		prepare: () => {
			const name = unique('Added');
			return Promise.resolve((person) => person.submit(`/o/${slug}/folders?/add`, { name }));
		}
	},
	{
		name: 'rename a folder',
		allowed: editors,
		prepare: async () => {
			const id = await addFolder();
			const name = unique('Renamed');
			return (person) => person.submit(`/o/${slug}/folders?/save`, { id, name });
		}
	},
	{
		name: 'delete a folder',
		allowed: editors,
		prepare: async () => {
			const id = await addFolder();
			return (person) => person.submit(`/o/${slug}/folders?/delete`, { id });
		}
	},
	{
		name: 'add a tag',
		allowed: editors,
		prepare: () => {
			const name = unique('Added');
			return Promise.resolve((person) =>
				person.submit(`/o/${slug}/tags?/add`, { name, color: 'blue' })
			);
		}
	},
	{
		name: 'change a tag',
		allowed: editors,
		prepare: async () => {
			const id = await addTag();
			const name = unique('Renamed');
			return (person) => person.submit(`/o/${slug}/tags?/save`, { id, name, color: 'blue' });
		}
	},
	{
		name: 'delete a tag',
		allowed: editors,
		prepare: async () => {
			const id = await addTag();
			return (person) => person.submit(`/o/${slug}/tags?/delete`, { id });
		}
	},
	{
		name: 'add a domain',
		allowed: admins,
		prepare: () => {
			const hostname = `${unique('added')}.example`;
			return Promise.resolve((person) => person.submit(`/o/${slug}/domains`, { hostname }));
		}
	},
	{
		name: 'verify a domain',
		allowed: admins,
		prepare: async () => {
			const hostname = `${unique('claimed')}.example`;
			expect((await owner.submit(`/o/${slug}/domains`, { hostname })).status).toBe(303);
			const domain = newest('domain');
			await bub.publish(`_bub.${hostname}`, [[`bub-verify=${domain}`]]);
			return (person) => person.submit(`/o/${slug}/domains/${domain}?/verify`);
		}
	},
	{
		name: 'change the 404 page of a domain',
		allowed: admins,
		prepare: async () => {
			const domain = await addDomain();
			return (person) =>
				person.submit(`/o/${slug}/domains/${domain}?/save`, { mode: 'html', html: '<p>Lost</p>' });
		}
	},
	{
		name: 'delete a domain',
		allowed: admins,
		prepare: async () => {
			const domain = await addDomain();
			return (person) => person.submit(`/o/${slug}/domains/${domain}?/delete`);
		}
	},
	{
		name: 'invite someone',
		allowed: admins,
		prepare: () => {
			const email = emailOf(unique('invited'));
			return Promise.resolve((person) =>
				person.submit(`/o/${slug}/settings/members?/invite`, { email, role: 'admin' })
			);
		}
	},
	{
		name: 'cancel an invitation',
		allowed: admins,
		prepare: async () => {
			const invitation = await bub.invite(owner, slug, emailOf(unique('invited')));
			return (person) => person.submit(`/o/${slug}/settings/members?/cancel`, { invitation });
		}
	},
	{
		name: 'change the role of a member',
		allowed: admins,
		prepare: async () => {
			const member = await addMember();
			return (person) =>
				person.submit(`/o/${slug}/settings/members?/role`, { member, role: 'editor' });
		}
	},
	{
		name: 'remove a member',
		allowed: admins,
		prepare: async () => {
			const member = await addMember();
			return (person) => person.submit(`/o/${slug}/settings/members?/remove`, { member });
		}
	},
	{
		name: 'add a webhook',
		allowed: admins,
		prepare: () => {
			clearWebhooks();
			return Promise.resolve((person) =>
				person.submit(`/o/${slug}/settings/webhooks?/create`, webhookFields())
			);
		}
	},
	...(['save', 'secret', 'off', 'delete'] as const).map((action): Action => ({
		name: `${action} a webhook`,
		allowed: admins,
		prepare: async () => {
			const webhook = await addWebhook();
			return (person) =>
				person.submit(`/o/${slug}/settings/webhooks/${webhook}?/${action}`, webhookFields());
		}
	})),
	{
		name: 'rename the organization',
		allowed: admins,
		prepare: () => {
			const name = unique('Market');
			return Promise.resolve((person) => person.submit(`/o/${slug}/settings?/rename`, { name }));
		}
	},
	{
		name: 'change the customization',
		allowed: admins,
		prepare: () => {
			const fields = { showBranding: 'on' };
			return Promise.resolve((person) =>
				person.submit(`/o/${slug}/settings?/customization`, fields)
			);
		}
	},
	{
		name: 'change the slug of the organization',
		allowed: admins,
		prepare: async () => {
			const moving = await addTwin('Moving');
			return (person) => person.submit(`/o/${moving}/settings?/slug`, { slug: `${moving}-away` });
		}
	},
	{
		name: 'delete the organization',
		allowed: admins,
		prepare: async () => {
			const doomed = await addTwin('Doomed');
			return (person) => person.submit(`/o/${doomed}/settings?/delete`);
		}
	}
];

/** How someone without the right is turned away. */
function refusal(role: Role) {
	if (role === 'visitor') return { status: 303, location: '/login' };
	return { status: members.includes(role) ? 403 : 404 };
}

describe.each(roles)('in an organization, as %s', (role) => {
	test.each(views)('$name', async ({ allowed, prepare }) => {
		const reply = await (await prepare())(people[role]);
		expect(reply).toMatchObject(allowed.includes(role) ? { status: 200 } : refusal(role));
	});

	test.each(changes)('$name', async ({ allowed, prepare }) => {
		const request = await prepare();
		const before = contents();
		const reply = await request(people[role]);

		if (allowed.includes(role)) {
			expect([200, 303]).toContain(reply.status);
			expect(contents()).not.toEqual(before);
		} else {
			expect(reply).toMatchObject(refusal(role));
			expect(contents()).toEqual(before);
		}
	});
});

test('only admins see the invitation links', async () => {
	const invitation = await bub.invite(owner, slug, emailOf(unique('invited')));

	expect((await people.admin.get(`/o/${slug}/settings/members`)).body).toContain(invitation);
	expect((await people.editor.get(`/o/${slug}/settings/members`)).body).not.toContain(invitation);
	expect((await people.viewer.get(`/o/${slug}/settings/members`)).body).not.toContain(invitation);
});

test.each(['viewer', 'editor', 'outsider'] as const)(
	"the raw API doesn't give an %s more rights",
	async (role) => {
		const organizationId = bub.db
			.prepare<[string], { id: string }>('SELECT id FROM organization WHERE slug = ?')
			.get(slug)!.id;
		const memberId = await addMember();
		const own = bub.db
			.prepare<[string], { id: string }>('SELECT id FROM member WHERE user_id = ?')
			.get(bub.userId(role))!.id;
		const before = contents();

		for (const [endpoint, body] of [
			['/organization/invite-member', { organizationId, email: 'x@example.com', role: 'admin' }],
			['/organization/update-member-role', { organizationId, memberId: own, role: 'admin' }],
			['/organization/remove-member', { organizationId, memberIdOrEmail: memberId }],
			['/organization/update', { organizationId, data: { name: 'Taken over' } }],
			['/organization/delete', { organizationId }]
		] as const) {
			const reply = await people[role].api(endpoint, body);
			expect(reply.status, endpoint).toBeGreaterThanOrEqual(400);
		}
		expect(contents()).toEqual(before);
	}
);

test('an admin of one organization has no reach into another', async () => {
	const { outsider } = people;
	await addDomain(outsider, 'elsewhere');
	const link = await addLink();
	const domain = await addDomain();
	const folder = await addFolder();
	const tag = await addTag();
	await addDomain(outsider, 'elsewhere');
	const own = newest('domain');
	const member = await addMember();
	const invitation = await bub.invite(owner, slug, emailOf(unique('invited')));
	const webhook = `/o/elsewhere/settings/webhooks/${await addWebhook()}`;
	const before = contents();

	const replies = await Promise.all([
		outsider.get(`/o/elsewhere/links/${link}`),
		outsider.submit(`/o/elsewhere/links/${link}?/save`, {
			destination: 'https://evil.example/',
			path: '/start'
		}),
		outsider.submit(`/o/elsewhere/links/${link}?/delete`),
		outsider.get(`/o/elsewhere/domains/${domain}`),
		outsider.submit(`/o/elsewhere/domains/${domain}?/save`, { mode: 'html', html: 'x' }),
		outsider.submit(`/o/elsewhere/domains/${domain}?/delete`),
		outsider.submit('/o/elsewhere/links/new', {
			domain,
			destination: 'https://evil.example/',
			path: '/evil'
		}),
		...Object.entries({ folder, tags: tag }).map(([name, value]) =>
			outsider.submit('/o/elsewhere/links/new', {
				domain: own,
				destination: 'https://example.com/',
				path: '/borrowed',
				[name]: value
			})
		),
		outsider.submit('/o/elsewhere/folders?/save', { id: folder, name: 'Taken over' }),
		outsider.submit('/o/elsewhere/tags?/save', { id: tag, name: 'Taken over', color: 'red' }),
		outsider.submit('/o/elsewhere/settings/members?/cancel', { invitation }),
		outsider.submit('/o/elsewhere/settings/members?/role', { member, role: 'admin' }),
		outsider.submit('/o/elsewhere/settings/members?/remove', { member }),
		outsider.get(webhook),
		outsider.submit(`${webhook}?/save`, webhookFields()),
		outsider.submit(`${webhook}?/test`, { event: 'link.created' }),
		outsider.submit(`${webhook}?/secret`),
		outsider.submit(`${webhook}?/delete`)
	]);

	for (const reply of replies) expect(reply.status).toBeGreaterThanOrEqual(400);
	// These answer the same whether there was something to delete or not.
	await outsider.submit('/o/elsewhere/folders?/delete', { id: folder });
	await outsider.submit('/o/elsewhere/tags?/delete', { id: tag });
	expect(contents()).toEqual(before);
});

test('an organization keeps at least one admin', async () => {
	const founder = await bub.signUp('Founder');
	const own = await bub.createOrganization(founder, 'Solo');
	const member = bub.db
		.prepare<[string], { id: string }>('SELECT id FROM member WHERE user_id = ?')
		.get(bub.userId('Founder'))!.id;
	const before = contents();

	await founder.submit(`/o/${own}/settings/members?/role`, { member, role: 'viewer' });
	await founder.submit(`/o/${own}/settings/members?/remove`, { member });

	expect(contents()).toEqual(before);
});

describe('invitations', () => {
	test('only work for their recipient, and once', async () => {
		const recipient = await bub.signUp('Recipient');
		const invitation = await bub.invite(owner, slug, emailOf('Recipient'), 'editor');

		const before = contents();
		const stolen = await people.outsider.submit(`/invite/${invitation}`);
		expect(stolen.status).toBe(403);
		expect(contents()).toEqual(before);

		expect(await recipient.submit(`/invite/${invitation}`)).toMatchObject({
			status: 303,
			location: `/o/${slug}`
		});
		expect(await recipient.get(`/o/${slug}/links/new`)).not.toMatchObject({ status: 403 });
		expect(await recipient.submit(`/invite/${invitation}`)).toMatchObject({ status: 404 });
	});

	test('expire', async () => {
		const late = await bub.signUp('Late');
		const invitation = await bub.invite(owner, slug, emailOf('Late'));
		bub.db
			.prepare('UPDATE invitation SET expires_at = ? WHERE id = ?')
			.run(Date.now() - 1000, invitation);

		expect(await late.submit(`/invite/${invitation}`)).toMatchObject({ status: 404 });
		expect(await late.get(`/o/${slug}`)).toMatchObject({ status: 404 });
	});
});

describe('the instance', () => {
	const settings = () => bub.db.prepare('SELECT * FROM settings').all();
	const administrators = () =>
		bub.db.prepare('SELECT email FROM user WHERE is_admin = 1 ORDER BY email').pluck().all();

	test.each(['visitor', 'outsider', 'admin'] as const)(
		"can't be administered by a mere %s",
		async (role) => {
			const before = [settings(), administrators()];
			for (const [target, fields] of [
				['/admin?/save', { signupMode: 'invite' }],
				['/admin?/icons', { source: 'none' }],
				['/admin?/locations', { source: 'none' }],
				['/admin?/clicks', { keep: '30' }],
				['/admin?/add', { email: emailOf('Outsider') }],
				['/admin?/remove', { user: bub.userId('Root') }],
				['/admin/email?/test', { provider: 'smtp' }],
				['/admin/email?/confirm', { code: '000000' }],
				['/admin/email?/cancel', {}],
				['/admin/email?/off', {}]
			] as [string, Record<string, string>][]) {
				expect(await people[role].submit(target, fields), target).toMatchObject(
					role === 'visitor' ? { status: 303, location: '/login' } : { status: 404 }
				);
			}
			for (const page of ['/admin', '/admin/email']) {
				expect((await people[role].get(page)).status, page).not.toBe(200);
			}
			expect([settings(), administrators()]).toEqual(before);
		}
	);

	test('has administrators who appoint others but never remove themselves', async () => {
		const root = people['instance admin'];
		const deputy = await bub.signUp('Deputy');

		await root.submit('/admin?/add', { email: emailOf('Deputy') });
		expect(await deputy.get('/admin')).toMatchObject({ status: 200 });

		await deputy.submit('/admin?/remove', { user: bub.userId('Deputy') });
		expect(administrators()).toEqual([emailOf('Deputy'), emailOf('Root')]);

		await root.submit('/admin?/remove', { user: bub.userId('Deputy') });
		expect(await deputy.get('/admin')).toMatchObject({ status: 404 });
	});

	test('lets administrators decide who creates organizations', async () => {
		const root = people['instance admin'];
		const { outsider } = people;
		const attempt = async (person: Visitor) => {
			const slug = unique('raw');
			return {
				page: (await person.get('/new')).status,
				form: (await person.submit('/new', { name: unique('Form') })).status,
				api: (await person.api('/organization/create', { name: slug, slug })).status
			};
		};

		expect(await attempt(outsider)).toEqual({ page: 200, form: 303, api: 200 });

		await root.submit('/admin?/save', { signupMode: 'open' });
		const before = contents();
		expect(await attempt(outsider)).toEqual({ page: 403, form: 403, api: 403 });
		expect(contents()).toEqual(before);
		expect(await attempt(root)).toEqual({ page: 200, form: 303, api: 200 });

		await root.submit('/admin?/save', { signupMode: 'open', allowOrganizationCreation: 'on' });
		expect(await attempt(outsider)).toEqual({ page: 200, form: 303, api: 200 });
	});
});
