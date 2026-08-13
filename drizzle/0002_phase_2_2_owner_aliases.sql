CREATE TABLE `owner_aliases` (
	`owner_id` text NOT NULL,
	`kind` text NOT NULL,
	`alias_value` text NOT NULL,
	`source` text NOT NULL,
	`verified_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	PRIMARY KEY(`kind`, `alias_value`)
);
--> statement-breakpoint
CREATE INDEX `owner_aliases_owner_idx` ON `owner_aliases` (`owner_id`);--> statement-breakpoint
CREATE TABLE `owners` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
