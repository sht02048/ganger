import * as stylex from "@stylexjs/stylex";
import { Card, CheckResultList, CheckResultRow, PanelSection, Text, TextLink } from "@ganger/ui";
import type { CheckRowState } from "@ganger/ui";
import { space } from "@ganger/ui/tokens.stylex";
import { isWebUrl } from "@ganger/app/format/url";
import type { RunTeamView } from "@ganger/app/team/model";
import { useTranslations } from "use-intl";

type ItemStatus = "done" | "partial" | "not_done" | "unknown";

const ITEM_RESULTS: Record<ItemStatus, CheckRowState> = {
  done: "ok",
  partial: "partial",
  not_done: "broken",
  unknown: "unknown",
};

function itemStatusOf(status: string): ItemStatus {
  return status === "done" || status === "partial" || status === "not_done" ? status : "unknown";
}

export function TeamReportSection({ team }: { team: Pick<RunTeamView, "report" | "failure"> }) {
  const t = useTranslations("home.team.report");
  const { report, failure } = team;
  const count = (status: ItemStatus) =>
    (report?.items ?? []).filter((item) => itemStatusOf(item.status) === status).length;
  return (
    <div data-team-report="">
      <PanelSection title={t("title")}>
        {failure === null ? null : (
          <Card surface="problem">
            <Text variant="ui" as="p" tone="problem" wrap="anywhere">
              {t("failure", { reason: failure })}
            </Text>
          </Card>
        )}
        {report === null ? (
          failure === null ? (
            <Text variant="ui" as="p" tone="muted">
              {t("none")}
            </Text>
          ) : null
        ) : (
          <>
            <Text variant="body" wrap="pre">
              {report.summary}
            </Text>
            {report.items.length === 0 ? null : (
              <>
                <Text variant="label" as="p" numeric>
                  {t("counts", {
                    done: count("done"),
                    partial: count("partial"),
                    notDone: count("not_done"),
                  })}
                </Text>
                <CheckResultList>
                  {report.items.map((item, index) => {
                    const status = itemStatusOf(item.status);
                    return (
                      <CheckResultRow
                        key={`${index}:${item.spec}`}
                        state={ITEM_RESULTS[status]}
                        stateLabel={t(`status.${status}`)}
                        name={item.spec}
                      >
                        {item.note === null ? null : (
                          <Text variant="meta" wrap="anywhere">
                            {item.note}
                          </Text>
                        )}
                      </CheckResultRow>
                    );
                  })}
                </CheckResultList>
              </>
            )}
            {report.deviations.length === 0 ? null : (
              <Card surface="inset">
                <div {...stylex.props(styles.lines)}>
                  <Text variant="label" as="p">
                    {t("deviations")}
                  </Text>
                  {report.deviations.map((deviation) => (
                    <Text key={deviation} variant="ui" as="p" wrap="anywhere">
                      {deviation}
                    </Text>
                  ))}
                </div>
              </Card>
            )}
            {report.pullRequestUrls.length === 0 ? null : (
              <div {...stylex.props(styles.lines)}>
                <Text variant="label" as="p">
                  {t("pullRequests")}
                </Text>
                {report.pullRequestUrls.map((url) => (
                  <Text key={url} variant="ui" as="p" wrap="anywhere">
                    {isWebUrl(url) ? (
                      <TextLink href={url} external>
                        {url.replace(/^https?:\/\//u, "")}
                      </TextLink>
                    ) : (
                      url
                    )}
                  </Text>
                ))}
              </div>
            )}
          </>
        )}
      </PanelSection>
    </div>
  );
}

const styles = stylex.create({
  lines: { display: "flex", flexDirection: "column", gap: space.s1, minWidth: 0 },
});
