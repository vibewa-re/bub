/** The site a click came from, or '' when the browser didn't say. */
export function siteOf(referrer: string | null): string {
	return (referrer && URL.parse(referrer)?.hostname.replace(/^www\./, '')) || '';
}
