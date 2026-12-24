import { useState } from "react";
import type { ReactNode } from "react";
import { ScrollView, StyleSheet, View } from "react-native";

import { Button, Card, LinkButton, Sheet, SwitchRow, useBottomInset } from "../design/components";
import { Text } from "../design/text";
import { screen, size, space } from "../design/tokens";
import { t } from "../i18n";
import type { BadgeFailure, BadgeSync } from "../notifications/push-port";
import { openWebLink } from "../runs/open-link";
import { ScreenHeader } from "../screen-header";
import { appVersionText } from "./app-version";
import type { AppVersionSource } from "./app-version";
import { INSTALLED_APP_VERSION } from "./installed-app-version";
import { CONFIGURED_PRIVACY_POLICY_URL } from "./privacy-policy";

export const NOTIFICATION_KINDS = [
  "question",
  "permission",
  "humanCheck",
  "failedDisconnected",
  "runnerIssue",
] as const;

type NotificationKind = (typeof NOTIFICATION_KINDS)[number];

export interface NotificationPreferences {
  enabled: boolean;
  kinds: Record<NotificationKind, boolean>;
}

export const INITIAL_NOTIFICATION_PREFERENCES: NotificationPreferences = {
  enabled: true,
  kinds: {
    question: true,
    permission: true,
    humanCheck: true,
    failedDisconnected: true,
    runnerIssue: true,
  },
};

function InfoRow({
  label,
  value,
  selectable = false,
}: {
  label: string;
  value: string;
  selectable?: boolean;
}) {
  return (
    <View style={styles.infoRow}>
      <Text variant="meta">{label}</Text>
      <Text variant="body" tone="primary" selectable={selectable}>
        {value}
      </Text>
    </View>
  );
}

export interface SettingsConnection {
  server: string;
  status: string;
  serverVersion: string | null;
  deviceName: string | null;
  disconnectFailed: boolean;
  disconnecting: boolean;
  forgetting: boolean;
  forgetFailed: boolean;
  onDisconnect: () => void;
  onForgetLocal: () => void;
}

export interface SettingsDemo {
  emptyPreview: boolean;
  onEmptyPreviewChange: (next: boolean) => void;
  preferences: NotificationPreferences;
  onPreferencesChange: (next: NotificationPreferences) => void;
  onExit?: () => void;
}

type ConnectionConfirm = "disconnect" | "forget";

function ConfirmSheet({
  confirm,
  visible,
  onConfirm,
  onClose,
}: {
  confirm: ConnectionConfirm;
  visible: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const messages = confirm === "forget" ? "settings.forgetConfirm" : "settings.disconnectConfirm";
  return (
    <Sheet
      visible={visible}
      title={t(`${messages}.title`)}
      closeLabel={t("common.close")}
      onClose={onClose}
    >
      <Text variant="body">{t(`${messages}.body`)}</Text>
      <Button variant="danger" label={t(`${messages}.confirm`)} onPress={onConfirm} />
      <Button label={t("common.close")} onPress={onClose} />
    </Sheet>
  );
}

function ConnectionCard({ connection }: { connection: SettingsConnection }) {
  const [confirm, setConfirm] = useState<ConnectionConfirm>("disconnect");
  const [confirming, setConfirming] = useState(false);
  const ask = (which: ConnectionConfirm) => {
    setConfirm(which);
    setConfirming(true);
  };
  const confirmed = () => {
    setConfirming(false);
    if (confirm === "disconnect") connection.onDisconnect();
    else connection.onForgetLocal();
  };
  const busy = connection.disconnecting || connection.forgetting;
  return (
    <Card>
      <InfoRow label={t("settings.server")} value={connection.server} selectable />
      <InfoRow label={t("settings.connection")} value={connection.status} />
      {connection.deviceName === null ? null : (
        <InfoRow label={t("settings.deviceName")} value={connection.deviceName} />
      )}
      {connection.serverVersion === null ? null : (
        <InfoRow label={t("settings.serverVersion")} value={connection.serverVersion} selectable />
      )}
      <Button
        label={connection.disconnecting ? t("settings.disconnecting") : t("settings.disconnect")}
        variant="danger"
        disabled={busy}
        onPress={() => ask("disconnect")}
      />
      {connection.disconnectFailed ? (
        <>
          <Text variant="meta" tone="problem" accessibilityRole="alert">
            {t("settings.disconnectFailed")}
          </Text>
          <Button
            label={connection.forgetting ? t("settings.forgetting") : t("settings.forgetLocal")}
            disabled={busy}
            onPress={() => ask("forget")}
          />
          {connection.forgetFailed ? (
            <Text variant="meta" tone="problem" accessibilityRole="alert">
              {t("settings.forgetFailed")}
            </Text>
          ) : null}
        </>
      ) : null}
      <ConfirmSheet
        confirm={confirm}
        visible={confirming}
        onConfirm={confirmed}
        onClose={() => setConfirming(false)}
      />
    </Card>
  );
}

export interface SettingsNotifications {
  preferences: NotificationPreferences | null;
  loading?: boolean;
  disabled: boolean;
  message: string | null;
  hint?: string | null;
  badgeSync?: BadgeSync | null;
  onChange: (next: NotificationPreferences) => void;
}

function badgeFailureText(failure: BadgeFailure | null, after: number | null): string {
  switch (failure) {
    case "badge-off":
      return t("settings.badgeFailure.badgeOff");
    case "rejected":
      return t("settings.badgeFailure.rejected");
    case "not-applied":
      return t("settings.badgeFailure.notApplied", { after: after ?? "" });
    case "error":
    case null:
      return t("settings.badgeFailure.error");
  }
}

function syncTimeText(at: string): string {
  const date = new Date(at);
  return t("settings.badgeSyncTime", {
    month: date.getMonth() + 1,
    day: date.getDate(),
    hour: String(date.getHours()).padStart(2, "0"),
    minute: String(date.getMinutes()).padStart(2, "0"),
  });
}

function BadgeSyncLine({ sync }: { sync: BadgeSync }) {
  const values = { count: sync.target, time: syncTimeText(sync.at) };
  return (
    <View testID="badge-sync">
      {sync.ok ? (
        <Text variant="meta">{t("settings.badgeSync", values)}</Text>
      ) : (
        <Text variant="meta" tone="problem">
          {t("settings.badgeSyncFailed", {
            ...values,
            reason: badgeFailureText(sync.failure, sync.after),
          })}
        </Text>
      )}
    </View>
  );
}

function NotificationSections({
  preferences,
  loading = false,
  disabled,
  message,
  hint = null,
  badgeSync = null,
  onChange,
}: SettingsNotifications) {
  return (
    <>
      <Text variant="meta" tone="secondary" heading>
        {t("settings.notifications")}
      </Text>
      <Card>
        {message === null ? null : (
          <Text variant="meta" tone="problem" accessibilityRole="alert">
            {message}
          </Text>
        )}
        {preferences === null && loading ? (
          <View style={styles.switchPlaceholder}>
            <Text variant="meta">{t("settings.notificationsLoading")}</Text>
          </View>
        ) : null}
        {preferences === null ? null : (
          <SwitchRow
            label={t("settings.notificationsOn")}
            value={preferences.enabled}
            disabled={disabled}
            onChange={(enabled) => onChange({ ...preferences, enabled })}
          />
        )}
        {hint === null ? null : <Text variant="meta">{hint}</Text>}
        <Text variant="meta">{t("settings.pushNotice")}</Text>
        {badgeSync === null ? null : <BadgeSyncLine sync={badgeSync} />}
      </Card>
      {preferences === null ? null : (
        <>
          <Text variant="meta" tone="secondary" heading>
            {t("settings.notificationKinds")}
          </Text>
          <Card>
            {NOTIFICATION_KINDS.map((kind) => (
              <SwitchRow
                key={kind}
                label={t(`settings.kind.${kind}`)}
                value={preferences.kinds[kind]}
                disabled={disabled || !preferences.enabled}
                onChange={(next) =>
                  onChange({ ...preferences, kinds: { ...preferences.kinds, [kind]: next } })
                }
              />
            ))}
          </Card>
        </>
      )}
    </>
  );
}

function DemoSections({ demo }: { demo: SettingsDemo }) {
  return (
    <>
      <Card>
        <InfoRow label={t("settings.server")} value={t("settings.serverDemo")} />
        <InfoRow label={t("settings.connection")} value={t("settings.connectionDemo")} />
        {demo.onExit === undefined ? (
          <Button label={t("settings.disconnect")} variant="danger" disabled />
        ) : (
          <Button label={t("settings.exitDemo")} onPress={demo.onExit} />
        )}
      </Card>
      <NotificationSections
        preferences={demo.preferences}
        disabled={false}
        message={null}
        onChange={demo.onPreferencesChange}
      />
      <Text variant="meta" tone="secondary" heading>
        {t("settings.demo")}
      </Text>
      <Card>
        <SwitchRow
          label={t("settings.emptyPreview")}
          value={demo.emptyPreview}
          onChange={demo.onEmptyPreviewChange}
        />
      </Card>
    </>
  );
}

function PrivacyPolicyLink({ url }: { url: string }) {
  const [failed, setFailed] = useState(false);
  const open = async () => {
    setFailed(false);
    setFailed(!(await openWebLink(url)));
  };
  return (
    <View style={styles.infoRow}>
      <LinkButton label={t("settings.privacyPolicy")} onPress={() => void open()} />
      {failed ? (
        <Text variant="meta" tone="problem" accessibilityRole="alert">
          {t("settings.privacyPolicyFailed")}
        </Text>
      ) : null}
    </View>
  );
}

export function SettingsScreen({
  connection,
  notifications,
  demo,
  band = null,
  privacyPolicyUrl = CONFIGURED_PRIVACY_POLICY_URL,
  appVersion = INSTALLED_APP_VERSION,
  onBack,
}: {
  connection?: SettingsConnection;
  notifications?: SettingsNotifications;
  demo?: SettingsDemo;
  band?: ReactNode;
  privacyPolicyUrl?: string | null;
  appVersion?: AppVersionSource;
  onBack: () => void;
}) {
  const bottomInset = useBottomInset();
  return (
    <View style={styles.root}>
      {band}
      <ScreenHeader title={t("settings.title")} onBack={onBack} demo={demo !== undefined} />
      <ScrollView contentContainerStyle={[styles.content, bottomInset]}>
        {connection === undefined ? null : <ConnectionCard connection={connection} />}
        {notifications === undefined ? null : <NotificationSections {...notifications} />}
        {demo === undefined ? null : <DemoSections demo={demo} />}
        <InfoRow label={t("settings.version")} value={appVersionText(appVersion)} />
        {privacyPolicyUrl === null ? null : <PrivacyPolicyLink url={privacyPolicyUrl} />}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  content: { paddingHorizontal: screen.margin, paddingVertical: space.s4, gap: space.s3 },
  infoRow: { gap: space.s1 },
  switchPlaceholder: { minHeight: size.touchTarget, justifyContent: "center" },
});
