import * as stylex from "@stylexjs/stylex";
import {
  Actions,
  AppFrame,
  Button,
  FrameNotice,
  ChevronRightIcon,
  EditIcon,
  ExternalIcon,
  ArrowUpRightIcon,
  LinearMark,
  FlatViewIcon,
  AllWorkspacesIcon,
  GroupedViewIcon,
  InfoIcon,
  PlusIcon,
  PullRequestIcon,
  QuestionIcon,
  RunIcon,
  UnknownIcon,
  InfoTip,
  Input,
  SectionNav,
  SettingsFieldRow,
  SettingsGroup,
  SettingsLayout,
  SettingsLinkRow,
  SettingsNav,
  SettingsRow,
  SettingsSection,
  SettingsStep,
  SettingsSteps,
  Switch,
  CheckIcon,
  CheckTick,
  Checklist,
  ChecklistItem,
  ChevronDownIcon,
  Chip,
  ChipSwatch,
  CloseIcon,
  CodeBlock,
  QrCode,
  DataTable,
  DataTableBody,
  DataTableCell,
  DataTableHead,
  DataTableHeader,
  DataTableRow,
  DataTableRowHeader,
  Card,
  Disclosure,
  DividedItem,
  DividedList,
  DoneMark,
  FailureBar,
  GangerMark,
  BlockerChip,
  BlockerChips,
  KanbanCard,
  KanbanCards,
  PrChip,
  PrChipMore,
  Menu,
  MenuItem,
  MoreIcon,
  KanbanColumn,
  KanbanSubheading,
  NoticeLayout,
  NumberedList,
  BulletList,
  LinkChip,
  HumanCheckBrief,
  OUTCOME_TONES,
  OutcomeBar,
  OutcomeSwatch,
  PageHeader,
  Popover,
  PickerPopover,
  QuestionForm,
  QuestionSent,
  InputHistory,
  ClampedText,
  ExchangeLane,
  LaneAxisEvent,
  LaneCard,
  LaneChoices,
  LaneDivider,
  LaneGap,
  LaneQuote,
  LaneSlot,
  EventList,
  FoldedList,
  PanelSection,
  HumanCheckIcon,
  PermissionIcon,
  RadioGroup,
  RadioOption,
  RailBrand,
  RailLinkContent,
  RailNav,
  RailNavList,
  RailStatic,
  RemovableChip,
  ScreenLayout,
  Section,
  StackedBarChart,
  StepActions,
  StepMarker,
  StepNav,
  StepNavItem,
  Text,
  RowLink,
  TextLink,
  Textarea,
  VisuallyHidden,
  WindowChrome,
  WorkspaceBadge,
  railLinkStyles,
  ScrollRegion,
  Sheet,
  StatusPill,
  showToast,
} from "@ganger/ui";
import { size, space } from "@ganger/ui/tokens.stylex";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { useTranslations } from "use-intl";
import { LabeledTime } from "../format/labeled-time";

export const blockSectionIds = [
  "shell",
  "links",
  "chips",
  "choices",
  "question",
  "codeBlock",
  "qrCode",
  "dataTable",
  "outcomes",
  "steps",
  "disclosure",
  "dividedList",
  "popover",
  "pickerPopover",
  "kanban",
  "sheet",
  "settingsRows",
  "settingsSteps",
  "sectionNav",
  "settingsNav",
  "icons",
] as const;

const sampleSegments = [
  { tone: "succeeded", value: 6 },
  { tone: "failed", value: 2 },
  { tone: "canceled", value: 1 },
] as const;

function Demo({ children }: { children: ReactNode }) {
  return <div {...stylex.props(styles.demo)}>{children}</div>;
}

const PENDING_DEMO_MS = 2_000;

function ShellPreview({ titleBarHidden }: { titleBarHidden: boolean }) {
  const t = useTranslations("ds.blocks");
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState(false);
  useEffect(() => {
    if (!pending) return;
    const timer = setTimeout(() => setPending(false), PENDING_DEMO_MS);
    return () => clearTimeout(timer);
  }, [pending]);
  return (
    <figure {...stylex.props(styles.shell)}>
      <figcaption {...stylex.props(styles.caption)}>
        <Text variant="label">{titleBarHidden ? t("shell.desktop") : t("shell.web")}</Text>
        {titleBarHidden ? null : (
          <Actions>
            <Text variant="meta">{t("shell.pending")}</Text>
            <Button
              variant="ghost"
              aria-disabled={pending}
              onClick={() => {
                if (pending) return;
                setPending(true);
              }}
            >
              {t("shell.pendingDemo")}
            </Button>
            <Text variant="meta">{t("shell.noticeNote")}</Text>
            <Button variant="ghost" aria-pressed={notice} onClick={() => setNotice(!notice)}>
              {t("shell.noticeDemo")}
            </Button>
          </Actions>
        )}
      </figcaption>
      <WindowChrome titleBarHidden={titleBarHidden}>
        <div inert={titleBarHidden} {...stylex.props(styles.frame)}>
          <AppFrame
            fill={false}
            pending={{ active: pending, label: t("shell.pendingLabel") }}
            notice={
              notice ? (
                <FrameNotice
                  message={t("shell.noticeMessage")}
                  aside={t("shell.noticeAside")}
                  action={<Button compact>{t("shell.noticeAction")}</Button>}
                />
              ) : undefined
            }
            rail={
              <>
                <RailStatic>
                  <WorkspaceBadge name={t("shell.workspace")} initial="A" />
                </RailStatic>
                <RailNav label={t("shell.navLabel")}>
                  <RailNavList>
                    <li>
                      <a href="#shell" aria-current="page" {...stylex.props(railLinkStyles(true))}>
                        <RailLinkContent
                          icon={<CheckIcon />}
                          name={t("shell.current")}
                          issues={0}
                        />
                      </a>
                    </li>
                    <li>
                      <a href="#shell" {...stylex.props(railLinkStyles(false))}>
                        <RailLinkContent icon={<CloseIcon />} name={t("shell.issues")} issues={2} />
                      </a>
                    </li>
                    <li>
                      <a href="#shell" {...stylex.props(railLinkStyles(false))}>
                        <RailLinkContent
                          icon={<InfoIcon />}
                          name={t("shell.todo")}
                          issues={3}
                          badge="todo"
                        />
                      </a>
                    </li>
                  </RailNavList>
                </RailNav>
                <RailBrand>
                  <GangerMark tone="brand" label={t("shell.brand")} />
                </RailBrand>
              </>
            }
          >
            <ScreenLayout
              fill={false}
              header={
                <PageHeader
                  title={t("shell.pageTitle")}
                  actions={<Button variant="primary">{t("shell.action")}</Button>}
                />
              }
            >
              <NoticeLayout>
                <Text variant="body">{t("shell.notice")}</Text>
              </NoticeLayout>
            </ScreenLayout>
          </AppFrame>
        </div>
      </WindowChrome>
    </figure>
  );
}

export function BlockSections() {
  const t = useTranslations("ds.blocks");
  const tNav = useTranslations("ds.nav");
  const radioName = useId();
  const chartId = useId();
  const [choice, setChoice] = useState("retry");
  const [note, setNote] = useState("");
  const [chips, setChips] = useState<ReadonlyArray<string>>([t("chips.runner"), t("chips.days")]);
  const [popoverOpen, setPopoverOpen] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const kanbanHead = useRef<HTMLElement | null>(null);

  return (
    <>
      <div id="shell">
        <Section title={tNav("shell")} note={t("shell.note")}>
          <div {...stylex.props(styles.shells)}>
            <ShellPreview titleBarHidden={false} />
            <ShellPreview titleBarHidden />
          </div>
        </Section>
      </div>

      <div id="links">
        <Section title={tNav("links")} note={t("links.note")}>
          <Demo>
            <span {...stylex.props(styles.row)}>
              <TextLink href="#links">{t("links.accent")}</TextLink>
              <TextLink href="#links" tone="quiet">
                {t("links.quiet")}
              </TextLink>
              <TextLink href="#links" tone="action">
                {t("links.action")}
              </TextLink>
              <TextLink href="#links" tone="plain">
                {t("links.plain")}
              </TextLink>
              <RowLink href="#links">{t("links.row")}</RowLink>
            </span>
            <Text variant="ui" tone="problem">
              {t("links.problemTone")}
            </Text>
          </Demo>
        </Section>
      </div>

      <div id="chips">
        <Section title={tNav("chips")} note={t("chips.note")}>
          <Demo>
            <span {...stylex.props(styles.row)}>
              <Chip strong>{t("chips.required")}</Chip>
              <Chip>{t("chips.optional")}</Chip>
              <Chip tone="accent">{t("chips.you")}</Chip>
              <ChipSwatch tone="accent" />
              <ChipSwatch />
              <Chip tone="accent">
                <VisuallyHidden>{t("chips.youLabel")}</VisuallyHidden>
                <span aria-hidden>{t("chips.remoteLogin")}</span>
              </Chip>
              <LinkChip href={t("question.refLink")} title={t("question.refLink")}>
                {t("question.refLinkName")}
              </LinkChip>
            </span>
            <span {...stylex.props(styles.row)}>
              {chips.map((chip) => (
                <RemovableChip
                  key={chip}
                  removeLabel={t("chips.remove", { condition: chip })}
                  onRemove={() => setChips((all) => all.filter((c) => c !== chip))}
                >
                  {chip}
                </RemovableChip>
              ))}
            </span>
          </Demo>
        </Section>
      </div>

      <div id="choices">
        <Section title={tNav("choices")} note={t("choices.note")}>
          <Demo>
            <div {...stylex.props(styles.narrow)}>
              <RadioGroup>
                {(["retry", "skip"] as const).map((value) => (
                  <RadioOption
                    key={value}
                    name={radioName}
                    value={value}
                    checked={choice === value}
                    onCheck={() => setChoice(value)}
                  >
                    {t(`choices.${value}`)}
                  </RadioOption>
                ))}
              </RadioGroup>
              <Textarea
                aria-label={t("choices.textareaLabel")}
                rows={3}
                value={note}
                onValueChange={setNote}
                placeholder={t("choices.textareaPlaceholder")}
              />
            </div>
          </Demo>
        </Section>
      </div>

      <div id="question">
        <Section title={tNav("question")} note={t("question.note")}>
          <Demo>
            <div {...stylex.props(styles.narrow)}>
              <QuestionForm
                lead={[t("question.lead")]}
                choices={[
                  { marker: "A", text: t("question.wait"), answer: `(A) ${t("question.wait")}` },
                  { marker: "B", text: t("question.start"), answer: `(B) ${t("question.start")}` },
                ]}
                after={[t("question.after")]}
                labels={{
                  other: t("question.other"),
                  otherLabel: t("question.otherLabel"),
                  otherPlaceholder: t("question.otherPlaceholder"),
                  answerLabel: t("question.answerLabel"),
                  pick: t("question.pick"),
                  empty: t("question.empty"),
                  send: t("question.send"),
                  sending: t("question.sending"),
                  failed: t("question.failed"),
                }}
                onSend={() => Promise.resolve()}
              />
            </div>
          </Demo>
          <Demo>
            <div {...stylex.props(styles.narrow)}>
              <QuestionForm
                lead={[t("question.headline")]}
                choices={[
                  {
                    marker: null,
                    text: t("question.sqlite"),
                    answer: `${t("question.sqlite")} (${t("question.recommended")})`,
                    recommended: true,
                    plus: t("question.sqlitePlus"),
                    minus: t("question.sqliteMinus"),
                  },
                  {
                    marker: null,
                    text: t("question.memory"),
                    answer: t("question.memory"),
                    recommended: false,
                    plus: t("question.memoryPlus"),
                    minus: t("question.memoryMinus"),
                  },
                ]}
                structure={{
                  reasons: [t("question.reason")],
                  refs: [
                    { text: t("question.refLinkName"), href: t("question.refLink") },
                    { text: t("question.refPath"), href: null },
                  ],
                  labels: {
                    reasons: t("question.reasons"),
                    effects: t("question.effects"),
                    refs: t("question.refs"),
                    recommended: t("question.recommended"),
                  },
                }}
                labels={{
                  other: t("question.other"),
                  otherLabel: t("question.otherLabel"),
                  otherPlaceholder: t("question.otherPlaceholder"),
                  answerLabel: t("question.answerLabel"),
                  pick: t("question.pick"),
                  empty: t("question.empty"),
                  send: t("question.send"),
                  sending: t("question.sending"),
                  failed: t("question.failed"),
                }}
                onSend={() => Promise.resolve()}
              />
              <QuestionSent
                delivered={false}
                detail={t("question.sentDetail")}
                labels={{
                  sending: t("question.sentSending"),
                  delivered: t("question.sentDelivered"),
                }}
              />
              <QuestionSent
                delivered
                detail={t("question.sentDeliveredDetail")}
                labels={{
                  sending: t("question.sentSending"),
                  delivered: t("question.sentDelivered"),
                }}
              />
              <HumanCheckBrief
                headline={t("question.checkHeadline")}
                rest={[t("question.checkRest")]}
                status={[
                  { text: t("question.checkStatusGates"), look: "result" },
                  { text: t("question.checkStatusCi"), look: "result" },
                  { text: t("question.checkStatusHead"), look: "commit" },
                ]}
                checks={[
                  { text: t("question.checkSearch"), note: t("question.checkSearchNote") },
                  { text: t("question.checkLoading"), note: null },
                ]}
                effect={[t("question.checkEffect")]}
                undo={[t("question.checkUndo")]}
                risk={[]}
                refs={[{ text: t("question.refLinkName"), href: t("question.refLink") }]}
                labels={{
                  checks: t("question.checkChecks"),
                  effect: t("question.checkEffectLabel"),
                  undo: t("question.checkUndoLabel"),
                  refs: t("question.refs"),
                }}
              />
              <InputHistory
                divided
                visible={2}
                labels={{
                  title: t("question.historyTitle"),
                  count: t("question.historyCount"),
                  answer: t("question.historyAnswer"),
                  picked: t("question.historyPicked"),
                  more: (hidden) => t("question.historyMore", { count: hidden }),
                }}
                entries={[
                  {
                    id: "q-1",
                    kind: "question",
                    kindLabel: t("question.historyKindQuestion"),
                    title: t("question.historyQuestion"),
                    time: (
                      <LabeledTime
                        dateTime="2026-11-24T00:00:00.000Z"
                        label={t("question.historyTimeLabel")}
                      >
                        {t("question.historyTime1")}
                      </LabeledTime>
                    ),
                    answer: t("question.historyQuestionAnswer"),
                    lines: [
                      { text: t("question.historyQuestionAnswer"), picked: true },
                      { text: t("question.historyQuestionOther") },
                    ],
                  },
                  {
                    id: "p-1",
                    kind: "permission",
                    kindLabel: t("question.historyKindPermission"),
                    title: t("question.historyPermission"),
                    time: (
                      <LabeledTime
                        dateTime="2026-11-24T00:00:00.000Z"
                        label={t("question.historyTimeLabel")}
                      >
                        {t("question.historyTime2")}
                      </LabeledTime>
                    ),
                    answer: t("question.historyPermissionAnswer"),
                    request: { text: t("question.historyPermission"), code: true },
                    lines: [{ text: t("question.historyPermissionReason"), picked: true }],
                  },
                  {
                    id: "hc-1",
                    kind: "human-check",
                    kindLabel: t("question.historyKindCheck"),
                    title: t("question.historyCheck"),
                    time: (
                      <LabeledTime
                        dateTime="2026-11-24T00:00:00.000Z"
                        label={t("question.historyTimeLabel")}
                      >
                        {t("question.historyTime3")}
                      </LabeledTime>
                    ),
                    answer: t("question.historyCheckAnswer"),
                    request: { text: t("question.historyCheck"), code: false },
                  },
                ]}
              />
              <TimelinePreview />
              <ExchangeLanePreview />
            </div>
          </Demo>
        </Section>
      </div>

      <div id="codeBlock">
        <Section title={tNav("codeBlock")} note={t("codeBlock.note")}>
          <Demo>
            <div {...stylex.props(styles.narrow)}>
              <CodeBlock>{t("codeBlock.output")}</CodeBlock>
              <CodeBlock tone="command">{t("codeBlock.command")}</CodeBlock>
              <CodeBlock scroll label={t("codeBlock.logLabel")}>
                {t("codeBlock.log")}
              </CodeBlock>
            </div>
          </Demo>
        </Section>
      </div>

      <div id="qrCode">
        <Section title={tNav("qrCode")} note={t("qrCode.note")}>
          <Demo>
            <QrCode value={t("qrCode.value")} label={t("qrCode.label")} />
          </Demo>
        </Section>
      </div>

      <div id="dataTable">
        <Section title={tNav("dataTable")} note={t("dataTable.note")}>
          <Demo>
            <div {...stylex.props(styles.narrow)}>
              <DataTable label={t("dataTable.label")} framed>
                <DataTableHead>
                  <DataTableHeader>{t("dataTable.project")}</DataTableHeader>
                  <DataTableHeader align="end">{t("dataTable.runs")}</DataTableHeader>
                  <DataTableHeader shrink>
                    <VisuallyHidden>{t("dataTable.state")}</VisuallyHidden>
                  </DataTableHeader>
                </DataTableHead>
                <DataTableBody>
                  <DataTableRow>
                    <DataTableRowHeader strong>{t("dataTable.web")}</DataTableRowHeader>
                    <DataTableCell align="end" numeric>
                      12
                    </DataTableCell>
                    <DataTableCell>
                      <CheckTick done label={t("dataTable.done")} />
                    </DataTableCell>
                  </DataTableRow>
                  <DataTableRow>
                    <DataTableRowHeader strong>{t("dataTable.api")}</DataTableRowHeader>
                    <DataTableCell align="end" numeric>
                      3
                    </DataTableCell>
                    <DataTableCell>
                      <CheckTick done={false} label={t("dataTable.empty")} />
                    </DataTableCell>
                  </DataTableRow>
                </DataTableBody>
              </DataTable>
              <DataTable caption={t("dataTable.caption")} density="compact">
                <DataTableHead>
                  <DataTableHeader>{t("dataTable.day")}</DataTableHeader>
                  <DataTableHeader align="end">{t("dataTable.runs")}</DataTableHeader>
                </DataTableHead>
                <DataTableBody>
                  <DataTableRow>
                    <DataTableRowHeader>{t("dataTable.today")}</DataTableRowHeader>
                    <DataTableCell align="end">4</DataTableCell>
                  </DataTableRow>
                </DataTableBody>
              </DataTable>
              <ScrollRegion label={t("dataTable.scrollLabel")} minWidth="560px">
                <DataTable caption={t("dataTable.scrollLabel")} captionHidden fixed>
                  <DataTableHead>
                    <DataTableHeader>{t("dataTable.project")}</DataTableHeader>
                    <DataTableHeader align="end">{t("dataTable.runs")}</DataTableHeader>
                    <DataTableHeader align="end">{t("dataTable.state")}</DataTableHeader>
                  </DataTableHead>
                  <DataTableBody>
                    <DataTableRow>
                      <DataTableRowHeader strong>{t("dataTable.web")}</DataTableRowHeader>
                      <DataTableCell align="end" numeric>
                        12
                      </DataTableCell>
                      <DataTableCell align="end">{t("dataTable.done")}</DataTableCell>
                    </DataTableRow>
                  </DataTableBody>
                </DataTable>
              </ScrollRegion>
            </div>
          </Demo>
        </Section>
      </div>

      <div id="outcomes">
        <Section title={tNav("outcomes")} note={t("outcomes.note")}>
          <Demo>
            <div {...stylex.props(styles.narrow)}>
              <span {...stylex.props(styles.row)}>
                {OUTCOME_TONES.map((tone) => (
                  <span key={tone} {...stylex.props(styles.row)}>
                    <OutcomeSwatch tone={tone} />
                    <Text variant="meta">{t(`outcomes.${tone}`)}</Text>
                  </span>
                ))}
              </span>
              <OutcomeBar segments={sampleSegments} label={t("outcomes.barLabel")} />
              <FailureBar value={3} max={5} />
              <StackedBarChart
                label={t("outcomes.chartLabel")}
                detailsId={chartId}
                ticks={[0, 2, 4, 6, 8]}
                top={8}
                bars={[
                  { key: "a", title: t("outcomes.yesterday"), segments: sampleSegments },
                  { key: "b", title: t("outcomes.today"), segments: sampleSegments.slice(0, 2) },
                ]}
                barLabels={[t("outcomes.yesterday"), t("outcomes.today")]}
              />
            </div>
          </Demo>
        </Section>
      </div>

      <div id="steps">
        <Section title={tNav("steps")} note={t("steps.note")}>
          <Demo>
            <div {...stylex.props(styles.columns)}>
              <StepNav label={t("steps.navLabel")} title={t("steps.title")}>
                <StepNavItem
                  number={1}
                  name={t("steps.first")}
                  state="done"
                  doneLabel={t("steps.done")}
                  onSelect={() => {}}
                />
                <StepNavItem
                  number={2}
                  name={t("steps.second")}
                  state="current"
                  doneLabel={t("steps.done")}
                />
                <StepNavItem
                  number={3}
                  name={t("steps.third")}
                  state="todo"
                  doneLabel={t("steps.done")}
                />
              </StepNav>
              <div {...stylex.props(styles.narrow)}>
                <span {...stylex.props(styles.row)}>
                  <StepMarker state="todo">1</StepMarker>
                  <StepMarker state="current">2</StepMarker>
                  <StepMarker state="done">3</StepMarker>
                  <DoneMark />
                </span>
                <NumberedList items={[t("steps.first"), t("steps.second"), t("steps.third")]} />
                <BulletList items={[t("steps.first"), t("steps.second"), t("steps.third")]} />
                <Checklist label={t("steps.checklist")}>
                  <ChecklistItem done label={t("steps.done")}>
                    {t("steps.first")}
                  </ChecklistItem>
                  <ChecklistItem done={false} running label={t("steps.running")}>
                    {t("steps.second")}
                    <Text variant="meta">{t("steps.running")}</Text>
                  </ChecklistItem>
                  <ChecklistItem done={false} label={t("steps.notDone")}>
                    {t("steps.third")}
                  </ChecklistItem>
                </Checklist>
                <StepActions start={<Button>{t("steps.back")}</Button>}>
                  <Button variant="primary">{t("steps.next")}</Button>
                </StepActions>
              </div>
            </div>
          </Demo>
        </Section>
      </div>

      <div id="disclosure">
        <Section title={tNav("disclosure")} note={t("disclosure.note")}>
          <Demo>
            <div {...stylex.props(styles.narrow)}>
              <Disclosure summary={t("disclosure.summary")}>
                <Text variant="body">{t("disclosure.body")}</Text>
              </Disclosure>
              <Card>
                <Disclosure flat summary={t("disclosure.summary")}>
                  <Text variant="body">{t("disclosure.body")}</Text>
                </Disclosure>
              </Card>
              <Disclosure defaultOpen summary={t("disclosure.openSummary")}>
                <Text variant="body">{t("disclosure.openBody")}</Text>
              </Disclosure>
            </div>
          </Demo>
        </Section>
      </div>

      <div id="dividedList">
        <Section title={tNav("dividedList")} note={t("dividedList.note")}>
          <Demo>
            <DividedList>
              <DividedItem>
                <Text variant="ui" tone="strong">
                  {t("dividedList.first")}
                </Text>
              </DividedItem>
              <DividedItem tight>
                <Text variant="ui" tone="strong">
                  {t("dividedList.second")}
                </Text>
                <Text variant="meta">{t("dividedList.tight")}</Text>
              </DividedItem>
            </DividedList>
          </Demo>
        </Section>
      </div>

      <div id="popover">
        <Section title={tNav("popover")} note={t("popover.note")}>
          <Demo>
            <Popover
              trigger={t("popover.trigger")}
              title={t("popover.title")}
              closeLabel={t("popover.close")}
              open={popoverOpen}
              onOpenChange={setPopoverOpen}
            >
              <Text variant="body">{t("popover.body")}</Text>
            </Popover>
          </Demo>
        </Section>
      </div>

      <div id="pickerPopover">
        <Section title={tNav("pickerPopover")} note={t("pickerPopover.note")}>
          <Demo>
            <PickerPopover
              trigger={t("pickerPopover.trigger")}
              searchLabel={t("pickerPopover.searchLabel")}
              searchPlaceholder={t("pickerPopover.search")}
              groups={[
                {
                  id: "similar",
                  label: t("pickerPopover.similar"),
                  options: [{ value: "web", label: "web", detail: "acme/web · runner-a" }],
                },
                {
                  id: "acme",
                  label: "acme",
                  options: [
                    { value: "api", label: "api", detail: "acme/api · runner-a" },
                    { value: "docs", label: "docs", detail: "acme/docs · runner-b" },
                  ],
                },
              ]}
              empty={t("pickerPopover.empty")}
              footer={<Text variant="meta">{t("pickerPopover.footer")}</Text>}
              onPick={() => {}}
            />
          </Demo>
        </Section>
      </div>

      <div id="kanban">
        <Section title={tNav("kanban")} note={t("kanban.note")}>
          <div {...stylex.props(styles.kanban)}>
            <KanbanColumn
              title={t("kanban.column")}
              count={2}
              headLink={{ href: "#kanban", label: t("kanban.headLink") }}
              focusRef={(element) => {
                kanbanHead.current = element;
              }}
            >
              <KanbanCards>
                <li>
                  <KanbanCard
                    tag={<StatusPill status="question">{t("kanban.tag")}</StatusPill>}
                    title={t("kanban.title")}
                    meta={t("kanban.meta")}
                    time={t("kanban.time")}
                    actionFullWidth
                    action={
                      <Button variant="answer" block>
                        {t("kanban.action")}
                      </Button>
                    }
                    onOpen={() => setSheetOpen(true)}
                  />
                </li>
                <li>
                  <KanbanCard
                    ticketKey={t("kanban.blockedKey")}
                    title={t("kanban.blockedTitle")}
                    stuck
                    blockers={
                      <BlockerChips>
                        <BlockerChip
                          state="active"
                          ticketKey={t("kanban.blockerActive")}
                          stateName={t("kanban.blockerActiveState")}
                        />
                        <BlockerChip
                          state="done"
                          ticketKey={t("kanban.blockerDone")}
                          stateName={t("kanban.blockerDoneState")}
                        />
                        <BlockerChip
                          state="canceled"
                          ticketKey={t("kanban.blockerCanceled")}
                          stateName={t("kanban.blockerCanceledState")}
                        />
                      </BlockerChips>
                    }
                    prChips={
                      <>
                        <PrChip kind="ci-failed">{t("kanban.prCiFailed")}</PrChip>
                        <PrChip kind="conflict">{t("kanban.prConflict")}</PrChip>
                        <PrChipMore hiddenLabel={t("kanban.prBehind")}>
                          {t("kanban.prMore")}
                        </PrChipMore>
                      </>
                    }
                    meta={t("kanban.blockedMeta")}
                    metaTone="problem"
                    time={t("kanban.time")}
                    onOpen={() => setSheetOpen(true)}
                  />
                </li>
                <li>
                  <KanbanCard
                    ticketKey={t("kanban.checkKey")}
                    tag={<StatusPill status="human-check">{t("kanban.checkTag")}</StatusPill>}
                    title={t("kanban.checkTitle")}
                    meta={t("kanban.meta")}
                    time={t("kanban.time")}
                    actionFullWidth
                    action={
                      <Button variant="check" block>
                        {t("kanban.checkAction")}
                      </Button>
                    }
                    onOpen={() => setSheetOpen(true)}
                  />
                </li>
                <li>
                  <KanbanCard
                    title={t("kanban.plainTitle")}
                    prChips={<PrChip kind="behind">{t("kanban.prBehind")}</PrChip>}
                    meta={t("kanban.meta")}
                    time={t("kanban.time")}
                    menu={
                      <Menu variant="icon" label={t("kanban.menuLabel")} trigger={<MoreIcon />}>
                        <MenuItem value="pause">{t("kanban.pause")}</MenuItem>
                        <MenuItem value="cancel" tone="danger">
                          {t("kanban.cancel")}
                        </MenuItem>
                      </Menu>
                    }
                    onOpen={() => setSheetOpen(true)}
                  />
                </li>
                <li>
                  <KanbanCard
                    ticketKey={t("kanban.endedKey")}
                    title={t("kanban.endedTitle")}
                    status={<StatusPill status="succeeded">{t("kanban.endedStatus")}</StatusPill>}
                    meta={t("kanban.endedMeta")}
                    time={t("kanban.endedTime")}
                    onOpen={() => setSheetOpen(true)}
                  />
                </li>
              </KanbanCards>
              <KanbanSubheading>{t("kanban.subheading")}</KanbanSubheading>
              <div>
                <Button variant="ghost" onClick={() => kanbanHead.current?.focus()}>
                  {t("kanban.focusHead")}
                </Button>
              </div>
            </KanbanColumn>
          </div>
        </Section>
      </div>

      <div id="sheet">
        <Section title={tNav("sheet")} note={t("sheet.note")}>
          <Demo>
            <Button onClick={() => setSheetOpen(true)}>{t("sheet.open")}</Button>
            <Sheet
              open={sheetOpen}
              onOpenChange={setSheetOpen}
              status={<StatusPill status="question">{t("kanban.tag")}</StatusPill>}
              title={t("kanban.title")}
              subtitle={t("kanban.meta")}
              closeLabel={t("sheet.close")}
              footer={
                <Actions placement="end">
                  <Button onClick={() => setSheetOpen(false)}>{t("sheet.close")}</Button>
                </Actions>
              }
            >
              <Text variant="body">{t("kanban.detail")}</Text>
              <Button onClick={() => showToast(t("sheet.toastDone"))}>{t("sheet.toast")}</Button>
            </Sheet>
          </Demo>
        </Section>
      </div>

      <div id="settingsRows">
        <Section title={tNav("settingsRows")} note={t("settingsRows.note")}>
          <Demo>
            <SettingsRowsPreview />
          </Demo>
        </Section>
      </div>
      <div id="settingsSteps">
        <Section title={tNav("settingsSteps")} note={t("settingsSteps.note")}>
          <Demo>
            <SettingsStepsPreview />
          </Demo>
        </Section>
      </div>
      <div id="sectionNav">
        <Section title={tNav("sectionNav")} note={t("sectionNav.note")}>
          <Demo>
            <SettingsLayout
              nav={
                <SectionNav
                  label={t("sectionNav.label")}
                  problemLabel={t("sectionNav.problem")}
                  items={[
                    { id: "ds-section-first", label: t("sectionNav.first") },
                    { id: "ds-section-second", label: t("sectionNav.second"), problem: true },
                  ]}
                />
              }
            >
              <SettingsSection id="ds-section-first" title={t("sectionNav.first")}>
                <Text variant="meta">{t("sectionNav.body")}</Text>
              </SettingsSection>
              <SettingsSection id="ds-section-second" title={t("sectionNav.second")}>
                <Text variant="meta">{t("sectionNav.body")}</Text>
              </SettingsSection>
            </SettingsLayout>
          </Demo>
        </Section>
      </div>
      <div id="settingsNav">
        <Section title={tNav("settingsNav")} note={t("settingsNav.note")}>
          <Demo>
            <SettingsLayout
              nav={
                <SettingsNav
                  label={t("settingsNav.label")}
                  problemLabel={t("settingsNav.problem")}
                  current="general"
                  groups={[
                    {
                      id: "ds-workspace",
                      label: t("settingsNav.groupOne"),
                      items: [
                        {
                          id: "general",
                          label: t("settingsNav.general"),
                          render: (props) => <a href="#settingsNav" {...props} />,
                        },
                        {
                          id: "projects",
                          label: t("settingsNav.projects"),
                          problem: true,
                          render: (props) => <a href="#settingsNav" {...props} />,
                        },
                      ],
                    },
                    {
                      id: "ds-install",
                      label: t("settingsNav.groupTwo"),
                      items: [
                        {
                          id: "connections",
                          label: t("settingsNav.connections"),
                          render: (props) => <a href="#settingsNav" {...props} />,
                        },
                      ],
                    },
                  ]}
                />
              }
            >
              <Text variant="meta">{t("sectionNav.body")}</Text>
            </SettingsLayout>
          </Demo>
        </Section>
      </div>
      <div id="icons">
        <Section title={tNav("icons")} note={t("icons.note")}>
          <Demo>
            <span {...stylex.props(styles.row)}>
              <CheckIcon />
              <CloseIcon />
              <ChevronDownIcon />
              <ChevronRightIcon />
              <InfoIcon />
              <ExternalIcon />
              <EditIcon />
              <UnknownIcon />
              <PlusIcon />
              <MoreIcon />
              <GroupedViewIcon />
              <FlatViewIcon />
              <AllWorkspacesIcon />
              <RunIcon />
              <QuestionIcon />
              <PullRequestIcon />
              <HumanCheckIcon />
              <PermissionIcon />
              <ArrowUpRightIcon />
              <LinearMark />
              <VisuallyHidden>{t("icons.hidden")}</VisuallyHidden>
            </span>
          </Demo>
        </Section>
      </div>
    </>
  );
}

function TimelinePreview() {
  const t = useTranslations("ds.blocks.timeline");
  const clamp = { expand: t("expand"), collapse: t("collapse") };
  const fold = { more: (hidden: number) => t("more", { count: hidden }), collapse: t("collapse") };
  return (
    <PanelSection title={t("title")}>
      <EventList
        labels={fold}
        events={[
          {
            id: "assigned",
            icon: "assigned",
            tone: "idle",
            title: t("assigned"),
            time: t("time1"),
            body: t("assignedBody"),
          },
          {
            id: "started",
            icon: "started",
            tone: "progress",
            title: t("started"),
            time: t("time2"),
            body: t("startedBody"),
          },
          {
            id: "question",
            icon: "question",
            tone: "answer",
            title: t("question"),
            time: t("time3"),
            body: t("questionBody"),
          },
          {
            id: "answer",
            icon: "answer",
            tone: "answer",
            title: t("answer"),
            time: t("time4"),
            body: t("answerBody"),
          },
          {
            id: "pr",
            icon: "pull-request",
            title: t("pr"),
            time: t("time5"),
            body: t("prBody"),
          },
          {
            id: "ended",
            icon: "succeeded",
            tone: "merged",
            title: t("ended"),
            time: t("time6"),
            body: (
              <ClampedText
                labels={clamp}
                more={
                  <Card surface="inset" padding="compact">
                    <Text variant="label" as="p">
                      {t("left")}
                    </Text>
                    <Text variant="ui" as="p">
                      {t("leftBody")}
                    </Text>
                  </Card>
                }
              >
                {t("report")}
              </ClampedText>
            ),
          },
          { id: "merged", icon: "merged", tone: "merged", title: t("merged"), time: t("time7") },
        ]}
      />
      <FoldedList
        items={["1", "2", "3", "4", "5", "6", "7"]}
        itemKey={(item) => item}
        renderItem={(item) => <li>{t("foldItem", { n: item })}</li>}
        labels={fold}
      />
    </PanelSection>
  );
}

function ExchangeLanePreview() {
  const t = useTranslations("ds.blocks.lane");
  const clamp = { expand: t("expand"), collapse: t("collapse") };
  return (
    <ExchangeLane label={t("label")} agentLabel={t("agent")} operatorLabel={t("operator")}>
      <LaneAxisEvent title={t("started")} detail={t("startedDetail")} time={t("time1")} />
      <LaneCard side="agent" title={t("question")} time={t("time2")}>
        <ClampedText lines={3} long labels={clamp}>
          {t("questionBody")}
        </ClampedText>
        <LaneChoices
          label={t("choices")}
          choices={[t("choiceA"), t("choiceB")]}
          chosen={t("choiceA")}
          chosenLabel={t("chosen")}
        />
      </LaneCard>
      <LaneGap>{t("gap")}</LaneGap>
      <LaneCard side="operator" title={t("answer")} time={t("time3")} meta={t("answerMeta")}>
        {t("answerBody")}
      </LaneCard>
      <LaneAxisEvent title={t("paused")} time={t("time4")}>
        <LaneQuote label={t("lastOutput")}>{t("lastOutputLine")}</LaneQuote>
      </LaneAxisEvent>
      <LaneDivider>{t("divider")}</LaneDivider>
      <LaneCard side="operator" title={t("continued")} time={t("time5")}>
        {t("continuedBody")}
      </LaneCard>
      <LaneSlot side="operator">
        <Text variant="meta" as="p">
          {t("slot")}
        </Text>
      </LaneSlot>
    </ExchangeLane>
  );
}

function SettingsStepsPreview() {
  const t = useTranslations("ds.blocks.settingsSteps");
  return (
    <div {...stylex.props(styles.settingsDemo)}>
      <SettingsSection id="ds-settings-steps" title={t("title")} detail={t("status")}>
        <SettingsSteps label={t("label")}>
          <SettingsStep
            number={1}
            state="done"
            stateLabel={t("done")}
            label={t("first")}
            detail={t("firstDetail")}
            control={<Button>{t("change")}</Button>}
          />
          <SettingsStep number={2} state="current" stateLabel={t("current")} label={t("second")}>
            <Text variant="meta" as="p">
              {t("secondBody")}
            </Text>
          </SettingsStep>
          <SettingsStep number={3} state="locked" stateLabel={t("locked")} label={t("third")} />
        </SettingsSteps>
      </SettingsSection>
    </div>
  );
}

function SettingsRowsPreview() {
  const t = useTranslations("ds.blocks.settingsRows");
  const [awake, setAwake] = useState(true);
  return (
    <div {...stylex.props(styles.settingsDemo)}>
      <SettingsGroup label={t("group")}>
        <SettingsRow
          label={t("name")}
          value={t("nameValue")}
          control={<Button>{t("change")}</Button>}
        />
        <SettingsRow
          label={t("minutes")}
          info={<InfoTip label={t("info")} content={t("infoContent")} />}
          value="120"
        />
        <SettingsRow
          label={t("sleep")}
          detail={t("sleepDetail")}
          status={t("saved")}
          control={<Switch aria-label={t("sleep")} checked={awake} onCheckedChange={setAwake} />}
        />
        <SettingsRow
          label={t("token")}
          detail={t("tokenDetail")}
          detailTone="problem"
          control={
            <Switch aria-label={t("token")} checked={false} onCheckedChange={() => {}} disabled />
          }
        />
        <SettingsRow
          label={t("tailscale")}
          detail={t("tailscaleDetail")}
          detailTone="pass"
          control={<Button>{t("turnOn")}</Button>}
        />
        <SettingsRow
          label={t("enabled")}
          detail={t("enabledDetail")}
          control={<Switch aria-label={t("enabled")} checked onCheckedChange={() => {}} />}
        />
        <SettingsRow
          label={t("question")}
          inset
          control={<Switch aria-label={t("question")} checked onCheckedChange={() => {}} />}
        />
        <SettingsLinkRow
          label={t("runners")}
          detail={t("runnersDetail")}
          value={t("runnersValue")}
          render={(props) => <a href="#settingsRows" {...props} />}
        />
      </SettingsGroup>
      <SettingsFieldRowsPreview />
    </div>
  );
}

function SettingsFieldRowsPreview() {
  const t = useTranslations("ds.blocks.settingsRows");
  const [name, setName] = useState(t("fieldEditing"));
  const [empty, setEmpty] = useState("");
  return (
    <SettingsGroup label={t("fieldGroup")}>
      <SettingsFieldRow
        label={t("keyLabel")}
        value={t("keyValue")}
        valueMono
        action={<Button variant="ghost">{t("change")}</Button>}
      />
      <SettingsFieldRow
        label={t("name")}
        labelFor="ds-field-name"
        field={<Input id="ds-field-name" value={name} onValueChange={setName} />}
        action={
          <>
            <Button variant="ghost">{t("close")}</Button>
            <Button variant="primary">{t("save")}</Button>
          </>
        }
        onSubmit={() => {}}
      />
      <SettingsFieldRow
        label={t("name")}
        value={t("fieldEditing")}
        status={t("saved")}
        action={<Button variant="ghost">{t("change")}</Button>}
      />
      <SettingsFieldRow
        label={t("name")}
        labelFor="ds-field-empty"
        field={<Input id="ds-field-empty" value={empty} onValueChange={setEmpty} invalid />}
        below={
          <Text variant="meta" as="p" tone="problem">
            {t("fieldError")}
          </Text>
        }
        action={
          <>
            <Button variant="ghost">{t("close")}</Button>
            <Button>{t("save")}</Button>
          </>
        }
        onSubmit={() => {}}
      />
    </SettingsGroup>
  );
}

const styles = stylex.create({
  settingsDemo: {
    display: "flex",
    flexDirection: "column",
    gap: space.s4,
    width: "100%",
    maxWidth: size.settingsBodyWidth,
  },
  demo: {
    display: "flex",
    flexDirection: "column",
    alignItems: "flex-start",
    gap: space.s4,
    paddingBlock: space.s5,
  },
  row: { display: "inline-flex", flexWrap: "wrap", alignItems: "center", gap: space.s3 },
  narrow: {
    display: "flex",
    flexDirection: "column",
    gap: space.s4,
    width: "100%",
    maxWidth: 640,
  },
  columns: { display: "flex", flexWrap: "wrap", gap: space.s10 },
  shells: { display: "flex", flexDirection: "column", gap: space.s6 },
  shell: { display: "flex", flexDirection: "column", gap: space.s2, margin: 0 },
  caption: { display: "flex", flexDirection: "column", gap: space.s1 },
  frame: { height: 320, overflow: "hidden" },
  kanban: { width: "100%", maxWidth: 360, paddingBlock: space.s5 },
});
