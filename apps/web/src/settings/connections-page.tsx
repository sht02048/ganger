import * as stylex from "@stylexjs/stylex";
import {
  Button,
  ChevronRightIcon,
  InfoTip,
  Menu,
  MenuItem,
  MoreIcon,
  SettingsFieldRow,
  SettingsGroup,
  SettingsRow,
  SettingsSection,
  StatusPill,
  Text,
  PlusIcon,
} from "@ganger/ui";
import { space } from "@ganger/ui/tokens.stylex";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { useTranslations } from "use-intl";
import { funnelPrefillAddress } from "@ganger/app/funnel-setup";
import type {
  ConnectionCheckView,
  GitHubAuthView,
  SecretHint,
  SettingsPage,
  TrackerConnectionView,
  WebhookSetupView,
} from "@ganger/app/settings/model";
import { useTime } from "../format/time";
import { GITHUB_TOKEN_URL, LINEAR_API_KEY_URL } from "../onboarding/model";
import { AddConnectionSheet } from "./add-connection-sheet";
import { ConnectionNameRow } from "./connection-detail";
import { ExternalLink, useCredentialReason } from "./credential-forms";
import { EditableRow } from "./editable-row";
import { GitHubAuthPanel, usableGhAccounts, useGitHubSourceDetail } from "./github-auth";
import type { UnsavedGuard } from "./navigation-guard";
import { useInlineEdit, useRowSaved } from "./row-state";
import { SaveStatusText } from "./save-status-text";
import { SettingsFrame, withSettingsEditors } from "./settings-frame";
import {
  ChangeButton,
  FocusFirst,
  WEBHOOK_ADDRESS_ROW_ID,
  actionLinkProps,
  useConnectionWebhookDetail,
  type RenderSettingsLink,
} from "./settings-page";
import { SubmitError, useSubmit, type SettingsActions } from "./settings-screen";
import { AddressEditor } from "./webhook-section";

export interface ConnectionsScreenProps {
  page: Pick<SettingsPage, "install">;
  setup: WebhookSetupView;
  github: GitHubAuthView | undefined;
  actions: SettingsActions;
  renderLink: RenderSettingsLink;
  openConnection: (connectionId: string) => void;
  nav: ReactNode;
  renderGuard?: (guard: UnsavedGuard) => ReactNode;
}

export function connectionBoxId(connectionId: string): string {
  return `connection-${connectionId}`;
}

function ConnectionsPage({
  page,
  setup,
  github,
  actions,
  renderLink,
  openConnection,
  nav,
}: ConnectionsScreenProps) {
  const t = useTranslations("settings");
  const [adding, setAdding] = useState(false);
  const addRef = useRef<HTMLButtonElement>(null);
  const { connections, addresses } = page.install;
  return (
    <SettingsFrame title={t("pages.connections")} nav={nav}>
      <SettingsSection id="shared" title={t("connections.shared")}>
        <SettingsGroup>
          <WebhookAddressRow
            address={addresses.webhookAddress}
            checked={addresses.webhookAddressChecked}
            setup={setup}
            actions={actions}
          />
        </SettingsGroup>
      </SettingsSection>
      <SettingsSection
        id="linear"
        title={t("connections.linear")}
        actions={
          <Button
            ref={addRef}
            aria-haspopup="dialog"
            aria-label={t("connections.addLabel")}
            onClick={() => setAdding(true)}
          >
            <PlusIcon />
            {t("connections.add")}
          </Button>
        }
      >
        {connections.length === 0 ? (
          <SettingsGroup>
            <SettingsRow label={t("connections.none")} />
          </SettingsGroup>
        ) : null}
        {connections.map((connection) => (
          <ConnectionBox
            key={connection.id}
            connection={connection}
            now={page.install.mcp.now}
            actions={actions}
            renderLink={renderLink}
          />
        ))}
      </SettingsSection>
      <SettingsSection id="github" title={t("github.label")}>
        <GitHubRows
          connected={page.install.githubConnected}
          view={github}
          unread={page.install.unreadPrRuns}
          actions={actions}
        />
      </SettingsSection>
      <AddConnectionSheet
        open={adding}
        actions={actions}
        onClose={() => setAdding(false)}
        onSaved={(connectionId, openWebhook) => {
          setAdding(false);
          if (openWebhook) openConnection(connectionId);
        }}
        finalFocus={() => addRef.current}
      />
    </SettingsFrame>
  );
}

function WebhookAddressRow({
  address,
  checked,
  setup,
  actions,
}: {
  address: string | null;
  checked: boolean;
  setup: WebhookSetupView;
  actions: SettingsActions;
}) {
  const t = useTranslations("settings");
  const edit = useInlineEdit("webhook-address");
  const saved = useRowSaved();
  const labelId = useId();
  const label = t("connections.webhookAddress");
  return (
    <SettingsRow
      id={WEBHOOK_ADDRESS_ROW_ID}
      label={label}
      labelId={labelId}
      info={
        <InfoTip label={t("infoLabel", { label })} content={t("connections.webhookAddressInfo")} />
      }
      detail={
        address === null
          ? t("connections.webhookAddressNone")
          : checked
            ? address
            : t("webhook.address.notChecked", { address })
      }
      detailMono={address !== null && checked}
      detailTone={address !== null && !checked ? "problem" : "default"}
      status={<SaveStatusText status={saved.status} />}
      control={
        edit.open ? undefined : (
          <ChangeButton
            edit={edit}
            label={label}
            action={address === null ? t("addresses.set") : t("change")}
          />
        )
      }
      expanded={
        edit.open ? (
          <FocusFirst onEscape={edit.close}>
            <AddressEditor
              initial={address ?? funnelPrefillAddress(setup.funnel) ?? ""}
              setup={setup}
              actions={actions}
              onClose={edit.close}
              onSaved={() => {
                saved.show();
                edit.close();
              }}
            />
          </FocusFirst>
        ) : null
      }
    />
  );
}

export function useSecretHintText(): (hint: SecretHint | null, none: string) => string {
  const t = useTranslations("settings.connections");
  return (hint, none) => (hint === null ? none : t("keySaved"));
}

export function ConnectionStatus({ check }: { check: ConnectionCheckView | null }) {
  const t = useTranslations("settings.connections.status");
  const time = useTime();
  if (check === null) return <Text variant="meta">{t("unchecked")}</Text>;
  const name =
    check.result === "ok"
      ? t("ok")
      : check.result === "unauthorized"
        ? t("unauthorized")
        : t("unreachable");
  return (
    <span {...stylex.props(styles.status)}>
      <StatusPill status={check.result === "ok" ? "connected" : "connection-problem"} changeMotion>
        {name}
      </StatusPill>
      <Text variant="meta">{time.ago(check.at, check.agoMs)}</Text>
    </span>
  );
}

function ConnectionBox({
  connection,
  now,
  actions,
  renderLink,
}: {
  connection: TrackerConnectionView;
  now: string;
  actions: SettingsActions;
  renderLink: RenderSettingsLink;
}) {
  const t = useTranslations("settings");
  const check = useSubmit();
  const describe = useCredentialReason("tracker");
  const hintText = useSecretHintText();
  const nameEditId = `connection-name-${connection.id}`;
  const nameEdit = useInlineEdit(nameEditId);
  const menuRef = useRef<HTMLButtonElement>(null);
  const renamed = useRowSaved();
  useFocusBackWhenClosed(nameEdit.open, menuRef);
  const webhookDetail = useConnectionWebhookDetail(connection, now);
  const keyLabel = t("connection.apiKey");
  const webhookOff = connection.webhook.kind === "off";
  return (
    <div id={connectionBoxId(connection.id)}>
      <SettingsGroup label={connection.name}>
        <SettingsFieldRow
          wideLabel
          label={
            <span {...stylex.props(styles.head)}>
              <span>{connection.name}</span>
              <ConnectionStatus check={connection.lastCheck} />
            </span>
          }
          status={<SaveStatusText status={renamed.status} />}
          action={
            <span {...stylex.props(styles.headActions)}>
              <Button
                aria-label={t("connections.checkLabel", { name: connection.name })}
                busy={{ active: check.sending, label: t("connections.checking") }}
                onClick={() =>
                  check.run(
                    () => actions.checkConnection({ id: connection.id }),
                    t("connections.checkOk", { name: connection.name }),
                  )
                }
              >
                {t("connections.check")}
              </Button>
              <Menu
                variant="icon"
                label={t("connections.menu", { name: connection.name })}
                triggerRef={menuRef}
                trigger={<MoreIcon />}
              >
                <MenuItem value="rename" onSelect={nameEdit.show}>
                  {t("connections.rename")}
                </MenuItem>
              </Menu>
            </span>
          }
          below={
            check.state.kind === "failed" ? (
              <SubmitError state={check.state} describe={describe} />
            ) : null
          }
        />
        {nameEdit.open ? (
          <ConnectionNameRow
            connection={connection}
            actions={actions}
            editId={nameEditId}
            onSaved={renamed.show}
          />
        ) : null}
        <EditableRow
          editId={`connection-key-${connection.id}`}
          label={keyLabel}
          info={
            <InfoTip
              label={t("infoLabel", { label: t("connections.keyInfoLabel") })}
              content={t("connections.keyInfo")}
            />
          }
          value={hintText(connection.apiKey, t("connections.keyNone"))}
          input={{ kind: "secret", placeholder: t("credentials.keyPlaceholder") }}
          pending="checking"
          hint={
            <ExternalLink href={LINEAR_API_KEY_URL}>{t("credentials.keyGuideLink")}</ExternalLink>
          }
          validate={(value) => (value.trim() === "" ? t("credentials.keyRequired") : null)}
          describeError={describe}
          save={(value) =>
            actions.saveConnection({ id: connection.id, apiKey: value.trim(), webhookSecret: "" })
          }
        />
        <SettingsFieldRow
          label={t("connections.webhook")}
          value={webhookDetail}
          valueTone={connection.webhook.kind === "rejected" ? "problem" : "default"}
          action={renderLink(
            { kind: "connection", connectionId: connection.id },
            {
              ...actionLinkProps,
              "aria-label": webhookOff
                ? t("connections.webhookOnLabel", { name: connection.name })
                : t("connections.webhookSetupLabel", { name: connection.name }),
              children: (
                <>
                  {webhookOff ? t("connections.webhookOn") : t("connections.webhookSetup")}
                  <ChevronRightIcon />
                </>
              ),
            },
          )}
        />
      </SettingsGroup>
    </div>
  );
}

function useFocusBackWhenClosed(
  open: boolean,
  target: React.RefObject<HTMLButtonElement | null>,
): void {
  const wasOpen = useRef(open);
  useEffect(() => {
    const focusLost = document.activeElement === null || document.activeElement === document.body;
    if (wasOpen.current && !open && focusLost) target.current?.focus();
    wasOpen.current = open;
  }, [open, target]);
}

function GitHubRows({
  connected,
  view,
  unread,
  actions,
}: {
  connected: boolean;
  view: GitHubAuthView | undefined;
  unread: SettingsPage["install"]["unreadPrRuns"];
  actions: SettingsActions;
}) {
  const t = useTranslations("settings");
  const hintText = useSecretHintText();
  const describe = useCredentialReason("github");
  const unreadDetail =
    unread["no-access"] > 0
      ? t("github.unreadNoAccess", { count: unread["no-access"] })
      : unread.other > 0
        ? t("github.unreadOther", { count: unread.other })
        : null;
  const source = useGitHubSourceDetail(view, connected);
  const accountsEdit = useInlineEdit("github");
  const accounts =
    view !== undefined && view.source === "gh" && view.cli.kind === "logged-in" && connected
      ? usableGhAccounts(view.cli.accounts).map((account) => account.login)
      : [];
  const sourceMissing = view !== undefined && view.source === "none";
  const problem = unreadDetail !== null || !connected || sourceMissing;
  const headLabel = accounts.length > 0 ? accounts.join(" · ") : t("github.accounts");
  const token = view?.token ?? null;
  const tokenSaved = token !== null || view?.tokenSaved === true;
  const tokenLabel = t("github.token");
  return (
    <SettingsGroup>
      <SettingsFieldRow
        wideLabel
        label={
          <span {...stylex.props(styles.head)}>
            <span>{headLabel}</span>
            {problem || view === undefined ? null : (
              <StatusPill status="connected">
                {accounts.length > 0 ? t("github.ghConnected") : source}
              </StatusPill>
            )}
          </span>
        }
        below={
          problem || view === undefined ? (
            <Text variant="meta" as="p" {...(problem ? { tone: "problem" as const } : {})}>
              {unreadDetail ?? source}
            </Text>
          ) : null
        }
        action={
          accountsEdit.open ? null : (
            <ChangeButton edit={accountsEdit} label={t("github.label")} action={t("github.open")} />
          )
        }
      />
      {accountsEdit.open ? (
        <SettingsRow
          label={headLabel}
          formOnly
          expanded={
            <FocusFirst onEscape={accountsEdit.close}>
              <GitHubAuthPanel
                view={view}
                connected={connected}
                actions={actions}
                tokenForm={false}
                onClose={accountsEdit.close}
              />
            </FocusFirst>
          }
        />
      ) : null}
      <EditableRow
        editId="github-token"
        label={tokenLabel}
        info={
          <InfoTip label={t("infoLabel", { label: tokenLabel })} content={t("github.tokenInfo")} />
        }
        value={hintText(
          token,
          tokenSaved
            ? t("github.tokenSaved")
            : view?.source === "gh"
              ? t("github.tokenNoneGh")
              : t("github.tokenNone"),
        )}
        action={tokenSaved ? t("github.tokenChange") : t("github.tokenAdd")}
        input={{ kind: "secret", placeholder: t("credentials.tokenPlaceholder") }}
        pending="checking"
        hint={<ExternalLink href={GITHUB_TOKEN_URL}>{t("github.guideLink")}</ExternalLink>}
        validate={(value) => (value.trim() === "" ? t("credentials.tokenRequired") : null)}
        describeError={describe}
        save={(value) => actions.saveGitHubToken({ token: value.trim() })}
      />
    </SettingsGroup>
  );
}

export const ConnectionsScreen = withSettingsEditors(ConnectionsPage);

const styles = stylex.create({
  status: { display: "inline-flex", alignItems: "center", gap: space.s2, flexWrap: "wrap" },
  head: {
    display: "inline-flex",
    alignItems: "center",
    flexWrap: "wrap",
    columnGap: space.s3,
    rowGap: space.px2,
    verticalAlign: "middle",
  },
  headActions: { display: "inline-flex", alignItems: "center", gap: space.s1 },
});
