import { useEffect, useState } from "react";

const AGO_REFRESH_MS = 60_000;

export function useAgoMs(at: string | null): number | null {
  const [agoMs, setAgoMs] = useState<number | null>(null);
  useEffect(() => {
    if (at === null) {
      setAgoMs(null);
      return undefined;
    }
    const measure = () => setAgoMs(Math.max(0, Date.now() - new Date(at).getTime()));
    measure();
    const timer = setInterval(measure, AGO_REFRESH_MS);
    return () => clearInterval(timer);
  }, [at]);
  return agoMs;
}
