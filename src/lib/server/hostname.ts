/** Accepts a bare hostname such as `go.example.com`, and nothing more. */
export function parseHostname(input: string): string | null {
	const value = input.trim().toLowerCase();
	if (!value || /[\s/:?#@\\]/.test(value)) return null;
	return URL.parse(`http://${value}`)?.hostname ?? null;
}
