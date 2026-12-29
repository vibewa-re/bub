/** Archives consist of blocks of this size. Each file starts at a new one. */
const BLOCK = 512;

/**
 * Passes on the first file in a tar archive whose name ends in `ending`, while the archive is
 * still being read. Fails if there is none.
 *
 * Reads the archive to its end even so. Stopping early would count as a failure in a `pipeline`, and
 * only at the end does gunzip find out whether everything arrived as it was sent.
 */
export function fromTar(ending: string) {
	return async function* (archive: AsyncIterable<Buffer>) {
		let rest = Buffer.alloc(0);
		/** What is left of the file that is being read, and of the padding after it. */
		let content = 0;
		let padding = 0;
		let wanted = false;
		let found = false;

		for await (const chunk of archive) {
			rest = Buffer.concat([rest, chunk]);
			while (rest.length > 0) {
				if (content > 0) {
					const part = rest.subarray(0, content);
					rest = rest.subarray(part.length);
					content -= part.length;
					if (wanted) yield part;
					if (wanted && content === 0) {
						wanted = false;
						found = true;
					}
				} else if (padding > 0) {
					const skipped = Math.min(padding, rest.length);
					rest = rest.subarray(skipped);
					padding -= skipped;
				} else {
					if (rest.length < BLOCK) break;
					const name = rest.toString('utf8', 0, 100).replace(/\0.*$/s, '');
					content = parseInt(rest.toString('latin1', 124, 136), 8) || 0;
					padding = (BLOCK - (content % BLOCK)) % BLOCK;
					// Other types only describe files, some under the same name.
					const isFile = rest[156] === 0 || rest[156] === 0x30;
					wanted = !found && isFile && name.endsWith(ending) && content > 0;
					rest = rest.subarray(BLOCK);
				}
			}
		}
		if (!found) throw new Error(`The archive has no complete file that ends in ${ending}`);
	};
}
