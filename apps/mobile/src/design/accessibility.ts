import { useEffect, useState } from "react";
import { AccessibilityInfo } from "react-native";

let lastReduceMotion = false;

function readReduceMotion(onRead: (enabled: boolean) => void) {
  void AccessibilityInfo.isReduceMotionEnabled()
    .then((enabled) => {
      lastReduceMotion = enabled;
      onRead(enabled);
    })
    .catch(() => undefined);
}

readReduceMotion(() => undefined);

export function useReduceMotion(): boolean {
  const [reduced, setReduced] = useState(lastReduceMotion);
  useEffect(() => {
    let live = true;
    readReduceMotion((enabled) => {
      if (live) setReduced(enabled);
    });
    const subscription: { remove: () => void } | undefined = AccessibilityInfo.addEventListener(
      "reduceMotionChanged",
      (enabled) => {
        lastReduceMotion = enabled;
        setReduced(enabled);
      },
    );
    return () => {
      live = false;
      subscription?.remove();
    };
  }, []);
  return reduced;
}

export function useAnnounce(message: string | null): void {
  useEffect(() => {
    if (message !== null) AccessibilityInfo.announceForAccessibility(message);
  }, [message]);
}
