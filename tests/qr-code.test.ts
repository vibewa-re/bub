import { encode } from 'uqr';
import { expect, test } from 'vitest';
import {
	defaultStyle,
	dotsPath,
	isScannable,
	parseColor,
	qrCodeSvg,
	readStyle
} from '../src/lib/qr-code.ts';

const url = 'https://go.example.com/menu';

test('the code is drawn in the chosen colors with an empty edge', () => {
	const { svg, pixels } = qrCodeSvg(url, {
		...defaultStyle,
		color: '#1010e8',
		background: '#ffe14d'
	});
	const full = encode(url, { ecc: 'M', border: 0 }).size + 8;
	expect(svg).toContain(`viewBox="-4 -4 ${full} ${full}"`);
	expect(svg).toContain(`width="${full}" height="${full}" fill="#ffe14d"`);
	expect(svg).toContain('<path fill="#1010e8"');
	expect(svg).not.toContain('<image');
	expect(pixels).toBeGreaterThanOrEqual(1024);
	expect(pixels % full).toBe(0);
});

test('modules only stay empty behind the icon', () => {
	const style = { ...defaultStyle, dots: 'round' as const, logo: true };
	const { data, size } = encode(url, { ecc: 'H', border: 0 });
	const { svg } = qrCodeSvg(url, style, 'data:image/png;base64,AAAA');
	const hole = Number(/<image [^>]*width="(\d+)"/.exec(svg)![1]) + 1;
	expect(hole % 2).toBe(1);
	expect(hole / size).toBeLessThanOrEqual(0.25);

	const inHole = (at: number) => Math.abs(at - (size - 1) / 2) < hole / 2;
	const inCorner = (x: number, y: number) =>
		(x < 7 && (y < 7 || y >= size - 7)) || (x >= size - 7 && y < 7);
	const kept = data
		.flatMap((row, y) => row.map((on, x) => on && !inCorner(x, y) && !(inHole(x) && inHole(y))))
		.filter(Boolean);
	// Each round dot starts at the middle of its top, and each corner has three outlines.
	expect(svg.match(/M\d/g)).toHaveLength(kept.length + 9);
});

test('the longest links still get a code, without the icon if there is no room', () => {
	const style = { ...defaultStyle, logo: true };
	const long = new URL(`https://${'a'.repeat(60)}.example.com/`);
	long.pathname = '\u83dc'.repeat(255);
	const { svg, hasLogo } = qrCodeSvg(long.href, style, 'data:image/png;base64,AAAA');
	expect(hasLogo).toBe(false);
	expect(svg).toContain('<path');
	expect(svg).not.toContain('<image');
	expect(qrCodeSvg(url, style).hasLogo).toBe(true);
});

test('rounded dots only curve where they have no neighbours', () => {
	const pair = (x: number, y: number) => y === 0 && (x === 0 || x === 1);
	const arcs = (shape: 'square' | 'rounded' | 'round') =>
		dotsPath(2, pair, shape).match(/a/g)?.length ?? 0;
	expect([arcs('square'), arcs('rounded'), arcs('round')]).toEqual([0, 4, 8]);
});

test('colors can be pasted, and hard to scan ones are noticed', () => {
	expect(['#1010E8', ' 1010e8 ', '#fa0', 'red', '#12345', ''].map(parseColor)).toEqual([
		'#1010e8',
		'#1010e8',
		'#ffaa00',
		null,
		null,
		null
	]);
	expect(isScannable(defaultStyle)).toBe(true);
	expect(isScannable({ color: '#1010e8', background: '#ffe14d' })).toBe(true);
	expect(isScannable({ color: '#ffffff', background: '#08080a' })).toBe(false);
	expect(isScannable({ color: '#ffe14d', background: '#ffffff' })).toBe(false);
});

test('a saved style is only used as far as it makes sense', () => {
	const style = { ...defaultStyle, color: '#1010e8', dots: 'round' as const, logo: true };
	expect(readStyle(JSON.stringify(style))).toEqual(style);
	for (const saved of [null, '', '{', 'null', '7', '[]']) {
		expect(readStyle(saved)).toEqual(defaultStyle);
	}
	expect(
		readStyle('{"color":"\\"/><script>","dots":"star","corners":"round","logo":"yes"}')
	).toEqual({ ...defaultStyle, corners: 'round' });
});
