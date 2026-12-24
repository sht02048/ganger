import type { ReactElement } from "react";
import { StyleSheet } from "react-native";
import { Button, Host, Menu, RNHostView } from "@expo/ui/swift-ui";
import { accessibilityLabel as named, tint } from "@expo/ui/swift-ui/modifiers";

import type { MenuIcon, MenuItem } from "./menu-item";
import { colors, size } from "./tokens";

const SYSTEM_ICONS = {
  runners: "server.rack",
  settings: "gearshape",
} as const satisfies Record<MenuIcon, string>;

const PROBLEM_ICON = "circle.fill";

export function SystemMenu({
  accessibilityLabel,
  items,
  children,
}: {
  accessibilityLabel: string;
  items: ReadonlyArray<MenuItem>;
  children: ReactElement;
}) {
  return (
    <Host colorScheme="dark" ignoreSafeArea="all" style={styles.host}>
      <Menu
        label={
          <RNHostView matchContents boundedByHost>
            {children}
          </RNHostView>
        }
        modifiers={[named(accessibilityLabel)]}
      >
        {items.map((item) => (
          <Button
            key={item.label}
            label={item.label}
            systemImage={item.problemDot ? PROBLEM_ICON : SYSTEM_ICONS[item.icon]}
            modifiers={[
              named(item.accessibilityLabel),
              ...(item.problemDot ? [tint(colors.problem)] : []),
            ]}
            onPress={item.onPress}
          />
        ))}
      </Menu>
    </Host>
  );
}

const styles = StyleSheet.create({
  host: { width: size.touchTarget, height: size.touchTarget },
});
