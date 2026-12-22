import * as stylex from "@stylexjs/stylex";
import type { DevicesView } from "@ganger/app/devices/connection";
import type { MobileAccessResult, MobileAccessView, PortInUse } from "@ganger/app/mobile-access";
import {
  Actions,
  Button,
  InfoTip,
  SettingsGroup,
  NumberedList,
  SettingsRow,
  Switch,
  Text,
  TextLink,
  VisuallyHidden,
  buttonStyles,
  focusStyles,
  type SaveState,
} from "@ganger/ui";
import { space } from "@ganger/ui/tokens.stylex";
import { useEffect, useId, useRef, useState, type ReactNode, type RefObject } from "react";
import { useTranslations } from "use-intl";
import { particlesOf } from "../format/particles";
import { PhoneList, PhoneQr, type DeviceActions } from "./mobile-phones";
import { SaveStatusText } from "./save-status-text";
import { SettingsFrame } from "./settings-frame";

export const TAILSCALE_DOWNLOAD_URL = "https://tailscale.com/download";

export interface MobileActions {
  turnOn: () => Promise<MobileAccessResult>;
  turnOff: () => Promise<MobileAccessResult>;
  recheck: () => Promise<MobileAccessView | null>;
}

export interface MobileScreenProps {
  access: MobileAccessView;
  devices: DevicesView;
  deviceActions: DeviceActions;
  actions: MobileActions;
  nav: ReactNode;
}

type Status = { tone: "done" | "problem"; text: ReactNode } | null;

export function MobileScreen({ access, devices, deviceActions, actions, nav }: MobileScreenProps) {
  const t = useTranslations("settings");
  const [status, setStatus] = useState<Status>(null);
  const statusRef = useRef<HTMLDivElement>(null);
  const report = (next: Status) => {
    setStatus(next);
    statusRef.current?.focus();
  };
  return (
    <SettingsFrame title={t("pages.mobile")} nav={nav}>
      {access.kind === "needs-tailscale" ? (
        <NeedsTailscale actions={actions} report={report} />
      ) : (
        <OpenRow
          access={access}
          devices={devices}
          deviceActions={deviceActions}
          actions={actions}
          report={report}
          statusRef={statusRef}
        />
      )}
      {access.kind === "on" || devices.devices.length === 0 ? null : (
        <SettingsGroup>
          <PhoneList view={devices} actions={deviceActions} report={report} statusRef={statusRef} />
        </SettingsGroup>
      )}
      <div ref={statusRef} tabIndex={-1} role="status" {...stylex.props(focusStyles.target)}>
        {status === null ? null : (
          <Text variant="meta" {...(status.tone === "problem" ? { tone: "problem" } : {})}>
            {status.text}
          </Text>
        )}
      </div>
    </SettingsFrame>
  );
}

type Report = (status: Status) => void;

function OpenLabelInfo({ content }: { content: string }) {
  const t = useTranslations("settings");
  return <InfoTip label={t("infoLabel", { label: t("mobile.open") })} content={content} />;
}

function usePortInUseText(): (port: PortInUse) => string {
  const t = useTranslations("settings.mobile");
  return (port) =>
    t(port.isPublic ? "portInUsePublic" : "portInUse", { uses: port.uses.join(", ") });
}

function useRefusalText(): (result: Exclude<MobileAccessResult, { ok: true }>) => ReactNode {
  const t = useTranslations("settings.mobile");
  const portText = usePortInUseText();
  return (result) => {
    if (result.reason === "port-in-use" && result.portInUse !== undefined) {
      return portText(result.portInUse);
    }
    if (result.reason === "serve-failed" && result.approvalUrl !== undefined) {
      return (
        <>
          {t("needsHttps")}{" "}
          <TextLink href={result.approvalUrl} external>
            {t("approve")}
          </TextLink>
        </>
      );
    }
    return t(`refusal.${result.reason}`);
  };
}

function OpenRow({
  access,
  devices,
  deviceActions,
  actions,
  report,
  statusRef,
}: {
  access: Exclude<MobileAccessView, { kind: "needs-tailscale" }>;
  devices: DevicesView;
  deviceActions: DeviceActions;
  actions: MobileActions;
  report: Report;
  statusRef: RefObject<HTMLDivElement | null>;
}) {
  const t = useTranslations("settings.mobile");
  const portText = usePortInUseText();
  const refusalText = useRefusalText();
  const labelId = useId();
  const switchId = useId();
  const [status, setStatus] = useState<SaveState>("idle");
  const [problem, setProblem] = useState<ReactNode>(null);
  const [wanted, setWanted] = useState<boolean | null>(null);
  const on = access.kind === "on";
  useEffect(() => setWanted(null), [on]);
  const change = async (next: boolean) => {
    setWanted(next);
    setStatus("saving");
    setProblem(null);
    try {
      const result = await (next ? actions.turnOn() : actions.turnOff());
      if (result.ok) {
        setStatus("saved");
        return;
      }
      setStatus("reverted");
      setWanted(null);
      setProblem(refusalText(result));
    } catch {
      setStatus("reverted");
      setWanted(null);
      setProblem(t("failed"));
    }
  };
  const blockedPort = access.kind === "off" ? access.portInUse : null;
  const note =
    blockedPort !== null ? (
      <Text variant="meta" tone="problem">
        {portText(blockedPort)}
      </Text>
    ) : access.kind === "on" && access.fallbackPort !== null ? (
      <Text variant="meta">
        {t("fallbackPort", {
          port: String(access.fallbackPort),
          direction: particlesOf(String(access.fallbackPort)).direction,
        })}
      </Text>
    ) : null;
  return (
    <SettingsGroup>
      <SettingsRow
        label={t("open")}
        labelId={labelId}
        labelFor={switchId}
        info={
          <OpenLabelInfo
            content={
              access.kind === "off"
                ? t("offInfo")
                : access.viaTailscale
                  ? t("onInfo")
                  : t("savedInfo")
            }
          />
        }
        {...(access.kind === "off"
          ? { detail: t("tailscaleConnected", { host: access.host }), detailTone: "pass" as const }
          : {
              detail: (
                <>
                  <Text variant="meta" mono>
                    {access.address}
                  </Text>
                  {t("onDetail")}
                </>
              ),
            })}
        status={<SaveStatusText status={status} />}
        control={
          <Switch
            id={switchId}
            aria-labelledby={labelId}
            checked={wanted ?? on}
            disabled={status === "saving" || blockedPort !== null}
            onCheckedChange={(next) => void change(next)}
          />
        }
        message={
          problem === null && note === null ? null : (
            <>
              {problem === null ? null : (
                <Text variant="meta" as="p" tone="problem" role="alert">
                  {problem}
                </Text>
              )}
              {note}
            </>
          )
        }
        {...(access.kind === "on"
          ? { expanded: <PhoneQr view={devices} actions={deviceActions} /> }
          : {})}
      />
      {access.kind === "on" ? (
        <PhoneList view={devices} actions={deviceActions} report={report} statusRef={statusRef} />
      ) : null}
    </SettingsGroup>
  );
}

function NeedsTailscale({ actions, report }: { actions: MobileActions; report: Report }) {
  const t = useTranslations("settings.mobile.needs");
  const tSettings = useTranslations("settings");
  const [busy, setBusy] = useState(false);
  const recheck = async () => {
    setBusy(true);
    try {
      const next = await actions.recheck();
      if (next?.kind === "needs-tailscale") report({ tone: "problem", text: t("stillMissing") });
      else report(null);
    } catch {
      report({ tone: "problem", text: tSettings("mobile.failed") });
    } finally {
      setBusy(false);
    }
  };
  return (
    <SettingsGroup padded>
      <div {...stylex.props(styles.needs)}>
        <div {...stylex.props(styles.lines)}>
          <Text variant="title" tone="strong">
            {t("title")}
          </Text>
          <Text variant="meta">{t("body")}</Text>
        </div>
        <NumberedList items={[t("step1"), t("step2")]} />
        <Actions>
          <a
            href={TAILSCALE_DOWNLOAD_URL}
            target="_blank"
            rel="noreferrer"
            data-variant="primary"
            {...stylex.props(...buttonStyles("primary"))}
          >
            {t("download")}
            <span aria-hidden="true">{t("externalMark")}</span>
            <VisuallyHidden>{tSettings("externalLink")}</VisuallyHidden>
          </a>
          <Button busy={{ active: busy, label: t("rechecking") }} onClick={() => void recheck()}>
            {t("recheck")}
          </Button>
        </Actions>
      </div>
    </SettingsGroup>
  );
}

const styles = stylex.create({
  needs: { display: "flex", flexDirection: "column", alignItems: "flex-start", gap: space.s4 },
  lines: { display: "flex", flexDirection: "column", gap: space.s1 },
});
