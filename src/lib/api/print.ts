/**
 * Prints the OpenAPI description of the API, for tools that write clients or documentation from
 * it: npm run openapi > openapi.json
 * A running bub serves the same at /api/v1/openapi.json, with its own address in it.
 */
import { openApiDocument } from './openapi.ts';

const origin = process.env.ORIGIN || 'https://bub.example.com';
console.log(JSON.stringify(openApiDocument(origin), null, '\t'));
