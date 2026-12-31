import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

/**
 * How each kind of secret starts, so that people and secret scanners can tell them apart. All of
 * them are long and random, which is why a fast hash is enough to store them by.
 */
export const STARTS = {
	secret: 'bubcs_',
	code: 'bubac_',
	access: 'bubat_',
	refresh: 'bubrt_'
} as const;

export const newSecret = (kind: keyof typeof STARTS) =>
	STARTS[kind] + randomBytes(32).toString('base64url');

export const hashOf = (value: string) => createHash('sha256').update(value).digest('hex');

/** Compares what was hashed, without telling how much of it was right. */
export const sameHash = (a: string, b: string) =>
	a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
