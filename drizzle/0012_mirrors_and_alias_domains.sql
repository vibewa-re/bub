CREATE TABLE `__new_click_count` (
	`link_id` text NOT NULL,
	`day` integer NOT NULL,
	`hostname` text NOT NULL,
	`path` text NOT NULL,
	`site` text NOT NULL,
	`clicks` integer NOT NULL,
	PRIMARY KEY(`link_id`, `day`, `hostname`, `path`, `site`),
	FOREIGN KEY (`link_id`) REFERENCES `link`(`id`) ON UPDATE no action ON DELETE cascade
) WITHOUT ROWID;
--> statement-breakpoint
-- Until now, every path was on the domain of its link.
INSERT INTO `__new_click_count` SELECT `link_id`, `day`, `hostname`, `path`, `site`, `clicks` FROM `click_count` JOIN `link` ON `link`.`id` = `link_id` JOIN `domain` ON `domain`.`id` = `domain_id`;--> statement-breakpoint
DROP TABLE `click_count`;--> statement-breakpoint
ALTER TABLE `__new_click_count` RENAME TO `click_count`;--> statement-breakpoint
ALTER TABLE `click` ADD `hostname` text;--> statement-breakpoint
ALTER TABLE `domain` ADD `mirror_of` text REFERENCES domain(id) ON DELETE set null;
