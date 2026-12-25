DROP INDEX `click_link_path_idx`;--> statement-breakpoint
CREATE INDEX `click_statistics_idx` ON `click` (`link_id`,`created_at`,`path`,`referrer`);