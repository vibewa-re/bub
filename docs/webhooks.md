# Receiving webhooks from bub

bub sends a `POST` request with JSON to an address of your choice when something happens to a link. An admin of the organization adds the address in bub, under Settings → Webhooks, and gets a secret that starts with `whsec_`. bub shows it only once.

## What a receiver has to do

1. Read the **raw body** before anything parses it. JSON that was parsed and written again can differ, and then the signature doesn't match.
2. Verify the signature as below. Answer with `401` and do nothing else if it is wrong.
3. Answer with a status from 200 to 299 within 10 seconds. Do slow work afterwards. bub doesn't follow redirects.
4. Skip events whose `id` was handled already, because an event can arrive more than once.
5. Ignore events and fields it doesn't know, because more can be added.

Keep the secret out of the code, for example in the environment variable `BUB_WEBHOOK_SECRET`.

## Verifying a request

Requests are signed as [Standard Webhooks](https://www.standardwebhooks.com) has it, so its libraries work with the secret as bub shows it. Each request has these headers:

- `webhook-id`: the id of the event, the same as `id` in the body and in every retry.
- `webhook-timestamp`: when this request was sent, in seconds since 1970. New for each retry.
- `webhook-signature`: signatures separated by spaces, each as `v1,<base64>`. One that matches is enough.

To check them without a library:

1. Refuse the request if a header is missing, or if the timestamp is more than 5 minutes from now.
2. Take the secret without `whsec_` and decode the rest as base64. Those bytes are the key.
3. Join the id, the timestamp and the raw body with dots: `{webhook-id}.{webhook-timestamp}.{body}`.
4. Compute the HMAC-SHA256 of that with the key, and encode it as base64.
5. Compare it in constant time with what follows `v1,` in each signature.

### JavaScript (Node.js)

```javascript
import { createHmac, timingSafeEqual } from 'node:crypto';

// body is the raw text of the request, from before it is parsed as JSON.
export function verifyWebhook(secret, headers, body) {
	const id = headers['webhook-id'];
	const timestamp = headers['webhook-timestamp'];
	const signatures = headers['webhook-signature'];
	if (!id || !timestamp || !signatures) throw new Error('Not signed');

	const age = Math.abs(Date.now() / 1000 - Number(timestamp));
	if (!(age <= 300)) throw new Error('Too old');

	const key = Buffer.from(secret.replace(/^whsec_/, ''), 'base64');
	const expected = createHmac('sha256', key).update(`${id}.${timestamp}.${body}`).digest();
	const valid = signatures.split(' ').some((signature) => {
		const [version, value = ''] = signature.split(',');
		const given = Buffer.from(value, 'base64');
		return version === 'v1' && given.length === expected.length && timingSafeEqual(given, expected);
	});
	if (!valid) throw new Error('Wrong signature');
	return JSON.parse(body);
}
```

### Python

```python
import base64, hashlib, hmac, json, time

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
    return json.loads(body)
```

### Example to test with

These belong together. The timestamp is old, so leave out the check of its age for this.

- Secret: `whsec_YnViLWV4YW1wbGUta2V5LTI0LWJ5dGVz`
- `webhook-id`: `evt_example`
- `webhook-timestamp`: `1767225600`
- Body: `{"id":"evt_example","event":"link.created"}`
- `webhook-signature`: `v1,Zs8zaIcY8kQvf6LIvEoi+BSgh9C9Dhc2MAlyKWPqzL8=`

To try the real thing, choose **Send test** on the page of the webhook in bub. Such requests are signed the same way, and their body has `"test": true` and made-up data.

## Events

- `link.created`: A link is created.
- `link.updated`: A link is changed or archived.
- `link.deleted`: A link is deleted.
- `link.clicked`: A link is clicked.

Every body has `id`, `event`, `createdAt` and `data`. In `data` is the `link`, and for `link.clicked` also the `click`. What isn't known is `null`. For example:

```json
{
	"id": "evt_0123456789abcdef0123456789abcdef",
	"event": "link.clicked",
	"createdAt": "2026-01-31T12:00:00.000Z",
	"data": {
		"link": {
			"id": "00000000-0000-4000-8000-000000000001",
			"url": "https://go.example.com/menu",
			"domainId": "00000000-0000-4000-8000-000000000002",
			"path": "menu",
			"aliases": [],
			"destination": "https://example.com/menu",
			"indexable": false,
			"hasPassword": false,
			"maxUses": null,
			"uses": 0,
			"startsAt": null,
			"expiresAt": null,
			"expiredUrl": null,
			"archived": false,
			"state": "active",
			"folderId": null,
			"tagIds": [],
			"createdAt": "2026-01-31T12:00:00.000Z"
		},
		"click": {
			"at": "2026-01-31T12:00:00.000Z",
			"url": "https://go.example.com/menu",
			"source": "example.org",
			"utm_source": null,
			"utm_medium": null,
			"utm_campaign": "winter",
			"utm_term": null,
			"utm_content": null,
			"browser": "Firefox",
			"os": "Linux",
			"device": "Desktop",
			"country": "US",
			"region": "Oregon",
			"city": "Portland"
		}
	}
}
```

Every field is described under `webhooks` in the OpenAPI document at `/api/v1/openapi.json` of your bub.

## When a receiver fails

After any other answer, or none within 10 seconds, bub tries again after a minute, ten minutes, an hour and six hours. After 20 events in a row that never arrived, it turns the webhook off until an admin turns it back on. Events can arrive in another order than they happened, so go by `createdAt`.
