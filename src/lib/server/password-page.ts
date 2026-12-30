import { and, eq } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { organization, picture } from '#lib/server/db/schema.ts';
import { pictureResponse } from '#lib/server/pictures.ts';

/** Where short domains serve the icon, because `/picture` is only for people who are logged in. */
const ICON_PATH = '/.well-known/bub/icon/';

/** What the password page says about whose link it is, or null when the organization keeps quiet. */
export function shownOrganization(organizationId: string) {
	const found = db
		.select({ name: organization.name, icon: picture.id })
		.from(organization)
		.leftJoin(picture, eq(picture.organizationId, organization.id))
		.where(and(eq(organization.id, organizationId), eq(organization.showBranding, true)))
		.get();
	return found ? { name: found.name, icon: found.icon && ICON_PATH + found.icon } : null;
}

/** The icon on a short domain, or null when the path doesn't lead to one that visitors may see. */
export function answerIcon(organizationId: string, path: string): Response | null {
	if (!path.startsWith(ICON_PATH)) return null;
	const found = db
		.select({ type: picture.type, data: picture.data })
		.from(picture)
		.innerJoin(organization, eq(organization.id, picture.organizationId))
		.where(
			and(
				eq(picture.id, path.slice(ICON_PATH.length)),
				eq(organization.id, organizationId),
				eq(organization.showBranding, true)
			)
		)
		.get();
	if (!found) return null;
	const response = pictureResponse(found);
	response.headers.set('x-robots-tag', 'noindex');
	return response;
}

const escape = (value: string) =>
	value.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;');

/** The icon, or else the first letter, as OrganizationIcon.svelte shows it, and the name. */
function header({ name, icon }: { name: string; icon: string | null }): string {
	const picture = icon
		? `<img src="${icon}" alt="">`
		: `<span aria-hidden="true">${escape([...name][0]?.toUpperCase() ?? '')}</span>`;
	return `<header>${picture}<strong>${escape(name)}</strong></header>\n`;
}

/** Asks for the password. Works without scripts, and posts to the address it was opened at. */
export const passwordPage = (
	shown: ReturnType<typeof shownOrganization>,
	referrer: string,
	problem = ''
) => `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Password needed</title>
<style>
:root{color-scheme:dark}
*{box-sizing:border-box}
body{margin:0;min-height:100vh;min-height:100dvh;display:grid;place-items:center;padding:1.5rem;font:500 1rem/1.4 system-ui,sans-serif;color:#fff;background:#08080a}
form{display:grid;gap:1.25rem;width:100%;max-width:20rem}
h1{margin:0;font-size:1.25rem;line-height:1.2}
label{display:grid;gap:.4rem}
input,button{width:100%;border-radius:.5rem;font:inherit;color:inherit}
input{border:1px solid #6a6a7c;padding:.75rem .875rem;background:#141418}
button{border:0;padding:.75rem 1.5rem;font-weight:700;background:#1010e8;cursor:pointer}
button:hover{background:#4646ff}
:focus-visible{outline:3px solid #4646ff;outline-offset:3px}
p{margin:0;color:#ffe14d}
header{display:flex;align-items:center;gap:.75rem;min-width:0}
header :is(img,span){flex:none;width:3rem;height:3rem;border-radius:.5rem;object-fit:cover}
header span{display:grid;place-items:center;font-size:1.5rem;font-weight:700;line-height:1;color:#0b0b3b;background:#ffe14d}
header strong{min-width:0;font-size:1.125rem;line-height:1.2;overflow-wrap:anywhere}
</style>
<form method="post">
${shown ? header(shown) : ''}<h1>This link needs a password</h1>
<label>Password<input type="password" name="password" autocomplete="current-password" required autofocus></label>
${problem && `<p role="alert">${problem}</p>\n`}<input type="hidden" name="referrer" value="${escape(referrer)}">
<button>Open link</button>
</form>
</html>`;
