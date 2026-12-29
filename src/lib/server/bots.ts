import { isbot } from 'isbot';

/**
 * Whether a click came from a crawler, a link preview or a script. Browsers always say who they
 * are. `brands` is the `Sec-CH-UA` header, where automated ones may do so too.
 */
export function isBot(userAgent: string | null, brands: string | null = null): boolean {
	return (
		!userAgent ||
		isbot(userAgent) ||
		// What Android apps send when they load something without showing it, such as for a preview.
		userAgent.startsWith('Dalvik/') ||
		(brands?.includes('HeadlessChrome') ?? false)
	);
}
