import { preflight, serveRevocation } from '#lib/server/oauth/endpoints.ts';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = (event) => serveRevocation(event);
export const OPTIONS: RequestHandler = () => preflight();
