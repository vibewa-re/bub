import { sql } from 'drizzle-orm';
import {
	blob,
	index,
	integer,
	primaryKey,
	sqliteTable,
	text,
	uniqueIndex,
	type AnySQLiteColumn
} from 'drizzle-orm/sqlite-core';
import type { Scope } from '../../api/keys';
import { tagColors } from '../../labels';
import { locationSources } from '../../location-sources';
import { siteIconSources } from '../../site-icons';
import { organization, user } from './auth.schema';

export * from './auth.schema';

const id = () =>
	text('id')
		.primaryKey()
		.$defaultFn(() => crypto.randomUUID());

const createdAt = () =>
	integer('created_at', { mode: 'timestamp_ms' })
		.notNull()
		.default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`);

/** Instance-wide settings, always the single row with id 1. */
export const settings = sqliteTable('settings', {
	id: integer('id').primaryKey(),
	allowOrganizationCreation: integer('allow_organization_creation', { mode: 'boolean' }).notNull(),
	signupMode: text('signup_mode', { enum: ['open', 'invite', 'domains'] })
		.notNull()
		.default('open'),
	signupDomains: text('signup_domains', { mode: 'json' }).$type<string[]>().notNull().default([]),
	/** Whether bub asks gravatar.com for profile pictures. */
	showGravatars: integer('show_gravatars', { mode: 'boolean' }).notNull().default(false),
	/** Which service browsers get the icons of links' destinations from. */
	siteIcons: text('site_icons', { enum: siteIconSources }).notNull().default('duckduckgo'),
	/** Whose database tells where clicks come from. */
	locationSource: text('location_source', { enum: locationSources }).notNull().default('dbip'),
	/** The MaxMind account that downloads it, encrypted because it holds a license key. */
	maxmind: text('maxmind'),
	/** How long clicks are kept. Null means until their link is deleted. */
	clickRetentionDays: integer('click_retention_days'),
	/** The active email settings, encrypted because they hold credentials. Null means email is off. */
	email: text('email'),
	/** Email settings waiting for an administrator to confirm that a message arrived. */
	emailPending: text('email_pending')
});

/**
 * An organization's claim to a hostname. Several may claim the same one, but only a single
 * claim can be verified, and nothing is served for the others.
 */
export const domain = sqliteTable(
	'domain',
	{
		id: id(),
		organizationId: text('organization_id')
			.notNull()
			.references(() => organization.id, { onDelete: 'cascade' }),
		hostname: text('hostname').notNull(),
		/** When the organization proved that it owns the domain. Null until then. */
		verifiedAt: integer('verified_at', { mode: 'timestamp_ms' }),
		/**
		 * The domain whose links and settings this one takes over. It then has no links of its own.
		 * Never leads to a domain that is a mirror itself.
		 */
		mirrorOf: text('mirror_of').references((): AnySQLiteColumn => domain.id, {
			onDelete: 'set null'
		}),
		notFoundMode: text('not_found_mode', { enum: ['default', 'html', 'cloak'] })
			.notNull()
			.default('default'),
		notFoundHtml: text('not_found_html').notNull().default(''),
		notFoundUrl: text('not_found_url').notNull().default(''),
		createdAt: createdAt()
	},
	(table) => [
		uniqueIndex('domain_organization_hostname_idx').on(table.organizationId, table.hostname),
		uniqueIndex('domain_verified_hostname_idx')
			.on(table.hostname)
			.where(sql`${table.verifiedAt} is not null`)
	]
);

/** Where links are sorted into. A link without one shows up as uncategorized. */
export const folder = sqliteTable(
	'folder',
	{
		id: id(),
		organizationId: text('organization_id')
			.notNull()
			.references(() => organization.id, { onDelete: 'cascade' }),
		name: text('name').notNull(),
		/** The name as `nameKey` makes it, to compare and sort by. */
		nameKey: text('name_key').notNull(),
		createdAt: createdAt()
	},
	(table) => [uniqueIndex('folder_organization_name_idx').on(table.organizationId, table.nameKey)]
);

/** A coloured label. Unlike folders, a link can have several. */
export const tag = sqliteTable(
	'tag',
	{
		id: id(),
		organizationId: text('organization_id')
			.notNull()
			.references(() => organization.id, { onDelete: 'cascade' }),
		name: text('name').notNull(),
		/** The name as `nameKey` makes it, to compare and sort by. */
		nameKey: text('name_key').notNull(),
		color: text('color', { enum: tagColors }).notNull(),
		createdAt: createdAt()
	},
	(table) => [uniqueIndex('tag_organization_name_idx').on(table.organizationId, table.nameKey)]
);

export const link = sqliteTable(
	'link',
	{
		id: id(),
		domainId: text('domain_id')
			.notNull()
			.references(() => domain.id, { onDelete: 'cascade' }),
		destination: text('destination').notNull(),
		indexable: integer('indexable', { mode: 'boolean' }).notNull().default(false),
		/** Hashed. Null means everyone can open the link. */
		password: text('password'),
		/** After how many uses the link stops working. Null means never. */
		maxUses: integer('max_uses'),
		/** Uses since the limit was turned on. Clicks can't tell, because old ones may be deleted. */
		uses: integer('uses').notNull().default(0),
		startsAt: integer('starts_at', { mode: 'timestamp_ms' }),
		expiresAt: integer('expires_at', { mode: 'timestamp_ms' }),
		/** Where visitors go once the link expired or is used up. Null means to the domain's page. */
		expiredUrl: text('expired_url'),
		/** Since when the link is turned off by hand. Its paths stay taken. Null while it isn't. */
		archivedAt: integer('archived_at', { mode: 'timestamp_ms' }),
		/** Null means uncategorized. */
		folderId: text('folder_id').references(() => folder.id, { onDelete: 'set null' }),
		/** Null for links from before this was recorded, and once the account is deleted. */
		createdBy: text('created_by').references(() => user.id, { onDelete: 'set null' }),
		createdAt: createdAt()
	},
	(table) => [
		index('link_domain_idx').on(table.domainId),
		index('link_folder_idx').on(table.folderId)
	]
);

export const linkTag = sqliteTable(
	'link_tag',
	{
		linkId: text('link_id')
			.notNull()
			.references(() => link.id, { onDelete: 'cascade' }),
		tagId: text('tag_id')
			.notNull()
			.references(() => tag.id, { onDelete: 'cascade' })
	},
	(table) => [
		primaryKey({ columns: [table.linkId, table.tagId] }),
		index('link_tag_tag_idx').on(table.tagId)
	]
);

/**
 * A key that programs use the API with, in the name of the organization and not of a person, so
 * it goes on working when whoever created it leaves.
 */
export const apiKey = sqliteTable(
	'api_key',
	{
		id: id(),
		organizationId: text('organization_id')
			.notNull()
			.references(() => organization.id, { onDelete: 'cascade' }),
		name: text('name').notNull(),
		/** How the key starts, to tell keys apart. The rest is only known to whoever has it. */
		prefix: text('prefix').notNull(),
		/** SHA-256 of the key. Keys are long and random, so they don't need a slow hash. */
		hash: text('hash').notNull().unique(),
		/** What the key is limited to. Null means everything, also what the API learns later. */
		scopes: text('scopes', { mode: 'json' }).$type<Scope[]>(),
		createdBy: text('created_by').references(() => user.id, { onDelete: 'set null' }),
		/** Only roughly, because it isn't written on every request. */
		lastUsedAt: integer('last_used_at', { mode: 'timestamp_ms' }),
		createdAt: createdAt()
	},
	(table) => [index('api_key_organization_idx').on(table.organizationId)]
);

/**
 * Every path a link answers to. Position 0 is the main path, on the link's own domain. The rest
 * are aliases, which can be on any domain of the organization.
 * Paths have no leading slash, so the domain's index link has the path ''.
 */
export const linkPath = sqliteTable(
	'link_path',
	{
		domainId: text('domain_id')
			.notNull()
			.references(() => domain.id, { onDelete: 'cascade' }),
		path: text('path').notNull(),
		linkId: text('link_id')
			.notNull()
			.references(() => link.id, { onDelete: 'cascade' }),
		position: integer('position').notNull()
	},
	(table) => [
		primaryKey({ columns: [table.domainId, table.path] }),
		index('link_path_link_idx').on(table.linkId, table.position)
	]
);

/**
 * The picture a person or an organization chose. It is in the database so that backups have it
 * too. Better Auth has columns for addresses of pictures, but lets people put anything in there.
 */
export const picture = sqliteTable('picture', {
	id: id(),
	/** Either this or the organization is set. */
	userId: text('user_id')
		.unique()
		.references(() => user.id, { onDelete: 'cascade' }),
	organizationId: text('organization_id')
		.unique()
		.references(() => organization.id, { onDelete: 'cascade' }),
	/** Where bub downloaded it from. Null for an uploaded file. */
	url: text('url'),
	type: text('type').notNull(),
	data: blob('data', { mode: 'buffer' }).notNull()
});

/**
 * Clicks that still have to be counted, and what else the counts have to be told, in this order.
 * The counts are in a DuckDB file, which takes everything from here within seconds.
 */
export const clickPending = sqliteTable('click_pending', {
	// Never used twice, because the counts remember the last one they took.
	id: integer('id').primaryKey({ autoIncrement: true }),
	/** `click`, `forget-links` or `forget-organization`. */
	kind: text('kind').notNull(),
	body: text('body').notNull()
});

/**
 * A single row with a random name for this database, which the file with the counts carries too.
 * That is how bub notices a file that belongs to another database. It is added when the file is
 * first set up, which is how bub notices that the file got lost later.
 */
export const clickStore = sqliteTable('click_store', {
	id: text('id').primaryKey()
});

/**
 * The file with the counts, in parts. Only a backup has any, so that it is a single file. bub puts
 * the file back in its place when it starts with them.
 */
export const clickSnapshot = sqliteTable('click_snapshot', {
	part: integer('part').primaryKey(),
	data: blob('data', { mode: 'buffer' }).notNull()
});
