import { Platform } from "react-native";
import { afterEach, beforeEach } from "vitest";
import { z } from "zod";

import { nativePropOf } from "./native-props";

export function onIos() {
  const os = Platform.OS;
  beforeEach(() => {
    Reflect.set(Platform, "OS", "ios");
  });
  afterEach(() => {
    Reflect.set(Platform, "OS", os);
  });
}

const modifierSchema = z.looseObject({ $type: z.string() });
const detentsSchema = z.object({
  $type: z.literal("presentationDetents"),
  detents: z.array(z.unknown()),
  selection: z.unknown(),
  onSelectionChange: z.unknown(),
});

function call(callback: unknown, ...args: ReadonlyArray<unknown>) {
  if (typeof callback !== "function") throw new Error("not a callback");
  Reflect.apply(callback, undefined, args);
}

function topSheet(): Element {
  const sheets = [...document.body.querySelectorAll('[data-testid="system-sheet"]')];
  const presented = sheets.filter((sheet) => nativePropOf(sheet, "isPresented") === true);
  const found = presented.at(-1) ?? sheets.at(-1);
  if (found === undefined) throw new Error("system-sheet not found");
  return found;
}

export function systemSheets(): number {
  return [...document.body.querySelectorAll('[data-testid="system-sheet"]')].filter(
    (sheet) => nativePropOf(sheet, "isPresented") === true,
  ).length;
}

export function systemSheet() {
  const sheet = topSheet();
  const group = sheet.querySelector('[data-testid="system-sheet-group"]');
  const modifiers = z
    .array(modifierSchema)
    .parse(group === null ? [] : nativePropOf(group, "modifiers"));
  const detentsModifier = modifiers.find((modifier) => modifier.$type === "presentationDetents");
  const detents = detentsModifier === undefined ? null : detentsSchema.parse(detentsModifier);
  return {
    presented: z.boolean().parse(nativePropOf(sheet, "isPresented")),
    fitToContents: z.boolean().parse(nativePropOf(sheet, "fitToContents")),
    modifiers: modifiers.map((modifier) => modifier.$type),
    detents: detents?.detents ?? null,
    selection: detents?.selection ?? null,
    selectDetent: (detent: string) => call(detents?.onSelectionChange, detent),
    startSystemClose: () => call(nativePropOf(sheet, "onIsPresentedChange"), false),
    losePresentation: () => call(nativePropOf(sheet, "onPresentationLost")),
    finishDismiss: () => call(nativePropOf(sheet, "onDismiss")),
  };
}
