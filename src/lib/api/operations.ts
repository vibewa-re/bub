/**
 * Everything the API can do, and what goes in and comes out. The server answers requests by this
 * list and `openapi.ts` describes it, so the two can't drift apart.
 *
 * Only imports what plain Node.js can load, because `src/commands/openapi.ts` runs without a build.
 *
 * Programs rely on this, so within a version: add operations, optional input and fields of
 * answers, but never remove or rename any, tighten what is accepted or change what a field means.
 */
import * as z from 'zod';
import { dimensionKeys } from '#lib/analytics.ts';
import { MAX_LABEL_LENGTH, NO_FOLDER, tagColors } from '#lib/labels.ts';
import type { Scope } from './keys.ts';

const id = z.string().min(1).max(64);
/** A moment in an answer, always in UTC. */
const moment = z.iso.datetime();
/** A moment in a request, in any time zone. */
const typedMoment = z.iso.datetime({ offset: true });
/** A day in UTC, such as `2026-01-31`. */
const day = z.iso.date();
const count = z.number().int().min(0);

export const errorCodes = [
	'invalid_request',
	'unauthorized',
	'forbidden',
	'not_found',
	'method_not_allowed',
	'conflict',
	'internal_error'
] as const;
export type ErrorCode = (typeof errorCodes)[number];

export const ErrorBody = z
	.object({
		error: z.object({
			code: z.enum(errorCodes).describe('What went wrong, for programs. More may be added.'),
			message: z.string().describe('What went wrong, for people. The wording can change.'),
			issues: z
				.array(
					z.object({
						path: z.string().describe('Where in the request, such as `aliases.0.path`.'),
						message: z.string()
					})
				)
				.optional()
				.describe('Each thing wrong with the request, for `invalid_request`.')
		})
	})
	.meta({ id: 'Error' });

const Organization = z
	.object({
		id,
		name: z.string(),
		slug: z.string().describe('How its pages in bub are addressed.')
	})
	.meta({ id: 'Organization' });

const Domain = z
	.object({
		id,
		hostname: z.string(),
		verified: z.boolean().describe('Whether the organization proved that it owns the domain.'),
		mirrorOf: id.nullable().describe('The domain whose links this one serves instead of its own.'),
		verificationRecord: z
			.object({ name: z.string(), value: z.string() })
			.nullable()
			.describe('The TXT record that proves the claim. Null once the domain is verified.'),
		createdAt: moment
	})
	.meta({ id: 'Domain', description: 'Links can be on domains that are verified and no mirror.' });

const Folder = z.object({ id, name: z.string() }).meta({ id: 'Folder' });

const tagColor = z.enum(tagColors);
const Tag = z.object({ id, name: z.string(), color: tagColor }).meta({ id: 'Tag' });

const linkPath = z
	.string()
	.max(255)
	.describe('Without slashes at either end. Empty for the address of the domain itself.');

export const Link = z
	.object({
		id,
		url: z.string().describe('The short link.'),
		domainId: id,
		path: linkPath,
		aliases: z
			.array(z.object({ domainId: id, path: linkPath, url: z.string() }))
			.describe('More addresses that lead to the same destination.'),
		destination: z.string(),
		indexable: z.boolean().describe('Whether search engines may list the link.'),
		hasPassword: z.boolean(),
		maxUses: z.number().int().min(1).nullable().describe('After how many uses it stops working.'),
		uses: count.describe('Uses since the limit was set.'),
		startsAt: moment.nullable(),
		expiresAt: moment.nullable(),
		expiredUrl: z
			.string()
			.nullable()
			.describe('Where visitors go once the link has expired or is used up.'),
		archived: z.boolean(),
		state: z
			.enum(['active', 'archived', 'scheduled', 'expired', 'used_up'])
			.describe('Only an active link leads to its destination.'),
		folderId: id.nullable(),
		tagIds: z.array(id),
		clicks: count.describe("People's clicks that are still kept, without bots."),
		createdAt: moment
	})
	.meta({ id: 'Link' });

const linkInput = {
	destination: z
		.string()
		.min(1)
		.describe('Starts with `http://`, `https://`, `mailto:` or `tel:`.'),
	domainId: id.describe('A verified domain of the organization that is no mirror.'),
	path: linkPath,
	aliases: z
		.array(
			z.strictObject({
				domainId: id.optional().describe("The link's own domain if left out."),
				path: linkPath
			})
		)
		.max(50),
	indexable: z.boolean(),
	password: z
		.string()
		.min(1)
		.max(128)
		.nullable()
		.describe('What visitors have to enter. Null for none.'),
	maxUses: z.number().int().min(1).nullable(),
	startsAt: typedMoment.nullable(),
	expiresAt: typedMoment.nullable(),
	expiredUrl: z
		.string()
		.min(1)
		.nullable()
		.describe('Only kept while the link has a use limit or expires.'),
	folderId: id.nullable(),
	tagIds: z.array(id).max(100)
};

const CreateLink = z
	.strictObject({
		...linkInput,
		path: linkPath.optional().describe('A random one if left out.'),
		aliases: linkInput.aliases.optional(),
		indexable: linkInput.indexable.optional(),
		password: linkInput.password.optional(),
		maxUses: linkInput.maxUses.optional(),
		startsAt: linkInput.startsAt.optional(),
		expiresAt: linkInput.expiresAt.optional(),
		expiredUrl: linkInput.expiredUrl.optional(),
		folderId: linkInput.folderId.optional(),
		tagIds: linkInput.tagIds.optional()
	})
	.meta({ id: 'CreateLink' });

const UpdateLink = z
	.strictObject({
		...linkInput,
		archived: z.boolean().describe('An archived link is turned off but keeps its addresses.')
	})
	.partial()
	.meta({ id: 'UpdateLink', description: 'Whatever is left out stays as it is.' });

const labelName = z.string().trim().min(1).max(MAX_LABEL_LENGTH);

const breakdown = z.object({
	rows: z.array(z.object({ value: z.string(), clicks: count })).describe('Most clicks first.'),
	more: z.boolean().describe('Whether there are more values than these.')
});

const periods = ['6h', '24h', '7d', '30d', '12mo', 'all'] as const;

const Analytics = z
	.object({
		period: z
			.enum([...periods, 'custom'])
			.describe('The one that was counted, which is `custom` for days from the request.'),
		from: day.describe('The first day that was counted.'),
		to: day.describe('The last day that was counted, up to now if that is today.'),
		unit: z
			.enum(['hour', 'day', 'week', 'month'])
			.describe(
				'How long each of the points is, which follows from the period. A week starts on Monday, ' +
					'and only days from the request are ever counted by the week. The first and the last ' +
					'point can cover less than that, because only what is in the period counts.'
			),
		total: count.describe("People's clicks in the period."),
		change: z
			.number()
			.nullable()
			.describe('Compared to the period before, as a fraction. Null if that is not known.'),
		bots: count.nullable().describe('Clicks of bots, which no other number includes.'),
		points: z.array(z.object({ start: moment, clicks: count })),
		links: breakdown
			.nullable()
			.describe('The clicks by the id of the link. Null when counting a single link.'),
		breakdowns: z.object(
			Object.fromEntries(dimensionKeys.map((key) => [key, breakdown])) as Record<
				(typeof dimensionKeys)[number],
				typeof breakdown
			>
		)
	})
	.meta({ id: 'Analytics' });

const list = <Item extends z.ZodType>(item: Item) => z.object({ data: z.array(item) });

export type Method = 'GET' | 'POST' | 'PATCH' | 'DELETE';

export type Operation = {
	method: Method;
	/** After the base of the API, with parameters as `{name}`. */
	path: string;
	group: string;
	summary: string;
	description?: string;
	/** What a key that is limited to scopes needs to have. Null if every key may. */
	scope: Scope | null;
	params?: z.ZodObject;
	query?: z.ZodObject;
	body?: z.ZodType;
	/** What a successful answer looks like. Without it, the answer is empty. */
	response?: z.ZodType;
	created?: true;
	/** What can go wrong apart from the key and the shape of the request. */
	errors?: readonly (404 | 409)[];
};

const linkParams = z.strictObject({ linkId: id });
const domainParams = z.strictObject({ domainId: id });
const folderParams = z.strictObject({ folderId: id });
const tagParams = z.strictObject({ tagId: id });

export const operations = {
	getOrganization: {
		method: 'GET',
		path: '/organization',
		group: 'Organization',
		summary: 'Get the organization',
		description: 'The organization that the key belongs to.',
		scope: null,
		response: Organization
	},

	listDomains: {
		method: 'GET',
		path: '/domains',
		group: 'Domains',
		summary: 'List the domains',
		description: 'By hostname. Includes those that are not verified yet, and mirrors.',
		scope: 'domains:read',
		response: list(Domain)
	},
	createDomain: {
		method: 'POST',
		path: '/domains',
		group: 'Domains',
		summary: 'Add a domain',
		description:
			'It can have links once the organization proves that it owns it, by publishing the ' +
			'`verificationRecord` and asking bub to verify it.',
		scope: 'domains:write',
		body: z
			.strictObject({
				hostname: z.string().min(1).max(253).describe('Such as `go.example.com`.'),
				mirrorOf: id
					.nullable()
					.optional()
					.describe('A verified domain of the organization whose links this one serves too.')
			})
			.meta({ id: 'CreateDomain' }),
		response: Domain,
		created: true,
		errors: [409]
	},
	getDomain: {
		method: 'GET',
		path: '/domains/{domainId}',
		group: 'Domains',
		summary: 'Get a domain',
		scope: 'domains:read',
		params: domainParams,
		response: Domain,
		errors: [404]
	},
	verifyDomain: {
		method: 'POST',
		path: '/domains/{domainId}/verify',
		group: 'Domains',
		summary: 'Verify a domain',
		description:
			'Looks up the `verificationRecord` in DNS. Answers with `conflict` and why if the ' +
			"domain can't be verified yet. Does nothing for a domain that already is.",
		scope: 'domains:write',
		params: domainParams,
		response: Domain,
		errors: [404, 409]
	},
	deleteDomain: {
		method: 'DELETE',
		path: '/domains/{domainId}',
		group: 'Domains',
		summary: 'Delete a domain',
		description: 'Also deletes its links with their clicks, and the aliases on it.',
		scope: 'domains:write',
		params: domainParams,
		errors: [404]
	},

	listLinks: {
		method: 'GET',
		path: '/links',
		group: 'Links',
		summary: 'List the links',
		description: 'Newest first.',
		scope: 'links:read',
		query: z.strictObject({
			limit: z.coerce.number().int().min(1).max(100).default(25),
			cursor: z.string().optional().describe('The `nextCursor` of the answer before.'),
			search: z.string().optional().describe('Text in the destination or in one of the addresses.'),
			domainId: id.optional().describe('Only links with an address on this domain.'),
			folderId: z
				.string()
				.optional()
				.describe(`Only links in this folder, or \`${NO_FOLDER}\` for those without one.`),
			tagIds: z
				.string()
				.transform((ids) => [...new Set(ids.split(',').filter(Boolean))])
				.optional()
				.describe('Only links with every one of these tags, separated by commas.')
		}),
		response: z.object({
			data: z.array(Link),
			nextCursor: z.string().nullable().describe('Null when there are no more links.')
		})
	},
	createLink: {
		method: 'POST',
		path: '/links',
		group: 'Links',
		summary: 'Create a link',
		scope: 'links:write',
		body: CreateLink,
		response: Link,
		created: true,
		errors: [409]
	},
	getLink: {
		method: 'GET',
		path: '/links/{linkId}',
		group: 'Links',
		summary: 'Get a link',
		scope: 'links:read',
		params: linkParams,
		response: Link,
		errors: [404]
	},
	updateLink: {
		method: 'PATCH',
		path: '/links/{linkId}',
		group: 'Links',
		summary: 'Change a link',
		description:
			'Setting `aliases` or `tagIds` replaces all of them. A new address breaks the old one ' +
			'unless it stays as an alias.',
		scope: 'links:write',
		params: linkParams,
		body: UpdateLink,
		response: Link,
		errors: [404, 409]
	},
	deleteLink: {
		method: 'DELETE',
		path: '/links/{linkId}',
		group: 'Links',
		summary: 'Delete a link',
		description: 'Also deletes its clicks.',
		scope: 'links:write',
		params: linkParams,
		errors: [404]
	},

	listFolders: {
		method: 'GET',
		path: '/folders',
		group: 'Folders',
		summary: 'List the folders',
		description: 'By name.',
		scope: 'folders:read',
		response: list(Folder)
	},
	createFolder: {
		method: 'POST',
		path: '/folders',
		group: 'Folders',
		summary: 'Create a folder',
		scope: 'folders:write',
		body: z.strictObject({ name: labelName }).meta({ id: 'CreateFolder' }),
		response: Folder,
		created: true,
		errors: [409]
	},
	updateFolder: {
		method: 'PATCH',
		path: '/folders/{folderId}',
		group: 'Folders',
		summary: 'Rename a folder',
		scope: 'folders:write',
		params: folderParams,
		body: z.strictObject({ name: labelName }).meta({ id: 'UpdateFolder' }),
		response: Folder,
		errors: [404, 409]
	},
	deleteFolder: {
		method: 'DELETE',
		path: '/folders/{folderId}',
		group: 'Folders',
		summary: 'Delete a folder',
		description: 'Its links stay, without a folder.',
		scope: 'folders:write',
		params: folderParams,
		errors: [404]
	},

	listTags: {
		method: 'GET',
		path: '/tags',
		group: 'Tags',
		summary: 'List the tags',
		description: 'By name.',
		scope: 'tags:read',
		response: list(Tag)
	},
	createTag: {
		method: 'POST',
		path: '/tags',
		group: 'Tags',
		summary: 'Create a tag',
		scope: 'tags:write',
		body: z.strictObject({ name: labelName, color: tagColor }).meta({ id: 'CreateTag' }),
		response: Tag,
		created: true,
		errors: [409]
	},
	updateTag: {
		method: 'PATCH',
		path: '/tags/{tagId}',
		group: 'Tags',
		summary: 'Change a tag',
		scope: 'tags:write',
		params: tagParams,
		body: z
			.strictObject({ name: labelName, color: tagColor })
			.partial()
			.meta({ id: 'UpdateTag', description: 'Whatever is left out stays as it is.' }),
		response: Tag,
		errors: [404, 409]
	},
	deleteTag: {
		method: 'DELETE',
		path: '/tags/{tagId}',
		group: 'Tags',
		summary: 'Delete a tag',
		description: 'Its links stay, without the tag.',
		scope: 'tags:write',
		params: tagParams,
		errors: [404]
	},

	getAnalytics: {
		method: 'GET',
		path: '/analytics',
		group: 'Analytics',
		summary: 'Count the clicks',
		description:
			'On all links of the organization, or on a single one. Counts a period by its ' +
			'name, or the days from `from` to `to`. Every other parameter narrows the clicks down. ' +
			'All times are in UTC.',
		scope: 'analytics:read',
		query: z
			.strictObject({
				period: z
					.enum(periods)
					.optional()
					.describe(
						'The last 30 days if left out. A period longer than the instance keeps clicks ' +
							'falls back to one it has, which the answer names.'
					),
				from: day
					.optional()
					.describe(
						'The first day to count, such as `2026-01-31`. Needs `to`, and no `period`. Days whose ' +
							'clicks are deleted already are left out, and the answer says which were counted.'
					),
				to: day.optional().describe('The last day to count, which is included. Needs `from`.'),
				linkId: id.optional(),
				domain: z.string().optional().describe('The hostname that was opened.'),
				...(Object.fromEntries(dimensionKeys.map((key) => [key, z.string().optional()])) as Record<
					(typeof dimensionKeys)[number],
					z.ZodOptional<z.ZodString>
				>)
			})
			.refine(({ from, to }) => (from === undefined) === (to === undefined), {
				error: 'Send both `from` and `to`, or neither.'
			})
			.refine(({ from, period }) => from === undefined || period === undefined, {
				error: 'Send either `period` or `from` and `to`.'
			})
			.refine(({ from, to }) => !from || !to || from <= to, {
				path: ['to'],
				error: "The last day can't be before the first."
			}),
		response: Analytics,
		errors: [404]
	}
} satisfies Record<string, Operation>;

export type OperationId = keyof typeof operations;
