/**
 * Finds IP addresses in a MaxMind DB file, the format that both DB-IP and MaxMind offer.
 *
 * The usual libraries load all of it, and with cities that is about 125 MB, almost as much as the
 * rest of bub takes. This reads only the few pieces that an address needs. The system keeps those
 * in its spare memory, so it takes about a tenth of a millisecond.
 *
 * The format: https://maxmind.github.io/MaxMind-DB/
 */
import { closeSync, fstatSync, openSync, readSync } from 'node:fs';
import { isIP, isIPv4 } from 'node:net';

type Value = string | number | bigint | boolean | Buffer | Value[] | { [key: string]: Value };
type About = Record<'node_count' | 'record_size' | 'ip_version' | 'build_epoch', number> & {
	database_type: string;
};

/** Where an address is. Each is '' if unknown. */
export type Location = { country: string; region: string; city: string };

export const unknownLocation: Location = { country: '', region: '', city: '' };

const PAGE = 4096;
const METADATA_START = Buffer.from('\xab\xcd\xefMaxMind.com', 'latin1');
const METADATA_MAX = 128 * 1024;
/** Empty bytes between the tree and the data. */
const GAP = 16;

export class LocationFile {
	readonly #file: number;
	readonly #size: number;
	/** The piece that was read last. What is needed next is often right behind. */
	readonly #page = Buffer.allocUnsafe(PAGE);
	#pageStart = 0;
	#pageLength = 0;

	readonly #nodes: number;
	readonly #recordBits: number;
	readonly #data: number;
	/** The node below which all IPv4 addresses are. */
	readonly #v4: number;
	readonly #hasV6: boolean;

	/** What the file calls itself, such as `DBIP-City-Lite`. */
	readonly type: string;
	/** When it was made. */
	readonly builtAt: Date;

	/** Fails if the file isn't there or isn't one of these. */
	constructor(path: string) {
		this.#file = openSync(path, 'r');
		try {
			this.#size = fstatSync(this.#file).size;
			const end = Buffer.alloc(Math.min(this.#size, METADATA_MAX));
			readSync(this.#file, end, 0, end.length, this.#size - end.length);
			const start = end.lastIndexOf(METADATA_START);
			if (start < 0) throw new Error('Not a MaxMind DB file');
			// Pointers in there, which nobody uses, would be relative to its start.
			this.#data = this.#size - end.length + start + METADATA_START.length;
			const about = this.#decode(this.#data)[0] as About;

			this.#nodes = about.node_count;
			this.#recordBits = about.record_size;
			this.#hasV6 = about.ip_version === 6;
			this.type = about.database_type;
			this.builtAt = new Date(about.build_epoch * 1000);
			const tree = (this.#nodes * this.#recordBits) / 4;
			if (![24, 28, 32].includes(this.#recordBits) || !(tree > 0 && tree < this.#size)) {
				throw new Error('Not a usable MaxMind DB file');
			}
			this.#data = tree + GAP;

			let v4 = 0;
			for (let bit = 0; this.#hasV6 && bit < 96 && v4 < this.#nodes; bit++) {
				v4 = this.#child(v4, 0);
			}
			this.#v4 = v4;
		} catch (cause) {
			this.close();
			throw cause;
		}
	}

	close() {
		closeSync(this.#file);
	}

	/** Where an address is, as far as the file knows. */
	find(address: string): Location {
		const bytes = bytesOf(address);
		if (!bytes || (bytes.length === 16 && !this.#hasV6)) return unknownLocation;

		let node = bytes.length === 4 ? this.#v4 : 0;
		for (let bit = 0; bit < bytes.length * 8 && node < this.#nodes; bit++) {
			node = this.#child(node, (bytes[bit >> 3] >> (7 - (bit & 7))) & 1);
		}
		// The number of nodes itself stands for an address that isn't in there.
		if (node <= this.#nodes) return unknownLocation;
		const [found] = this.#decode(this.#data - GAP + node - this.#nodes);

		const country = at(found, 'country', 'iso_code');
		if (!/^[A-Z]{2}$/.test(country)) return unknownLocation;
		return {
			country,
			region: nameOf(at(found, 'subdivisions', 0, 'names', 'en')),
			// DB-IP often adds a district, such as in "Berlin (Mitte)".
			city: nameOf(at(found, 'city', 'names', 'en').replace(/ \(.*$/, ''))
		};
	}

	#read(start: number, length: number): Buffer {
		if (length > PAGE) throw new Error('Damaged file: a value is too long');
		if (start < this.#pageStart || start + length > this.#pageStart + this.#pageLength) {
			this.#pageStart = start;
			this.#pageLength = readSync(this.#file, this.#page, 0, PAGE, start);
			if (this.#pageLength < length) throw new Error('Damaged file: a value is missing');
		}
		return this.#page.subarray(start - this.#pageStart, start - this.#pageStart + length);
	}

	/** Where a node leads for a 0 or a 1: to another node, or past the last one to the data. */
	#child(node: number, bit: number): number {
		const size = this.#recordBits / 4;
		const pair = this.#read(node * size, size);
		if (this.#recordBits !== 28) return pair.readUIntBE((bit * size) / 2, size / 2);
		// The byte in the middle holds the highest bits of both.
		return bit
			? ((pair[3] & 0x0f) << 24) | pair.readUIntBE(4, 3)
			: ((pair[3] & 0xf0) << 20) | pair.readUIntBE(0, 3);
	}

	/** Reads a value, and says where the next one starts. */
	#decode(start: number): [Value, number] {
		const control = this.#read(start++, 1)[0];
		let type = control >> 5;
		let size = control & 0x1f;

		if (type === 1) {
			const bytes = (size >> 3) + 1;
			const rest = this.#read(start, bytes).readUIntBE(0, bytes);
			const high = bytes === 4 ? 0 : (size & 7) * 2 ** (8 * bytes);
			const target = high + rest + [0, 2048, 526_336, 0][bytes - 1];
			return [this.#decode(this.#data + target)[0], start + bytes];
		}
		if (type === 0) type = 7 + this.#read(start++, 1)[0];
		if (size > 28) {
			const bytes = size - 28;
			size = [29, 285, 65_821][bytes - 1] + this.#read(start, bytes).readUIntBE(0, bytes);
			start += bytes;
		}

		// A map
		if (type === 7) {
			const map: Record<string, Value> = {};
			for (let index = 0; index < size; index++) {
				const [key, afterKey] = this.#decode(start);
				[map[key as string], start] = this.#decode(afterKey);
			}
			return [map, start];
		}
		// A list
		if (type === 11) {
			const list: Value[] = [];
			for (let index = 0; index < size; index++) {
				const [value, next] = this.#decode(start);
				list.push(value);
				start = next;
			}
			return [list, start];
		}
		// A boolean, which has its value for a size
		if (type === 14) return [size === 1, start];

		const bytes = this.#read(start, size);
		const next = start + size;
		if (type === 2) return [bytes.toString('utf8'), next];
		if (type === 3) return [bytes.readDoubleBE(), next];
		if (type === 15) return [bytes.readFloatBE(), next];
		// Whole numbers, of which only negative ones would come out wrong. Nothing here has any.
		if (type === 5 || type === 6 || type === 8 || type === 9 || type === 10) {
			const number = BigInt(`0x${bytes.toString('hex') || '0'}`);
			return [number <= Number.MAX_SAFE_INTEGER ? Number(number) : number, next];
		}
		return [Buffer.from(bytes), next];
	}
}

/** The text somewhere inside a value, or '' if there is none. */
function at(value: Value | undefined, ...keys: (string | number)[]): string {
	for (const key of keys) {
		if (typeof value !== 'object') return '';
		value = (value as Record<string, Value>)[key];
	}
	return typeof value === 'string' ? value : '';
}

/** The analytics separate the parts of a place with this. */
const nameOf = (name: string) => name.replaceAll('|', ' ').trim();

/** The 4 or 16 bytes of an address, or null if it isn't one. */
function bytesOf(address: string): number[] | null {
	// Some systems write IPv4 addresses as IPv6 ones.
	address = address.replace(/^::ffff:(?=[\d.]+$)/i, '').replace(/%.*$/, '');
	if (!isIP(address)) return null;
	if (isIPv4(address)) return address.split('.').map(Number);

	const [before, after] = address.split('::').map((half) =>
		half
			.split(':')
			.filter(Boolean)
			.flatMap((group) => {
				if (group.includes('.')) return group.split('.').map(Number);
				const number = parseInt(group, 16);
				return [number >> 8, number & 0xff];
			})
	);
	if (!after) return before;
	return [...before, ...Array<number>(16 - before.length - after.length).fill(0), ...after];
}
