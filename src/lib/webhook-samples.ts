/** Code that checks whether a request came from bub, to paste into a receiver. */
export const webhookSamples = [
	{
		value: 'javascript',
		label: 'JavaScript (Node.js)',
		code: `import { createHmac, timingSafeEqual } from 'node:crypto';

// body is the raw text of the request, from before it is parsed as JSON.
export function verifyWebhook(secret, headers, body) {
	const id = headers['webhook-id'];
	const timestamp = headers['webhook-timestamp'];
	const signatures = headers['webhook-signature'];
	if (!id || !timestamp || !signatures) throw new Error('Not signed');

	const age = Math.abs(Date.now() / 1000 - Number(timestamp));
	if (!(age <= 300)) throw new Error('Too old');

	const key = Buffer.from(secret.replace(/^whsec_/, ''), 'base64');
	const expected = createHmac('sha256', key).update(\`\${id}.\${timestamp}.\${body}\`).digest();
	const valid = signatures.split(' ').some((signature) => {
		const [version, value = ''] = signature.split(',');
		const given = Buffer.from(value, 'base64');
		return version === 'v1' && given.length === expected.length && timingSafeEqual(given, expected);
	});
	if (!valid) throw new Error('Wrong signature');
	return JSON.parse(body);
}`
	},
	{
		value: 'python',
		label: 'Python',
		code: `import base64, hashlib, hmac, json, time

# body is the raw bytes of the request, from before it is parsed as JSON.
# headers has to find names in lowercase, as most frameworks do.
def verify_webhook(secret, headers, body):
    id = headers.get("webhook-id")
    timestamp = headers.get("webhook-timestamp")
    signatures = headers.get("webhook-signature")
    if not id or not timestamp or not signatures:
        raise ValueError("Not signed")

    if abs(time.time() - int(timestamp)) > 300:
        raise ValueError("Too old")

    key = base64.b64decode(secret.removeprefix("whsec_"))
    signed = f"{id}.{timestamp}.".encode() + body
    expected = "v1," + base64.b64encode(hmac.new(key, signed, hashlib.sha256).digest()).decode()
    if not any(hmac.compare_digest(s.encode(), expected.encode()) for s in signatures.split(" ")):
        raise ValueError("Wrong signature")
    return json.loads(body)`
	}
];
export type SampleLanguage = (typeof webhookSamples)[number]['value'];
