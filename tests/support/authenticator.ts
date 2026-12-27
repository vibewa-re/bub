import {
	createHash,
	createHmac,
	generateKeyPairSync,
	randomBytes,
	sign,
	type KeyObject
} from 'node:crypto';

const sha256 = (data: string | Buffer) => createHash('sha256').update(data).digest();

/** The code an authenticator app shows for a key. */
export function codeFor(key: string, at = Date.now()): string {
	const bits = [...key]
		.map((letter) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(letter))
		.map((value) => value.toString(2).padStart(5, '0'))
		.join('');
	const secret = Buffer.from(bits.match(/.{8}/g)!.map((byte) => parseInt(byte, 2)));

	const step = Buffer.alloc(8);
	step.writeBigUInt64BE(BigInt(Math.floor(at / 30_000)));
	const mac = createHmac('sha1', secret).update(step).digest();
	const number = mac.readUInt32BE(mac.at(-1)! & 15) & 0x7fffffff;
	return String(number % 1_000_000).padStart(6, '0');
}

/** A device that holds one passkey. It can skip checking a fingerprint, to see bub refuse that. */
export class PasskeyDevice {
	readonly id = randomBytes(16);
	readonly #origin: string;
	readonly #keys: { publicKey: KeyObject; privateKey: KeyObject };

	constructor(origin: string) {
		this.#origin = origin;
		this.#keys = generateKeyPairSync('ec', { namedCurve: 'P-256' });
	}

	/** Answers a request to create a passkey. */
	create(challenge: string) {
		const { x, y } = this.#keys.publicKey.export({ format: 'jwk' });
		// The public key and the attestation, in CBOR.
		const publicKey = Buffer.concat([
			Buffer.from('a5010203262001215820', 'hex'),
			Buffer.from(x!, 'base64url'),
			Buffer.from('225820', 'hex'),
			Buffer.from(y!, 'base64url')
		]);
		const data = Buffer.concat([
			this.#data(0x45),
			Buffer.alloc(16),
			Buffer.from([0, this.id.length]),
			this.id,
			publicKey
		]);
		const attestation = Buffer.concat([
			Buffer.from('a363666d74646e6f6e656761747453746d74a068617574684461746158', 'hex'),
			Buffer.from([data.length]),
			data
		]);
		return this.#answer({
			clientDataJSON: this.#clientData('webauthn.create', challenge).toString('base64url'),
			attestationObject: attestation.toString('base64url')
		});
	}

	/** Answers a request to log in. */
	logIn(challenge: string, { verified = true } = {}) {
		const clientData = this.#clientData('webauthn.get', challenge);
		const data = this.#data(verified ? 0x05 : 0x01);
		const signed = Buffer.concat([data, sha256(clientData)]);
		return this.#answer({
			clientDataJSON: clientData.toString('base64url'),
			authenticatorData: data.toString('base64url'),
			signature: sign('sha256', signed, this.#keys.privateKey).toString('base64url')
		});
	}

	#data = (flags: number) =>
		Buffer.concat([
			sha256(new URL(this.#origin).hostname),
			Buffer.from([flags]),
			// Synced passkeys don't count how often they're used.
			Buffer.alloc(4)
		]);

	#clientData = (type: string, challenge: string) =>
		Buffer.from(JSON.stringify({ type, challenge, origin: this.#origin, crossOrigin: false }));

	#answer(response: Record<string, string>) {
		const id = this.id.toString('base64url');
		return { id, rawId: id, type: 'public-key', clientExtensionResults: {}, response };
	}
}
