export const campaignKeys = ['source', 'medium', 'campaign', 'term', 'content'] as const;

const MAX_LENGTH = 200;

const clean = (value: string | null | undefined) => (value ?? '').replace(/\p{Cc}/gu, '').trim();

/**
 * The UTM parameters of a click, each '' if missing. Those in the short link that was opened come
 * first, so that one link can be shared in several places. Otherwise, the destination's count.
 */
export function campaignOf(query: URLSearchParams, destination: string) {
	const fallback = URL.parse(destination)?.searchParams;
	const read = (key: (typeof campaignKeys)[number]) => {
		const value = clean(query.get(`utm_${key}`)) || clean(fallback?.get(`utm_${key}`));
		return value.slice(0, MAX_LENGTH);
	};
	return {
		utmSource: read('source'),
		utmMedium: read('medium'),
		utmCampaign: read('campaign'),
		utmTerm: read('term'),
		utmContent: read('content')
	};
}
