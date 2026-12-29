import { and, asc, eq, inArray, ne, sql } from 'drizzle-orm';
import { MAX_LABEL_LENGTH, NO_FOLDER_NAME, type Tag } from '#lib/labels.ts';
import { db } from '#lib/server/db/index.ts';
import { folder, linkTag, tag } from '#lib/server/db/schema.ts';

export const listFolders = (organizationId: string) =>
	db
		.select({ id: folder.id, name: folder.name })
		.from(folder)
		.where(eq(folder.organizationId, organizationId))
		.orderBy(asc(sql`lower(${folder.name})`))
		.all();

export const listTags = (organizationId: string): Tag[] =>
	db
		.select({ id: tag.id, name: tag.name, color: tag.color })
		.from(tag)
		.where(eq(tag.organizationId, organizationId))
		.orderBy(asc(sql`lower(${tag.name})`))
		.all();

/** The tags of each of the links, for those that have any. */
export function tagsOf(linkIds: string[]): Map<string, Tag[]> {
	const rows = db
		.select({ linkId: linkTag.linkId, id: tag.id, name: tag.name, color: tag.color })
		.from(linkTag)
		.innerJoin(tag, eq(tag.id, linkTag.tagId))
		.where(inArray(linkTag.linkId, linkIds))
		.orderBy(asc(sql`lower(${tag.name})`))
		.all();
	const tags = new Map<string, Tag[]>();
	for (const { linkId, ...found } of rows) {
		const known = tags.get(linkId);
		if (known) known.push(found);
		else tags.set(linkId, [found]);
	}
	return tags;
}

/**
 * Returns why a folder or tag can't have a name, or null when it can. `id` is the one to rename.
 * Names that only differ in case count as the same.
 */
export function checkName(
	table: typeof folder | typeof tag,
	organizationId: string,
	name: string,
	id?: string
): string | null {
	if (!name) return 'Enter a name.';
	if (name.length > MAX_LABEL_LENGTH) return `Use at most ${MAX_LABEL_LENGTH} characters.`;
	const reserved = table === folder && name.toLowerCase() === NO_FOLDER_NAME.toLowerCase();
	const taken =
		reserved ||
		db
			.select({ id: table.id })
			.from(table)
			.where(
				and(
					eq(table.organizationId, organizationId),
					sql`lower(${table.name}) = lower(${name})`,
					id ? ne(table.id, id) : undefined
				)
			)
			.get() !== undefined;
	return taken ? `There already is a ${table === folder ? 'folder' : 'tag'} with that name.` : null;
}
