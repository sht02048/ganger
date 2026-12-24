import Activity from "lucide-react-native/icons/activity";
import Bell from "lucide-react-native/icons/bell";
import Check from "lucide-react-native/icons/check";
import ChevronDown from "lucide-react-native/icons/chevron-down";
import ChevronLeft from "lucide-react-native/icons/chevron-left";
import ChevronRight from "lucide-react-native/icons/chevron-right";
import ChevronUp from "lucide-react-native/icons/chevron-up";
import CircleHelp from "lucide-react-native/icons/circle-help";
import Clock from "lucide-react-native/icons/clock";
import Dot from "lucide-react-native/icons/dot";
import Ellipsis from "lucide-react-native/icons/ellipsis";
import ExternalLink from "lucide-react-native/icons/external-link";
import Pencil from "lucide-react-native/icons/pencil";
import ScanLine from "lucide-react-native/icons/scan-line";
import Server from "lucide-react-native/icons/server";
import Settings from "lucide-react-native/icons/settings";
import Terminal from "lucide-react-native/icons/terminal";
import X from "lucide-react-native/icons/x";
import type { LucideIcon } from "lucide-react-native";

export type IconName =
  | "notifications"
  | "runners"
  | "settings"
  | "queued"
  | "running"
  | "done"
  | "qr"
  | "more";

export const ICONS: Record<IconName, LucideIcon> = {
  notifications: Bell,
  runners: Server,
  settings: Settings,
  queued: Clock,
  running: Activity,
  done: Check,
  qr: ScanLine,
  more: Ellipsis,
};

interface IconProps {
  color: string;
  iconSize: number;
}

const SMALL_STROKE_PX = 1.5;

export function NamedIcon({
  name,
  color,
  iconSize,
  strokeWidth = 1.8,
}: IconProps & { name: IconName; strokeWidth?: number }) {
  const Icon = ICONS[name];
  return <Icon aria-hidden color={color} size={iconSize} strokeWidth={strokeWidth} />;
}

export function BackIcon({ color, iconSize }: IconProps) {
  return <ChevronLeft aria-hidden color={color} size={iconSize} strokeWidth={2} />;
}

export function ExpandIcon({ color, iconSize }: IconProps) {
  return (
    <ChevronDown
      aria-hidden
      color={color}
      size={iconSize}
      strokeWidth={SMALL_STROKE_PX}
      absoluteStrokeWidth
    />
  );
}

export type CheckMark = "ok" | "bad" | "none";

const CHECK_MARK_ICONS: Record<CheckMark, LucideIcon> = { ok: Check, bad: X, none: Dot };

export function CheckMarkIcon({ mark, color, iconSize }: IconProps & { mark: CheckMark }) {
  const Icon = CHECK_MARK_ICONS[mark];
  return <Icon aria-hidden color={color} size={iconSize} strokeWidth={2} />;
}

export function NextIcon({ color, iconSize }: IconProps) {
  return (
    <ChevronRight
      aria-hidden
      color={color}
      size={iconSize}
      strokeWidth={SMALL_STROKE_PX}
      absoluteStrokeWidth
    />
  );
}

export function ExternalIcon({ color, iconSize, strokePx }: IconProps & { strokePx: number }) {
  return (
    <ExternalLink
      aria-hidden
      color={color}
      size={iconSize}
      strokeWidth={strokePx}
      absoluteStrokeWidth
    />
  );
}

export function FoldIcon({ color, iconSize }: IconProps) {
  return (
    <ChevronUp
      aria-hidden
      color={color}
      size={iconSize}
      strokeWidth={SMALL_STROKE_PX}
      absoluteStrokeWidth
    />
  );
}

export function WriteIcon({ color, iconSize }: IconProps) {
  return <Pencil aria-hidden color={color} size={iconSize} strokeWidth={SMALL_STROKE_PX} />;
}

export type InputKindIconName = "question" | "human-check" | "permission";

const INPUT_KIND_ICONS: Record<InputKindIconName, LucideIcon> = {
  question: CircleHelp,
  "human-check": Check,
  permission: Terminal,
};

export function InputKindGlyph({ kind, color, iconSize }: IconProps & { kind: InputKindIconName }) {
  const Icon = INPUT_KIND_ICONS[kind];
  return <Icon aria-hidden color={color} size={iconSize} strokeWidth={2} />;
}
