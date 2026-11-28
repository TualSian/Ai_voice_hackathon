CREATE TABLE `provider_limits` (
	`workspace_id` text NOT NULL,
	`operation` text NOT NULL,
	`minute` integer NOT NULL,
	`used` integer NOT NULL,
	FOREIGN KEY (`workspace_id`) REFERENCES `workspaces`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `provider_limit_scope_idx` ON `provider_limits` (`workspace_id`,`operation`);