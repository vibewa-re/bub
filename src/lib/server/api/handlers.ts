/** What each operation of the API does. `#lib/api/operations.ts` says what goes in and comes out. */
import { ORIGIN } from '$app/env/private';
import { randomBytes } from 'node:crypto';
import { and, asc, desc, eq, lt, or } from 'drizzle-orm';
import type * as z from 'zod';
import type { operations, OperationId } from '#lib/api/operations.ts';
import { dimensionKeys } from '#lib/analytics.ts';
import { analyticsOf } from '#lib/server/analytics.ts';
import { clicksPerLink, forgetLinks } from '#lib/server/click-store.ts';
import { db } from '#lib/server/db/index.ts';
import { domain, folder, link, tag } from '#lib/server/db/schema.ts';
import { addDomain, canHoldLinks, deleteDomain, verifyDomain } from '#lib/server/domains.ts';
import { checkName, listFolders, listTags, nameKey, tagsOf } from '#lib/server/labels.ts';
import { hasAddress, hasTags, inFolder, matches, pathDomain } from '#lib/server/link-search.ts';
import { addressesOf, linkOptions, linkState, saveLink } from '#lib/server/links.ts';
import { ownershipRecord } from '#lib/server/ownership.ts';
import { shortUrl } from '#lib/short-url.ts';
import { ApiError, notFound } from './errors.ts';
import type { Holder } from './holder.ts';

type Part<Operation, Name extends string> =
	Operation extends Record<Name, infer Schema extends z.ZodType> ? z.output<Schema> : undefined;

type Input<Operation> = {
	holder: Holder;
	params: Part<Operation, 'params'>;
	query: Part<Operation, 'query'>;
	body: Part<Operation, 'body'>;
};

type Output<Operation> = Operation extends { response: infer Schema extends z.ZodType }
	? z.input<Schema>
	: void;

type Handlers = {
	[Id in OperationId]: (
		input: Input<(typeof operations)[Id]>
	) => Output<(typeof operations)[Id]> | Promise<Output<(typeof operations)[Id]>>;
};

const linkColumns = {
	id: link.id,
	domainId: link.domainId,
	destination: link.destination,
	...linkOptions,
	folderId: link.folderId,
	archivedAt: link.archivedAt,
	createdAt: link.createdAt
};

type LinkRow = ReturnType<typeof findLink> & {};

const findLink = (organizationId: string, linkId: string) =>
	db
		.select(linkColumns)
		.from(link)
		.innerJoin(domain, eq(domain.id, link.domainId))
		.where(and(eq(link.id, linkId), eq(domain.organizationId, organizationId)))
		.get();

function requireLink(organizationId: string, linkId: string): LinkRow {
	const found = findLink(organizationId, linkId);
	if (!found) throw notFound('link');
	return found;
}

const iso = (moment: Date | null) => moment?.toISOString() ?? null;

/** Links as the API shows them, with their addresses, tags and clicks. */
async function describeLinks(organizationId: string, rows: LinkRow[]) {
	if (rows.length === 0) return [];
	const ids = rows.map(({ id }) => id);
	const addresses = addressesOf(ids);
	const tags = tagsOf(ids);
	const clicks = await clicksPerLink(organizationId, ids);

	return rows.map(({ archivedAt, ...row }) => {
		const [main, ...aliases] = addresses.get(row.id) ?? [];
		const state = linkState({ archivedAt, ...row });
		return {
			...row,
			url: main ? shortUrl(ORIGIN, main.hostname, main.path) : '',
			path: main?.path ?? '',
			aliases: aliases.map(({ domainId, hostname, path }) => ({
				domainId,
				path,
				url: shortUrl(ORIGIN, hostname, path)
			})),
			startsAt: iso(row.startsAt),
			expiresAt: iso(row.expiresAt),
			archived: archivedAt !== null,
			state: state === 'used up' ? ('used_up' as const) : state,
			tagIds: (tags.get(row.id) ?? []).map(({ id }) => id),
			clicks: clicks.get(row.id) ?? 0,
			createdAt: row.createdAt.toISOString()
		};
	});
}

async function describeLink(organizationId: string, linkId: string) {
	const [described] = await describeLinks(organizationId, [requireLink(organizationId, linkId)]);
	return described;
}

function requireDomain(organizationId: string, domainId: string) {
	const found = db
		.select()
		.from(domain)
		.where(and(eq(domain.id, domainId), eq(domain.organizationId, organizationId)))
		.get();
	if (!found) throw notFound('domain');
	return found;
}

function describeDomain(found: typeof domain.$inferSelect) {
	return {
		id: found.id,
		hostname: found.hostname,
		verified: found.verifiedAt !== null,
		mirrorOf: found.mirrorOf,
		verificationRecord: found.verifiedAt ? null : ownershipRecord(found),
		createdAt: found.createdAt.toISOString()
	};
}

/** Refuses the request with what the code that the pages share says is wrong. */
const problem = ({ message, conflict }: { message: string; conflict?: true }) =>
	new ApiError(conflict ? 'conflict' : 'invalid_request', message);

/** Where a list goes on: after the link with this time and id. */
const writeCursor = ({ createdAt, id }: LinkRow) =>
	Buffer.from(`${createdAt.getTime()} ${id}`).toString('base64url');

function readCursor(cursor: string) {
	const [time, id] = Buffer.from(cursor, 'base64url').toString().split(' ');
	const createdAt = new Date(Number(time));
	if (!id || Number.isNaN(createdAt.getTime())) {
		throw new ApiError('invalid_request', 'cursor: Use the `nextCursor` of an earlier answer.');
	}
	return { createdAt, id };
}

/** The same characters as the form offers, which are hard to mix up. */
const PATH_ALPHABET = 'abcdefghijkmnpqrstuvwxyz23456789';
const randomPath = () =>
	Array.from(randomBytes(6), (byte) => PATH_ALPHABET[byte % PATH_ALPHABET.length]).join('');

/** A path as the form writes it, where a slash stands for the domain itself. */
const typedPath = (path: string) => `/${path}`;

/** Any moment as the form writes it, in UTC. */
const typedMoment = (moment: string | null) => moment && new Date(moment).toISOString();

/** Refuses the request with what `saveLink` says is wrong, or returns the link's id. */
function savedId(saved: Awaited<ReturnType<typeof saveLink>>): string {
	if ('id' in saved) return saved.id;
	const code =
		saved.status === 404 ? 'not_found' : saved.status === 409 ? 'conflict' : 'invalid_request';
	throw new ApiError(code, saved.message);
}

function requireUsableDomain(organizationId: string, domainId: string) {
	const usable = db
		.select({ id: domain.id })
		.from(domain)
		.where(and(eq(domain.id, domainId), canHoldLinks(organizationId)))
		.get();
	if (!usable) {
		throw new ApiError(
			'invalid_request',
			'domainId: Choose a verified domain of the organization that is no mirror.'
		);
	}
}

/** Whether a new name of a folder or tag is free, since nothing else can be wrong with it by now. */
function requireFreeName(...check: Parameters<typeof checkName>) {
	const message = checkName(...check);
	if (message) throw new ApiError('conflict', message);
}

export const handlers: Handlers = {
	getOrganization: ({ holder }) => holder.organization,

	listDomains: ({ holder }) => ({
		data: db
			.select()
			.from(domain)
			.where(eq(domain.organizationId, holder.organization.id))
			.orderBy(asc(domain.hostname))
			.all()
			.map(describeDomain)
	}),

	createDomain: ({ holder, body }) => {
		const { id: organizationId } = holder.organization;
		const added = addDomain(organizationId, body.hostname, body.mirrorOf ?? null);
		if ('message' in added) throw problem(added);
		return describeDomain(requireDomain(organizationId, added.id));
	},

	getDomain: ({ holder, params }) =>
		describeDomain(requireDomain(holder.organization.id, params.domainId)),

	verifyDomain: async ({ holder, params }) => {
		const { id: organizationId } = holder.organization;
		const refused = await verifyDomain(requireDomain(organizationId, params.domainId));
		// Also what DNS doesn't say yet, which the request itself can't change.
		if (refused) throw new ApiError('conflict', refused.message);
		return describeDomain(requireDomain(organizationId, params.domainId));
	},

	deleteDomain: ({ holder, params }) =>
		deleteDomain(requireDomain(holder.organization.id, params.domainId).id),

	listLinks: async ({ holder, query }) => {
		const { id: organizationId } = holder.organization;
		const after = query.cursor ? readCursor(query.cursor) : null;
		const rows = db
			.select(linkColumns)
			.from(link)
			.innerJoin(domain, eq(domain.id, link.domainId))
			.where(
				and(
					eq(domain.organizationId, organizationId),
					query.domainId ? hasAddress(eq(pathDomain.id, query.domainId)) : undefined,
					query.folderId ? inFolder(query.folderId) : undefined,
					query.tagIds?.length ? hasTags(query.tagIds) : undefined,
					query.search?.trim() ? matches(query.search.trim()) : undefined,
					after
						? or(
								lt(link.createdAt, after.createdAt),
								and(eq(link.createdAt, after.createdAt), lt(link.id, after.id))
							)
						: undefined
				)
			)
			.orderBy(desc(link.createdAt), desc(link.id))
			.limit(query.limit + 1)
			.all();

		const shown = rows.slice(0, query.limit);
		return {
			data: await describeLinks(organizationId, shown),
			nextCursor: rows.length > query.limit ? writeCursor(shown.at(-1)!) : null
		};
	},

	createLink: async ({ holder, body }) => {
		const { id: organizationId } = holder.organization;
		requireUsableDomain(organizationId, body.domainId);
		const form = (path: string) => ({
			destination: body.destination,
			indexable: body.indexable ?? false,
			password: body.password ?? null,
			maxUses: body.maxUses == null ? null : String(body.maxUses),
			startsAt: typedMoment(body.startsAt ?? null),
			expiresAt: typedMoment(body.expiresAt ?? null),
			expiredUrl: body.expiredUrl ?? '',
			folderId: body.folderId ?? null,
			tagIds: body.tagIds ?? [],
			paths: [
				{ domain: undefined, path: typedPath(path) },
				...(body.aliases ?? []).map(({ domainId, path }) => ({
					domain: domainId,
					path: typedPath(path)
				}))
			]
		});

		let saved = await saveLink(
			body.domainId,
			{ userId: holder.userId },
			form(body.path ?? randomPath())
		);
		// A random path that is taken is nothing the caller could do anything about.
		for (let tries = 0; body.path === undefined && 'status' in saved && tries < 3; tries++) {
			if (saved.status !== 409) break;
			saved = await saveLink(body.domainId, { userId: holder.userId }, form(randomPath()));
		}
		return describeLink(organizationId, savedId(saved));
	},

	getLink: ({ holder, params }) => describeLink(holder.organization.id, params.linkId),

	updateLink: async ({ holder, params, body }) => {
		const { id: organizationId } = holder.organization;
		const current = requireLink(organizationId, params.linkId);
		const { archived, ...changes } = body;

		if (Object.keys(changes).length > 0) {
			const domainId = changes.domainId ?? current.domainId;
			if (domainId !== current.domainId) requireUsableDomain(organizationId, domainId);
			const [main, ...aliases] = addressesOf([current.id]).get(current.id) ?? [];
			// An alias on the domain that the link leaves stays there, because it names its domain.
			const wanted: { domainId?: string; path: string }[] = changes.aliases ?? aliases;
			const pick = <Value>(changed: Value | undefined, kept: Value) =>
				changed === undefined ? kept : changed;
			const maxUses = pick(changes.maxUses, current.maxUses);

			savedId(
				await saveLink(
					domainId,
					{ linkId: current.id },
					{
						destination: changes.destination ?? current.destination,
						indexable: changes.indexable ?? current.indexable,
						// An empty one keeps the password that the link has.
						password: pick(changes.password, current.hasPassword ? '' : null),
						maxUses: maxUses === null ? null : String(maxUses),
						startsAt: typedMoment(pick(changes.startsAt, iso(current.startsAt))),
						expiresAt: typedMoment(pick(changes.expiresAt, iso(current.expiresAt))),
						expiredUrl: pick(changes.expiredUrl, current.expiredUrl) ?? '',
						folderId: changes.folderId,
						tagIds: changes.tagIds,
						paths: [
							{ domain: undefined, path: typedPath(changes.path ?? main?.path ?? '') },
							...wanted.map(({ domainId, path }) => ({ domain: domainId, path: typedPath(path) }))
						]
					}
				)
			);
		}

		if (archived !== undefined && archived !== (current.archivedAt !== null)) {
			db.update(link)
				.set({ archivedAt: archived ? new Date() : null })
				.where(eq(link.id, current.id))
				.run();
		}
		return describeLink(organizationId, current.id);
	},

	deleteLink: ({ holder, params }) => {
		const { id } = requireLink(holder.organization.id, params.linkId);
		db.transaction((tx) => {
			forgetLinks([id]);
			tx.delete(link).where(eq(link.id, id)).run();
		});
	},

	listFolders: ({ holder }) => ({ data: listFolders(holder.organization.id) }),

	createFolder: ({ holder, body: { name } }) => {
		const organizationId = holder.organization.id;
		requireFreeName(folder, organizationId, name);
		return db
			.insert(folder)
			.values({ organizationId, name, nameKey: nameKey(name) })
			.returning({ id: folder.id, name: folder.name })
			.get();
	},

	updateFolder: ({ holder, params, body: { name } }) => {
		const own = and(
			eq(folder.id, params.folderId),
			eq(folder.organizationId, holder.organization.id)
		);
		if (!db.select({ id: folder.id }).from(folder).where(own).get()) throw notFound('folder');
		requireFreeName(folder, holder.organization.id, name, params.folderId);
		return db
			.update(folder)
			.set({ name, nameKey: nameKey(name) })
			.where(own)
			.returning({ id: folder.id, name: folder.name })
			.get();
	},

	deleteFolder: ({ holder, params }) => {
		const { changes } = db
			.delete(folder)
			.where(and(eq(folder.id, params.folderId), eq(folder.organizationId, holder.organization.id)))
			.run();
		if (changes === 0) throw notFound('folder');
	},

	listTags: ({ holder }) => ({ data: listTags(holder.organization.id) }),

	createTag: ({ holder, body }) => {
		const organizationId = holder.organization.id;
		requireFreeName(tag, organizationId, body.name);
		return db
			.insert(tag)
			.values({ organizationId, ...body, nameKey: nameKey(body.name) })
			.returning({ id: tag.id, name: tag.name, color: tag.color })
			.get();
	},

	updateTag: ({ holder, params, body }) => {
		const own = and(eq(tag.id, params.tagId), eq(tag.organizationId, holder.organization.id));
		const current = db
			.select({ id: tag.id, name: tag.name, color: tag.color })
			.from(tag)
			.where(own)
			.get();
		if (!current) throw notFound('tag');
		if (body.name !== undefined) {
			requireFreeName(tag, holder.organization.id, body.name, current.id);
		}
		const changed = { name: body.name ?? current.name, color: body.color ?? current.color };
		db.update(tag)
			.set({ ...changed, nameKey: nameKey(changed.name) })
			.where(own)
			.run();
		return { id: current.id, ...changed };
	},

	deleteTag: ({ holder, params }) => {
		const { changes } = db
			.delete(tag)
			.where(and(eq(tag.id, params.tagId), eq(tag.organizationId, holder.organization.id)))
			.run();
		if (changes === 0) throw notFound('tag');
	},

	getAnalytics: async ({ holder, query }) => {
		// The pages ask the same way, with what their address says.
		const asked = new URLSearchParams();
		if (query.period) asked.set('period', query.period);
		if (query.from) asked.set('from', query.from);
		if (query.to) asked.set('to', query.to);
		if (query.linkId) asked.set('link', query.linkId);
		if (query.domain) asked.set('domain', query.domain);
		for (const key of dimensionKeys) {
			const value = query[key];
			if (value !== undefined) asked.set(key, value);
		}

		const counted = await analyticsOf(holder.organization.id, asked);
		// The pages show the usual period instead, but a program should know.
		if (query.from && counted.period !== 'custom') {
			throw new ApiError(
				'invalid_request',
				'These days are yet to come, or their clicks are deleted already.'
			);
		}
		const rowsOf = ({ rows, more }: (typeof counted.tables)['source']) => ({
			rows: rows.map(({ value, clicks }) => ({ value, clicks })),
			more
		});
		return {
			period: counted.period as NonNullable<typeof query.period> | 'custom',
			from: counted.days.from,
			to: counted.days.to,
			unit: counted.unit,
			total: counted.total,
			change: counted.change,
			bots: counted.bots,
			points: counted.points.map(({ start, clicks }) => ({
				start: new Date(start).toISOString(),
				clicks
			})),
			links: counted.links && rowsOf(counted.links),
			breakdowns: Object.fromEntries(
				dimensionKeys.map((key) => [key, rowsOf(counted.tables[key])])
			) as Record<(typeof dimensionKeys)[number], ReturnType<typeof rowsOf>>
		};
	}
};
