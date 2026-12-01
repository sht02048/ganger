import { createContext, useContext } from "react";
import type { ReactNode } from "react";

import { openWebLink } from "./open-link";

export type LinkOpenOutcome = "opened" | "demo" | "failed";

export type LinkOpener = (url: string) => Promise<LinkOpenOutcome>;

const openOutside: LinkOpener = async (url) => ((await openWebLink(url)) ? "opened" : "failed");

const keepInDemo: LinkOpener = () => Promise.resolve("demo");

const LinkOpenerContext = createContext<LinkOpener>(openOutside);

export function DemoLinks({ children }: { children: ReactNode }) {
  return <LinkOpenerContext value={keepInDemo}>{children}</LinkOpenerContext>;
}

export function useOpenLink(): LinkOpener {
  return useContext(LinkOpenerContext);
}
