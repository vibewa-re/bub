import { preflight, serveRegistration } from '#lib/server/oauth/endpoints.ts';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = (event) => serveRegistration(event);
export const OPTIONS: RequestHandler = () => preflight();
