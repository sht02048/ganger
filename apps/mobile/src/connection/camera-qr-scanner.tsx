import { CameraView, useCameraPermissions } from "expo-camera";
import { useEffect, useRef } from "react";
import { Linking, StyleSheet } from "react-native";

import { Button, CameraFrame } from "../design/components";
import { Text } from "../design/text";
import { t } from "../i18n";

export function CameraQrScanner({
  onRead,
  onPaste,
}: {
  onRead: (text: string) => void;
  onPaste: () => void;
}) {
  const [permission, requestPermission] = useCameraPermissions();
  const read = useRef(false);
  useEffect(() => {
    if (permission?.granted === false && permission.canAskAgain) void requestPermission();
  }, [permission, requestPermission]);
  if (permission === null || (!permission.granted && permission.canAskAgain)) {
    return <CameraFrame>{null}</CameraFrame>;
  }
  if (!permission.granted) {
    return (
      <>
        <Text variant="meta" tone="problem" accessibilityRole="alert">
          {t("connection.cameraDenied")}
        </Text>
        <Button
          label={t("connection.openSettings")}
          onPress={() => void Linking.openSettings().catch(() => undefined)}
        />
        <Button label={t("connection.paste")} onPress={onPaste} />
      </>
    );
  }
  return (
    <>
      <Text variant="meta">{t("connection.scanning")}</Text>
      <CameraFrame>
        <CameraView
          style={StyleSheet.absoluteFill}
          barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
          onBarcodeScanned={({ data }) => {
            if (read.current) return;
            read.current = true;
            onRead(data);
          }}
        />
      </CameraFrame>
    </>
  );
}
