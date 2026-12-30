/**
 * What an API key can be limited to. Each is something to manage and how far: `write` includes
 * `read`. The clicks can only be read.
 */
export const scopes = [
	'links:read',
	'links:write',
	'folders:read',
	'folders:write',
	'tags:read',
	'tags:write',
	'domains:read',
	'domains:write',
	'analytics:read'
] as const;
export type Scope = (typeof scopes)[number];

export const isScope = (value: string): value is Scope => scopes.includes(value as Scope);

/** What the scopes are about, in the order the pages list them, and how far each can go. */
export const scopeAreas = [
	{ area: 'links', label: 'Links', levels: ['read', 'write'] },
	{ area: 'folders', label: 'Folders', levels: ['read', 'write'] },
	{ area: 'tags', label: 'Tags', levels: ['read', 'write'] },
	{ area: 'domains', label: 'Domains', levels: ['read', 'write'] },
	{ area: 'analytics', label: 'Analytics', levels: ['read'] }
] as const;

export const levelLabels = { none: 'No access', read: 'Read', write: 'Read and write' } as const;

/**
 * Whether a key with these scopes may do what needs `needed`. A key without a list of scopes may
 * do everything, and some things need no scope at all.
 */
export function allows(held: readonly Scope[] | null, needed: Scope | null): boolean {
	if (held === null || needed === null) return true;
	const [area, level] = needed.split(':');
	return held.includes(needed) || (level === 'read' && held.includes(`${area}:write` as Scope));
}

/** What a key can do, in a few words. */
export function describeScopes(held: readonly Scope[] | null): string {
	if (held === null) return 'Full access';
	const parts = scopeAreas.flatMap(({ area, label }) => {
		const level = (['write', 'read'] as const).find((level) =>
			held.includes(`${area}:${level}` as Scope)
		);
		return level ? [`${label}: ${levelLabels[level].toLowerCase()}`] : [];
	});
	return parts.length > 0 ? parts.join(' · ') : 'No access';
}

export const MAX_KEY_NAME_LENGTH = 50;

/** Where every address of the API starts. A change that breaks programs gets a new one. */
export const API_BASE = '/api/v1';

/** Whether this is all of a key, and the one that starts with `prefix`. */
export const isWholeKey = (value: string, prefix: string) =>
	/^bub_[\w-]{32}$/.test(value) && value.startsWith(prefix);
