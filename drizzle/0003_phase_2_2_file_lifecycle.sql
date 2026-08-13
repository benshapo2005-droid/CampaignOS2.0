ALTER TABLE `stored_files` ADD `checksum_sha256` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `stored_files` ADD `version` integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `stored_files` ADD `status` text DEFAULT 'available' NOT NULL;--> statement-breakpoint
ALTER TABLE `stored_files` ADD `updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `stored_files_object_key_unique` ON `stored_files` (`object_key`);--> statement-breakpoint
CREATE INDEX `stored_files_owner_campaign_idx` ON `stored_files` (`owner_id`,`campaign_id`);