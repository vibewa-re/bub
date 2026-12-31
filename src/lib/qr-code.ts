import { encode } from 'uqr';

export const shapes = ['square', 'rounded', 'round'] as const;
export type Shape = (typeof shapes)[number];

export type QrStyle = {
	/** Both colors are written like #08080a. */
	color: string;
	background: string;
	/** The many small modules. */
	dots: Shape;
	/** The three large squares that scanners look for. */
	corners: Shape;
	/** Whether the organization's icon is in the middle. */
	logo: boolean;
};

export const defaultStyle: QrStyle = {
	color: '#08080a',
	background: '#ffffff',
	dots: 'square',
	corners: 'square',
	logo: false
};

/** The empty edge that scanners need, in modules. */
const MARGIN = 4;
/** How wide the large squares in the corners are. */
const CORNER = 7;
/** How much of the width the icon may take, so that error correction makes up for it. */
const LOGO_SHARE = 0.25;

const isShape = (value: unknown): value is Shape => shapes.includes(value as Shape);

/** Reads a color with or without the #, or in the short form. Null when it isn't one. */
export function parseColor(input: unknown): string | null {
	const digits = /^\s*#?([\da-f]{6}|[\da-f]{3})\s*$/i.exec(String(input))?.[1].toLowerCase();
	if (!digits) return null;
	return `#${digits.length === 3 ? [...digits].map((digit) => digit + digit).join('') : digits}`;
}

/** Makes a style of what was saved, which can be anything. */
export function readStyle(saved: string | null): QrStyle {
	let given: Partial<Record<keyof QrStyle, unknown>> = {};
	try {
		given = Object(JSON.parse(saved ?? '')) as typeof given;
	} catch {
		// Nothing was saved.
	}
	return {
		color: parseColor(given.color) ?? defaultStyle.color,
		background: parseColor(given.background) ?? defaultStyle.background,
		dots: isShape(given.dots) ? given.dots : defaultStyle.dots,
		corners: isShape(given.corners) ? given.corners : defaultStyle.corners,
		logo: given.logo === true
	};
}

/** How bright a color looks, from 0 to 1, as WCAG defines it. */
function luminance(color: string): number {
	const [red, green, blue] = [1, 3, 5].map((at) => {
		const value = parseInt(color.slice(at, at + 2), 16) / 255;
		return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
	});
	return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

/** Whether scanners can be expected to read the colors: many need a dark code on a light ground. */
export const isScannable = ({ color, background }: Pick<QrStyle, 'color' | 'background'>) =>
	(luminance(background) + 0.05) / (luminance(color) + 0.05) >= 3;

/** A square with its corners rounded by these radii, clockwise from the top left. */
function square(x: number, y: number, size: number, radii: number[]): string {
	const [a, b, c, d] = radii;
	const arc = (radius: number, dx: number, dy: number) =>
		radius ? `a${radius} ${radius} 0 0 1 ${dx * radius} ${dy * radius}` : '';
	return (
		`M${x + a} ${y}H${x + size - b}${arc(b, 1, 1)}V${y + size - c}${arc(c, -1, 1)}` +
		`H${x + d}${arc(d, -1, -1)}V${y + a}${arc(a, 1, -1)}Z`
	);
}

const evenly = (radius: number) => [radius, radius, radius, radius];

/**
 * Draws every module that is on. Rounded ones flow into their neighbours, round ones are dots.
 * Those still touch, because some scanners fail at gaps.
 */
export function dotsPath(size: number, isOn: (x: number, y: number) => boolean, shape: Shape) {
	let path = '';
	for (let y = 0; y < size; y++) {
		for (let x = 0; x < size; x++) {
			if (!isOn(x, y)) continue;
			const [up, right, down, left] = [
				isOn(x, y - 1),
				isOn(x + 1, y),
				isOn(x, y + 1),
				isOn(x - 1, y)
			];
			const joined = [up || left, up || right, down || right, down || left];
			const isCurved = (joins: boolean) => shape === 'round' || (shape === 'rounded' && !joins);
			path += square(
				x,
				y,
				1,
				joined.map((joins) => (isCurved(joins) ? 0.5 : 0))
			);
		}
	}
	return path;
}

const cornerRadii = { square: [0, 0, 0], rounded: [2, 1.25, 0.9], round: [3.5, 2.5, 1.5] };

/** Draws one of the large squares: a ring with a block inside. Needs the even-odd fill rule. */
export function cornerPath(x: number, y: number, shape: Shape): string {
	const [outer, inner, block] = cornerRadii[shape];
	return (
		square(x, y, CORNER, evenly(outer)) +
		square(x + 1, y + 1, CORNER - 2, evenly(inner)) +
		square(x + 2, y + 2, CORNER - 4, evenly(block))
	);
}

/**
 * Encodes an address with as much error correction as fits. Only the highest makes up for the
 * modules under an icon, so a very long address can't have one.
 */
function encodeFor(text: string, logo: boolean) {
	for (const ecc of logo ? (['H', 'M'] as const) : (['M'] as const)) {
		try {
			return { ...encode(text, { ecc, border: 0 }), hasLogo: ecc === 'H' };
		} catch {
			// Too long for this much.
		}
	}
	return { ...encode(text, { ecc: 'L', border: 0 }), hasLogo: false };
}

/**
 * Makes an SVG with the QR code of an address. `logo` is the address of the picture for the
 * middle, which stays empty while that is ''. `width` is in pixels, and rounded up so that
 * every module covers whole ones.
 */
export function qrCodeSvg(text: string, style: QrStyle, logo = '', width = 1024) {
	const { data, size, hasLogo } = encodeFor(text, style.logo);

	// The width of a code is odd, so what is in its middle has to be too.
	const most = Math.floor(size * LOGO_SHARE);
	const hole = hasLogo ? most - (1 - (most % 2)) : 0;
	const start = (size - hole) / 2;
	const inHole = (at: number) => at >= start && at < start + hole;
	const inCorner = (x: number, y: number) =>
		(x < CORNER && (y < CORNER || y >= size - CORNER)) || (x >= size - CORNER && y < CORNER);
	const isOn = (x: number, y: number) =>
		(data[y]?.[x] ?? false) && !inCorner(x, y) && !(inHole(x) && inHole(y));

	const far = size - CORNER;
	const path =
		dotsPath(size, isOn, style.dots) +
		[[0, 0] as const, [far, 0] as const, [0, far] as const]
			.map(([x, y]) => cornerPath(x, y, style.corners))
			.join('');

	const full = size + 2 * MARGIN;
	const pixels = Math.ceil(width / full) * full;
	const at = start + 0.5;
	const side = hole - 1;
	const picture =
		hole && logo
			? `<clipPath id="logo"><rect x="${at}" y="${at}" width="${side}" height="${side}" rx="${side * 0.2}"/></clipPath>` +
				`<image href="${logo}" x="${at}" y="${at}" width="${side}" height="${side}" preserveAspectRatio="xMidYMid slice" clip-path="url(#logo)"/>`
			: '';
	return {
		pixels,
		/** Whether there is room for the icon, if the style has one. */
		hasLogo,
		svg:
			`<svg xmlns="http://www.w3.org/2000/svg" width="${pixels}" height="${pixels}" viewBox="${-MARGIN} ${-MARGIN} ${full} ${full}">` +
			`<rect x="${-MARGIN}" y="${-MARGIN}" width="${full}" height="${full}" fill="${style.background}"/>` +
			`<path fill="${style.color}" fill-rule="evenodd" d="${path}"/>${picture}</svg>`
	};
}
