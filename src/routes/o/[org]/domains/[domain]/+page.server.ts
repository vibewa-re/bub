import { error, fail, redirect } from '@sveltejs/kit';
import { and, eq } from 'drizzle-orm';
import { requireMember } from '#lib/server/access.ts';
import { db } from '#lib/server/db/index.ts';
import { domain } from '#lib/server/db/schema.ts';
import { text } from '#lib/server/form.ts';
import { parseWebUrl } from '#lib/server/links.ts';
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

export const load: PageServerLoad = (event) => {
	const { hostname, notFoundMode, notFoundHtml, notFoundUrl } = requireDomain(event).domain;
	return { hostname, notFound: { mode: notFoundMode, html: notFoundHtml, url: notFoundUrl } };
};

export const actions: Actions = {
	save: async (event) => {
		const { domain: found } = requireDomain(event);
		const data = await event.request.formData();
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
			db.update(domain).set(values).where(eq(domain.id, found.id)).run();
		}
	},
	delete: (event) => {
		const { org, domain: found } = requireDomain(event);
		db.delete(domain).where(eq(domain.id, found.id)).run();
		redirect(303, `/o/${org.slug}/domains`);
	}
};
