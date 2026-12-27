export type Toast = {
	id: number;
	message: string;
	tone: 'success' | 'error';
	/** An address to offer for copying, next to the message. */
	copy?: string;
};

let next = 0;

/** What is on screen now, oldest first. Only the browser adds to it, so visitors never share it. */
export const toasts = $state<Toast[]>([]);

/** Shows a short message in the corner, which also survives going to another page. */
export function toast(message: string, options: Partial<Pick<Toast, 'tone' | 'copy'>> = {}) {
	toasts.push({ id: next++, message, tone: 'success', ...options });
	if (toasts.length > 3) toasts.shift();
}

export function dismiss(id: number) {
	const index = toasts.findIndex((shown) => shown.id === id);
	if (index >= 0) toasts.splice(index, 1);
}
