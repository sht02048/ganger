import * as stylex from "@stylexjs/stylex";
import { InfoTip, SettingsGroup, SettingsRow, SettingsSection } from "@ganger/ui";
import { breakpoints, size } from "@ganger/ui/tokens.stylex";
import {
  SWARM_LABEL_NAME,
  SWARM_LIMITS_PROBLEMS,
  checkSwarmLimits,
  findLabelNamed,
} from "@ganger/core";
import type { SwarmLimits, SwarmLimitsProblem } from "@ganger/core";
import type { ConnectionLabel } from "@ganger/app/settings/model";
import { useId } from "react";
import { useTranslations } from "use-intl";
import { EditableRow } from "./editable-row";
import { StartLabelPicker } from "./label-picker";
import type { SettingsActions } from "./settings-screen";

type SwarmActions = Pick<
  SettingsActions,
  "saveSwarm" | "saveLabel" | "createLabel" | "reloadFromTracker"
>;

interface LimitProps {
  ws: string;
  limits: SwarmLimits;
  actions: SwarmActions;
}

export function WorkspaceSwarmSection({
  ws,
  limits,
  labels,
  actions,
}: LimitProps & { labels: ReadonlyArray<ConnectionLabel> }) {
  const t = useTranslations("settings.swarm");
  return (
    <SettingsSection id="workspace-swarm" title={t("title")}>
      <SettingsGroup>
        {labels.map((label) => (
          <SwarmLabelRow
            key={label.connection.id}
            ws={ws}
            label={label}
            only={labels.length === 1}
            actions={actions}
          />
        ))}
        <LimitRow ws={ws} limits={limits} actions={actions} limit="maxAgents" />
        <LimitRow ws={ws} limits={limits} actions={actions} limit="maxTotal" />
        <LimitRow ws={ws} limits={limits} actions={actions} limit="hours" />
        <LimitRow ws={ws} limits={limits} actions={actions} limit="idleMinutes" />
      </SettingsGroup>
    </SettingsSection>
  );
}

function SwarmLabelRow({
  ws,
  label,
  only,
  actions,
}: {
  ws: string;
  label: ConnectionLabel;
  only: boolean;
  actions: SwarmActions;
}) {
  const t = useTranslations("settings.swarm");
  const settings = useTranslations("settings");
  const labelId = useId();
  const connection = label.connection.name;
  const name = only ? t("label") : t("labelOf", { connection });
  const fallback = fallbackLabelState(label);
  return (
    <StartLabelPicker
      ws={ws}
      label={label}
      use="swarm"
      actions={actions}
      selectLabel={t("labelSelect", { connection })}
      showReload={false}
      layout={({ picker, status }) => (
        <SettingsRow
          label={name}
          labelId={labelId}
          info={
            <InfoTip
              label={settings("infoLabel", { label: name })}
              content={t("labelInfo", { name: SWARM_LABEL_NAME })}
            />
          }
          {...(fallback === null ? {} : { detail: t(fallback, { name: SWARM_LABEL_NAME }) })}
          wideControl
          status={status}
          control={<span {...stylex.props(styles.select)}>{picker}</span>}
        />
      )}
    />
  );
}

function fallbackLabelState(
  label: ConnectionLabel,
): "labelDefault" | "labelMissing" | "labelTaken" | "labelUnread" | null {
  if (label.swarmLabelId !== null) return null;
  if (!label.labels.ok) return "labelUnread";
  const named = findLabelNamed(label.labels.items, SWARM_LABEL_NAME);
  if (named === null) return "labelMissing";
  const taken =
    named.id === label.labelId || label.repoLabels.some((repo) => repo.labelId === named.id);
  return taken ? "labelTaken" : "labelDefault";
}

const LIMIT_TEXT = {
  maxAgents: {
    label: "maxAgents",
    info: "maxAgentsInfo",
    unit: "agentsUnit",
    value: "agentsValue",
  },
  maxTotal: { label: "maxTotal", info: "maxTotalInfo", unit: "agentsUnit", value: "agentsValue" },
  hours: { label: "hours", info: "hoursInfo", unit: "hoursUnit", value: "hoursValue" },
  idleMinutes: { label: "idle", info: "idleInfo", unit: "idleUnit", value: "idleValue" },
} as const;

function LimitRow({
  ws,
  limits: current,
  actions,
  limit,
}: LimitProps & { limit: keyof SwarmLimits }) {
  const t = useTranslations("settings.swarm");
  const settings = useTranslations("settings");
  const text = LIMIT_TEXT[limit];
  const label = t(text.label);
  const saved = current[limit];
  const problemText = (problem: SwarmLimitsProblem, limits: SwarmLimits) =>
    t(`problem.${problem}`, { maxAgents: limits.maxAgents, maxTotal: limits.maxTotal });
  const problemOf = (value: string) => {
    const limits = { ...current, ...limitChange(limit, value) };
    const problem = checkSwarmLimits(limits);
    return problem === null ? null : problemText(problem, limits);
  };
  return (
    <EditableRow
      editId={`workspace-swarm-${limit}`}
      label={label}
      info={<InfoTip label={settings("infoLabel", { label })} content={t(text.info)} />}
      value={saved === null ? t("hoursNone") : t(text.value, { count: saved })}
      input={{ kind: "number", unit: t(text.unit) }}
      initial={saved === null ? "" : String(saved)}
      validate={problemOf}
      describeError={(reason) => {
        const problem = SWARM_LIMITS_PROBLEMS.find((known) => known === reason);
        return problem === undefined ? null : problemText(problem, current);
      }}
      save={(value) => actions.saveSwarm({ ws, limits: limitChange(limit, value) })}
    />
  );
}

function limitChange(limit: keyof SwarmLimits, text: string): Partial<SwarmLimits> {
  const trimmed = text.trim();
  if (limit === "hours" && trimmed === "") return { hours: null };
  return { [limit]: /^\d+$/u.test(trimmed) ? Number(trimmed) : Number.NaN };
}

const styles = stylex.create({
  select: {
    display: "flex",
    width: { default: size.settingsControlWidth, [breakpoints.settingsRowStacked]: "100%" },
    minWidth: 0,
  },
});
