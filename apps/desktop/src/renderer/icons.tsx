import { ChevronLeft, CircleAlert, CirclePause, Laptop, RotateCw, Server } from "lucide-react";
import type { LucideIcon } from "lucide-react";

function Icon({ icon: Glyph, size, stroke }: { icon: LucideIcon; size: number; stroke: number }) {
  return <Glyph aria-hidden="true" focusable="false" size={size} strokeWidth={stroke} />;
}

export function LaptopIcon() {
  return <Icon icon={Laptop} size={28} stroke={1.6} />;
}

export function ServerIcon({ size = 28 }: { size?: number }) {
  return <Icon icon={Server} size={size} stroke={1.7} />;
}

export function ChevronLeftIcon() {
  return <Icon icon={ChevronLeft} size={16} stroke={2} />;
}

export function RefreshIcon() {
  return <Icon icon={RotateCw} size={18} stroke={2} />;
}

export function AlertIcon({ size = 16 }: { size?: number }) {
  return <Icon icon={CircleAlert} size={size} stroke={2} />;
}

export function PauseIcon() {
  return <Icon icon={CirclePause} size={26} stroke={1.8} />;
}
