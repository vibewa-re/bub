import { serveMcp } from '#lib/server/mcp.ts';
import type { RequestHandler } from './$types';

/** Every method, so that the ones MCP has no use for here get told so. */
export const fallback: RequestHandler = (event) => serveMcp(event);
