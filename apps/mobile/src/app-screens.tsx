import { useMemo, useState } from "react";

import { DashboardScreen, INITIAL_DASHBOARD_VIEW } from "./dashboard/dashboard-screen";
import { busySnapshot, emptySnapshot } from "./demo/data";
import { ALL_WORKSPACES, runsOf } from "./dashboard/model";
import { KeptScreen } from "./kept-screen";
import { NotificationsScreen } from "./notifications/notifications-screen";
import { DemoLinks } from "./runs/link-opening";
import { RunnersScreen } from "./runners/runners-screen";
import { INITIAL_NOTIFICATION_PREFERENCES, SettingsScreen } from "./settings/settings-screen";

type Screen = "dashboard" | "notifications" | "runners" | "settings";

export function AppScreens({ now: fixedNow, onExit }: { now?: Date; onExit?: () => void }) {
  const [screen, setScreen] = useState<Screen>("dashboard");
  const [runnersBack, setRunnersBack] = useState<Screen>("dashboard");
  const [emptyPreview, setEmptyPreview] = useState(false);
  const [dashboardView, setDashboardView] = useState(INITIAL_DASHBOARD_VIEW);
  const [notifications, setNotifications] = useState(INITIAL_NOTIFICATION_PREFERENCES);
  const now = useMemo(() => fixedNow ?? new Date(), [fixedNow]);
  const snapshot = useMemo(
    () => (emptyPreview ? emptySnapshot() : busySnapshot(now)),
    [emptyPreview, now],
  );
  return (
    <DemoLinks>
      <KeptScreen testID="dashboard-screen" shown={screen === "dashboard"}>
        <DashboardScreen
          snapshot={snapshot}
          view={dashboardView}
          onViewChange={setDashboardView}
          onOpenRunners={() => {
            setRunnersBack("dashboard");
            setScreen("runners");
          }}
          onOpenSettings={() => setScreen("settings")}
          onOpenNotifications={() => setScreen("notifications")}
          demo
        />
      </KeptScreen>
      {screen === "notifications" && snapshot.notifications.supported ? (
        <NotificationsScreen
          overview={snapshot.notifications}
          workspaces={snapshot.workspaces}
          findRun={(runId) =>
            runsOf(snapshot.dashboardFor(ALL_WORKSPACES)).find((run) => run.id === runId) ?? null
          }
          now={() => now.getTime()}
          onBack={() => setScreen("dashboard")}
          onOpenRunners={() => {
            setRunnersBack("notifications");
            setScreen("runners");
          }}
          demo
        />
      ) : null}
      {screen === "runners" ? (
        <RunnersScreen runners={snapshot.runners} onBack={() => setScreen(runnersBack)} demo />
      ) : null}
      {screen === "settings" ? (
        <SettingsScreen
          demo={{
            emptyPreview,
            onEmptyPreviewChange: (next) => {
              setEmptyPreview(next);
              setDashboardView(INITIAL_DASHBOARD_VIEW);
            },
            preferences: notifications,
            onPreferencesChange: setNotifications,
            ...(onExit === undefined ? {} : { onExit }),
          }}
          onBack={() => setScreen("dashboard")}
        />
      ) : null}
    </DemoLinks>
  );
}
