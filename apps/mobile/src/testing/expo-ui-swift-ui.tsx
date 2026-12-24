import type { ReactNode } from "react";
import { Pressable, View } from "react-native";

export function Host({ children }: { children: ReactNode }) {
  return <View testID="swift-ui-host">{children}</View>;
}

export function BottomSheet({
  isPresented,
  children,
}: {
  isPresented: boolean;
  onIsPresentedChange: (isPresented: boolean) => void;
  onDismiss?: () => void;
  fitToContents?: boolean;
  children: ReactNode;
}) {
  return <View testID="system-sheet">{isPresented ? children : null}</View>;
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
