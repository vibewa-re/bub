export const MAX_SLUG_LENGTH = 100;

/**
 * Makes a slug out of a name, which addresses an organization's pages. Empty when the name has no
 * letters or digits for one.
 */
export const slugFrom = (name: string) =>
	name
		.normalize('NFKD')
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-+|-+$/g, '');

/** Whether an organization can have this slug, which is lowercase words with hyphens between. */
export const isSlug = (value: string) =>
	value.length <= MAX_SLUG_LENGTH && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(value);
