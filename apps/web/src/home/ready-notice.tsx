import * as stylex from "@stylexjs/stylex";
import { Button, Card, NumberedList, Text, TextLink } from "@ganger/ui";
import { space } from "@ganger/ui/tokens.stylex";
import { useEffect, useId, useState } from "react";
import { useTranslations } from "use-intl";

export const READY_NOTICE_KEY = "ganger.readyNotice";

type FlagStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export function markSetupFinished(storage: FlagStorage): void {
  storage.setItem(READY_NOTICE_KEY, "1");
}

export function readyNoticeShown(storage: FlagStorage, hasRuns: boolean): boolean {
  if (storage.getItem(READY_NOTICE_KEY) !== "1") return false;
  if (!hasRuns) return true;
  storage.removeItem(READY_NOTICE_KEY);
  return false;
}

export function dismissReadyNotice(storage: FlagStorage): void {
  storage.removeItem(READY_NOTICE_KEY);
}

function savedFlags(): FlagStorage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function rememberSetupFinished(): void {
  const storage = savedFlags();
  if (storage !== null) markSetupFinished(storage);
}

export function ReadyNotice({ ticketsHref, hasRuns }: { ticketsHref: string; hasRuns: boolean }) {
  const t = useTranslations("home.ready");
  const titleId = useId();
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const storage = savedFlags();
    setShown(storage !== null && readyNoticeShown(storage, hasRuns));
  }, [hasRuns]);
  const close = () => {
    const storage = savedFlags();
    if (storage !== null) dismissReadyNotice(storage);
    setShown(false);
  };
  if (!shown) return null;
  return (
    <div {...stylex.props(styles.frame)}>
      <Card>
        <section aria-labelledby={titleId} {...stylex.props(styles.stack)}>
          <div {...stylex.props(styles.header)}>
            <Text variant="title" as="h2" id={titleId}>
              {t("title")}
            </Text>
            <Button variant="ghost" onClick={close}>
              {t("close")}
            </Button>
          </div>
          <NumberedList
            items={[
              t("label"),
              <span key="tickets" {...stylex.props(styles.line)}>
                {t("tickets")}
                <TextLink href={ticketsHref} tone="action">
                  {t("ticketsLink")}
                  <span aria-hidden>→</span>
                </TextLink>
              </span>,
            ]}
          />
        </section>
      </Card>
    </div>
  );
}

const styles = stylex.create({
  frame: { paddingBottom: space.s6 },
  stack: { display: "flex", flexDirection: "column", gap: space.s3 },
  header: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: space.s3,
  },
  line: { display: "inline-flex", flexWrap: "wrap", alignItems: "center", columnGap: space.s2 },
});
