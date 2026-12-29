/** Flags from https://gitlab.com/catamphetamine/country-flag-icons (MIT), by the code of the country. */
const files = import.meta.glob<string>('/node_modules/country-flag-icons/3x2/??.svg', {
	// Each stays a file of its own, so that browsers only load those they show.
	query: '?url&no-inline',
	import: 'default',
	eager: true
});

/** The address of a country's flag. Windows has none among its emojis, so these are pictures. */
export const flagUrl = (country: string): string | undefined =>
	files[`/node_modules/country-flag-icons/3x2/${country}.svg`];
