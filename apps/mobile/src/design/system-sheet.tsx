import { useEffect, useEffectEvent, useState } from "react";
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

const DISMISS_WAIT_MS = 1000;

type ClosePhase = "none" | "closing" | "closed" | "reopening";

function closedAfter(phase: ClosePhase): ClosePhase {
  return phase === "closing" ? "closed" : phase;
}

function useSystemClose({
  visible,
  openRequest,
  onOpen,
  onSystemClose,
}: {
  visible: boolean;
  openRequest: number;
  onOpen: () => void;
  onSystemClose: () => void;
}) {
  const [phase, setPhase] = useState<ClosePhase>("none");
  const [lastVisible, setLastVisible] = useState(visible);
  const [lastRequest, setLastRequest] = useState(openRequest);
  if (lastVisible !== visible || lastRequest !== openRequest) {
    setLastVisible(visible);
    setLastRequest(openRequest);
    if (phase !== "none") setPhase("reopening");
    if (visible && (phase !== "none" || !lastVisible)) onOpen();
  }
  const settle = useEffectEvent(() => {
    setPhase("none");
    if (phase === "closed" && visible) onSystemClose();
  });
  useEffect(() => {
    if (phase === "closed" || phase === "reopening") settle();
  }, [phase]);
  useEffect(() => {
    if (phase !== "closing") return undefined;
    const timer = setTimeout(() => setPhase(closedAfter), DISMISS_WAIT_MS);
    return () => clearTimeout(timer);
  }, [phase]);
  return {
    closedBySystem: phase !== "none",
    startClose: () => setPhase("closing"),
    finishClose: () => {
      if (phase !== "closing") {
        setPhase(closedAfter);
        return;
      }
      setPhase("none");
      if (visible) onSystemClose();
    },
  };
}

export function SystemSheet({
  visible,
  openRequest,
  screenShown,
  fixed,
  fill,
  dismissible,
  onSystemClose,
  onDismiss,
  children,
}: {
  visible: boolean;
  openRequest: number;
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
  const { closedBySystem, startClose, finishClose } = useSystemClose({
    visible,
    openRequest,
    onOpen: () => setDetent("medium"),
    onSystemClose,
  });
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
          if (!presented) startClose();
        }}
        onDismiss={() => {
          finishClose();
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
