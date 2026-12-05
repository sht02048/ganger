import { deviceNameSchema, parseConnectionQr } from "@ganger/api";
import { useRef, useState } from "react";
import { AccessibilityInfo, ScrollView, StyleSheet, View } from "react-native";

import { BrandMascot, Wordmark } from "../design/brand";
import {
  BusyText,
  Button,
  StepList,
  TextButton,
  TextField,
  useBottomInset,
} from "../design/components";
import { Text } from "../design/text";
import { space } from "../design/tokens";
import { t } from "../i18n";
import type { MessageKey } from "../i18n";
import { connectToServer } from "./client";
import type { ConnectFailure, FetchLike } from "./client";
import { CAN_SCAN_QR, QrScanner } from "./qr-scanner";
import type { StoredConnection } from "./stored-connection";

function failureMessage(failure: ConnectFailure): MessageKey {
  switch (failure.kind) {
    case "code-refused":
      return `connection.error.${failure.reason}`;
    case "invalid-request":
    case "unreachable":
    case "server-error":
    case "host-blocked":
      return `connection.error.${failure.kind}`;
    case "incompatible":
      return `connection.update.${failure.update}`;
  }
}

export function usableDeviceName(name: string): string {
  const parsed = deviceNameSchema.safeParse(name);
  return parsed.success ? parsed.data : t("connection.defaultDeviceName");
}

export function ConnectScreen({
  fetcher,
  deviceName,
  notice,
  onConnected,
  onDemo,
}: {
  fetcher: FetchLike;
  deviceName: string;
  notice: MessageKey | null;
  onConnected: (connection: StoredConnection) => Promise<void>;
  onDemo: () => void;
}) {
  const [scanning, setScanning] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);
  const [pasting, setPasting] = useState(false);
  const bottomInset = useBottomInset();
  const [pasted, setPasted] = useState("");
  const busy = useRef(false);

  const connectWith = async (text: string) => {
    if (busy.current) return;
    setScanning(false);
    setError(null);
    const qr = parseConnectionQr(text.trim());
    if (qr === null) {
      setError("connection.error.invalid-qr");
      return;
    }
    busy.current = true;
    setConnecting(true);
    AccessibilityInfo.announceForAccessibility(t("connection.connecting"));
    const reply = await connectToServer(fetcher, { ...qr, name: usableDeviceName(deviceName) });
    if (reply.ok) {
      await onConnected({
        server: qr.server,
        token: reply.result.token,
        deviceId: reply.result.deviceId,
      });
    } else setError(failureMessage(reply.failure));
    busy.current = false;
    setConnecting(false);
  };
  const openPaste = () => {
    setScanning(false);
    setPasting(true);
  };
  const submitPaste = () => {
    if (pasted.trim() !== "") void connectWith(pasted);
  };

  return (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      automaticallyAdjustKeyboardInsets
      contentContainerStyle={[styles.content, bottomInset]}
    >
      <View style={styles.intro}>
        <View style={styles.brand}>
          <BrandMascot />
          <Wordmark label={t("connection.brand")} />
        </View>
        <View style={styles.heading}>
          <Text variant="page" heading>
            {t("connection.title")}
          </Text>
          <Text variant="body" tone="secondary">
            {t("connection.lead")}
          </Text>
        </View>
        <StepList
          label={t("connection.stepsLabel")}
          steps={[
            t("connection.steps.open"),
            t("connection.steps.settings"),
            t("connection.steps.qr"),
          ]}
        />
      </View>
      <View testID="connect-actions" style={styles.actions}>
        {notice === null ? null : (
          <Text variant="meta" tone="secondary" accessibilityRole="alert">
            {t(notice)}
          </Text>
        )}
        {error === null ? null : (
          <Text variant="meta" tone="problem" accessibilityRole="alert">
            {t(error)}
          </Text>
        )}
        {connecting ? <BusyText label={t("connection.connecting")} /> : null}
        {scanning ? (
          <>
            <QrScanner onRead={(text) => void connectWith(text)} onPaste={openPaste} />
            <Button label={t("connection.stopScan")} onPress={() => setScanning(false)} />
          </>
        ) : (
          <Button
            label={t("connection.scan")}
            variant="primary"
            large
            icon="qr"
            disabled={connecting}
            onPress={() => (CAN_SCAN_QR ? setScanning(true) : openPaste())}
          />
        )}
        {pasting ? (
          <>
            <TextField
              label={t("connection.pasteLabel")}
              value={pasted}
              onChangeText={setPasted}
              autoFocus
              keyboardType="url"
              spellCheck={false}
              returnKeyType="go"
              onSubmitEditing={submitPaste}
            />
            <Button
              label={t("connection.pasteSubmit")}
              disabled={connecting || pasted.trim() === ""}
              onPress={submitPaste}
            />
          </>
        ) : scanning ? null : (
          <Button label={t("connection.paste")} disabled={connecting} onPress={openPaste} />
        )}
        <View style={styles.demo}>
          <TextButton
            label={t("connection.demo")}
            underline
            disabled={connecting}
            onPress={onDemo}
          />
        </View>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { flexGrow: 1, justifyContent: "space-between", padding: space.s4, gap: space.s6 },
  intro: { gap: space.s5 },
  brand: { flexDirection: "row", alignItems: "center", gap: space.s2 },
  heading: { gap: space.s2 },
  actions: { gap: space.s3 },
  demo: { alignItems: "center" },
});
