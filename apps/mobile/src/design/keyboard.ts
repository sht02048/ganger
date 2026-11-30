import { useEffect, useState } from "react";
import { Keyboard, Platform } from "react-native";

export function keyboardEvents(): {
  show: "keyboardWillShow" | "keyboardDidShow";
  hide: "keyboardWillHide" | "keyboardDidHide";
} {
  return Platform.OS === "ios"
    ? { show: "keyboardWillShow", hide: "keyboardWillHide" }
    : { show: "keyboardDidShow", hide: "keyboardDidHide" };
}

export function useKeyboardVisible(): boolean {
  const [visible, setVisible] = useState(() => Keyboard.isVisible());
  useEffect(() => {
    const events = keyboardEvents();
    const shown = Keyboard.addListener(events.show, () => setVisible(true));
    const hidden = Keyboard.addListener(events.hide, () => setVisible(false));
    return () => {
      shown.remove();
      hidden.remove();
    };
  }, []);
  return visible;
}
