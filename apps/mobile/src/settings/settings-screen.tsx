import Constants from "expo-constants";
import { useState } from "react";
import type { ReactNode } from "react";
import { ScrollView, StyleSheet, View } from "react-native";

import { Button, Card, LinkButton, SwitchRow, useBottomInset } from "../design/components";
import { Text } from "../design/text";
import { space } from "../design/tokens";
import { t } from "../i18n";
import { openWebLink } from "../runs/open-link";
import { ScreenHeader } from "../screen-header";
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

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.infoRow}>
      <Text variant="meta">{label}</Text>
      <Text variant="body" tone="primary">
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

function ConnectionCard({ connection }: { connection: SettingsConnection }) {
  return (
    <Card>
      <InfoRow label={t("settings.server")} value={connection.server} />
      <InfoRow label={t("settings.connection")} value={connection.status} />
      {connection.deviceName === null ? null : (
        <InfoRow label={t("settings.deviceName")} value={connection.deviceName} />
      )}
      {connection.serverVersion === null ? null : (
        <InfoRow label={t("settings.serverVersion")} value={connection.serverVersion} />
      )}
      <Button
        label={t("settings.disconnect")}
        variant="danger"
        disabled={connection.disconnecting}
        onPress={connection.onDisconnect}
      />
      {connection.disconnectFailed ? (
        <>
          <Text variant="meta" tone="problem" accessibilityRole="alert">
            {t("settings.disconnectFailed")}
          </Text>
          <Button label={t("settings.forgetLocal")} onPress={connection.onForgetLocal} />
          {connection.forgetFailed ? (
            <Text variant="meta" tone="problem" accessibilityRole="alert">
              {t("settings.forgetFailed")}
            </Text>
          ) : null}
        </>
      ) : null}
    </Card>
  );
}

export interface SettingsNotifications {
  preferences: NotificationPreferences | null;
  disabled: boolean;
  message: string | null;
  hint?: string | null;
  onChange: (next: NotificationPreferences) => void;
}

function NotificationSections({
  preferences,
  disabled,
  message,
  hint = null,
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
  onBack,
}: {
  connection?: SettingsConnection;
  notifications?: SettingsNotifications;
  demo?: SettingsDemo;
  band?: ReactNode;
  privacyPolicyUrl?: string | null;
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
        <InfoRow label={t("settings.version")} value={Constants.expoConfig?.version ?? ""} />
        {privacyPolicyUrl === null ? null : <PrivacyPolicyLink url={privacyPolicyUrl} />}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  content: { padding: space.s4, gap: space.s3 },
  infoRow: { gap: space.s1 },
});
