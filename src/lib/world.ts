import { geoArea, geoCentroid } from 'd3-geo';
import { feature } from 'topojson-client';
import type { GeometryCollection, Topology } from 'topojson-specification';
import atlas from 'world-atlas/countries-50m.json';

/** On the largest map there is, countries up to this size (in steradians) are hardly visible. */
const SMALL = 4.5e-4;
const ANTARCTICA = 'AQ';

/** Browsers know which letters belong to the number that ISO 3166 gives a country. */
const codeOf = (id: string | number | undefined) =>
	id === undefined ? '' : (new Intl.Locale(`und-${id}`).region ?? '');

const topology = atlas as unknown as Topology<{ countries: GeometryCollection }>;

/** The outlines of all countries, from Natural Earth. The code is '' for areas without one. */
const countries = feature(topology, topology.objects.countries).features.map((shape) => ({
	shape,
	code: codeOf(shape.id)
}));

/** Those that are drawn as shapes. Without Antarctica, there is more room for the others. */
export const shapes = countries.filter(
	({ shape, code }) => code !== ANTARCTICA && geoArea(shape) >= SMALL
);

/** Those too small to see, by where they are. */
export const points = countries
	.filter(({ shape, code }) => code && geoArea(shape) < SMALL)
	// Some islands of Australia are listed on their own, with its number.
	.filter(({ code }) => !shapes.some((other) => other.code === code))
	.map(({ shape, code }) => {
		const [long, lat] = geoCentroid(shape);
		return { code, long, lat };
	});

export const world = {
	type: 'FeatureCollection' as const,
	features: shapes.map(({ shape }) => shape)
};
