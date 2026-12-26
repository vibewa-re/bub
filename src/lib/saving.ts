import { enhance } from '$app/forms';
import { toast } from '#lib/toasts.svelte.ts';

/** Submits a form in place, keeps what was typed, and confirms it with a toast. */
export const saving = (message: string) =>
	enhance(() => async ({ result, update }) => {
		await update({ reset: false });
		if (result.type === 'success') toast(message);
	});
