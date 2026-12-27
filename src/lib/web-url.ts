/** Adds the scheme to an address typed without one, because it nearly always is this one. */
export function completeUrl(input: string): string {
	const typed = input.trim();
	return typed && !/^[a-z][a-z\d+.-]*:(?!\d)/i.test(typed) ? `https://${typed}` : input;
}

/** An address without the parts that hardly tell it apart from others. */
export const shortenUrl = (url: string) =>
	url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '');
