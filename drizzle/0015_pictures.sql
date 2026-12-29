CREATE TABLE `picture` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text,
	`organization_id` text,
	`url` text,
	`type` text NOT NULL,
	`data` blob NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`organization_id`) REFERENCES `organization`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `picture_user_id_unique` ON `picture` (`user_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `picture_organization_id_unique` ON `picture` (`organization_id`);