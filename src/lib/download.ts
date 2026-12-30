/** Saves something the page made as a file. */
export function download(content: Blob, name: string) {
	const url = URL.createObjectURL(content);
	const link = document.createElement('a');
	link.href = url;
	link.download = name;
	link.click();
	// Some browsers only start reading it after the click.
	setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
