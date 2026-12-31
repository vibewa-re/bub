import { preflight, serveToken } from '#lib/server/oauth/endpoints.ts';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = (event) => serveToken(event);
export const OPTIONS: RequestHandler = () => preflight();
