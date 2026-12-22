import { showToast } from "@ganger/ui";
import { useEffect, useRef, useState } from "react";
import { useTranslations } from "use-intl";
import type { PanelRun } from "@ganger/app/home/load";
import type { DashboardActions } from "./mutations";
import { RunSheet, useSheetControl } from "./run-sheet";
import type { SheetSentHandler } from "./run-sheet";
import type { SheetMode } from "./run-card";
import { initialSheetTab, opensAnswer } from "./sheet-tabs";
import type { SheetTab } from "./sheet-tabs";

interface HeldPanel {
  panel: PanelRun;
  mode: SheetMode;
  tab: SheetTab;
  closed: boolean;
  opening: number;
}

export interface PanelRunSheetProps {
  selectedId: string | undefined;
  panelRun?: PanelRun | null | undefined;
  actions: DashboardActions;
  onOpen: (runId: string) => void;
  runHref: (runId: string) => string;
  returnFocus: () => HTMLElement | null;
  onClose: () => void;
}

export function PanelRunSheet({
  selectedId,
  panelRun,
  actions,
  onOpen,
  runHref,
  returnFocus,
  onClose,
}: PanelRunSheetProps) {
  const t = useTranslations("home");
  const loaded = panelRun != null && panelRun.run.id === selectedId ? panelRun : null;
  const [held, setHeld] = useState<HeldPanel | null>(null);
  const liveOpening = useRef<number | null>(null);
  if (loaded !== null) {
    if (held === null || held.closed || held.panel.run.id !== loaded.run.id) {
      const mode: SheetMode = opensAnswer(loaded.run) ? "answer" : "summary";
      setHeld({
        panel: loaded,
        mode,
        tab: initialSheetTab(loaded.run, mode),
        closed: false,
        opening: (held?.opening ?? 0) + 1,
      });
    } else if (held.panel !== loaded) {
      setHeld({ ...held, panel: loaded });
    }
  } else if (held !== null && !held.closed) {
    setHeld({ ...held, closed: true });
  }
  const open = loaded !== null;
  const opening = held?.opening ?? 0;
  useEffect(() => {
    liveOpening.current = open ? opening : null;
  }, [open, opening]);
  const onControl = useSheetControl(actions.onControl);
  const onSent: SheetSentHandler = (run, sent) => {
    const showing = liveOpening.current === opening;
    if (sent === "answered" && showing) return;
    showToast(t(`sheetSent.${sent}`, { key: run.ticketKey }));
    if (showing) onClose();
  };
  return (
    <RunSheet
      target={
        held === null ? null : { run: held.panel.run, tagged: held.panel.tagged, mode: held.mode }
      }
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      finalFocus={returnFocus}
      tab={held?.tab ?? "run"}
      onTabChange={(tab) => setHeld((current) => (current === null ? null : { ...current, tab }))}
      onAnswer={actions.onAnswer}
      onHumanCheck={actions.onHumanCheck}
      onDeny={actions.onDeny}
      onSent={onSent}
      onControl={onControl}
      onMerge={actions.onMerge}
      onLoadCommits={actions.onLoadCommits}
      onLoadInputHistory={actions.onLoadInputHistory}
      onLoadTimeline={actions.onLoadTimeline}
      onClearTodo={actions.onClearTodo}
      onCancel={actions.onCancel}
      detailLink={{ href: (run) => runHref(run.id), onOpen: (run) => onOpen(run.id) }}
    />
  );
}
