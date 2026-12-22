export const LOG_EVENTS = {
  "process.started": "process started",
  "process.stopping": "process is stopping",
  "process.stopped": "process stopped",
  "process.stop_failed": "could not stop cleanly",
  "process.crashed": "process crashed",
  "process.alive": "process is alive",
  "log.rotate_failed": "could not rotate a log file",

  "supervisor.child_exited": "a server process exited",
  "supervisor.ssh_key_failed": "could not prepare the ssh key",
  "supervisor.keep_awake_failed": "could not keep this computer awake",

  "request.rejected": "rejected a request",
  "browser.error": "the browser reported an error",
  "diagnostics.created": "created a diagnostics bundle",
  "change_events.prune_failed": "could not prune change events",
  "change_events.read_failed": "could not read change events",

  "webhook.received": "handled a tracker webhook",
  "webhook.rejected": "rejected a tracker webhook",
  "webhook.failed": "could not handle a tracker webhook",

  "worker.tick": "finished a tick",
  "worker.tick_failed": "tick failed",
  "worker.web_requests_failed": "could not process web requests",
  "notifications.sync_failed": "could not sync notification events",
  "push.address_invalid": "expo reported a device push address as invalid",
  "push.ticket_failed": "expo refused a push message",
  "push.send_failed": "could not send push messages",
  "push.receipt_failed": "expo reported a push message as undelivered",
  "push.receipt_check_failed": "could not check push receipts",
  "push.url_invalid": "ignored an invalid expo push address setting",
  "worker.log_tail_failed": "could not read a log tail",

  "run.assigned": "assigned a ticket to a run",
  "run.bulk_assign_failed": "could not assign one ticket of a bulk assignment",
  "run.continued": "started a new run that continues an ended run",
  "run.merge_human_check_answer_failed":
    "merged a run's pull request but could not answer the run's Human Check",
  "run.agent_check_failed": "could not check whether an ended run's agent is still alive",
  "run.runner_chosen": "chose a runner for a queued run",
  "run.state_changed": "changed run state",
  "run.ending_signal_seen":
    "saw the run's agent look gone; keeping the run open while the signal lasts",
  "run.ending_signal_cleared": "the signal that the run's agent was gone went away",
  "run.revived":
    "an ended run's agent showed up again within the revive window; the run is running again",
  "run.late_signal":
    "an ended run's agent showed up again after a newer run of the ticket was assigned; recorded once for the newer run",
  "run.state_change_failed": "could not change run state",
  "run.write_failed": "could not write run",
  "run.watch_failed": "could not watch run",
  "run.runner_missing": "run's runner is not registered",
  "run.start_failed": "could not start run",
  "run.lookup_failed": "could not look up a started run",
  "run.cancel_lookup_failed": "could not look up a started run to cancel",
  "run.cancel_runner_missing": "canceling a queued run whose runner is not registered",
  "run.blockers_read_failed": "could not read a queued run's blocking tickets",
  "run.blockers_refresh_failed": "could not refresh blocking tickets",
  "run.last_log_failed": "could not read the last log of an ending run",
  "run.answer_failed": "could not send an answer",
  "run.denial_failed": "could not send a permission denial",
  "run.follow_up_failed": "could not follow up a run",
  "run.tracker_update_failed": "could not update the tracker",
  "run.pr_poll_failed": "could not poll the run's pull request",
  "run.pr_read_failed":
    "could not read the run's pull request; ending or keeping the run without it",
  "run.result_comment_failed": "could not comment the run result",
  "run.worktree_follow_up_failed": "could not follow up the run's worktree",
  "run.worktree_remove_failed": "could not remove a worktree",
  "run.worktree_kept": "kept a worktree that has work not on the remote",
  "run.worktree_check_failed": "could not check a worktree for unsaved work; keeping it",
  "run.worktree_check_unreachable":
    "could not reach the runner to check a worktree for unsaved work; checking again next tick",
  "run.ticket_missing": "run's ticket was not found in the tracker",
  "run.ticket_missing_skip_updates":
    "run's ticket was not found in the tracker; skipping tracker updates",
  "run.tracker_connection_missing": "run's tracker connection is not registered",
  "run.code_host_missing": "no code host reads the run's project; recording no pull request",
  "run.code_host_adapter_failed": "could not create code host adapter",
  "run.mailbox_failed": "could not prepare the runner's mailbox",

  "agent_message.read_failed": "could not read pending agent messages",
  "agent_message.send_failed": "could not send a message to the agent",
  "agent_message.follow_up_not_stopped": "could not stop the follow-up worker Orca started",
  "run_control.read_failed": "could not read run control requests",
  "run_control.apply_failed": "could not apply a run control request",
  "run_control.record_failed": "could not record a run control change",
  "run_control.ticket_read_failed": "could not read the ticket for a restarted agent",

  "runner.call": "called the runner",
  "runner.online_changed": "runner went online or offline",
  "runner.check_failed": "could not check runner",
  "runner.check_record_failed": "could not record runner check",
  "runner.check_result_write_failed": "could not write a runner check result",
  "runner.check_request_failed": "could not check a runner on request",
  "runner.projects_failed": "could not list runner projects",
  "runner.removed_worktrees_failed": "could not confirm removed worktrees",
  "runner.kept_worktree_check_failed": "could not check whether a kept worktree still exists",
  "runner.provider_usage_failed": "could not read runner provider usage",
  "runner.mail_window_short": "could not read a run's mail back to its start",
  "runner.poll_cycle_failed": "could not start a runner's poll cycle",

  "auto_assign.failed": "could not assign automatically",
  "auto_assign.ticket_failed": "could not assign ticket automatically",
  "auto_assign.labeled_ticket_failed": "could not assign a labeled ticket",
  "auto_assign.list_labeled_failed": "could not list labeled tickets",
  "auto_assign.tracker_reads_mark_failed": "could not mark tracker reads changed",
  "auto_assign.connections_read_failed": "could not read tracker connections",
  "auto_assign.tracker_adapter_failed": "could not create tracker adapter",
  "tracker_event.process_failed": "could not process tracker event",
} as const;

export type LogEvent = keyof typeof LOG_EVENTS;

export function messageOf(event: LogEvent): string {
  return LOG_EVENTS[event];
}
