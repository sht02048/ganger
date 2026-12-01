import { StyleSheet, View } from "react-native";

import { ActionList, LinkTile, Sheet, StatusPill } from "../design/components";
import type { ListItem } from "../design/components";
import { Text } from "../design/text";
import { space } from "../design/tokens";
import { t } from "../i18n";
import type { DashboardRun } from "./model";
import { detailOf, runMenuGroups, statusOf, timeOf } from "./run-card";
import type { RunMenuAction } from "./run-card";

export type CardSheetAction = RunMenuAction | "detail";

function prCaption(run: DashboardRun): string {
  if (run.state !== "ended") return t("cardSheet.prCaption");
  const state = run.todoCleared === "pr-merged" ? "merged" : run.prState;
  switch (state) {
    case "open":
    case "merged":
    case "closed":
      return t(`runDetail.prStateChip.${state}`);
    case "none":
    case "unknown":
      return t("cardSheet.prCaption");
  }
}

function listItemsOf(
  actions: ReadonlyArray<RunMenuAction>,
  choose: (action: CardSheetAction) => void,
): ListItem[] {
  const items: ListItem[] = [
    {
      key: "detail",
      label: t("cardSheet.detail"),
      chevron: true,
      onPress: () => choose("detail"),
    },
  ];
  if (actions.includes("retry")) {
    items.push({ key: "retry", label: t("card.retry"), onPress: () => choose("retry") });
  }
  if (actions.includes("clear-todo")) {
    items.push({
      key: "clear-todo",
      label: t("actions.menu.clearTodo"),
      hint: t("cardSheet.clearTodoHint"),
      separator: t("card.metaSeparator"),
      onPress: () => choose("clear-todo"),
    });
  }
  return items;
}

export function RunEyebrow({ run }: { run: DashboardRun }) {
  const status = statusOf(run);
  const time = timeOf(run);
  return (
    <View style={styles.eyebrow}>
      <Text variant="meta">{run.ticketKey}</Text>
      <StatusPill status={status} label={t(`status.${status}`)} />
      {time === null ? null : <Text variant="meta">{t("cardSheet.time", { time })}</Text>}
    </View>
  );
}

export function RunCardSheet({
  run,
  visible,
  onChoose,
  onClose,
  onDismiss,
}: {
  run: DashboardRun;
  visible: boolean;
  onChoose: (action: CardSheetAction) => void;
  onClose: () => void;
  onDismiss: () => void;
}) {
  const actions = runMenuGroups(run).flat();
  const detail = detailOf(run);
  const pr = actions.includes("open-pr") ? run.pullRequest : null;
  return (
    <Sheet
      visible={visible}
      title={run.ticketTitle ?? run.ticketKey}
      eyebrow={<RunEyebrow run={run} />}
      closeLabel={t("common.close")}
      onClose={onClose}
      onDismiss={onDismiss}
    >
      {detail === null ? null : (
        <Text variant="body" numberOfLines={1}>
          {detail}
        </Text>
      )}
      <View style={styles.tiles}>
        <LinkTile
          mark="linear"
          title={t("cardSheet.ticketTile")}
          caption={run.ticketKey}
          accessibilityLabel={t("cardSheet.ticketTileLabel", { key: run.ticketKey })}
          onPress={() => onChoose("open-ticket")}
        />
        {pr === null ? null : (
          <LinkTile
            mark="github"
            title={t("card.pullRequest", { pr: pr.displayId })}
            caption={prCaption(run)}
            accessibilityLabel={t("runDetail.prLinkLabel", { pr: pr.displayId })}
            onPress={() => onChoose("open-pr")}
          />
        )}
      </View>
      <ActionList items={listItemsOf(actions, onChoose)} />
      {actions.includes("cancel") ? (
        <ActionList
          items={[
            {
              key: "cancel",
              label: t("actions.menu.cancel"),
              tone: "problem",
              onPress: () => onChoose("cancel"),
            },
          ]}
        />
      ) : null}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  eyebrow: { flexDirection: "row", alignItems: "center", gap: space.s2 },
  tiles: { flexDirection: "row", gap: space.s2 },
});
