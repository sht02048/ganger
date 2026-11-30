import { useNavigate } from "@tanstack/react-router";
import { useEffect, useEffectEvent, useState } from "react";
import { z } from "zod";
import {
  DESKTOP_NAVIGATION_GLOBAL,
  desktopPages,
  isDesktopPage,
  isNavScreen,
  navShortcutOf,
} from "@ganger/app/shell/nav-shortcuts";
import type { DesktopPage, NavScreen } from "@ganger/app/shell/nav-shortcuts";

export interface DesktopNavigation {
  onNavigate(listener: (screen: NavScreen) => void): () => void;
  onOpenPage(listener: (page: DesktopPage) => void): () => void;
  onWake: ((listener: () => void) => () => void) | null;
}

const unsubscribeSchema = z.custom<() => unknown>((value) => typeof value === "function");

const listenerSchema = z.custom<(listener: (value: unknown) => void) => unknown>(
  (value) => typeof value === "function",
);

const bridgeSchema = z.object({
  onNavigate: listenerSchema,
  onOpenPage: listenerSchema.optional(),
  onWake: listenerSchema.optional(),
});

function unsubscribeOf(off: unknown): () => void {
  const parsed = unsubscribeSchema.safeParse(off);
  return () => {
    if (parsed.success) parsed.data();
  };
}

function wakeOf(
  subscribe: ((listener: (value: unknown) => void) => unknown) | undefined,
): DesktopNavigation["onWake"] {
  if (subscribe === undefined) return null;
  return (listener) => unsubscribeOf(subscribe(() => listener()));
}

export function desktopNavigation(scope: object = globalThis): DesktopNavigation | null {
  const parsed = bridgeSchema.safeParse(Reflect.get(scope, DESKTOP_NAVIGATION_GLOBAL));
  if (!parsed.success) return null;
  const bridge = parsed.data;
  return {
    onNavigate(listener) {
      const off = unsubscribeSchema.safeParse(
        bridge.onNavigate((screen) => {
          if (isNavScreen(screen)) listener(screen);
        }),
      );
      return () => {
        if (off.success) off.data();
      };
    },
    onOpenPage(listener) {
      const subscribe = bridge.onOpenPage;
      if (subscribe === undefined) return () => {};
      const off = unsubscribeSchema.safeParse(
        subscribe((page) => {
          if (isDesktopPage(page)) listener(page);
        }),
      );
      return () => {
        if (off.success) off.data();
      };
    },
    onWake: wakeOf(bridge.onWake),
  };
}

interface EventScope {
  addEventListener(type: string, listener: () => void): void;
  removeEventListener(type: string, listener: () => void): void;
}

export interface WakeScope {
  bridge: DesktopNavigation | null;
  window: EventScope;
  document: EventScope & { readonly visibilityState: DocumentVisibilityState };
}

function browserWakeScope(): WakeScope {
  return { bridge: desktopNavigation(), window, document };
}

export function listenForWake(
  listener: () => void,
  scope: WakeScope = browserWakeScope(),
): () => void {
  const onWake = scope.bridge?.onWake ?? null;
  if (onWake !== null) return onWake(listener);
  const visible = () => {
    if (scope.document.visibilityState === "visible") listener();
  };
  scope.window.addEventListener("online", listener);
  scope.document.addEventListener("visibilitychange", visible);
  return () => {
    scope.window.removeEventListener("online", listener);
    scope.document.removeEventListener("visibilitychange", visible);
  };
}

export function useDesktopNavigation(onNavigated: (screen: NavScreen) => void): {
  inDesktopApp: boolean;
} {
  const navigate = useNavigate();
  const [inDesktopApp, setInDesktopApp] = useState(false);
  const navigated = useEffectEvent(onNavigated);
  useEffect(() => {
    const bridge = desktopNavigation();
    if (bridge === null) return;
    setInDesktopApp(true);
    return bridge.onNavigate((screen) => {
      void navigate({ to: navShortcutOf(screen).path }).then(() => navigated(screen));
    });
  }, [navigate]);
  return { inDesktopApp };
}

export function useDesktopPageOpening(): void {
  const navigate = useNavigate();
  useEffect(() => {
    const bridge = desktopNavigation();
    if (bridge === null) return;
    return bridge.onOpenPage((page) => {
      void navigate({ to: desktopPages[page] });
    });
  }, [navigate]);
}
