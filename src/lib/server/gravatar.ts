import { createHash } from 'node:crypto';

/** The address of someone's Gravatar, which answers 404 if they have none. */
export function gravatarUrl(email: string): string {
	const hash = createHash('sha256').update(email.trim().toLowerCase()).digest('hex');
	return `https://gravatar.com/avatar/${hash}?s=128&d=404`;
}
