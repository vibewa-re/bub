import { ORIGIN } from '$app/env/private';
import { error, fail, redirect } from '@sveltejs/kit';
import { and, eq } from 'drizzle-orm';
import { requireMember } from '#lib/server/access.ts';
import { cloudflareZone } from '#lib/server/cloudflare.ts';
import { getCloudflareSaasConfig } from '#lib/server/cloudflare-saas.ts';
import { db } from '#lib/server/db/index.ts';
import { domain } from '#lib/server/db/schema.ts';
import {
	checkMirror,
	deleteDomain,
	hasLinks,
	listDomains,
	mirrorsOf,
	readMirror,
	verifyDomain
} from '#lib/server/domains.ts';
import { text } from '#lib/server/form.ts';
import { parseWebUrl } from '#lib/server/links.ts';
import { isLocal, ownershipRecord } from '#lib/server/ownership.ts';
import { addressRecord, leadsHere } from '#lib/server/reach.ts';
import { shortUrl } from '#lib/short-url.ts';
import type { Actions, PageServerLoad, RequestEvent } from './$types';

function requireDomain(event: Pick<RequestEvent, 'locals' | 'params'>) {
	const org = requireMember(event, 'admin');
	const found = db
		.select()
		.from(domain)
		.where(and(eq(domain.id, event.params.domain), eq(domain.organizationId, org.id)))
		.get();
	if (!found) error(404, 'Not found');
	return { org, domain: found };
}

export const load: PageServerLoad = async (event) => {
	const { org, domain: found } = requireDomain(event);
	const cfSaas = await getCloudflareSaasConfig();
	return {
		hostname: found.hostname,
		verified: found.verifiedAt !== null,
		mirrorOf: found.mirrorOf,
		mirrors: mirrorsOf(found.id),
		hasLinks: hasLinks(found.id),
		/** What the domain can mirror. */
		mirrorable: listDomains(org.id).filter(({ id }) => id !== found.id),
		setup: isLocal(found.hostname)
			? null
			: {
					ownership: ownershipRecord(found),
					address: addressRecord(found.hostname, cfSaas?.cnameTarget),
					cloudflareSaas: cfSaas !== null,
					cloudflareRegistered: found.cloudflareHostnameId !== null,
					link: shortUrl(ORIGIN, found.hostname, ''),
					// Not awaited, so a domain that doesn't answer can't hold up the page.
					leadsHere: leadsHere(found.hostname),
					cloudflareZone: cloudflareZone(found.hostname)
				},
		notFound: { mode: found.notFoundMode, html: found.notFoundHtml, url: found.notFoundUrl }
	};
};

export const actions: Actions = {
	verify: async (event) => {
		const { domain: found } = requireDomain(event);
		const problem = await verifyDomain(found);
		if (problem) return fail(400, { message: problem.message });
	},
	save: async (event) => {
		const { org, domain: found } = requireDomain(event);
		const data = await event.request.formData();

		const mirrorOf = readMirror(data);
		if (mirrorOf) {
			const problem = checkMirror(org.id, mirrorOf, found.id);
			if (problem) return fail(400, { message: problem });
			// The page for missing links comes from the other domain too. Its own stays for later.
			update({ mirrorOf });
			return;
		}

		const mode = text(data, 'mode');

		if (mode === 'html') {
			const html = text(data, 'html');
			if (!html.trim()) return fail(400, { message: 'Enter the HTML to show.' });
			update({ notFoundMode: mode, notFoundHtml: html });
		} else if (mode === 'cloak') {
			const url = parseWebUrl(text(data, 'url'));
			if (!url) return fail(400, { message: 'Enter a URL that starts with http:// or https://.' });
			update({ notFoundMode: mode, notFoundUrl: url });
		} else {
			update({ notFoundMode: 'default' });
		}

		function update(values: Partial<typeof domain.$inferInsert>) {
			db.update(domain)
				.set({ ...(mirrorOf === null && { mirrorOf }), ...values })
				.where(eq(domain.id, found.id))
				.run();
		}
	},
	delete: async (event) => {
		const { org, domain: found } = requireDomain(event);
		await deleteDomain(found.id);
		redirect(303, `/o/${org.slug}/domains`);
	}
};
