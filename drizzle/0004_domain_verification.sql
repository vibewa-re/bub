DROP INDEX `domain_hostname_unique`;--> statement-breakpoint
DROP INDEX `domain_organization_idx`;--> statement-breakpoint
ALTER TABLE `domain` ADD `verified_at` integer;--> statement-breakpoint
CREATE UNIQUE INDEX `domain_organization_hostname_idx` ON `domain` (`organization_id`,`hostname`);--> statement-breakpoint
CREATE UNIQUE INDEX `domain_verified_hostname_idx` ON `domain` (`hostname`) WHERE "domain"."verified_at" is not null;--> statement-breakpoint
-- Domains added before verification existed stay in use.
UPDATE `domain` SET `verified_at` = `created_at`;
