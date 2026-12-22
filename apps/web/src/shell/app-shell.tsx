import * as stylex from "@stylexjs/stylex";
import {
  AllWorkspacesIcon,
  AppFrame,
  GangerMark,
  Menu,
  MenuItem,
  MenuRadio,
  MenuRadioOption,
  MenuSeparator,
  PlusIcon,
  RailBrand,
  RailLinkContent,
  RailNav,
  RailNavList,
  RailStatic,
  Tooltip,
  WorkspaceBadge,
  railLinkStyles,
} from "@ganger/ui";
import { createLink } from "@tanstack/react-router";
import { useRef } from "react";
import type { ComponentProps, ReactNode } from "react";
import type { RailBadgeKind } from "@ganger/ui";
import { useTranslations } from "use-intl";
import { ALL_WORKSPACES, todoCountOf } from "@ganger/app/shell/model";
import type { ShellData, WorkspaceChoice } from "@ganger/app/shell/model";
import { navShortcuts } from "@ganger/app/shell/nav-shortcuts";
import type { NavScreen, NavShortcut } from "@ganger/app/shell/nav-shortcuts";
import { useOpenCreateWorkspace } from "./create-workspace";
import type { OpenCreateWorkspace } from "./create-workspace";
import { navIcons } from "./nav-icons";
import { useDesktopNavigation } from "./desktop-navigation";
import { useNavigationPending } from "./navigation-pending";
import { useFreshnessValue } from "../change-events/subscription";
import { FreshnessNotice, framePending } from "./freshness-notice";
import { SETTINGS_PAGE_PATHS, settingsHomePage } from "../settings/settings-page";

const mainItems = navShortcuts.filter((item) => item.screen !== "settings");
const bottomItems = navShortcuts.filter((item) => item.screen === "settings");

export interface AppShellProps {
  shell: ShellData;
  workspace: WorkspaceChoice;
  pathname: string;
  openingPathname?: string | null;
  onWorkspaceChange: (ws: string) => void;
  children: ReactNode;
}

export function AppShell({
  shell,
  workspace,
  pathname,
  openingPathname = null,
  onWorkspaceChange,
  children,
}: AppShellProps) {
  const t = useTranslations("shell");
  const railLinks = useRef(new Map<NavScreen, HTMLAnchorElement>());
  const { inDesktopApp } = useDesktopNavigation((screen) => railLinks.current.get(screen)?.focus());
  const navigationPending = useNavigationPending();
  const pending = framePending(
    navigationPending,
    useFreshnessValue((status) => status.refreshing),
  );
  const openCreateWorkspace = useOpenCreateWorkspace();
  const badgeOf = (screen: NavScreen): RailBadge | null => {
    if (screen === "runners") return { kind: "problem", count: shell.runnerIssues };
    if (screen === "dashboard") return { kind: "todo", count: todoCountOf(shell.todo, workspace) };
    return null;
  };
  const isCurrent = (to: string) => isPathOf(pathname, to);
  const isOpening = (to: string) =>
    openingPathname !== null && !isCurrent(to) && isPathOf(openingPathname, to);
  return (
    <AppFrame
      skipLabel={t("skipToMain")}
      pending={{ active: pending.active, label: t(pending.label) }}
      notice={<FreshnessNotice />}
      rail={
        <>
          <WorkspaceSwitcher
            shell={shell}
            workspace={workspace}
            onWorkspaceChange={onWorkspaceChange}
            onCreateWorkspace={openCreateWorkspace}
          />
          <RailNav label={t("nav.label")}>
            {[mainItems, bottomItems].map((items) => (
              <RailNavList key={items[0]?.screen}>
                {items.map((item) => (
                  <li key={item.screen}>
                    <RailLink
                      item={item}
                      to={railPathOf(item, workspace.kind)}
                      current={isCurrent(item.path)}
                      opening={isOpening(item.path)}
                      badge={badgeOf(item.screen)}
                      showShortcut={inDesktopApp}
                      linkRef={(element) => {
                        if (element === null) railLinks.current.delete(item.screen);
                        else railLinks.current.set(item.screen, element);
                      }}
                    />
                  </li>
                ))}
              </RailNavList>
            ))}
          </RailNav>
          <RailBrand>
            <GangerMark tone="brand" label={t("brand")} />
          </RailBrand>
        </>
      }
    >
      {children}
    </AppFrame>
  );
}

interface RailBadge {
  kind: RailBadgeKind;
  count: number;
}

function isPathOf(pathname: string, to: string): boolean {
  return to === "/" ? pathname === "/" : pathname === to || pathname.startsWith(`${to}/`);
}

const RailAnchor = createLink(function RailAnchor({
  "aria-current": _routerCurrent,
  "data-status": _routerStatus,
  current,
  opening,
  ...anchor
}: ComponentProps<"a"> & { "data-status"?: string; current: boolean; opening: boolean }) {
  return (
    <a
      {...anchor}
      {...(current ? { "aria-current": "page", "data-rail-current": "" } : {})}
      {...(opening ? { "data-rail-opening": "" } : {})}
    />
  );
});

function railPathOf(item: NavShortcut, view: WorkspaceChoice["kind"]): string {
  return item.screen === "settings" ? SETTINGS_PAGE_PATHS[settingsHomePage(view)] : item.path;
}

function RailLink({
  item,
  to,
  current,
  opening,
  badge,
  showShortcut,
  linkRef,
}: {
  item: NavShortcut;
  to: string;
  current: boolean;
  opening: boolean;
  badge: RailBadge | null;
  showShortcut: boolean;
  linkRef: (element: HTMLAnchorElement | null) => void;
}) {
  const t = useTranslations("shell");
  const name = t(`nav.${item.screen}`);
  const count = badge?.count ?? 0;
  const label =
    badge === null || count === 0
      ? name
      : t(badge.kind === "todo" ? "nav.withTodo" : "nav.withIssues", { name, count });
  return (
    <Tooltip
      content={label}
      labelsTrigger
      side="right"
      disabled={!showShortcut && count === 0}
      {...(showShortcut ? { shortcut: item.shortcut } : {})}
      render={
        <RailAnchor
          ref={linkRef}
          to={to}
          current={current}
          opening={opening}
          {...stylex.props(railLinkStyles(current, opening))}
        />
      }
    >
      <RailLinkContent
        icon={navIcons[item.screen]}
        name={name}
        issues={count}
        opening={opening}
        {...(badge === null ? {} : { badge: badge.kind })}
      />
    </Tooltip>
  );
}

export function WorkspaceSwitcher({
  shell,
  workspace,
  onWorkspaceChange,
  onCreateWorkspace,
}: Pick<AppShellProps, "shell" | "workspace" | "onWorkspaceChange"> & {
  onCreateWorkspace: OpenCreateWorkspace;
}) {
  const t = useTranslations("shell.workspace");
  const triggerRef = useRef<HTMLButtonElement>(null);
  if (workspace.kind === "none") {
    return (
      <RailStatic>
        <WorkspaceBadge name={t("none")} initial={null} />
      </RailStatic>
    );
  }
  const name = workspace.kind === "all" ? t("all") : workspace.workspace.name;
  const value = workspace.kind === "all" ? ALL_WORKSPACES : workspace.workspace.id;
  return (
    <Menu
      variant="rail"
      label={t("switch", { workspace: name })}
      triggerRef={triggerRef}
      trigger={
        <WorkspaceBadge
          name={name}
          initial={workspace.kind === "all" ? <AllWorkspacesIcon /> : initialOf(name)}
        />
      }
    >
      <MenuRadio value={value} onValueChange={onWorkspaceChange}>
        {shell.workspaces.map((w) => (
          <MenuRadioOption key={w.id} value={w.id}>
            {w.name}
          </MenuRadioOption>
        ))}
        <MenuSeparator strong />
        <MenuRadioOption value={ALL_WORKSPACES}>{t("all")}</MenuRadioOption>
      </MenuRadio>
      <MenuSeparator strong />
      <MenuItem value="new-workspace" onSelect={() => onCreateWorkspace(triggerRef.current)}>
        <PlusIcon />
        {t("new")}
      </MenuItem>
    </Menu>
  );
}

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

function initialOf(name: string): string {
  const [first] = graphemes.segment(name.trim());
  return first?.segment.toUpperCase() ?? "";
}
