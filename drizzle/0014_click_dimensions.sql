CREATE TABLE `click_pending` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`kind` text NOT NULL,
	`body` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `click_snapshot` (
	`part` integer PRIMARY KEY NOT NULL,
	`data` blob NOT NULL
);
--> statement-breakpoint
CREATE TABLE `click_store` (
	`id` text PRIMARY KEY NOT NULL
);
--> statement-breakpoint
-- The counts are in a file next to the database from now on, with everything the pages show.
-- `click` is not dropped here, although bub no longer adds to it: it is the only record of the
-- clicks so far. bub counts them into the new file once it starts, checks that none is missing, and
-- drops the table itself after that. See src/lib/server/click-store.ts.
DROP TABLE `click_count`;