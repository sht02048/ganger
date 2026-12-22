import * as stylex from "@stylexjs/stylex";
import { queryOptions, useQueries, useQueryClient } from "@tanstack/react-query";
import type { QueryClient } from "@tanstack/react-query";
import { Button, Disclosure, Input, ProblemCallout, Spinner, Text } from "@ganger/ui";
import { space } from "@ganger/ui/tokens.stylex";
import { useEffect, useId, useRef, useState } from "react";
import { useTranslations } from "use-intl";
import type {
  ConnectionProjects,
  TrackerProjectList,
  WorkspaceSettings,
} from "@ganger/app/settings/model";
import { readTrackerProjectsFresh } from "../server/settings-functions";
import {
  hasAddable,
  teamGroupsOf,
  teamsFold,
  type CandidateView,
} from "./project-candidates-model";
import { OWN_ERRORS_META } from "../change-events/subscription";
import { trackerProjectsQuery } from "./settings-query";
import { SubmitError, useReason, useSubmit, type SettingsActions } from "./settings-screen";

export type AddProjectActions = Pick<SettingsActions, "addProject">;

export type ReadProjects = (connectionId: string) => Promise<TrackerProjectList | null>;

export type CandidateRead = { kind: "reading" } | { kind: "read" } | { kind: "failed" };

const readFresh: ReadProjects = async (connectionId) =>
  (await readTrackerProjectsFresh({ data: { connection: connectionId } }))[0] ?? null;

class ConnectionNotRead extends Error {}

function withList(
  lists: ReadonlyArray<TrackerProjectList> | undefined,
  next: TrackerProjectList,
): TrackerProjectList[] {
  const others = (lists ?? []).filter((list) => list.connection !== next.connection);
  return [...others, next];
}

function freshProjectsQuery(
  queryClient: QueryClient,
  connectionId: string,
  read: ReadProjects,
  session: number,
) {
  return queryOptions({
    queryKey: ["tracker-projects-fresh", connectionId, session],
    queryFn: async () => {
      const list = await read(connectionId);
      if (list === null) throw new ConnectionNotRead(connectionId);
      queryClient.setQueryData(trackerProjectsQuery.queryKey, (current) => withList(current, list));
      return list;
    },
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    meta: OWN_ERRORS_META,
  });
}

export function useFreshProjectReads(
  connectionIds: ReadonlyArray<string>,
  read: ReadProjects = readFresh,
  session = 0,
): { readOf: (connectionId: string) => CandidateRead; reread: (connectionId: string) => void } {
  const queryClient = useQueryClient();
  const results = useQueries({
    queries: connectionIds.map((id) => freshProjectsQuery(queryClient, id, read, session)),
  });
  return {
    readOf: (connectionId) => {
      const result = results[connectionIds.indexOf(connectionId)];
      if (result === undefined) return { kind: "read" };
      if (result.isFetching) return { kind: "reading" };
      return result.isError ? { kind: "failed" } : { kind: "read" };
    },
    reread: (connectionId) => {
      void results[connectionIds.indexOf(connectionId)]?.refetch();
    },
  };
}

export function FreshProjectCandidates({
  workspace,
  actions,
  onAdded,
  readProjects,
  session = 0,
}: {
  workspace: WorkspaceSettings;
  actions: AddProjectActions;
  onAdded: (connectionId: string, projectId: string) => void;
  readProjects?: ReadProjects;
  session?: number;
}) {
  const reads = useFreshProjectReads(
    workspace.trackerProjects.map((group) => group.connection.id),
    readProjects,
    session,
  );
  return (
    <ProjectCandidates
      workspace={workspace}
      actions={actions}
      onAdded={onAdded}
      readOf={reads.readOf}
      onReread={reads.reread}
    />
  );
}

export function ProjectCandidates({
  workspace,
  actions,
  onAdded,
  readOf = () => ({ kind: "read" }),
  onReread = () => {},
}: {
  workspace: WorkspaceSettings;
  actions: AddProjectActions;
  onAdded: (connectionId: string, projectId: string) => void;
  readOf?: (connectionId: string) => CandidateRead;
  onReread?: (connectionId: string) => void;
}) {
  const t = useTranslations("settings.projects");
  const [query, setQuery] = useState("");
  return (
    <div role="group" aria-label={t("candidates")} {...stylex.props(styles.candidates)}>
      <Input
        type="search"
        aria-label={t("searchLabel")}
        placeholder={t("search")}
        value={query}
        onValueChange={setQuery}
        autoComplete="off"
      />
      {workspace.trackerProjects.map((group) => (
        <ConnectionCandidates
          key={group.connection.id}
          ws={workspace.general.id}
          group={group}
          query={query}
          read={readOf(group.connection.id)}
          actions={actions}
          onAdded={onAdded}
          onReread={() => onReread(group.connection.id)}
        />
      ))}
    </div>
  );
}

function ConnectionCandidates({
  ws,
  group,
  query,
  read,
  actions,
  onAdded,
  onReread,
}: {
  ws: string;
  group: ConnectionProjects;
  query: string;
  read: CandidateRead;
  actions: AddProjectActions;
  onAdded: (connectionId: string, projectId: string) => void;
  onReread: () => void;
}) {
  const t = useTranslations("settings.projects");
  const reason = useReason();
  const headingId = useId();
  const rereadRef = useRef<HTMLButtonElement>(null);
  const [focusReread, setFocusReread] = useState(false);
  const reading = read.kind === "reading";
  const connection = group.connection.name;
  const failure =
    read.kind === "failed"
      ? reason("unknown")
      : group.error === null
        ? null
        : group.error === "network"
          ? t("readFailedNetwork")
          : reason(group.error);
  useEffect(() => {
    if (!focusReread || reading) return;
    rereadRef.current?.focus();
    setFocusReread(false);
  }, [focusReread, reading]);
  const teams = teamGroupsOf(group, query);
  const fold = teamsFold(teams, query);
  return (
    <section aria-labelledby={headingId} {...stylex.props(styles.connection)}>
      <div {...stylex.props(styles.connectionHead)}>
        <Text variant="title" as="h3" id={headingId}>
          {t("groupTitle", { connection })}
        </Text>
        <Text variant="meta" role="status">
          {reading ? (
            <span {...stylex.props(styles.reading)}>
              <Spinner />
              {t("reading")}
            </span>
          ) : failure === null ? (
            t("readNow")
          ) : null}
        </Text>
      </div>
      {reading ? null : failure !== null ? (
        <ProblemCallout
          title={t("readFailed", { connection })}
          actions={
            <Button
              ref={rereadRef}
              aria-label={t("rereadLabel", { connection })}
              onClick={() => {
                setFocusReread(true);
                onReread();
              }}
            >
              {t("reread")}
            </Button>
          }
        >
          {failure}
        </ProblemCallout>
      ) : (
        <>
          {hasAddable(group) ? null : (
            <div {...stylex.props(styles.empty)}>
              <Text variant="ui" as="p">
                {t("noneToAdd")}
              </Text>
              <Text variant="meta" as="p">
                {t("createInTracker")}
              </Text>
            </div>
          )}
          {teams.length === 0 && hasAddable(group) ? (
            <Text variant="meta" as="p">
              {t("noMatch")}
            </Text>
          ) : null}
          {teams.map((team) => {
            const list = (
              <ul {...stylex.props(styles.candidateList)}>
                {team.candidates.map((candidate) => (
                  <CandidateItem
                    key={candidate.project.id}
                    ws={ws}
                    group={group}
                    candidate={candidate}
                    actions={actions}
                    onAdded={onAdded}
                  />
                ))}
              </ul>
            );
            const name = team.team === null ? t("noTeam") : t("team", { team: team.team.name });
            return fold && team.team !== null ? (
              <Disclosure
                key={team.team.id}
                flat
                summary={t("teamFolded", { team: team.team.name, count: team.candidates.length })}
              >
                {list}
              </Disclosure>
            ) : (
              <div key={team.team?.id ?? ""} {...stylex.props(styles.team)}>
                {teams.length === 1 && team.team === null ? null : (
                  <Text variant="meta" as="p">
                    {name}
                  </Text>
                )}
                {list}
              </div>
            );
          })}
        </>
      )}
    </section>
  );
}

function CandidateItem({
  ws,
  group,
  candidate,
  actions,
  onAdded,
}: {
  ws: string;
  group: ConnectionProjects;
  candidate: CandidateView;
  actions: AddProjectActions;
  onAdded: (connectionId: string, projectId: string) => void;
}) {
  const t = useTranslations("settings.projects");
  const submit = useSubmit();
  const nameId = useId();
  const { project, otherTeams } = candidate;
  const owner = project.owner;
  const meta = [
    otherTeams > 0 ? t("moreTeams", { count: otherTeams }) : null,
    owner.kind === "this"
      ? t("inThis")
      : owner.kind === "other"
        ? t("inOtherWorkspace", { workspace: owner.workspace.name })
        : null,
  ]
    .filter((part) => part !== null)
    .join(" · ");
  return (
    <li {...stylex.props(styles.candidate)}>
      <span {...stylex.props(styles.candidateText)}>
        <Text variant="ui" tone={owner.kind === "free" ? "strong" : "disabled"} id={nameId}>
          {project.name}
        </Text>
        <SubmitError state={submit.state} />
      </span>
      {meta === "" ? null : <Text variant="meta">{meta}</Text>}
      {owner.kind === "free" ? (
        <Button
          aria-label={t("addLabel", { project: project.name })}
          busy={{ active: submit.sending, label: t("adding") }}
          onClick={() =>
            submit.run(
              () =>
                actions.addProject({
                  ws,
                  connectionId: group.connection.id,
                  projectId: project.id,
                  name: project.name,
                }),
              t("added", { project: project.name }),
              () => onAdded(group.connection.id, project.id),
            )
          }
        >
          {t("add")}
        </Button>
      ) : null}
    </li>
  );
}

const styles = stylex.create({
  candidates: { display: "flex", flexDirection: "column", gap: space.s5 },
  connection: { display: "flex", flexDirection: "column", gap: space.s2 },
  connectionHead: {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "baseline",
    justifyContent: "space-between",
    gap: space.s2,
  },
  reading: { display: "inline-flex", alignItems: "center", gap: space.s2 },
  empty: { display: "flex", flexDirection: "column", gap: space.s1 },
  team: { display: "flex", flexDirection: "column", gap: space.s1 },
  candidateList: {
    display: "flex",
    flexDirection: "column",
    gap: space.s1,
    margin: 0,
    padding: 0,
    listStyle: "none",
  },
  candidate: {
    display: "flex",
    alignItems: "center",
    gap: space.s3,
    paddingBlock: space.s1,
  },
  candidateText: {
    display: "flex",
    flexDirection: "column",
    gap: space.px2,
    flexGrow: 1,
    minWidth: 0,
  },
});
