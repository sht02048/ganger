import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { Pressable, View } from "react-native";

export function Host({ children }: { children: ReactNode }) {
  return <View testID="swift-ui-host">{children}</View>;
}

interface BottomSheetProps {
  isPresented: boolean;
  onIsPresentedChange: (isPresented: boolean) => void;
  onDismiss?: () => void;
  fitToContents?: boolean;
  children: ReactNode;
}

function NativeSheet({
  isPresented,
  children,
}: BottomSheetProps & { onPresentationLost: () => void }) {
  return (
    <View testID="system-sheet" style={isPresented ? null : { display: "none" }}>
      {children}
    </View>
  );
}

export function BottomSheet({
  isPresented,
  onIsPresentedChange,
  onDismiss,
  children,
  ...rest
}: BottomSheetProps) {
  const [presented, setPresented] = useState(isPresented);
  const [contentMounted, setContentMounted] = useState(isPresented);
  if (isPresented && !contentMounted) setContentMounted(true);
  useEffect(() => setPresented(isPresented), [isPresented]);
  return (
    <NativeSheet
      {...rest}
      isPresented={presented}
      onIsPresentedChange={(next) => {
        setPresented(next);
        onIsPresentedChange(next);
      }}
      onPresentationLost={() => setPresented(false)}
      onDismiss={() => {
        setContentMounted(false);
        onDismiss?.();
      }}
    >
      {contentMounted ? children : null}
    </NativeSheet>
  );
}

export function Group({ children }: { modifiers?: ReadonlyArray<unknown>; children: ReactNode }) {
  return <View testID="system-sheet-group">{children}</View>;
}

export function RNHostView({ children }: { matchContents?: unknown; children: ReactNode }) {
  return <View testID="rn-host-view">{children}</View>;
}

export function Menu({
  label,
  children,
}: {
  label: ReactNode;
  modifiers?: ReadonlyArray<unknown>;
  children: ReactNode;
}) {
  return (
    <View testID="system-menu">
      <View testID="system-menu-label">{label}</View>
      {children}
    </View>
  );
}

export function Button({
  label,
  onPress,
}: {
  label: string;
  systemImage: string;
  modifiers?: ReadonlyArray<unknown>;
  onPress: () => void;
}) {
  return (
    <Pressable testID="system-menu-item" accessibilityLabel={label} onPress={onPress}>
      {null}
    </Pressable>
  );
}
