import { isIP } from 'node:net';
import { defineEnvVars } from '@sveltejs/kit/env';

/** A whole number from an optional variable. Compose passes on those that aren't set as ''. */
const wholeNumber =
	(fallback: number, least: number) =>
	(value: string | undefined): number => {
		if (!value) return fallback;
		const number = Number(value);
		if (!Number.isSafeInteger(number) || number < least) {
			throw new Error(`Set a whole number of at least ${least}, or leave it out.`);
		}
		return number;
	};

/** A bare hostname or IP address from an optional variable. */
const domainTarget = (value: string | undefined): string | undefined => {
	if (!value) return undefined;
	const trimmed = value.trim().replace(/^\[|\]$/g, '');
	if (isIP(trimmed)) return trimmed;
	const lower = trimmed.toLowerCase();
	if (/[\s/:?#@\\]/.test(lower)) {
		throw new Error('Set a hostname or an IP address, or leave it out.');
	}
	const host = URL.parse(`http://${lower}`)?.hostname;
	if (!host) throw new Error('Set a hostname or an IP address, or leave it out.');
	return host;
};

export const variables = defineEnvVars({
	DATABASE_URL: {
		description: 'Path to the SQLite database file.',
		schema: (value) => {
			// SQLite treats an empty path as a temporary database that is lost on exit.
			if (!value) throw new Error('Set a path to the SQLite database file.');
			return value;
		}
	},
	ORIGIN: {
		description: 'The public URL of this instance, e.g. `http://localhost:5173`.',
		schema: (value) => {
			const url = URL.parse(value ?? '');
			if (!url) throw new Error('Set the public URL of this instance.');
			return url.origin;
		}
	},
	BETTER_AUTH_SECRET: {
		description: 'Secret used to sign sessions, at least 32 random characters.',
		schema: (value) => {
			// Better Auth falls back to a publicly known secret when this is empty.
			if (!value || value.length < 32) throw new Error('Set at least 32 random characters.');
			return value;
		}
	},
	ANALYTICS_MEMORY_MB: {
		description: 'How much memory adding up clicks may use at most. 128 if not set.',
		schema: wholeNumber(128, 64)
	},
	DOMAIN_TARGET: {
		description:
			'Where short domains should point instead of ORIGIN, such as an unproxied hostname or an IP address.',
		schema: domainTarget
	}
});
