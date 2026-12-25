import { and, eq, inArray, ne } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { link, linkPath } from '#lib/server/db/schema.ts';
import { text } from '#lib/server/form.ts';

/** Returns the absolute http(s) URL, or null when the input is not one. */
export function parseWebUrl(input: string): string | null {
	const url = URL.parse(input.trim());
	return url && (url.protocol === 'https:' || url.protocol === 'http:') ? url.href : null;
}

export const trimSlashes = (path: string) => path.replace(/^\/+|\/+$/g, '');

function parsePath(input: string): string | null {
	const path = trimSlashes(input);
	const invalid =
		path.length > 255 ||
		/[\s?#%\\]/.test(path) ||
		path.split('/').some((part) => part === '.' || part === '..');
	return invalid ? null : path;
}

export function readLinkForm(data: FormData) {
	return {
		destination: text(data, 'destination').trim(),
		indexable: data.has('indexable'),
		paths: data
			.getAll('path')
			.filter((path) => typeof path === 'string')
			.map((path) => path.trim())
	};
}

/** Creates a link, or replaces the settings and paths of an existing one. */
export function saveLink(
	domainId: string,
	linkId: string | null,
	form: ReturnType<typeof readLinkForm>
): { message: string } | null {
	const destination = parseWebUrl(form.destination);
	if (!destination) return { message: 'Enter a destination that starts with http:// or https://.' };

	if (!form.paths[0]) return { message: 'Enter a path, or / for the domain itself.' };
	const paths = new Set<string>();
	for (const input of form.paths) {
		if (!input) continue;
		const path = parsePath(input);
		if (path === null) return { message: `${input} can't be used as a path.` };
		paths.add(path);
	}

	return db.transaction((tx) => {
		const taken = tx
			.select({ path: linkPath.path })
			.from(linkPath)
			.where(
				and(
					eq(linkPath.domainId, domainId),
					inArray(linkPath.path, [...paths]),
					linkId ? ne(linkPath.linkId, linkId) : undefined
				)
			)
			.get();
		if (taken) return { message: `/${taken.path} already belongs to another link.` };

		const settings = { destination, indexable: form.indexable };
		if (linkId) {
			tx.update(link).set(settings).where(eq(link.id, linkId)).run();
			tx.delete(linkPath).where(eq(linkPath.linkId, linkId)).run();
		} else {
			linkId = tx
				.insert(link)
				.values({ domainId, ...settings })
				.returning({ id: link.id })
				.get().id;
		}

		tx.insert(linkPath)
			.values([...paths].map((path, position) => ({ domainId, linkId: linkId!, path, position })))
			.run();
		return null;
	});
}
