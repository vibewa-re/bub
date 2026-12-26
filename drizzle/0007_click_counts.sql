CREATE TABLE `click_count` (
	`link_id` text NOT NULL,
	`day` integer NOT NULL,
	`path` text NOT NULL,
	`site` text NOT NULL,
	`clicks` integer NOT NULL,
	PRIMARY KEY(`link_id`, `day`, `path`, `site`),
	FOREIGN KEY (`link_id`) REFERENCES `link`(`id`) ON UPDATE no action ON DELETE cascade
) WITHOUT ROWID;
--> statement-breakpoint
-- bub adds site_of() to its connection, in src/lib/server/db/index.ts.
INSERT INTO `click_count` SELECT `link_id`, `created_at` / 86400000, `path`, site_of(`referrer`), count(*) FROM `click` WHERE `bot` = 0 GROUP BY 1, 2, 3, 4;--> statement-breakpoint
DROP INDEX `click_statistics_idx`;--> statement-breakpoint
CREATE INDEX `click_link_idx` ON `click` (`link_id`,`created_at`);