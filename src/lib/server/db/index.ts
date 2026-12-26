import { drizzle } from 'drizzle-orm/better-sqlite3';
import Database from 'better-sqlite3';
import * as schema from './schema';
import { DATABASE_URL } from '$app/env/private';
import { isBot } from '#lib/server/bots.ts';

const client = new Database(DATABASE_URL);
client.pragma('journal_mode = WAL');
// Overwrites what is deleted, which otherwise stays readable in the file.
client.pragma('secure_delete = ON');
// Migration 0005 calls this to sort the clicks from before bots were recognized.
client.function('is_bot', { deterministic: true }, (userAgent) =>
	Number(isBot(userAgent as string | null))
);

export const db = drizzle(client, { schema });
