import * as stylex from "@stylexjs/stylex";
import { CodeBlock, InfoTip, PanelSection, Text } from "@ganger/ui";
import { space } from "@ganger/ui/tokens.stylex";
import type { RunnerTeamRunnerView, RunnerView } from "@ganger/app/runners/model";
import type { ReactNode } from "react";
import { useTranslations } from "use-intl";
import { LabeledTime } from "../format/labeled-time";
import { useTime } from "../format/time";
import { CopyButton } from "../settings/copy-button";

const NPM_INSTALL_COMMAND = "npm i -g swarmpost";
const HOMEBREW_INSTALL_COMMAND = "brew install sht02048/tap/swarmpost";

export function TeamRunnerSection({
  runner,
  recheckButton,
}: {
  runner: RunnerView;
  recheckButton: ReactNode;
}) {
  const t = useTranslations("runners.panel.teamRunner");
  const { ago } = useTime();
  const team = runner.teamRunner ?? null;
  return (
    <PanelSection
      titleRole="subheading"
      title={t("title")}
      info={<InfoTip label={t("infoLabel")} content={t("info")} />}
      {...(team === null
        ? {}
        : {
            meta: (
              <LabeledTime dateTime={team.checkedAt} label={t("readLabel")}>
                {ago(team.checkedAt, team.agoMs)}
              </LabeledTime>
            ),
          })}
    >
      {team === null ? (
        <Text variant="ui">{t("notRead")}</Text>
      ) : (
        <TeamRunnerCheckResult
          team={team}
          configuredPath={runner.swarmpostPath ?? null}
          recheckButton={recheckButton}
        />
      )}
    </PanelSection>
  );
}

function TeamRunnerCheckResult({
  team,
  configuredPath,
  recheckButton,
}: {
  team: RunnerTeamRunnerView;
  configuredPath: string | null;
  recheckButton: ReactNode;
}) {
  const t = useTranslations("runners.panel.teamRunner");
  switch (team.kind) {
    case "ready":
      return (
        <div {...stylex.props(styles.result)}>
          <Text variant="ui" as="p">
            {t("version", { version: team.version })}
          </Text>
          {team.path === null ? null : <FoundPath path={team.path} />}
        </div>
      );
    case "needs-node":
      return (
        <div {...stylex.props(styles.result)}>
          <Text variant="ui" as="p">
            {team.found === null
              ? t("needsNode", { minimum: team.minimumMajor })
              : t("needsNodeFound", { minimum: team.minimumMajor, found: team.found })}
          </Text>
          <FoundPath path={team.path} />
        </div>
      );
    case "unusable":
      return <Text variant="ui">{t("unusable", { detail: team.detail })}</Text>;
    case "not-installed":
      return (
        <div {...stylex.props(styles.install)}>
          <Text variant="ui" as="p">
            {t("notInstalled")}
          </Text>
          {configuredPath === null ? null : (
            <Text variant="meta" as="p" wrap="anywhere">
              {t("notAtConfiguredPath", { path: configuredPath })}
            </Text>
          )}
          <Text variant="meta" as="p">
            {t("install")}
          </Text>
          <InstallCommand command={NPM_INSTALL_COMMAND} />
          {team.homebrew ? (
            <>
              <Text variant="meta" as="p">
                {t("installWithHomebrew")}
              </Text>
              <InstallCommand command={HOMEBREW_INSTALL_COMMAND} />
            </>
          ) : null}
          <span>{recheckButton}</span>
        </div>
      );
  }
}

function FoundPath({ path }: { path: string }) {
  return (
    <Text variant="meta" as="p" mono wrap="anywhere">
      {path}
    </Text>
  );
}

function InstallCommand({ command }: { command: string }) {
  const t = useTranslations("runners.panel.teamRunner");
  return (
    <div {...stylex.props(styles.command)}>
      <CodeBlock tone="command" label={t("commandLabel")}>
        {command}
      </CodeBlock>
      <span>
        <CopyButton
          value={command}
          copied={t("copied")}
          failed={t("copyFailed")}
          aria-label={t("copyLabel", { command })}
        >
          {t("copy")}
        </CopyButton>
      </span>
    </div>
  );
}

const styles = stylex.create({
  result: { display: "flex", flexDirection: "column", gap: space.s1, minWidth: 0 },
  install: { display: "flex", flexDirection: "column", gap: space.s3, minWidth: 0 },
  command: { display: "flex", flexDirection: "column", gap: space.s2, minWidth: 0 },
});
