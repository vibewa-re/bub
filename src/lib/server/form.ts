/** Reads a text field, treating a missing field or an uploaded file as empty. */
export function text(data: FormData, name: string): string {
	const value = data.get(name);
	return typeof value === 'string' ? value : '';
}
