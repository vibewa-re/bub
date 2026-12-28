/** Adds the scheme to an address typed without one, because it nearly always is this one. */
export function completeUrl(input: string): string {
	const typed = input.trim();
	// A number after the colon is a port, except in a phone number or an email address.
	return typed && !/^(tel:|mailto:|[a-z][a-z\d+.-]*:(?!\d))/i.test(typed)
		? `https://${typed}`
		: input;
}

/** Whether an address opens in the browser, unlike an email address or a phone number. */
export const isWebUrl = (url: string) => /^https?:/.test(url);

/** An address without the parts that hardly tell it apart from others. */
export const shortenUrl = (url: string) =>
	url.replace(/^(https?:\/\/(www\.)?|mailto:|tel:)/, '').replace(/\/$/, '');
