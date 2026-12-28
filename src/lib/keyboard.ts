/** Shorter than any keyboard, but taller than the bars that browsers show and hide. */
const SMALLEST_KEYBOARD = 120;

/**
 * Keeps `--visible-height` and `--visible-bottom` up to date while a keyboard covers a part of the
 * page, so that drawers and dialogs can stay clear of it. Only iPhones need this: elsewhere,
 * `interactive-widget` in app.html already makes the page itself smaller. Either way, what has the
 * focus stays in view.
 */
export function avoidKeyboard(): () => void {
	const viewport = window.visualViewport;
	if (!viewport) return () => {};
	const { style } = document.documentElement;
	let shown = false;
	let height = window.innerHeight;

	function update() {
		const field = document.activeElement;
		// iOS can report a stale size once the keyboard is gone, so a field has to have the focus.
		// Zooming in makes the visible part smaller too.
		const covered =
			!!field?.matches('input, textarea') &&
			Math.abs(viewport!.scale - 1) < 0.01 &&
			window.innerHeight - viewport!.height > SMALLEST_KEYBOARD;
		if (covered) {
			const bottom = window.innerHeight - viewport!.offsetTop - viewport!.height;
			style.setProperty('--visible-height', `${viewport!.height}px`);
			style.setProperty('--visible-bottom', `${Math.max(0, bottom)}px`);
		} else if (shown) {
			clear();
		}
		const shrunk = height - window.innerHeight > SMALLEST_KEYBOARD;
		if (field?.matches('input, textarea') && (shrunk || (covered && !shown))) {
			requestAnimationFrame(() => field.scrollIntoView({ block: 'nearest' }));
		}
		height = window.innerHeight;
		shown = covered;
	}

	function clear() {
		style.removeProperty('--visible-height');
		style.removeProperty('--visible-bottom');
	}

	// The focus moves on after `focusout`, for example to the next field.
	const updateSoon = () => setTimeout(update);

	viewport.addEventListener('resize', update);
	viewport.addEventListener('scroll', update);
	document.addEventListener('focusin', update);
	document.addEventListener('focusout', updateSoon);
	return () => {
		viewport.removeEventListener('resize', update);
		viewport.removeEventListener('scroll', update);
		document.removeEventListener('focusin', update);
		document.removeEventListener('focusout', updateSoon);
		clear();
	};
}
