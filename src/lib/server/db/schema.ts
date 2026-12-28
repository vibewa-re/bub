import { sql } from 'drizzle-orm';
import {
	index,
	integer,
	primaryKey,
	sqliteTable,
	text,
	uniqueIndex,
	type AnySQLiteColumn
} from 'drizzle-orm/sqlite-core';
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
		/** Null for links from before this was recorded, and once the account is deleted. */
		createdBy: text('created_by').references(() => user.id, { onDelete: 'set null' }),
		createdAt: createdAt()
	},
	(table) => [index('link_domain_idx').on(table.domainId)]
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

export const click = sqliteTable(
	'click',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		linkId: text('link_id')
			.notNull()
			.references(() => link.id, { onDelete: 'cascade' }),
		/** Null for clicks from before aliases could be on other domains than their link. */
		hostname: text('hostname'),
		path: text('path').notNull(),
		referrer: text('referrer'),
		userAgent: text('user_agent'),
		/** Kept, but left out of all numbers. */
		bot: integer('bot', { mode: 'boolean' }).notNull().default(false),
		createdAt: createdAt()
	},
	(table) => [index('click_link_idx').on(table.linkId, table.createdAt)]
);

/** How often people clicked, without bots. Kept up with every click, so that statistics are quick. */
export const clickCount = sqliteTable(
	'click_count',
	{
		linkId: text('link_id')
			.notNull()
			.references(() => link.id, { onDelete: 'cascade' }),
		/** In UTC, counted from 1970. */
		day: integer('day').notNull(),
		hostname: text('hostname').notNull(),
		path: text('path').notNull(),
		/** The site people came from, or '' if unknown. */
		site: text('site').notNull(),
		clicks: integer('clicks').notNull()
	},
	(table) => [
		primaryKey({ columns: [table.linkId, table.day, table.hostname, table.path, table.site] })
	]
);
