import { serveApi } from '#lib/server/api/serve.ts';
import type { RequestHandler } from './$types';

/** Every address and method of the API. `#lib/api/operations.ts` says which there are. */
export const fallback: RequestHandler = (event) => serveApi(event);
