import type { AppDashboard, AppNotificationOverview, AppRunner } from "@ganger/api";

export interface WorkspaceOption {
  id: string;
  name: string;
}

export interface MobileSnapshot {
  workspaces: ReadonlyArray<WorkspaceOption>;
  dashboardFor: (workspaceId: string) => AppDashboard | null;
  runners: ReadonlyArray<AppRunner>;
  notifications?: AppNotificationOverview | null;
}

export function withDeviceNotifications(
  snapshot: MobileSnapshot,
  deviceSupported: boolean,
): MobileSnapshot {
  return deviceSupported ? snapshot : { ...snapshot, notifications: { supported: false } };
}
