DROP INDEX `click_statistics_idx`;--> statement-breakpoint
ALTER TABLE `click` ADD `bot` integer DEFAULT false NOT NULL;--> statement-breakpoint
-- bub adds is_bot() to its connection, in src/lib/server/db/index.ts.
UPDATE `click` SET `bot` = 1 WHERE is_bot(`user_agent`);--> statement-breakpoint
CREATE INDEX `click_statistics_idx` ON `click` (`link_id`,`bot`,`created_at`,`path`,`referrer`);
