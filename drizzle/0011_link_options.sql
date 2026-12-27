ALTER TABLE `link` ADD `password` text;--> statement-breakpoint
ALTER TABLE `link` ADD `max_uses` integer;--> statement-breakpoint
ALTER TABLE `link` ADD `uses` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `link` ADD `starts_at` integer;--> statement-breakpoint
ALTER TABLE `link` ADD `expires_at` integer;--> statement-breakpoint
ALTER TABLE `link` ADD `expired_url` text;--> statement-breakpoint
ALTER TABLE `link` ADD `created_by` text REFERENCES user(id) ON DELETE set null;