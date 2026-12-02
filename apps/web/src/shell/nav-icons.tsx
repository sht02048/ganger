import { Activity, ChartColumn, LayoutGrid, List, Server, Settings } from "lucide-react";
import type { LucideIcon } from "lucide-react";

function NavIcon({ icon: Icon }: { icon: LucideIcon }) {
  return <Icon aria-hidden="true" size={20} strokeWidth={1.5} absoluteStrokeWidth />;
}

export const navIcons = {
  dashboard: <NavIcon icon={LayoutGrid} />,
  tickets: <NavIcon icon={List} />,
  runs: <NavIcon icon={Activity} />,
  runners: <NavIcon icon={Server} />,
  stats: <NavIcon icon={ChartColumn} />,
  settings: <NavIcon icon={Settings} />,
} as const;
