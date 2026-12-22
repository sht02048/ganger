import {
  Outlet,
  createFileRoute,
  retainSearchParams,
  useNavigate,
  useRouterState,
} from "@tanstack/react-router";
import { z } from "zod";
import { ChangeEventsProvider } from "../change-events/subscription";
import { originOfHistoryState, railPathnameOf } from "../navigation/back-target";
import { InAppLinks } from "../navigation/in-app-links";
import { AppShell } from "../shell/app-shell";
import { CreateWorkspaceProvider } from "../shell/create-workspace";
import { PanelFailedRunProvider } from "../failed-run/panel-failed-run";
import { shellQuery, useShell } from "../shell/shell-query";
import { resolveWorkspace } from "@ganger/app/shell/model";

export const Route = createFileRoute("/_app")({
  validateSearch: z.object({ ws: z.string().optional(), in: z.string().optional() }),
  search: { middlewares: [retainSearchParams(["ws"])] },
  loader: ({ context }) => context.queryClient.query({ ...shellQuery, staleTime: "static" }),
  component: AppLayout,
});

function AppLayout() {
  const shell = useShell();
  const { ws } = Route.useSearch();
  const pathname = useRouterState({
    select: (state) => {
      const shown = state.resolvedLocation ?? state.location;
      return railPathnameOf(shown.pathname, originOfHistoryState(shown.state));
    },
  });
  const openingPathname = useRouterState({
    select: (state) => {
      const resolved = state.resolvedLocation;
      if (state.status !== "pending" || resolved === undefined) return null;
      if (state.location.pathname === resolved.pathname) return null;
      return railPathnameOf(state.location.pathname, originOfHistoryState(state.location.state));
    },
  });
  const navigate = useNavigate();
  return (
    <ChangeEventsProvider>
      <CreateWorkspaceProvider>
        <AppShell
          shell={shell}
          workspace={resolveWorkspace(shell.workspaces, ws)}
          pathname={pathname}
          openingPathname={openingPathname}
          onWorkspaceChange={(next) => {
            void navigate({ to: ".", search: { ws: next } });
          }}
        >
          <InAppLinks />
          <PanelFailedRunProvider>
            <Outlet />
          </PanelFailedRunProvider>
        </AppShell>
      </CreateWorkspaceProvider>
    </ChangeEventsProvider>
  );
}
