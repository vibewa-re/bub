import { enhance, type ActionResult } from '$app/forms';
import { toast } from '#lib/toasts.svelte.ts';

/** Whether an action did nothing because the session is over, which looks like any redirect. */
export const needsLogin = (result: ActionResult) =>
	result.type === 'redirect' && result.location === '/login';

/** Submits a form in place, keeps what was typed, and confirms it with a toast. */
export const saving = (message: string) =>
	enhance(() => async ({ result, update }) => {
		// Navigating to the action's address would leave the page of a list.
		await update({ reset: false, navigate: false });
		if (result.type === 'success') toast(message);
	});
