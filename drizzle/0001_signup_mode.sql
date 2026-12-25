ALTER TABLE `settings` ADD `signup_mode` text DEFAULT 'open' NOT NULL;--> statement-breakpoint
ALTER TABLE `settings` ADD `signup_domains` text DEFAULT '[]' NOT NULL;