import { t } from "../i18n";

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

export function nextStaleBandChangeIn(fetchedAt: number, now: number): number {
  const ago = Math.max(0, now - fetchedAt);
  return MINUTE_MS - (ago % MINUTE_MS);
}

function readAgo(ago: number): string {
  if (ago < MINUTE_MS) return t("time.justNow");
  if (ago < HOUR_MS) {
    return t("time.ago", { duration: t("time.minutes", { minutes: Math.floor(ago / MINUTE_MS) }) });
  }
  if (ago < DAY_MS) {
    return t("time.ago", { duration: t("time.hours", { hours: Math.floor(ago / HOUR_MS) }) });
  }
  const days = Math.floor(ago / DAY_MS);
  return t("time.ago", { duration: days === 1 ? t("time.day") : t("time.days", { days }) });
}

export function lastReadText(fetchedAt: number, now: number): string {
  return t("connection.band.staleLastRead", { ago: readAgo(Math.max(0, now - fetchedAt)) });
}
