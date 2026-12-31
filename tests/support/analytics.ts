const text = (html: string) =>
	html
		.replace(/<!--.*?-->|<[^>]*>/gs, '')
		.replace(/\s+/g, ' ')
		.trim();

/** One of the large numbers above the chart, or undefined if it isn't there. */
export function statOf(body: string, label: string): string | undefined {
	const [, value] =
		new RegExp(`<dt[^>]*>${label}</dt>\\s*<dd[^>]*>\\s*<span[^>]*>(.*?)</span>`, 's').exec(body) ??
		[];
	return value === undefined ? undefined : text(value);
}

/** The rows of a table, by the heading of its first column, as "name: clicks". */
export function tableOf(body: string, noun: string): string[] {
	const start = body.indexOf(`<span>${noun}</span>`);
	if (start < 0) return [];
	const list = body.slice(start, body.indexOf('</ul>', start));
	return list
		.split(/<li[ >]/)
		.slice(1)
		.map((row) => {
			// A place is on two lines, the second one with what it is in.
			const names = [...row.matchAll(/<span class="truncate[^>]*>(.*?)<\/span>/gs)];
			const clicks = /<span class="relative font-semibold[^>]*>(.*?)<\/span>/s.exec(row)?.[1] ?? '';
			return `${names.map(([, name]) => text(name)).join(' / ')}: ${text(clicks)}`;
		});
}

/** The points of the chart, from the table for those who can't see it. */
export function chartOf(body: string) {
	const [, unit, first, last, highest] =
		/Clicks per (hour|day|week|month) from (.*?) to (.*?), up to (\d+)/.exec(body) ?? [];
	const table = /<table class="sr-only[^>]*>(.*?)<\/table>/s.exec(body)?.[1] ?? '';
	const clicks = [...table.matchAll(/<td[^>]*>(.*?)<\/td>/gs)].map(([, cell]) =>
		Number(text(cell))
	);
	return { unit, first, last, highest: Number(highest), clicks };
}

/** The names of the filters that are on. */
export function filtersOf(body: string): string[] {
	return [...body.matchAll(/aria-label="Stop filtering by ([^"]*)"/g)].map(([, name]) => name);
}
