import { Keyboard } from "react-native";
import type { KeyboardEvent } from "react-native";
import { vi } from "vitest";

const KEYBOARD: KeyboardEvent = {
  duration: 0,
  easing: "keyboard",
  endCoordinates: { screenX: 0, screenY: 544, width: 390, height: 300 },
};

export function fakeKeyboard() {
  const listeners = new Map<string, Set<(event: KeyboardEvent) => unknown>>();
  vi.spyOn(Keyboard, "addListener").mockImplementation((eventType, listener) => {
    const forEvent = listeners.get(eventType) ?? new Set();
    forEvent.add(listener);
    listeners.set(eventType, forEvent);
    return { remove: () => forEvent.delete(listener) };
  });
  const emit = (eventType: string) => {
    for (const listener of listeners.get(eventType) ?? []) listener(KEYBOARD);
  };
  return {
    emit,
    show: () => emit("keyboardDidShow"),
    hide: () => emit("keyboardDidHide"),
  };
}
