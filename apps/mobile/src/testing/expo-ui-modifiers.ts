export const presentationDetents = (
  detents: ReadonlyArray<unknown>,
  options?: { selection?: unknown; onSelectionChange?: (detent: unknown) => void },
) => ({ $type: "presentationDetents", detents, ...options });

export const presentationDragIndicator = (visibility: string) => ({
  $type: "presentationDragIndicator",
  visibility,
});

export const presentationSizing = (sizing: string, options?: unknown) => ({
  $type: "presentationSizing",
  sizing,
  options,
});

export const interactiveDismissDisabled = (isDisabled = true) => ({
  $type: "interactiveDismissDisabled",
  isDisabled,
});

export const preferredColorScheme = (colorScheme: string | null) => ({
  $type: "preferredColorScheme",
  colorScheme,
});

export const accessibilityLabel = (label: string) => ({ $type: "accessibilityLabel", label });

export const tint = (color: string) => ({ $type: "tint", color });
