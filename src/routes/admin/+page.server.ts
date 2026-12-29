import { fail } from '@sveltejs/kit';
import { and, asc, eq, ne } from 'drizzle-orm';
import { retentionPeriods } from '#lib/retention-periods.ts';
import { requireInstanceAdmin } from '#lib/server/access.ts';
import { deleteOldClicks } from '#lib/server/click-retention.ts';
import { db } from '#lib/server/db/index.ts';
import { user } from '#lib/server/db/schema.ts';
import { getEmailConfig, isEmailOn } from '#lib/server/email/config.ts';
import {
	checkMaxmindAccount,
	getMaxmindAccount,
	locationStatus,
	saveLocationSource
} from '#lib/server/locations.ts';
import { text } from '#lib/server/form.ts';
import { parseHostname } from '#lib/server/hostname.ts';
import { getSettings, saveSettings } from '#lib/server/settings.ts';
import { locationSources } from '#lib/location-sources.ts';
import { siteIconSources } from '#lib/site-icons.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	const current = requireInstanceAdmin(locals);
	const {
		allowOrganizationCreation,
		signupMode,
		signupDomains,
		showGravatars,
		siteIcons,
		locationSource,
		clickRetentionDays
	} = getSettings();
	const email = await getEmailConfig();
	return {
		settings: {
			allowOrganizationCreation,
			signupMode,
			signupDomains,
			showGravatars,
			siteIcons,
			locationSource,
			clickRetentionDays
		},
		locations: {
			...locationStatus(),
			maxmindAccountId: (await getMaxmindAccount())?.accountId ?? null
		},
		emailOn: isEmailOn(),
		emailProvider: email?.provider ?? null,
		admins: db
			.select({ id: user.id, name: user.name, email: user.email })
			.from(user)
			.where(eq(user.isAdmin, true))
			.orderBy(asc(user.name))
			.all()
			.map((admin) => ({ ...admin, isSelf: admin.id === current.id }))
	};
};

export const actions: Actions = {
	save: async ({ locals, request }) => {
		requireInstanceAdmin(locals);
		const data = await request.formData();
		const switches = {
			allowOrganizationCreation: data.has('allowOrganizationCreation'),
			showGravatars: data.has('showGravatars')
		};
		const signupMode = text(data, 'signupMode');

		if (signupMode === 'domains') {
			const inputs = text(data, 'signupDomains')
				.split(/[\s,]+/)
				.filter(Boolean);
			if (inputs.length === 0) return fail(400, { settingsMessage: 'Enter at least one domain.' });

			const signupDomains = new Set<string>();
			for (const input of inputs) {
				const domain = parseHostname(input.replace(/^@/, ''));
				if (!domain) return fail(400, { settingsMessage: `${input} isn't an email domain.` });
				signupDomains.add(domain);
			}
			saveSettings({
				...switches,
				signupMode,
				signupDomains: [...signupDomains]
			});
		} else if (signupMode === 'open' || signupMode === 'invite') {
			saveSettings({ ...switches, signupMode });
		} else {
			return fail(400, { settingsMessage: 'Choose who can sign up.' });
		}
	},
	icons: async ({ locals, request }) => {
		requireInstanceAdmin(locals);
		const chosen = text(await request.formData(), 'source');
		const siteIcons = siteIconSources.find((source) => source === chosen);
		if (!siteIcons) return fail(400, { iconsMessage: 'Choose where site icons come from.' });
		saveSettings({ siteIcons });
	},
	locations: async ({ locals, request }) => {
		requireInstanceAdmin(locals);
		const data = await request.formData();
		const chosen = text(data, 'source');
		const source = locationSources.find((source) => source === chosen);
		if (!source) return fail(400, { locationsMessage: 'Choose where locations come from.' });

		// Kept while another source is chosen, to be able to go back.
		let account = await getMaxmindAccount();
		if (source === 'maxmind') {
			const accountId = text(data, 'accountId').trim();
			if (!/^\d+$/.test(accountId)) {
				return fail(400, { locationsMessage: 'Enter the account ID, which is a number.' });
			}
			// The saved key never reaches the browser, so an empty field keeps it.
			const licenseKey =
				text(data, 'licenseKey').trim() ||
				(account?.accountId === accountId ? account.licenseKey : '');
			if (!licenseKey) return fail(400, { locationsMessage: 'Enter the license key.' });
			account = { accountId, licenseKey };
			const locationsMessage = await checkMaxmindAccount(account);
			if (locationsMessage) return fail(400, { locationsMessage });
		}
		await saveLocationSource(source, account);
	},
	clicks: async ({ locals, request }) => {
		requireInstanceAdmin(locals);
		const keep = text(await request.formData(), 'keep');
		const clickRetentionDays = keep === 'forever' ? null : Number(keep);
		if (clickRetentionDays !== null && !retentionPeriods.includes(clickRetentionDays)) {
			return fail(400, { clicksMessage: 'Choose how long to keep clicks.' });
		}
		saveSettings({ clickRetentionDays });
		// Can take a while the first time, so the page doesn't wait for it.
		void deleteOldClicks();
	},
	add: async ({ locals, request }) => {
		requireInstanceAdmin(locals);
		const email = text(await request.formData(), 'email')
			.trim()
			.toLowerCase();
		const { changes } = db.update(user).set({ isAdmin: true }).where(eq(user.email, email)).run();
		if (changes === 0) return fail(400, { message: 'No account uses that email.', email });
	},
	remove: async ({ locals, request }) => {
		const current = requireInstanceAdmin(locals);
		const id = text(await request.formData(), 'user');
		// Nobody can remove themselves, so an instance always keeps an administrator.
		db.update(user)
			.set({ isAdmin: false })
			.where(and(eq(user.id, id), ne(user.id, current.id)))
			.run();
	}
};
