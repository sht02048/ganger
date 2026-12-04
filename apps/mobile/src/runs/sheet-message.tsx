import { useAnnounce } from "../design/accessibility";
import { Text } from "../design/text";
import type { TextTone } from "../design/text";

export function SheetMessage({
  message,
  tone = "problem",
}: {
  message: string | null;
  tone?: TextTone;
}) {
  useAnnounce(tone === "problem" ? message : null);
  if (message === null) return null;
  return (
    <Text variant="meta" tone={tone} accessibilityRole="alert">
      {message}
    </Text>
  );
}
