import { useState } from "react";
import type { ReactElement } from "react";
import { StyleSheet, useWindowDimensions, View } from "react-native";
import { BottomSheet, Group, Host, RNHostView } from "@expo/ui/swift-ui";
import {
  interactiveDismissDisabled,
  preferredColorScheme,
  presentationDetents,
  presentationDragIndicator,
  presentationSizing,
} from "@expo/ui/swift-ui/modifiers";
import type { PresentationDetent } from "@expo/ui/swift-ui/modifiers";

export type SystemSheetDetent = "medium" | "large";

export const SYSTEM_SHEET_DETENTS: ReadonlyArray<SystemSheetDetent> = ["medium", "large"];

function systemSheetDetentOf(detent: PresentationDetent): SystemSheetDetent | null {
  return detent === "medium" || detent === "large" ? detent : null;
}

export function SystemSheet({
  visible,
  screenShown,
  fixed,
  fill,
  dismissible,
  onSystemClose,
  onDismiss,
  children,
}: {
  visible: boolean;
  screenShown: boolean;
  fixed: boolean;
  fill: boolean;
  dismissible: boolean;
  onSystemClose: () => void;
  onDismiss: (() => void) | undefined;
  children: ReactElement;
}) {
  const { width } = useWindowDimensions();
  const [detent, setDetent] = useState<SystemSheetDetent>("medium");
  const [wasVisible, setWasVisible] = useState(visible);
  const [closedBySystem, setClosedBySystem] = useState(false);
  if (wasVisible !== visible) {
    setWasVisible(visible);
    if (visible) setDetent("medium");
  }
  const shownDetent: SystemSheetDetent = fill ? "large" : detent;
  const modifiers = [
    ...(fixed
      ? [
          presentationDetents([...SYSTEM_SHEET_DETENTS], {
            selection: shownDetent,
            onSelectionChange: (next) => {
              const picked = systemSheetDetentOf(next);
              if (picked !== null && !fill) setDetent(picked);
            },
          }),
        ]
      : [presentationSizing("automatic", { fitted: { horizontal: false, vertical: true } })]),
    presentationDragIndicator("visible"),
    preferredColorScheme("dark"),
    ...(dismissible ? [] : [interactiveDismissDisabled(true)]),
  ];
  return (
    <Host colorScheme="dark" style={[styles.host, { width }]} pointerEvents="none">
      <BottomSheet
        isPresented={visible && screenShown && !closedBySystem}
        fitToContents={!fixed}
        onIsPresentedChange={(presented) => {
          if (!presented) setClosedBySystem(true);
        }}
        onDismiss={() => {
          if (closedBySystem) {
            setClosedBySystem(false);
            onSystemClose();
          }
          onDismiss?.();
        }}
      >
        <Group modifiers={modifiers}>
          <RNHostView matchContents={fixed ? false : { vertical: true }} boundedByHost={!fixed}>
            <View style={fixed ? styles.fixedContent : null}>{children}</View>
          </RNHostView>
        </Group>
      </BottomSheet>
    </Host>
  );
}

const styles = StyleSheet.create({
  host: { position: "absolute" },
  fixedContent: { flexGrow: 1, height: 0 },
});
