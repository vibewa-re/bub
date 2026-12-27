import type { auth } from '#lib/server/auth.ts';
import type { SiteIconSource } from '#lib/site-icons.ts';

type AuthSession = typeof auth.$Infer.Session;

// See https://svelte.dev/docs/kit/types#app.d.ts
// for information about these interfaces
declare global {
	namespace App {
		interface Locals {
			user?: AuthSession['user'];
			session?: AuthSession['session'];
		}

		// interface Error {}
		interface PageData {
			account?: { name: string; email: string; avatar?: string };
			siteIcons?: SiteIconSource;
		}
		// interface PageState {}
		// interface Platform {}
	}
}

export {};
