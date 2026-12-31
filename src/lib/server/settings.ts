import { db } from '#lib/server/db/index.ts';
import { settings } from '#lib/server/db/schema.ts';

type Settings = Omit<typeof settings.$inferSelect, 'id'>;

const defaults: Settings = {
	allowOrganizationCreation: true,
	signupMode: 'open',
	signupDomains: [],
	showGravatars: false,
	siteIcons: 'duckduckgo',
	locationSource: 'dbip',
	maxmind: null,
	clickRetentionDays: null,
	email: null,
	emailPending: null,
	cloudflareSaas: null
};

export function getSettings(): Settings {
	return db.select().from(settings).get() ?? defaults;
}

export function saveSettings(changes: Partial<Settings>) {
	db.insert(settings)
		.values({ ...defaults, ...changes, id: 1 })
		.onConflictDoUpdate({ target: settings.id, set: changes })
		.run();
}

export function canCreateOrganization(user: { isAdmin?: boolean }): boolean {
	return user.isAdmin === true || getSettings().allowOrganizationCreation;
}
