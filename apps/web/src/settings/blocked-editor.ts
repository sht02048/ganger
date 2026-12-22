export const ROW_EDITOR_SELECTOR = "[data-editing]";
export const PROJECT_EDITOR_SELECTOR = "#repo";

export function blockedEditorField(selector: string): HTMLElement | null {
  const editor = document.querySelector(selector);
  return (
    editor?.querySelector<HTMLElement>("input:not([readonly])") ??
    editor?.querySelector<HTMLElement>("button") ??
    null
  );
}

export function openEditorField(): HTMLElement | null {
  return blockedEditorField(ROW_EDITOR_SELECTOR) ?? blockedEditorField(PROJECT_EDITOR_SELECTOR);
}

export interface UnsavedEditsHolder {
  warnIfUnsaved: (proceed: () => void) => boolean;
}

const unsavedEditsHolders = new Set<UnsavedEditsHolder>();

export function registerUnsavedEditsHolder(holder: UnsavedEditsHolder): () => void {
  unsavedEditsHolders.add(holder);
  return () => {
    unsavedEditsHolders.delete(holder);
  };
}

export function warnAboutUnsavedEdits(proceed: () => void): boolean {
  return [...unsavedEditsHolders].map((holder) => holder.warnIfUnsaved(proceed)).some(Boolean);
}
