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
const REOPEN_HOLD_MS = 100;

export interface SheetOpening {
  request: number;
  pressed: number;
}

type ClosePhase = "none" | "closing" | "closed" | "reopening";

function closedAfter(phase: ClosePhase): ClosePhase {
  return phase === "closing" ? "closed" : phase;
}

function reopenedAfter(phase: ClosePhase): ClosePhase {
  return phase === "reopening" ? "none" : phase;
}

function useSystemClose({
  visible,
  opening,
  onOpen,
  onSystemClose,
}: {
  visible: boolean;
  opening: SheetOpening;
  onOpen: () => void;
  onSystemClose: () => void;
}) {
  const [phase, setPhase] = useState<ClosePhase>("none");
  const [lastVisible, setLastVisible] = useState(visible);
  const [lastRequest, setLastRequest] = useState(opening.request);
  const [lastPressed, setLastPressed] = useState(opening.pressed);
  const pressedBehind = lastPressed !== opening.pressed && visible && lastVisible;
  if (
    lastVisible !== visible ||
    lastRequest !== opening.request ||
    lastPressed !== opening.pressed
  ) {
    setLastVisible(visible);
    setLastRequest(opening.request);
    setLastPressed(opening.pressed);
    const reopening = phase !== "none" || pressedBehind;
    if (reopening) setPhase("reopening");
    if (visible && (reopening || !lastVisible)) onOpen();
  }
  const reportClosed = useEffectEvent(() => {
    setPhase("reopening");
    if (visible) onSystemClose();
  });
  useEffect(() => {
    if (phase === "closed") reportClosed();
  }, [phase]);
  useEffect(() => {
    if (phase !== "closing" && phase !== "reopening") return undefined;
    const timer =
      phase === "closing"
        ? setTimeout(() => setPhase(closedAfter), DISMISS_WAIT_MS)
        : setTimeout(() => setPhase(reopenedAfter), REOPEN_HOLD_MS);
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
  opening,
  screenShown,
  fixed,
  fill,
  dismissible,
  onSystemClose,
  onDismiss,
  children,
}: {
  visible: boolean;
  opening: SheetOpening;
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
    opening,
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
