import { createContext, use } from "react";

export const RowControlsContext = createContext(false);

export function useRowControlTabIndex(): { tabIndex: -1 } | { tabIndex?: never } {
  return use(RowControlsContext) ? { tabIndex: -1 } : {};
}
