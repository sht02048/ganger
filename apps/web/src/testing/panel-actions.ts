import type { DashboardActions } from "../home/mutations";

const resolved = () => Promise.resolve();

export const noPanelActions: DashboardActions = {
  onAnswer: resolved,
  onHumanCheck: resolved,
  onDeny: resolved,
  onControl: () => Promise.resolve("requested"),
  onMerge: () => Promise.resolve({ ok: true, replayed: false }),
  onLoadCommits: () => Promise.resolve(null),
  onLoadInputHistory: () => Promise.resolve(null),
  onLoadTimeline: () => Promise.resolve(null),
  onClearTodo: resolved,
  onCancel: resolved,
};
