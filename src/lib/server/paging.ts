const PAGE_SIZE = 25;

/** Works out which rows the `page` in an address stands for, falling back to a page that exists. */
export function paginate(url: URL, count: number) {
	const pages = Math.max(1, Math.ceil(count / PAGE_SIZE));
	const requested = Math.floor(Number(url.searchParams.get('page'))) || 1;
	const page = Math.min(Math.max(1, requested), pages);
	return { count, page, pages, limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE };
}
