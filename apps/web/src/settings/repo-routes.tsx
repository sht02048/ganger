import * as stylex from "@stylexjs/stylex";
import {
  Chip,
  Menu,
  MenuItem,
  MoreIcon,
  PickerPopover,
  Select,
  Text,
  VisuallyHidden,
} from "@ganger/ui";
import type { PickerGroup, SelectOption } from "@ganger/ui";
import { size, space } from "@ganger/ui/tokens.stylex";
import { useEffect, useId, useRef, useState, type ReactNode, type Ref } from "react";
import { useTranslations } from "use-intl";
import type { BoundProject, RunnerProjectChoice } from "@ganger/app/settings/model";
import { labelOwner, type MappingDraft, type RepoDraft } from "./mapping-draft";
import { otherUsersOf, repoPicksOf } from "./repo-picks";
import { SaveStatusText } from "./save-status-text";
import type { SaveStatus } from "./synced-save";

const NO_LABEL = "\u0000none";
const SIMILAR_GROUP = "\u0000similar";
const NO_OWNER_GROUP = "\u0000other";

export function RepoAdd({
  bound,
  runnerProjects,
  draft,
  describedBy,
  holderRef,
  renderRunnersLink,
  onPick,
}: {
  bound: BoundProject;
  runnerProjects: ReadonlyArray<RunnerProjectChoice>;
  draft: MappingDraft;
  describedBy?: string;
  holderRef: Ref<HTMLSpanElement>;
  renderRunnersLink?: ((props: { children: ReactNode }) => ReactNode) | undefined;
  onPick: (repoId: string) => void;
}) {
  const t = useTranslations("settings.mapping");
  if (runnerProjects.length === 0) return null;
  const addable = runnerProjects.filter((p) => !draft.repos.some((repo) => repo.id === p.id));
  const picks = repoPicksOf(bound.project.name, addable);
  const self = { connection: bound.connection.id, projectId: bound.project.id };
  const option = (repo: RunnerProjectChoice) => {
    const users = otherUsersOf(repo, self);
    const detail = [
      repo.github === null ? null : `${repo.github.owner}/${repo.github.name}`,
      repo.runners.join(", "),
      users.length === 0 ? null : t("usedBy", { projects: users.join(", ") }),
    ]
      .filter((part) => part !== null && part !== "")
      .join(" · ");
    return {
      value: repo.id,
      label: repo.name,
      detail,
      keywords: repo.github === null ? [] : [repo.github.owner, repo.github.name],
    };
  };
  const groups: PickerGroup[] = [
    { id: SIMILAR_GROUP, label: t("pickSimilar"), options: picks.similar.map(option) },
    ...picks.owners.map((group) => ({
      id: group.owner ?? NO_OWNER_GROUP,
      label: group.owner ?? t("pickOtherOwner"),
      options: group.repos.map(option),
    })),
  ];
  const first = draft.repos.length === 0;
  return (
    <span ref={holderRef} {...stylex.props(styles.add)}>
      <PickerPopover
        trigger={first ? t("addFirst") : t("add")}
        label={
          first
            ? t("addFirstLabel", { project: bound.project.name })
            : t("addLabel", { project: bound.project.name })
        }
        {...(describedBy === undefined ? {} : { describedBy })}
        searchLabel={t("pickSearchLabel")}
        searchPlaceholder={t("pickSearch")}
        groups={groups}
        empty={t("pickEmpty")}
        {...(renderRunnersLink === undefined
          ? {}
          : {
              footer: (
                <>
                  <Text variant="meta">{t("pickMissing")}</Text>
                  {renderRunnersLink({ children: t("pickToRunners") })}
                </>
              ),
            })}
        onPick={onPick}
      />
    </span>
  );
}

export interface RepoRouteRow {
  repo: RepoDraft;
  name: string;
  github: string | null;
  status: SaveStatus;
  failureLine: ReactNode;
  rowRef: (node: HTMLDivElement | null) => void;
  actionRef: (node: HTMLSpanElement | null) => void;
  onLabel: (labelId: string | null) => void;
  onMakeDefault: () => void;
  onRemove: () => void;
}

export function routeOrder(repos: ReadonlyArray<RepoDraft>): RepoDraft[] {
  return [...repos.filter((repo) => !repo.isDefault), ...repos.filter((repo) => repo.isDefault)];
}

export function RepoRoutes({ count, children }: { count: number; children: ReactNode }) {
  const t = useTranslations("settings.mapping");
  if (count === 0) return null;
  return (
    <div role="table" aria-label={t("routesTitle")} {...stylex.props(styles.table)}>
      <div role="row" {...stylex.props(styles.row, styles.headRow)}>
        <span role="columnheader">
          <Text variant="meta">{t("routeFrom")}</Text>
        </span>
        <span aria-hidden="true" />
        <span role="columnheader">
          <Text variant="meta">{t("routeTo")}</Text>
        </span>
        <span role="columnheader">
          <VisuallyHidden>{t("rowActions")}</VisuallyHidden>
        </span>
      </div>
      {children}
    </div>
  );
}

function RouteRow({ row }: { row: RepoRouteRow & Partial<LabelContext> }) {
  const t = useTranslations("settings.mapping");
  const { repo, name } = row;
  return (
    <div ref={row.rowRef} role="row" {...stylex.props(styles.block)}>
      <div {...stylex.props(styles.row)}>
        <span role="cell" {...stylex.props(styles.from)}>
          {repo.isDefault ? <Text variant="ui">{t("otherTickets")}</Text> : (row.labelCell ?? null)}
        </span>
        <span aria-hidden="true">
          <Text variant="meta">→</Text>
        </span>
        <span role="cell" {...stylex.props(styles.to)}>
          <span {...stylex.props(styles.repoName)}>
            <Text variant="ui" tone="strong" mono wrap="anywhere">
              {name}
            </Text>
            {repo.isDefault ? <Chip strong>{t("default")}</Chip> : null}
            <SaveStatusText status={row.status} />
          </span>
          {row.github === null ? null : (
            <Text variant="meta" mono wrap="anywhere">
              {row.github}
            </Text>
          )}
        </span>
        <span role="cell" ref={row.actionRef} {...stylex.props(styles.menu)}>
          {repo.isDefault ? null : (
            <Menu variant="icon" label={t("rowMenu", { repo: name })} trigger={<MoreIcon />}>
              {row.labelMenuItem}
              <MenuItem value="default" onSelect={row.onMakeDefault}>
                {t("makeDefault")}
              </MenuItem>
              <MenuItem value="remove" tone="danger" onSelect={row.onRemove}>
                {t("remove")}
              </MenuItem>
            </Menu>
          )}
        </span>
      </div>
      {row.below}
      {row.failureLine}
    </div>
  );
}

interface LabelContext {
  labelCell: ReactNode;
  labelMenuItem: ReactNode;
  below: ReactNode;
}

export function useRouteLabel({
  repo,
  name,
  draft,
  bound,
  autoAssignLabelId,
  nameOf,
  labelName,
  onLabel,
}: {
  repo: RepoDraft;
  name: string;
  draft: MappingDraft;
  bound: BoundProject;
  autoAssignLabelId: string | null;
  nameOf: (id: string) => string;
  labelName: (id: string) => string;
  onLabel: (labelId: string | null) => void;
}): LabelContext {
  const t = useTranslations("settings.mapping");
  const goneId = useId();
  const hintId = useId();
  const [editing, setEditing] = useState(false);
  const selectRef = useRef<HTMLSpanElement>(null);
  const [focusSelect, setFocusSelect] = useState(false);
  useEffect(() => {
    if (!focusSelect) return;
    selectRef.current?.querySelector("button")?.focus();
    setFocusSelect(false);
  }, [focusSelect, editing]);
  if (repo.isDefault) return { labelCell: null, labelMenuItem: null, below: null };
  const labels = (bound.labels.ok ? bound.labels.items : []).filter(
    (label) => label.id !== autoAssignLabelId,
  );
  const isAutoAssign = repo.labelId !== null && repo.labelId === autoAssignLabelId;
  const known = repo.labelId === null || isAutoAssign || labels.some((l) => l.id === repo.labelId);
  const gone = !known && bound.labels.ok;
  const options: SelectOption[] = [
    { value: NO_LABEL, label: t("noLabel") },
    ...labels.map((label): SelectOption => {
      const owner = labelOwner(draft, label.id, repo.id);
      return owner === null
        ? { value: label.id, label: label.name }
        : {
            value: label.id,
            label: t("labelUsed", { label: label.name, repo: nameOf(owner) }),
            disabled: true,
          };
    }),
    ...(repo.labelId !== null && isAutoAssign
      ? [{ value: repo.labelId, label: t("labelAutoAssign") }]
      : []),
    ...(repo.labelId !== null && !known
      ? [{ value: repo.labelId, label: bound.labels.ok ? t("labelMissing") : t("labelUnread") }]
      : []),
  ];
  const showSelect = editing || repo.labelId === null || gone || isAutoAssign;
  const describedBy = [gone || isAutoAssign ? goneId : null, repo.labelId === null ? hintId : null]
    .filter((id) => id !== null)
    .join(" ");
  const labelCell = showSelect ? (
    <span ref={selectRef} {...stylex.props(styles.labelSelect)}>
      <Select
        aria-label={t("repoLabel", { repo: name })}
        {...(describedBy === "" ? {} : { "aria-describedby": describedBy })}
        options={options}
        value={repo.labelId}
        placeholder={t("labelPlaceholder")}
        onValueChange={(value) => {
          setEditing(false);
          onLabel(value === NO_LABEL ? null : value);
        }}
      />
      {repo.labelId === null ? (
        <Text variant="meta" id={hintId}>
          {t("pickLabelHint")}
        </Text>
      ) : null}
    </span>
  ) : (
    <Text variant="ui">{t("labelRoute", { label: labelName(repo.labelId ?? "") })}</Text>
  );
  return {
    labelCell,
    labelMenuItem:
      repo.labelId === null || showSelect ? null : (
        <MenuItem
          value="label"
          onSelect={() => {
            setEditing(true);
            setFocusSelect(true);
          }}
        >
          {t("changeLabel")}
        </MenuItem>
      ),
    below: (
      <>
        {gone || isAutoAssign ? (
          <Text variant="ui" as="p" tone="problem" id={goneId}>
            {isAutoAssign ? t("labelIsAutoAssign") : t("labelGone")}
          </Text>
        ) : null}
      </>
    ),
  };
}

export function LabeledRouteRow(
  props: RepoRouteRow & {
    draft: MappingDraft;
    bound: BoundProject;
    autoAssignLabelId: string | null;
    nameOf: (id: string) => string;
    labelName: (id: string) => string;
  },
) {
  const label = useRouteLabel(props);
  return <RouteRow row={{ ...props, ...label }} />;
}

const styles = stylex.create({
  add: { display: "inline-flex" },
  table: { display: "flex", flexDirection: "column", gap: space.s1, minWidth: 0 },
  headRow: { paddingBottom: space.s1 },
  block: {
    display: "flex",
    flexDirection: "column",
    gap: space.s1,
    minWidth: 0,
    paddingBlock: space.s2,
  },
  row: {
    display: "grid",
    gridTemplateColumns: `minmax(0, 2fr) auto minmax(0, 3fr) ${size.iconButton}`,
    alignItems: "center",
    columnGap: space.s3,
    minWidth: 0,
  },
  from: { display: "flex", flexDirection: "column", gap: space.s1, minWidth: 0 },
  labelSelect: { display: "flex", flexDirection: "column", gap: space.s1, minWidth: 0 },
  to: { display: "flex", flexDirection: "column", gap: space.px2, minWidth: 0 },
  repoName: { display: "inline-flex", flexWrap: "wrap", alignItems: "center", gap: space.s2 },
  menu: { display: "inline-flex", justifyContent: "flex-end" },
});
