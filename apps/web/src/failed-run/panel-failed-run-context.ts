import { createContext } from "react";
import type { ComponentType, ReactNode } from "react";
import type { HomeRun } from "@ganger/app/home/model";

export interface PanelFailedRunProps {
  run: HomeRun;
  leading: ReactNode;
  focusFallback: () => void;
}

export const PanelFailedRunContext = createContext<ComponentType<PanelFailedRunProps> | null>(null);
