import { isbot } from 'isbot';

/** Whether a click came from a crawler, a link preview or a script. Browsers always say who they are. */
export function isBot(userAgent: string | null): boolean {
	return !userAgent || isbot(userAgent);
}
