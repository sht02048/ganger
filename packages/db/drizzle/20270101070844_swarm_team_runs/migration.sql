CREATE TABLE `swarm_labels` (
	`workspace_id` text NOT NULL,
	`tracker_connection_id` text NOT NULL,
	`label_id` text NOT NULL,
	CONSTRAINT `swarm_labels_pk` PRIMARY KEY(`workspace_id`, `tracker_connection_id`),
	CONSTRAINT `fk_swarm_labels_workspace_id_workspaces_id_fk` FOREIGN KEY (`workspace_id`) REFERENCES `workspaces`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_swarm_labels_tracker_connection_id_tracker_connections_id_fk` FOREIGN KEY (`tracker_connection_id`) REFERENCES `tracker_connections`(`id`)
);
--> statement-breakpoint
ALTER TABLE `runners` ADD `team_runner` text;--> statement-breakpoint
ALTER TABLE `runners` ADD `team_runner_checked_at` integer;--> statement-breakpoint
ALTER TABLE `runs` ADD `kind` text DEFAULT 'agent' NOT NULL;--> statement-breakpoint
ALTER TABLE `runs` ADD `team_name` text;--> statement-breakpoint
ALTER TABLE `runs` ADD `swarm_max_agents` integer;--> statement-breakpoint
ALTER TABLE `runs` ADD `swarm_max_total` integer;--> statement-breakpoint
ALTER TABLE `runs` ADD `swarm_hours` integer;--> statement-breakpoint
ALTER TABLE `runs` ADD `swarm_idle_minutes` integer;--> statement-breakpoint
ALTER TABLE `workspaces` ADD `swarm_max_agents` integer DEFAULT 4 NOT NULL;--> statement-breakpoint
ALTER TABLE `workspaces` ADD `swarm_max_total` integer DEFAULT 8 NOT NULL;--> statement-breakpoint
ALTER TABLE `workspaces` ADD `swarm_hours` integer DEFAULT 4;--> statement-breakpoint
ALTER TABLE `workspaces` ADD `swarm_idle_minutes` integer DEFAULT 30 NOT NULL;