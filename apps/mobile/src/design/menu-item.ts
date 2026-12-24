import type { IconName } from "./icons";

export type MenuIcon = Extract<IconName, "runners" | "settings">;

export interface MenuItem {
  icon: MenuIcon;
  label: string;
  accessibilityLabel: string;
  problemDot: boolean;
  onPress: () => void;
}
