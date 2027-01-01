CREATE TABLE `run_pull_requests` (
	`run_id` text NOT NULL,
	`url` text NOT NULL,
	`position` integer NOT NULL,
	`pull_request_id` text,
	`display_id` text,
	`ci_state` text,
	`signals` text,
	`signals_read_at` integer,
	`checked_at` integer,
	`opened_at` integer,
	`merged_at` integer,
	`head_branch` text,
	`state` text,
	`read_error` text,
	CONSTRAINT `run_pull_requests_pk` PRIMARY KEY(`run_id`, `url`),
	CONSTRAINT `fk_run_pull_requests_run_id_runs_id_fk` FOREIGN KEY (`run_id`) REFERENCES `runs`(`id`) ON DELETE CASCADE,
	CONSTRAINT "run_pull_requests_state" CHECK("state" IN ('open', 'merged', 'closed')),
	CONSTRAINT "run_pull_requests_read_error" CHECK("read_error" IN ('no-access', 'other')),
	CONSTRAINT "run_pull_requests_read" CHECK(("state" IS NULL) = ("pull_request_id" IS NULL) AND ("state" IS NULL) = ("checked_at" IS NULL))
);
--> statement-breakpoint
ALTER TABLE `runs` ADD `team_status` text;--> statement-breakpoint
ALTER TABLE `runs` ADD `team_report` text;--> statement-breakpoint
ALTER TABLE `runs` ADD `team_read_at` integer;--> statement-breakpoint
ALTER TABLE `runs` ADD `team_stop_sent_at` integer;--> statement-breakpoint
ALTER TABLE `runs` ADD `team_stop_tried_at` integer;--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_notification_events` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`seq` integer NOT NULL,
	`kind` text NOT NULL,
	`cause` text NOT NULL,
	`run_id` text,
	`workspace_id` text,
	`ticket_key` text,
	`runner_id` text,
	`subject` text NOT NULL,
	`detail` text,
	`created_at` integer NOT NULL,
	`resolved_at` integer,
	CONSTRAINT `fk_notification_events_run_id_runs_id_fk` FOREIGN KEY (`run_id`) REFERENCES `runs`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_notification_events_runner_id_runners_id_fk` FOREIGN KEY (`runner_id`) REFERENCES `runners`(`id`) ON DELETE CASCADE,
	CONSTRAINT "notification_events_kind" CHECK("kind" IN ('question', 'permission', 'human-check', 'failed', 'finished', 'disconnected', 'runner-offline', 'runner-auth', 'runner-usage-limit', 'late-signal')),
	CONSTRAINT "notification_events_target" CHECK(("run_id" IS NULL) <> ("runner_id" IS NULL) AND ("run_id" IS NULL) = ("workspace_id" IS NULL) AND ("run_id" IS NULL) = ("ticket_key" IS NULL))
);
--> statement-breakpoint
INSERT INTO `__new_notification_events`(`id`, `seq`, `kind`, `cause`, `run_id`, `workspace_id`, `ticket_key`, `runner_id`, `subject`, `detail`, `created_at`, `resolved_at`) SELECT `id`, `seq`, `kind`, `cause`, `run_id`, `workspace_id`, `ticket_key`, `runner_id`, `subject`, `detail`, `created_at`, `resolved_at` FROM `notification_events`;--> statement-breakpoint
DELETE FROM `sqlite_sequence` WHERE `name` = '__new_notification_events';--> statement-breakpoint
UPDATE `sqlite_sequence` SET `name` = '__new_notification_events' WHERE `name` = 'notification_events';--> statement-breakpoint
DROP TABLE `notification_events`;--> statement-breakpoint
ALTER TABLE `__new_notification_events` RENAME TO `notification_events`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_runs` (
	`id` text PRIMARY KEY,
	`tracker_connection_id` text NOT NULL,
	`ticket_key` text NOT NULL,
	`ticket_title` text,
	`workspace_id` text NOT NULL,
	`tracker_project_id` text NOT NULL,
	`runner_project_id` text NOT NULL,
	`kind` text DEFAULT 'agent' NOT NULL,
	`team_name` text,
	`swarm_max_agents` integer,
	`swarm_max_total` integer,
	`swarm_hours` integer,
	`swarm_idle_minutes` integer,
	`agent_id` text NOT NULL,
	`model` text,
	`worktree_name` text NOT NULL,
	`branch` text,
	`state` text NOT NULL,
	`runner_id` text,
	`assigned_at` integer NOT NULL,
	`started_at` integer,
	`ended_at` integer,
	`worktree_ref` text,
	`agent_ref` text,
	`start_requested_at` integer,
	`start_failures` integer DEFAULT 0 NOT NULL,
	`start_error` text,
	`agent_result` text,
	`pr_state` text,
	`pr_read_error` text,
	`runner_unreached` integer DEFAULT false NOT NULL,
	`report_body` text,
	`agent_brief` text,
	`runner_chosen` integer DEFAULT false NOT NULL,
	`ticket_priority` text,
	`blockers_read_at` integer,
	`blockers_read_failed` integer DEFAULT false NOT NULL,
	`wait_skipped_at` integer,
	`continued_from_run_id` text,
	`continue_message` text,
	`continue_place` text,
	`agent_check` text,
	`agent_stop_requested_at` integer,
	`pr_id` text,
	`pr_display_id` text,
	`pr_url` text,
	`pr_ci_state` text,
	`pr_checked_at` integer,
	`pr_signals` text,
	`pr_signals_read_at` integer,
	`pr_opened_at` integer,
	`pr_merged_at` integer,
	`later_pr_state` text,
	`later_pr_state_at` integer,
	`worktree_removed_at` integer,
	`worktree_kept` text,
	`worktree_remove_requested_at` integer,
	`tracker_state_set_at` integer,
	`merged_state_set_at` integer,
	`tracker_comment_id` text,
	`tracker_commented_at` integer,
	`unreachable_since` integer,
	`ending_signal_since` integer,
	`late_signal` text,
	`late_signal_at` integer,
	`paused_since` integer,
	`paused_ms` integer DEFAULT 0 NOT NULL,
	`pause_source` text,
	`last_log` text,
	`todo_settled_at` integer,
	`team_status` text,
	`team_report` text,
	`team_read_at` integer,
	`team_stop_sent_at` integer,
	`team_stop_tried_at` integer,
	CONSTRAINT `fk_runs_tracker_connection_id_tracker_connections_id_fk` FOREIGN KEY (`tracker_connection_id`) REFERENCES `tracker_connections`(`id`),
	CONSTRAINT `fk_runs_workspace_id_workspaces_id_fk` FOREIGN KEY (`workspace_id`) REFERENCES `workspaces`(`id`),
	CONSTRAINT `fk_runs_runner_id_runners_id_fk` FOREIGN KEY (`runner_id`) REFERENCES `runners`(`id`),
	CONSTRAINT "runs_state" CHECK("state" IN ('queued', 'running', 'waiting-for-input', 'paused', 'disconnected', 'ended')),
	CONSTRAINT "runs_agent_result" CHECK("agent_result" IN ('reported-success', 'reported-failure', 'ended-without-report', 'timed-out', 'stopped-waiting-for-input', 'runner-disconnected', 'worktree-missing', 'canceled', 'could-not-start', 'reported-partial', 'team-stopped', 'team-failed')),
	CONSTRAINT "runs_pr_state" CHECK("pr_state" IN ('none', 'open', 'merged', 'closed', 'unknown')),
	CONSTRAINT "runs_later_pr_state" CHECK("later_pr_state" IN ('merged', 'closed')),
	CONSTRAINT "runs_pr_read_error" CHECK("pr_read_error" IN ('no-access', 'other')),
	CONSTRAINT "runs_worktree_kept" CHECK("worktree_kept" IN ('uncommitted-changes', 'unpushed-commits', 'check-failed')),
	CONSTRAINT "runs_worktree_kept_ended" CHECK(("worktree_kept" IS NULL AND "worktree_remove_requested_at" IS NULL) OR "state" = 'ended'),
	CONSTRAINT "runs_pr_read_error_iff_unknown" CHECK(("pr_state" IS 'unknown') = ("pr_read_error" IS NOT NULL)),
	CONSTRAINT "runs_last_log_json" CHECK("last_log" IS NULL OR json_valid("last_log")),
	CONSTRAINT "runs_runner_unreached" CHECK("runner_unreached" IN (0, 1)),
	CONSTRAINT "runs_queued_not_started" CHECK("state" <> 'queued' OR "started_at" IS NULL),
	CONSTRAINT "runs_active_started" CHECK("state" NOT IN ('running', 'waiting-for-input', 'paused', 'disconnected') OR "started_at" IS NOT NULL),
	CONSTRAINT "runs_paused_since_while_paused" CHECK(("state" <> 'paused' OR "paused_since" IS NOT NULL) AND ("paused_since" IS NULL OR "state" IN ('paused', 'disconnected'))),
	CONSTRAINT "runs_paused_ms" CHECK("paused_ms" >= 0),
	CONSTRAINT "runs_pause_source" CHECK("pause_source" IN ('operator', 'runner', 'unreported')),
	CONSTRAINT "runs_paused_has_source" CHECK("state" <> 'paused' OR "pause_source" IS NOT NULL),
	CONSTRAINT "runs_started_has_runner_worktree" CHECK("started_at" IS NULL OR ("runner_id" IS NOT NULL AND "worktree_ref" IS NOT NULL AND "branch" IS NOT NULL AND "agent_ref" IS NOT NULL)),
	CONSTRAINT "runs_not_started_ended" CHECK("state" <> 'ended' OR "started_at" IS NOT NULL OR ("agent_result" IN ('canceled', 'could-not-start') AND "pr_state" = 'none' AND "worktree_ref" IS NULL)),
	CONSTRAINT "runs_could_not_start_not_started" CHECK("agent_result" IS NULL OR "agent_result" <> 'could-not-start' OR "started_at" IS NULL),
	CONSTRAINT "runs_runner_unreached_canceled" CHECK("runner_unreached" = 0 OR ("agent_result" = 'canceled' AND "started_at" IS NOT NULL)),
	CONSTRAINT "runs_ended_at_iff_ended" CHECK(("state" = 'ended') = ("ended_at" IS NOT NULL)),
	CONSTRAINT "runs_agent_result_iff_ended" CHECK(("state" = 'ended') = ("agent_result" IS NOT NULL)),
	CONSTRAINT "runs_pr_state_iff_ended" CHECK(("state" = 'ended') = ("pr_state" IS NOT NULL)),
	CONSTRAINT "runs_later_pr_state_ended" CHECK("later_pr_state" IS NULL OR "state" = 'ended'),
	CONSTRAINT "runs_ending_signal_while_active" CHECK("ending_signal_since" IS NULL OR "state" IN ('running', 'waiting-for-input')),
	CONSTRAINT "runs_late_signal" CHECK("late_signal" IN ('report', 'question', 'permission', 'human-check', 'live')),
	CONSTRAINT "runs_late_signal_at" CHECK(("late_signal" IS NULL) = ("late_signal_at" IS NULL)),
	CONSTRAINT "runs_late_signal_ended" CHECK("late_signal" IS NULL OR "state" = 'ended')
);
--> statement-breakpoint
INSERT INTO `__new_runs`(`id`, `tracker_connection_id`, `ticket_key`, `ticket_title`, `workspace_id`, `tracker_project_id`, `runner_project_id`, `kind`, `team_name`, `swarm_max_agents`, `swarm_max_total`, `swarm_hours`, `swarm_idle_minutes`, `agent_id`, `model`, `worktree_name`, `branch`, `state`, `runner_id`, `assigned_at`, `started_at`, `ended_at`, `worktree_ref`, `agent_ref`, `start_requested_at`, `start_failures`, `start_error`, `agent_result`, `pr_state`, `pr_read_error`, `runner_unreached`, `report_body`, `agent_brief`, `runner_chosen`, `ticket_priority`, `blockers_read_at`, `blockers_read_failed`, `wait_skipped_at`, `continued_from_run_id`, `continue_message`, `continue_place`, `agent_check`, `agent_stop_requested_at`, `pr_id`, `pr_display_id`, `pr_url`, `pr_ci_state`, `pr_checked_at`, `pr_signals`, `pr_signals_read_at`, `pr_opened_at`, `pr_merged_at`, `later_pr_state`, `later_pr_state_at`, `worktree_removed_at`, `worktree_kept`, `worktree_remove_requested_at`, `tracker_state_set_at`, `merged_state_set_at`, `tracker_comment_id`, `tracker_commented_at`, `unreachable_since`, `ending_signal_since`, `late_signal`, `late_signal_at`, `paused_since`, `paused_ms`, `pause_source`, `last_log`, `todo_settled_at`) SELECT `id`, `tracker_connection_id`, `ticket_key`, `ticket_title`, `workspace_id`, `tracker_project_id`, `runner_project_id`, `kind`, `team_name`, `swarm_max_agents`, `swarm_max_total`, `swarm_hours`, `swarm_idle_minutes`, `agent_id`, `model`, `worktree_name`, `branch`, `state`, `runner_id`, `assigned_at`, `started_at`, `ended_at`, `worktree_ref`, `agent_ref`, `start_requested_at`, `start_failures`, `start_error`, `agent_result`, `pr_state`, `pr_read_error`, `runner_unreached`, `report_body`, `agent_brief`, `runner_chosen`, `ticket_priority`, `blockers_read_at`, `blockers_read_failed`, `wait_skipped_at`, `continued_from_run_id`, `continue_message`, `continue_place`, `agent_check`, `agent_stop_requested_at`, `pr_id`, `pr_display_id`, `pr_url`, `pr_ci_state`, `pr_checked_at`, `pr_signals`, `pr_signals_read_at`, `pr_opened_at`, `pr_merged_at`, `later_pr_state`, `later_pr_state_at`, `worktree_removed_at`, `worktree_kept`, `worktree_remove_requested_at`, `tracker_state_set_at`, `merged_state_set_at`, `tracker_comment_id`, `tracker_commented_at`, `unreachable_since`, `ending_signal_since`, `late_signal`, `late_signal_at`, `paused_since`, `paused_ms`, `pause_source`, `last_log`, `todo_settled_at` FROM `runs`;--> statement-breakpoint
DROP TABLE `runs`;--> statement-breakpoint
ALTER TABLE `__new_runs` RENAME TO `runs`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE UNIQUE INDEX `notification_events_seq` ON `notification_events` (`seq`);--> statement-breakpoint
CREATE UNIQUE INDEX `notification_events_open_cause` ON `notification_events` (`cause`) WHERE "notification_events"."resolved_at" IS NULL;--> statement-breakpoint
CREATE INDEX `notification_events_resolved` ON `notification_events` (`resolved_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `runs_one_active_per_ticket` ON `runs` (`tracker_connection_id`,`ticket_key`) WHERE "runs"."state" <> 'ended';--> statement-breakpoint
CREATE INDEX `runs_ticket` ON `runs` (`tracker_connection_id`,`ticket_key`,`assigned_at`);--> statement-breakpoint
CREATE INDEX `runs_state` ON `runs` (`state`,`assigned_at`);--> statement-breakpoint
CREATE INDEX `runs_workspace` ON `runs` (`workspace_id`,`assigned_at`);--> statement-breakpoint
CREATE INDEX `runs_continued_from` ON `runs` (`continued_from_run_id`);