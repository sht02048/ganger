import { useEffect, useState } from "react";
import { AccessibilityInfo, Platform } from "react-native";
import { isGlassEffectAPIAvailable, isLiquidGlassAvailable } from "expo-glass-effect";

export type ChromeMaterial = "glass" | "solid";

export interface ChromeSettings {
  web: boolean;
  glassAvailable: boolean;
  reduceTransparency: boolean;
  increaseContrast: boolean;
}

export function chromeMaterialOf(settings: ChromeSettings): ChromeMaterial {
  if (settings.web || !settings.glassAvailable) return "solid";
  if (settings.reduceTransparency || settings.increaseContrast) return "solid";
  return "glass";
}

interface Subscription {
  remove: () => void;
}

export interface ChromeSource {
  web: boolean;
  glassAvailable: () => boolean;
  reduceTransparency: () => Promise<boolean>;
  increaseContrast: () => Promise<boolean>;
  onReduceTransparencyChange: (listener: (enabled: boolean) => void) => Subscription | undefined;
  onIncreaseContrastChange: (listener: (enabled: boolean) => void) => Subscription | undefined;
}

export function watchChromeMaterial(
  source: ChromeSource,
  onChange: (material: ChromeMaterial) => void,
): () => void {
  if (source.web || !source.glassAvailable()) {
    onChange("solid");
    return () => undefined;
  }
  let live = true;
  const settings: ChromeSettings = {
    web: false,
    glassAvailable: true,
    reduceTransparency: false,
    increaseContrast: false,
  };
  const update = (next: Partial<ChromeSettings>) => {
    Object.assign(settings, next);
    if (live) onChange(chromeMaterialOf(settings));
  };
  const heard = { reduceTransparency: false, increaseContrast: false };
  const reduce = source.onReduceTransparencyChange((enabled) => {
    heard.reduceTransparency = true;
    update({ reduceTransparency: enabled });
  });
  const contrast = source.onIncreaseContrastChange((enabled) => {
    heard.increaseContrast = true;
    update({ increaseContrast: enabled });
  });
  void Promise.all([source.reduceTransparency(), source.increaseContrast()])
    .then(([reduceTransparency, increaseContrast]) =>
      update({
        ...(heard.reduceTransparency ? {} : { reduceTransparency }),
        ...(heard.increaseContrast ? {} : { increaseContrast }),
      }),
    )
    .catch(() => undefined);
  return () => {
    live = false;
    reduce?.remove();
    contrast?.remove();
  };
}

const nativeChromeSource: ChromeSource = {
  web: Platform.OS === "web",
  glassAvailable: () =>
    Platform.OS === "ios" && isLiquidGlassAvailable() && isGlassEffectAPIAvailable(),
  reduceTransparency: () => AccessibilityInfo.isReduceTransparencyEnabled(),
  increaseContrast: () => AccessibilityInfo.isDarkerSystemColorsEnabled(),
  onReduceTransparencyChange: (listener) =>
    AccessibilityInfo.addEventListener("reduceTransparencyChanged", listener),
  onIncreaseContrastChange: (listener) =>
    AccessibilityInfo.addEventListener("darkerSystemColorsChanged", listener),
};

let lastMaterial: ChromeMaterial = "solid";

export function useChromeMaterial(): ChromeMaterial {
  const [material, setMaterial] = useState(lastMaterial);
  useEffect(
    () =>
      watchChromeMaterial(nativeChromeSource, (next) => {
        lastMaterial = next;
        setMaterial(next);
      }),
    [],
  );
  return material;
}
