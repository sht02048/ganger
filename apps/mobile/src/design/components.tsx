import { createContext, useContext, useEffect, useRef, useState } from "react";
import type { ComponentRef, ReactElement, ReactNode, Ref } from "react";
import {
  ActivityIndicator,
  Animated,
  KeyboardAvoidingView,
  Modal,
  PanResponder,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Switch as NativeSwitch,
  TextInput,
  View,
} from "react-native";
import type { GestureResponderHandlers, RefreshControlProps } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Circle, Path } from "react-native-svg";
import type { BlockerChipState } from "@ganger/core/blockers";

import { useKeyboardVisible } from "./keyboard";
import { Text, toneColorOf } from "./text";
import type { TextTone } from "./text";
import { brandArt, colors, fontFamily, fontSize, lineHeight, radius, size, space } from "./tokens";
import { WORDMARK } from "./wordmark";

const MASCOT_BODY = "M20 58a30 30 0 0 1 60 0v8a14 14 0 0 1-14 14H34a14 14 0 0 1-14-14z";
const MASCOT_BRIM = "M16 46h56a10 10 0 0 1 10 10H26a10 10 0 0 1-10-10z";

export function Card({
  emphasis = "none",
  accessibilityLabel,
  onPress,
  children,
}: {
  emphasis?: "none" | "problem";
  accessibilityLabel?: string;
  onPress?: () => void;
  children: ReactNode;
}) {
  return (
    <View
      testID={emphasis === "problem" ? "card-problem" : "card"}
      style={[styles.card, emphasis === "problem" ? styles.cardProblem : null]}
    >
      {onPress === undefined ? null : (
        <Pressable
          testID="card-press"
          accessibilityRole="button"
          {...(accessibilityLabel === undefined ? {} : { accessibilityLabel })}
          onPress={onPress}
          style={({ pressed }) => [styles.cardPress, pressed ? styles.cardPressed : null]}
        />
      )}
      {children}
    </View>
  );
}

export function CardInfo({ children, grow = false }: { children: ReactNode; grow?: boolean }) {
  return (
    <View aria-hidden style={[styles.cardInfo, grow ? styles.cardInfoGrow : null]}>
      {children}
    </View>
  );
}

export function CardActions({ children }: { children: ReactNode }) {
  return (
    <View testID="card-actions" style={styles.cardActions}>
      {children}
    </View>
  );
}

export function PressableRow({
  accessibilityLabel,
  onPress,
  children,
}: {
  accessibilityLabel: string;
  onPress: () => void;
  children: ReactNode;
}) {
  return (
    <Pressable
      testID="pressable-row"
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      style={({ pressed }) => [styles.pressableRow, pressed ? styles.cardPressed : null]}
    >
      {children}
    </Pressable>
  );
}

export function CardFooter({ children }: { children: ReactNode }) {
  return (
    <View testID="card-footer" style={styles.cardFooter}>
      {children}
    </View>
  );
}

export type ButtonVariant = "primary" | "secondary" | "danger" | "answer" | "check" | "confirm";

export const ScreenShown = createContext(true);

const buttonColors: Record<ButtonVariant, { surface: string; tone: TextTone }> = {
  primary: { surface: colors.accent, tone: "onAccent" },
  secondary: { surface: colors.bgControl, tone: "primary" },
  danger: { surface: colors.bgControl, tone: "problem" },
  answer: { surface: colors.answerSoft, tone: "answer" },
  check: { surface: colors.checkSoft, tone: "check" },
  confirm: { surface: colors.check, tone: "onAccent" },
};

export function buttonColorsOf(variant: ButtonVariant): { surface: string; tone: TextTone } {
  return buttonColors[variant];
}

export function Button({
  label,
  variant = "secondary",
  compact = false,
  large = false,
  icon,
  issueCount = 0,
  accessibilityLabel,
  disabled = false,
  onPress,
}: {
  label: string;
  variant?: ButtonVariant;
  compact?: boolean;
  large?: boolean;
  icon?: "qr";
  issueCount?: number;
  accessibilityLabel?: string;
  disabled?: boolean;
  onPress?: () => void;
}) {
  return (
    <Pressable
      testID={`button-${variant}`}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      aria-disabled={disabled}
      disabled={disabled}
      {...(onPress === undefined ? {} : { onPress })}
      style={({ pressed }) => [
        styles.button,
        compact ? styles.buttonCompact : null,
        large ? styles.buttonLarge : null,
        { backgroundColor: buttonColors[variant].surface },
        pressed && !disabled ? styles.pressed : null,
        disabled ? styles.disabled : null,
      ]}
    >
      {icon === undefined ? null : <QrFrameIcon color={toneColorOf(buttonColors[variant].tone)} />}
      <Text
        variant={compact ? "meta" : "title"}
        tone={buttonColors[variant].tone}
        {...(large ? { weight: "semibold" as const } : {})}
        numberOfLines={1}
      >
        {label}
      </Text>
      <IssueBadge count={issueCount} />
    </Pressable>
  );
}

export function TextField({
  ref,
  label,
  labelHidden = false,
  value,
  onChangeText,
  multiline = false,
  grow = false,
  placeholder,
  maxLength,
}: {
  ref?: Ref<ComponentRef<typeof TextInput>>;
  label: string;
  labelHidden?: boolean;
  value: string;
  onChangeText: (next: string) => void;
  multiline?: boolean;
  grow?: boolean;
  placeholder?: string;
  maxLength?: number;
}) {
  return (
    <View style={[styles.field, grow ? styles.grow : null]}>
      {labelHidden ? null : <Text variant="meta">{label}</Text>}
      <TextInput
        {...(ref === undefined ? {} : { ref })}
        accessibilityLabel={label}
        autoCapitalize={multiline ? "sentences" : "none"}
        autoCorrect={multiline}
        multiline={multiline}
        value={value}
        onChangeText={onChangeText}
        {...(placeholder === undefined ? {} : { placeholder })}
        {...(maxLength === undefined ? {} : { maxLength })}
        placeholderTextColor={colors.textDisabled}
        style={[
          styles.fieldInput,
          multiline ? styles.fieldMultiline : null,
          grow ? styles.fieldGrow : null,
        ]}
      />
    </View>
  );
}

function RadioMark({ selected }: { selected: boolean }) {
  return <View style={[styles.radioMark, selected ? styles.radioMarkSelected : null]} />;
}

export function RadioRow({
  label,
  selected,
  onPress,
  children,
  contentOnly = false,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
  children?: ReactNode;
  contentOnly?: boolean;
}) {
  const row = (
    <Pressable
      accessibilityRole="radio"
      accessibilityLabel={label}
      aria-checked={selected}
      onPress={onPress}
      style={[styles.radioRow, selected ? styles.radioRowSelected : null]}
    >
      <RadioMark selected={selected} />
      <View style={styles.radioLabel}>
        <Text variant="body" tone="primary">
          {label}
        </Text>
      </View>
    </Pressable>
  );
  if (children === undefined || children === null) return row;
  return (
    <View
      testID="radio-open"
      style={contentOnly ? styles.radioContentOnly : [styles.radioOpen, styles.radioRowSelected]}
    >
      {contentOnly ? null : row}
      <View style={[styles.radioContent, contentOnly ? styles.radioContentBare : null]}>
        {children}
      </View>
    </View>
  );
}

export function ChoiceCard({
  label,
  badge = null,
  plus = null,
  minus = null,
  effectLabel,
  selected,
  onPress,
}: {
  label: string;
  badge?: string | null;
  plus?: string | null;
  minus?: string | null;
  effectLabel: string;
  selected: boolean;
  onPress: () => void;
}) {
  const effect = [plus, minus].filter((part) => part !== null).join(" · ");
  const spoken = [label, badge, effect === "" ? null : `${effectLabel}: ${effect}`]
    .filter((part) => part !== null)
    .join(", ");
  return (
    <Pressable
      testID="choice-card"
      accessibilityRole="radio"
      accessibilityLabel={spoken}
      aria-checked={selected}
      onPress={onPress}
      style={({ pressed }) => [
        styles.choiceCard,
        selected ? styles.choiceCardSelected : null,
        pressed ? styles.pressed : null,
      ]}
    >
      <View
        style={[styles.radioMark, styles.choiceMark, selected ? styles.choiceMarkSelected : null]}
      />
      <View style={styles.choiceCardText}>
        <View style={styles.choiceCardName}>
          <Text variant="title" tone="primary">
            {label}
          </Text>
          {badge === null ? null : <Chip label={badge} tone="answer" />}
        </View>
        {effect === "" ? null : (
          <Text variant="meta" tone="secondary">
            {plus}
            {minus === null ? null : (
              <Text variant="meta" tone="tertiary">
                {plus === null ? "" : " · "}
                {minus}
              </Text>
            )}
          </Text>
        )}
      </View>
    </Pressable>
  );
}

export function DashList({ label, items }: { label: string; items: ReadonlyArray<string> }) {
  return (
    <View testID="dash-list" accessibilityLabel={label} style={styles.dashList}>
      {items.map((item, index) => (
        <View key={`${index}:${item}`} style={styles.dashItem}>
          <Text variant="meta" tone="disabled">
            –
          </Text>
          <View style={styles.dashText}>
            <Text variant="meta" tone="secondary">
              {item}
            </Text>
          </View>
        </View>
      ))}
    </View>
  );
}

export interface TagItem {
  text: string;
  onPress: (() => void) | null;
}

export function TagList({ label, items }: { label: string; items: ReadonlyArray<TagItem> }) {
  return (
    <View testID="tag-list" accessibilityLabel={label} style={styles.tagList}>
      {items.map((item, index) =>
        item.onPress === null ? (
          <View key={`${index}:${item.text}`} style={styles.tag}>
            <Text variant="small" tone="secondary">
              {item.text}
            </Text>
          </View>
        ) : (
          <Pressable
            key={`${index}:${item.text}`}
            accessibilityRole="link"
            accessibilityLabel={item.text}
            onPress={item.onPress}
            style={({ pressed }) => [styles.tag, pressed ? styles.pressed : null]}
          >
            <Text variant="small" tone="primary">
              {item.text}
            </Text>
          </Pressable>
        ),
      )}
    </View>
  );
}

export function Disclosure({
  summary,
  expandLabel,
  foldLabel,
  children,
}: {
  summary: string;
  expandLabel: string;
  foldLabel: string;
  children: ReactNode;
}) {
  const [expanded, setExpanded] = useState(false);
  return (
    <View testID="disclosure" style={styles.disclosure}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={summary}
        aria-expanded={expanded}
        onPress={() => setExpanded((current) => !current)}
        style={({ pressed }) => [styles.disclosureHead, pressed ? styles.pressed : null]}
      >
        <View style={styles.grow}>
          <Text variant="meta">{summary}</Text>
        </View>
        <Text variant="small">{expanded ? foldLabel : expandLabel}</Text>
      </Pressable>
      {expanded ? <View style={styles.disclosureBody}>{children}</View> : null}
    </View>
  );
}

export function SentStatus({
  delivered,
  label,
  detail,
}: {
  delivered: boolean;
  label: string;
  detail: string;
}) {
  return (
    <View
      testID="sent-status"
      accessibilityLiveRegion="polite"
      aria-busy={!delivered}
      style={styles.sentStatus}
    >
      <View style={styles.sentState}>
        {delivered ? (
          <View style={[styles.dot, { backgroundColor: colors.progress }]} />
        ) : (
          <ActivityIndicator size="small" color={colors.textTertiary} />
        )}
        <View style={styles.grow}>
          <Text variant="title" tone="primary">
            {label}
          </Text>
        </View>
      </View>
      <Text variant="meta" tone="secondary">
        {detail}
      </Text>
    </View>
  );
}

export function TextButton({
  label,
  accessibilityLabel,
  underline = false,
  disabled = false,
  onPress,
}: {
  label: string;
  accessibilityLabel?: string;
  underline?: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      testID={underline ? "text-button-underline" : "text-button"}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      aria-disabled={disabled}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.textButton,
        pressed && !disabled ? styles.pressed : null,
        disabled ? styles.disabled : null,
      ]}
    >
      {underline ? (
        <Text variant="meta" tone="tertiary" underline>
          {label}
        </Text>
      ) : (
        <Text variant="meta" tone="secondary">
          {label}
        </Text>
      )}
    </Pressable>
  );
}

export function StepList({ label, steps }: { label: string; steps: ReadonlyArray<string> }) {
  return (
    <Card>
      <View testID="step-list" role="list" aria-label={label} style={styles.stepList}>
        {steps.map((step, index) => (
          <View
            key={step}
            accessible
            role="listitem"
            aria-label={`${index + 1}. ${step}`}
            style={styles.stepRow}
          >
            <View style={styles.stepNumber}>
              <Text variant="small" tone="primary">
                {index + 1}
              </Text>
            </View>
            <View style={styles.stepText}>
              <Text variant="body" tone="primary">
                {step}
              </Text>
            </View>
          </View>
        ))}
      </View>
    </Card>
  );
}

export const DEFAULT_MASCOT_ART = {
  body: MASCOT_BODY,
  brim: MASCOT_BRIM,
  wink: "M57 66.5q5-5 10 0",
  eye: { cx: 38, cy: 66, r: 4.3 },
} as const;

export function BrandMascot() {
  return (
    <View testID="mascot-default" aria-hidden>
      <Svg width={size.brandMascot} height={size.brandMascot} viewBox="0 0 100 100">
        <Path d={DEFAULT_MASCOT_ART.body} fill={brandArt.body} />
        <Path d={DEFAULT_MASCOT_ART.brim} fill={brandArt.brim} />
        <Circle
          cx={DEFAULT_MASCOT_ART.eye.cx}
          cy={DEFAULT_MASCOT_ART.eye.cy}
          r={DEFAULT_MASCOT_ART.eye.r}
          fill={brandArt.eye}
        />
        <Path
          d={DEFAULT_MASCOT_ART.wink}
          fill="none"
          stroke={brandArt.eye}
          strokeWidth={3.6}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </Svg>
    </View>
  );
}

export function Wordmark({ label }: { label: string }) {
  const width = (size.wordmarkHeight * WORDMARK.width) / WORDMARK.height;
  return (
    <View testID="wordmark" accessible role="img" aria-label={label}>
      <Svg
        width={width}
        height={size.wordmarkHeight}
        viewBox={`0 0 ${WORDMARK.width} ${WORDMARK.height}`}
      >
        <Path d={WORDMARK.path} fill={colors.textPrimary} />
      </Svg>
    </View>
  );
}

function QrFrameIcon({ color }: { color: string }) {
  return (
    <Svg width={size.buttonIcon} height={size.buttonIcon} viewBox="0 0 24 24" aria-hidden>
      <Path
        d="M4 9V6a2 2 0 0 1 2-2h3M15 4h3a2 2 0 0 1 2 2v3M20 15v3a2 2 0 0 1-2 2h-3M9 20H6a2 2 0 0 1-2-2v-3M8 12h8"
        fill="none"
        stroke={color}
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export function FoldedText({
  label,
  text,
  accessibilityLabel,
  expandLabel,
  foldLabel,
}: {
  label: string;
  text: string;
  accessibilityLabel: string;
  expandLabel: string;
  foldLabel: string;
}) {
  const [expanded, setExpanded] = useState(false);
  return (
    <Pressable
      testID="folded-text"
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      aria-expanded={expanded}
      onPress={() => setExpanded((current) => !current)}
      style={({ pressed }) => [styles.folded, pressed ? styles.pressed : null]}
    >
      <Text variant="small">{label}</Text>
      <Text variant="body" tone="primary" {...(expanded ? {} : { numberOfLines: 2 })}>
        {text}
      </Text>
      <Text variant="small" tone="secondary">
        {expanded ? foldLabel : expandLabel}
      </Text>
    </Pressable>
  );
}

export function CameraFrame({ children }: { children: ReactNode }) {
  return (
    <View testID="camera-frame" style={styles.cameraFrame}>
      {children}
    </View>
  );
}

export function usePullRefresh(
  onRefresh: (() => Promise<void>) | undefined,
): ReactElement<RefreshControlProps> | undefined {
  const [refreshing, setRefreshing] = useState(false);
  if (onRefresh === undefined) return undefined;
  const pull = () => {
    setRefreshing(true);
    void onRefresh()
      .catch(() => undefined)
      .finally(() => setRefreshing(false));
  };
  return (
    <RefreshControl
      testID="pull-refresh"
      refreshing={refreshing}
      tintColor={colors.textTertiary}
      onRefresh={pull}
    />
  );
}

export function NoticeBand({
  message,
  detail,
  action,
}: {
  message: string;
  detail?: string;
  action?: { label: string; onPress: () => void };
}) {
  return (
    <View accessibilityRole="alert" testID="notice-band" style={styles.band}>
      <View style={styles.bandText}>
        <Text
          variant="meta"
          tone="primary"
          {...(detail === undefined ? {} : { weight: "semibold" as const })}
        >
          {message}
        </Text>
        {detail === undefined ? null : (
          <Text variant="small" tone="secondary">
            {detail}
          </Text>
        )}
      </View>
      {action === undefined ? null : (
        <Button label={action.label} compact onPress={action.onPress} />
      )}
    </View>
  );
}

export function BackButton({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [styles.backButton, pressed ? styles.pressed : null]}
    >
      <Svg width={size.backIcon} height={size.backIcon} viewBox="0 0 24 24" aria-hidden>
        <Path
          d="M15 5l-7 7 7 7"
          fill="none"
          stroke={colors.textSecondary}
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </Svg>
    </Pressable>
  );
}

export function TodoBadge({ count, label }: { count: number; label: string }) {
  if (count === 0) return null;
  return (
    <View accessibilityLabel={label} testID="todo-badge" style={styles.todoBadge}>
      <Text variant="small" tone="onAccent">
        {count}
      </Text>
    </View>
  );
}

export function IssueBadge({ count }: { count: number }) {
  if (count === 0) return null;
  return (
    <View testID="runner-issue-badge" style={styles.issueBadge}>
      <Text variant="small" tone="onProblem">
        {count}
      </Text>
    </View>
  );
}

export type ChipTone = "neutral" | "problem" | "merged" | "progress" | "answer";

const chipTone: Record<ChipTone, { text: TextTone | null; dot: string | null; surface: string }> = {
  neutral: { text: "secondary", dot: null, surface: colors.bgControl },
  problem: { text: "problem", dot: null, surface: colors.problemSoft },
  merged: { text: null, dot: colors.merged, surface: colors.mergedSoft },
  progress: { text: null, dot: colors.progress, surface: colors.progressSoft },
  answer: { text: "answer", dot: null, surface: colors.answerSoft },
};

export function Chip({
  label,
  tone = "neutral",
  size: chipSize = "compact",
}: {
  label: string;
  tone?: ChipTone;
  size?: "compact" | "row";
}) {
  const look = chipTone[tone];
  return (
    <View
      testID={`chip-${tone}`}
      style={[
        styles.chip,
        { backgroundColor: look.surface },
        chipSize === "row" ? styles.chipRow : null,
      ]}
    >
      {look.dot === null ? null : <View style={[styles.dot, { backgroundColor: look.dot }]} />}
      <Text variant="small" tone={look.text ?? "primary"} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

const blockerDot: Record<BlockerChipState, PillStatus> = {
  waiting: "queued",
  active: "running",
  done: "succeeded",
  canceled: "failed",
  stuck: "failed",
};

export function BlockerChip({
  state,
  ticketKey,
  stateName,
}: {
  state: BlockerChipState;
  ticketKey: string;
  stateName: string;
}) {
  const problem = state === "canceled" || state === "stuck";
  const done = state === "done";
  return (
    <View
      testID={`blocker-chip-${state}`}
      accessibilityLabel={`${ticketKey} ${stateName}`}
      style={[styles.chip, problem ? { backgroundColor: colors.problemSoft } : null]}
    >
      <View
        style={[
          styles.dot,
          { backgroundColor: pillColors[blockerDot[state]].dot },
          done ? styles.dotDone : null,
        ]}
      />
      <Text
        variant="small"
        tone={problem ? "problem" : done ? "tertiary" : "secondary"}
        strikethrough={done}
        numberOfLines={1}
      >
        {ticketKey}
      </Text>
      {problem ? (
        <Text variant="small" tone="problem" numberOfLines={1}>
          {stateName}
        </Text>
      ) : null}
    </View>
  );
}

const CHOICE_CHIP_HIT_SLOP = {
  top: (size.touchTarget - size.choiceChip) / 2,
  bottom: (size.touchTarget - size.choiceChip) / 2,
  left: 0,
  right: 0,
};

const LINK_BUTTON_HIT_SLOP = {
  top: (size.touchTarget - size.linkButton) / 2,
  bottom: (size.touchTarget - size.linkButton) / 2,
  left: 0,
  right: 0,
};

const LINK_HIT_SLOP = {
  top: (size.touchTarget - lineHeight.body) / 2,
  bottom: (size.touchTarget - lineHeight.body) / 2,
  left: space.s2,
  right: space.s2,
};

export function ExternalLink({
  label,
  accessibilityLabel,
  onPress,
}: {
  label: string;
  accessibilityLabel: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={accessibilityLabel}
      hitSlop={LINK_HIT_SLOP}
      onPress={onPress}
      style={({ pressed }) => [styles.externalLink, pressed ? styles.pressed : null]}
    >
      <Text variant="title" tone="accent" weight="semibold" numberOfLines={1}>
        {label}
      </Text>
      <Svg width={size.linkIcon} height={size.linkIcon} viewBox="0 0 12 12" aria-hidden>
        <Path
          d="M4 2h6v6M10 2L3 9"
          fill="none"
          stroke={colors.accentText}
          strokeWidth={1.5}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </Svg>
    </Pressable>
  );
}

const EXTERNAL_GLYPH_PATH = "M4 2h6v6M10 2L3 9";

function ExternalGlyph({ color, iconSize }: { color: string; iconSize: number }) {
  return (
    <Svg width={iconSize} height={iconSize} viewBox="0 0 12 12" aria-hidden>
      <Path
        d={EXTERNAL_GLYPH_PATH}
        fill="none"
        stroke={color}
        strokeWidth={1.25}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export function LinkButton({
  label,
  accessibilityLabel,
  disabled = false,
  onPress,
}: {
  label: string;
  accessibilityLabel?: string;
  disabled?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      testID="link-button"
      accessibilityRole="link"
      accessibilityLabel={accessibilityLabel ?? label}
      aria-disabled={disabled}
      disabled={disabled}
      hitSlop={LINK_BUTTON_HIT_SLOP}
      onPress={onPress}
      style={({ pressed }) => [
        styles.linkButton,
        pressed && !disabled ? styles.pressed : null,
        disabled ? styles.disabled : null,
      ]}
    >
      <ExternalGlyph color={colors.textSecondary} iconSize={size.menuIcon} />
      <Text variant="control" numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

export type IconName = "runners" | "settings" | "queued" | "running" | "done";

const ICON_PATHS: Record<IconName, string> = {
  runners:
    "M5 4h14a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM5 13h14a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2z",
  settings:
    "M12 9a3 3 0 1 0 0 6a3 3 0 1 0 0-6zM12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1",
  queued: "M12 4a8 8 0 1 0 0 16a8 8 0 1 0 0-16zM12 8v4l3 2",
  running: "M3 12h4l3-7 4 14 3-7h4",
  done: "M5 12l5 5L19 7",
};

function Icon({ name, color, iconSize }: { name: IconName; color: string; iconSize: number }) {
  return (
    <Svg width={iconSize} height={iconSize} viewBox="0 0 24 24" aria-hidden>
      <Path
        d={ICON_PATHS[name]}
        fill="none"
        stroke={color}
        strokeWidth={1.8}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export function IconButton({
  icon,
  accessibilityLabel,
  problemDot = false,
  onPress,
}: {
  icon: IconName;
  accessibilityLabel: string;
  problemDot?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      style={({ pressed }) => [styles.iconButton, pressed ? styles.pressed : null]}
    >
      <Icon name={icon} color={colors.textSecondary} iconSize={size.iconButtonIcon} />
      {problemDot ? <View testID="problem-dot" style={styles.problemDot} /> : null}
    </Pressable>
  );
}

export function PickerButton({
  label,
  accessibilityLabel,
  onPress,
}: {
  label: string;
  accessibilityLabel: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      style={({ pressed }) => [styles.pickerButton, pressed ? styles.pressed : null]}
    >
      <Text variant="title" weight="semibold" numberOfLines={1}>
        {label}
      </Text>
      <Svg width={size.chevron} height={size.chevron} viewBox="0 0 12 12" aria-hidden>
        <Path
          d="M2.5 4.5L6 8l3.5-3.5"
          fill="none"
          stroke={colors.textSecondary}
          strokeWidth={1.5}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </Svg>
    </Pressable>
  );
}

export interface ChoiceChipOption<Value extends string> {
  value: Value;
  label: string;
  accessibilityLabel?: string;
}

export function ChoiceChips<Value extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: ReadonlyArray<ChoiceChipOption<Value>>;
  value: Value;
  onChange: (next: Value) => void;
}) {
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} style={styles.choiceChips}>
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="radio"
            accessibilityLabel={option.accessibilityLabel ?? option.label}
            aria-checked={selected}
            hitSlop={CHOICE_CHIP_HIT_SLOP}
            onPress={() => onChange(option.value)}
            style={({ pressed }) => [
              styles.choiceChip,
              selected ? styles.choiceChipSelected : null,
              pressed ? styles.pressed : null,
            ]}
          >
            <Text variant="meta" tone={selected ? "primary" : "secondary"} numberOfLines={1}>
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export interface TabOption<Value extends string> {
  value: Value;
  label: string;
  icon: IconName;
  todoCount: number;
  todoLabel: string;
  accessibilityLabel: string;
}

export function TabBar<Value extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: ReadonlyArray<TabOption<Value>>;
  value: Value;
  onChange: (next: Value) => void;
}) {
  return (
    <View
      testID="tab-bar"
      accessibilityRole="tablist"
      accessibilityLabel={label}
      style={styles.tabBar}
    >
      {options.map((option) => {
        const selected = option.value === value;
        const tone = selected ? "accent" : "tertiary";
        return (
          <Pressable
            key={option.value}
            accessibilityRole="tab"
            accessibilityLabel={option.accessibilityLabel}
            aria-selected={selected}
            onPress={() => onChange(option.value)}
            style={({ pressed }) => [styles.tabItem, pressed ? styles.pressed : null]}
          >
            <View style={styles.tabIcon}>
              <Icon name={option.icon} color={toneColorOf(tone)} iconSize={size.tabIcon} />
              {option.todoCount === 0 ? null : (
                <View style={styles.tabBadge}>
                  <TodoBadge count={option.todoCount} label={option.todoLabel} />
                </View>
              )}
            </View>
            <Text
              variant="small"
              tone={tone}
              {...(selected ? { weight: "semibold" as const } : {})}
            >
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export type BrandMarkName = "linear" | "github";

const BRAND_MARKS: Record<BrandMarkName, { viewBox: string; path: string }> = {
  linear: {
    viewBox: "0 0 100 100",
    path: "M1.2 61.5c-.2-1 1-1.6 1.7-.9l36.5 36.5c.7.7.1 1.9-.9 1.7C20 94.7 5.3 80 1.2 61.5ZM0 46.9c0 .3.1.6.3.8l52 52c.2.2.5.3.8.3 2.4-.1 4.7-.4 7-.9.8-.2 1.1-1.2.5-1.8L2.7 39.4c-.6-.6-1.6-.3-1.8.5-.5 2.3-.8 4.6-.9 7Zm4.2-17.2c-.2.4-.1.9.2 1.2l64.7 64.7c.3.3.8.4 1.2.2 1.8-.8 3.5-1.7 5.1-2.7.5-.3.6-1.1.2-1.5L8.4 24.4c-.4-.4-1.2-.3-1.5.2-1 1.6-1.9 3.3-2.7 5.1Zm8.5-11.6c-.4-.4-.4-1 0-1.4C21.8 6.4 35.2 0 50.1 0 77.7 0 100 22.3 100 49.9c0 14.9-6.4 28.3-16.7 37.4-.4.4-1 .4-1.4 0L12.7 18.1Z",
  },
  github: {
    viewBox: "0 0 16 16",
    path: "M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z",
  },
};

export function BrandMark({ name }: { name: BrandMarkName }) {
  const mark = BRAND_MARKS[name];
  return (
    <Svg
      testID={`brand-mark-${name}`}
      width={size.brandMark}
      height={size.brandMark}
      viewBox={mark.viewBox}
      aria-hidden
    >
      <Path d={mark.path} fill={colors.textPrimary} />
    </Svg>
  );
}

export function LinkTile({
  mark,
  title,
  caption,
  accessibilityLabel,
  disabled = false,
  onPress,
}: {
  mark: BrandMarkName;
  title: string;
  caption: string;
  accessibilityLabel: string;
  disabled?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      testID={`link-tile-${mark}`}
      accessibilityRole="link"
      accessibilityLabel={accessibilityLabel}
      aria-disabled={disabled}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.linkTile,
        pressed && !disabled ? styles.pressed : null,
        disabled ? styles.disabled : null,
      ]}
    >
      <BrandMark name={mark} />
      <Text variant="title" numberOfLines={1}>
        {title}
      </Text>
      <Text variant="small" numberOfLines={1}>
        {caption} ↗
      </Text>
    </Pressable>
  );
}

export interface ListItem {
  key: string;
  label: string;
  hint?: string;
  separator?: string;
  chevron?: boolean;
  tone?: "primary" | "problem";
  onPress: () => void;
}

export function ActionList({ items }: { items: ReadonlyArray<ListItem> }) {
  if (items.length === 0) return null;
  return (
    <View testID="action-list" style={styles.actionList}>
      {items.map((item, index) => (
        <Pressable
          key={item.key}
          accessibilityRole="button"
          accessibilityLabel={item.label}
          {...(item.hint === undefined ? {} : { accessibilityHint: item.hint })}
          onPress={item.onPress}
          style={({ pressed }) => [
            styles.listRow,
            index === 0 ? null : styles.listRowDivided,
            pressed ? styles.pressed : null,
          ]}
        >
          <View style={styles.listLabel}>
            <Text variant="body" tone={item.tone ?? "primary"} numberOfLines={1}>
              {item.label}
              {item.hint === undefined ? null : (
                <Text variant="meta">
                  {item.separator ?? " "}
                  {item.hint}
                </Text>
              )}
            </Text>
          </View>
          {item.chevron === true ? (
            <Svg width={size.chevron} height={size.chevron} viewBox="0 0 12 12" aria-hidden>
              <Path
                d="M4.5 2.5L8 6l-3.5 3.5"
                fill="none"
                stroke={colors.textTertiary}
                strokeWidth={1.5}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </Svg>
          ) : null}
        </Pressable>
      ))}
    </View>
  );
}

export function SplitButton({
  label,
  groupLabel,
  menuLabel,
  disabled = false,
  onPress,
  onMenuPress,
}: {
  label: string;
  groupLabel: string;
  menuLabel: string;
  disabled?: boolean;
  onPress: () => void;
  onMenuPress?: () => void;
}) {
  const tone = disabled ? "disabled" : "onAccent";
  return (
    <View
      role="group"
      accessibilityLabel={groupLabel}
      style={[styles.splitButton, disabled ? styles.splitButtonOff : styles.splitButtonOn]}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        aria-disabled={disabled}
        disabled={disabled}
        onPress={onPress}
        style={({ pressed }) => [styles.splitMain, pressed && !disabled ? styles.pressed : null]}
      >
        <Text variant="title" tone={tone} weight="semibold" numberOfLines={1}>
          {label}
        </Text>
      </Pressable>
      {onMenuPress === undefined ? null : (
        <>
          <View
            testID="split-divider"
            style={[styles.splitDivider, disabled ? styles.splitDividerOff : null]}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={menuLabel}
            aria-disabled={disabled}
            disabled={disabled}
            onPress={onMenuPress}
            style={({ pressed }) => [
              styles.splitMenu,
              pressed && !disabled ? styles.pressed : null,
            ]}
          >
            <Svg
              width={size.splitMenuIcon}
              height={size.splitMenuIcon}
              viewBox="0 0 12 12"
              aria-hidden
            >
              <Path
                d="M2.5 4.5L6 8l3.5-3.5"
                fill="none"
                stroke={disabled ? colors.textDisabled : colors.textOnAccent}
                strokeWidth={1.5}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </Svg>
          </Pressable>
        </>
      )}
    </View>
  );
}

export function RaisedBox({ children }: { children: ReactNode }) {
  return (
    <View testID="raised-box" style={styles.raisedBox}>
      {children}
    </View>
  );
}

export function Meter({ label, percent }: { label: string; percent: number }) {
  const value = Math.min(100, Math.max(0, percent));
  return (
    <View
      accessibilityRole="progressbar"
      accessibilityLabel={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={value}
      style={styles.meterTrack}
    >
      <View style={[styles.meterFill, { width: `${value}%` }]} />
    </View>
  );
}

export type PillStatus =
  | "question"
  | "permission"
  | "waiting-for-input"
  | "human-check"
  | "failed"
  | "disconnected"
  | "runner-issue"
  | "offline"
  | "running"
  | "online"
  | "succeeded"
  | "queued"
  | "paused"
  | "canceled"
  | "unknown";

const pillColors: Record<PillStatus, { dot: string; surface: string }> = {
  question: { dot: colors.answer, surface: colors.answerSoft },
  permission: { dot: colors.answer, surface: colors.answerSoft },
  "waiting-for-input": { dot: colors.answer, surface: colors.answerSoft },
  "human-check": { dot: colors.check, surface: colors.checkSoft },
  failed: { dot: colors.problem, surface: colors.problemSoft },
  disconnected: { dot: colors.problem, surface: colors.problemSoft },
  "runner-issue": { dot: colors.problem, surface: colors.problemSoft },
  offline: { dot: colors.problem, surface: colors.problemSoft },
  running: { dot: colors.progress, surface: colors.progressSoft },
  online: { dot: colors.progress, surface: colors.progressSoft },
  succeeded: { dot: colors.merged, surface: colors.mergedSoft },
  queued: { dot: colors.idle, surface: colors.idleSoft },
  paused: { dot: colors.idle, surface: colors.idleSoft },
  canceled: { dot: colors.idle, surface: colors.idleSoft },
  unknown: { dot: colors.textDisabled, surface: colors.bgControl },
};

export function pillColorsOf(status: PillStatus): { dot: string; surface: string } {
  return pillColors[status];
}

export function StatusPill({ status, label }: { status: PillStatus; label: string }) {
  const tone = pillColors[status];
  return (
    <View testID={`pill-${status}`} style={[styles.pill, { backgroundColor: tone.surface }]}>
      <View style={[styles.dot, { backgroundColor: tone.dot }]} />
      <Text variant="small" tone="primary" numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

export function SwitchRow({
  label,
  value,
  disabled = false,
  onChange,
}: {
  label: string;
  value: boolean;
  disabled?: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <View style={styles.switchRow}>
      <View style={styles.switchLabel}>
        <Text variant="body" tone="primary">
          {label}
        </Text>
      </View>
      <NativeSwitch
        accessibilityLabel={label}
        value={value}
        disabled={disabled}
        onValueChange={onChange}
        trackColor={{ false: colors.switchTrack, true: colors.accent }}
        thumbColor={colors.switchThumb}
        ios_backgroundColor={colors.switchTrack}
        {...{ activeThumbColor: colors.switchThumb }}
      />
    </View>
  );
}

type SheetClose =
  | { closeLabel: string; onClose: () => void }
  | { closeLabel?: never; onClose?: never };

const SHEET_SWIPE_CLOSE_DISTANCE = size.listRow * 2;
const SHEET_SWIPE_CLOSE_VELOCITY = 0.5;

function useSwipeDown(onClose: (() => void) | undefined) {
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });
  const [offset] = useState(() => new Animated.Value(0));
  const [panHandlers, setPanHandlers] = useState<GestureResponderHandlers>({});
  useEffect(() => {
    const settle = () => Animated.spring(offset, { toValue: 0, useNativeDriver: true }).start();
    const responder = PanResponder.create({
      onMoveShouldSetPanResponder: (_, gesture) =>
        close.current !== undefined && gesture.dy > space.s2 && gesture.dy > Math.abs(gesture.dx),
      onPanResponderMove: (_, gesture) => offset.setValue(Math.max(0, gesture.dy)),
      onPanResponderRelease: (_, gesture) => {
        const onSwipeClose = close.current;
        const closing =
          gesture.dy > SHEET_SWIPE_CLOSE_DISTANCE || gesture.vy > SHEET_SWIPE_CLOSE_VELOCITY;
        if (closing && onSwipeClose !== undefined) onSwipeClose();
        settle();
      },
      onPanResponderTerminate: settle,
    });
    setPanHandlers(responder.panHandlers);
  }, [offset]);
  return { offset, panHandlers };
}

export function Sheet({
  visible,
  title,
  closeLabel,
  onClose,
  onDismiss,
  eyebrow,
  header,
  fill = false,
  composed = false,
  children,
}: {
  visible: boolean;
  title: string;
  onDismiss?: () => void;
  eyebrow?: ReactNode;
  header?: ReactNode;
  fill?: boolean;
  composed?: boolean;
  children: ReactNode;
} & SheetClose) {
  const insets = useSafeAreaInsets();
  const screenShown = useContext(ScreenShown);
  const keyboard = useKeyboardVisible();
  const swipe = useSwipeDown(onClose);
  useEffect(() => {
    if (visible) swipe.offset.setValue(0);
  }, [visible, swipe.offset]);
  return (
    <Modal
      visible={visible && screenShown}
      transparent
      animationType="slide"
      {...(onClose === undefined ? {} : { onRequestClose: onClose })}
      {...(onDismiss === undefined ? {} : { onDismiss })}
    >
      <KeyboardAvoidingView
        {...(Platform.OS === "ios" ? { behavior: "padding" as const } : {})}
        style={styles.sheetRoot}
      >
        {onClose === undefined ? (
          <View style={styles.sheetBackdrop} />
        ) : (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={closeLabel}
            onPress={onClose}
            style={styles.sheetBackdrop}
          />
        )}
        <Animated.View
          testID="sheet"
          accessibilityViewIsModal
          style={[
            styles.sheet,
            fill ? [styles.sheetFill, { marginTop: insets.top + space.s2 }] : null,
            { paddingBottom: keyboard ? space.s2 : insets.bottom + space.s4 },
            { transform: [{ translateY: swipe.offset }] },
          ]}
        >
          <View testID="sheet-head" style={styles.sheetHead} {...swipe.panHandlers}>
            <View style={styles.sheetHandle} />
            {eyebrow === undefined ? null : eyebrow}
            <Text variant="panel" heading>
              {title}
            </Text>
            {header === undefined ? null : header}
          </View>
          {composed ? children : <SheetBody>{children}</SheetBody>}
        </Animated.View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

export type SegmentDot = "answer" | "check";

export interface SegmentOption<Value extends string> {
  value: Value;
  label: string;
  dot?: { tone: SegmentDot; label: string } | null;
}

const SEGMENT_HIT_SLOP = (size.touchTarget - size.segmentItem) / 2;

export function SegmentedControl<Value extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: ReadonlyArray<SegmentOption<Value>>;
  value: Value;
  onChange: (next: Value) => void;
}) {
  return (
    <View
      testID="segmented"
      accessibilityRole="tablist"
      accessibilityLabel={label}
      style={styles.segment}
    >
      {options.map((option) => {
        const selected = option.value === value;
        const dot = option.dot ?? null;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="tab"
            accessibilityLabel={dot === null ? option.label : `${option.label}, ${dot.label}`}
            aria-selected={selected}
            hitSlop={{ top: SEGMENT_HIT_SLOP, bottom: SEGMENT_HIT_SLOP }}
            onPress={() => onChange(option.value)}
            style={({ pressed }) => [
              styles.segmentItem,
              selected ? styles.segmentItemSelected : null,
              pressed ? styles.pressed : null,
            ]}
          >
            <Text
              variant="meta"
              tone={selected ? "primary" : "secondary"}
              weight="semibold"
              numberOfLines={1}
            >
              {option.label}
            </Text>
            {dot === null ? null : (
              <View
                testID={`segment-dot-${dot.tone}`}
                style={[styles.segmentDot, { backgroundColor: colors[dot.tone] }]}
              />
            )}
          </Pressable>
        );
      })}
    </View>
  );
}

export function AnswerDock({ children }: { children: ReactNode }) {
  return (
    <View testID="answer-dock" style={styles.dock}>
      {children}
    </View>
  );
}

export function FoldedBand({
  label,
  actionLabel,
  onPress,
}: {
  label: string;
  actionLabel: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      testID="folded-band"
      accessibilityRole="button"
      accessibilityLabel={`${label}, ${actionLabel}`}
      onPress={onPress}
      style={({ pressed }) => [styles.foldedBand, pressed ? styles.pressed : null]}
    >
      <View style={styles.foldedBandLabel}>
        <Text variant="body" tone="primary" numberOfLines={1}>
          {label}
        </Text>
      </View>
      <Text variant="meta" tone="secondary">
        {actionLabel}
      </Text>
    </Pressable>
  );
}

export interface FactItem {
  key: string;
  label: string;
  value: string;
  empty?: boolean;
}

export function FactCells({ items }: { items: ReadonlyArray<FactItem> }) {
  if (items.length === 0) return null;
  return (
    <View testID="fact-cells" style={styles.factCells}>
      {items.map((item) => (
        <View
          key={item.key}
          accessible
          accessibilityLabel={`${item.label}, ${item.value}`}
          style={styles.factCell}
        >
          <Text variant="small">{item.label}</Text>
          <Text
            variant="body"
            tone={item.empty === true ? "tertiary" : "primary"}
            numberOfLines={1}
          >
            {item.value}
          </Text>
        </View>
      ))}
    </View>
  );
}

export function DefinitionRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <View testID="definition-row" style={styles.definitionRow}>
      <View style={styles.definitionLabel}>
        <Text variant="body" tone="tertiary">
          {label}
        </Text>
      </View>
      <View style={styles.definitionValue}>{children}</View>
    </View>
  );
}

export function SheetBody({
  ref,
  fill = false,
  children,
}: {
  ref?: Ref<ComponentRef<typeof ScrollView>>;
  fill?: boolean;
  children: ReactNode;
}) {
  return (
    <ScrollView
      {...(ref === undefined ? {} : { ref })}
      testID="sheet-body"
      keyboardShouldPersistTaps="handled"
      style={[styles.sheetBody, fill ? styles.grow : null]}
      contentContainerStyle={[styles.sheetContent, fill ? styles.sheetContentFill : null]}
    >
      {children}
    </ScrollView>
  );
}

export function SheetFooter({ children }: { children: ReactNode }) {
  return (
    <View testID="sheet-footer" style={styles.sheetFooter}>
      {children}
    </View>
  );
}

export function SheetSendRow({ note, children }: { note: string; children: ReactNode }) {
  return (
    <View testID="sheet-send-row" style={styles.sendRow}>
      <View style={styles.sendNote}>
        <Text variant="small">{note}</Text>
      </View>
      {children}
    </View>
  );
}

export const RESTING_MASCOT_PATHS = {
  body: MASCOT_BODY,
  brim: MASCOT_BRIM,
  eyes: "M33 66q5 4 10 0M57 66q5 4 10 0",
  snoreLarge: "M79 30h7l-7 8h7",
  snoreSmall: "M89 17h5l-5 6h5",
} as const;

export function RestingMascot() {
  return (
    <View testID="mascot-resting" aria-hidden>
      <Svg width={size.mascot} height={size.mascot} viewBox="0 0 100 100">
        <Path d={RESTING_MASCOT_PATHS.body} fill={brandArt.body} />
        <Path d={RESTING_MASCOT_PATHS.brim} fill={brandArt.brim} />
        <Path
          d={RESTING_MASCOT_PATHS.eyes}
          fill="none"
          stroke={brandArt.eye}
          strokeWidth={3.6}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <Path
          d={RESTING_MASCOT_PATHS.snoreLarge}
          fill="none"
          stroke={brandArt.snore}
          strokeWidth={2.6}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <Path
          d={RESTING_MASCOT_PATHS.snoreSmall}
          fill="none"
          stroke={brandArt.snore}
          strokeWidth={2.2}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.bgRaised,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: colors.bgRaised,
    padding: space.s3,
    gap: space.s2,
  },
  cardProblem: { borderColor: colors.problemBorder },
  button: {
    minHeight: size.touchTarget,
    paddingHorizontal: space.s4,
    borderRadius: radius.button,
    flexDirection: "row",
    gap: space.s1,
    alignItems: "center",
    justifyContent: "center",
  },
  field: { gap: space.s1 },
  fieldInput: {
    minHeight: size.touchTarget,
    paddingHorizontal: space.s3,
    borderRadius: radius.button,
    backgroundColor: colors.bgControl,
    color: colors.textPrimary,
    fontFamily: fontFamily.regular,
    fontSize: fontSize.body,
  },
  fieldMultiline: {
    minHeight: size.touchTarget * 2,
    paddingVertical: space.s2,
    textAlignVertical: "top",
  },
  radioRow: {
    minHeight: size.touchTarget,
    flexDirection: "row",
    alignItems: "center",
    gap: space.s2,
    paddingHorizontal: space.s3,
    paddingVertical: space.s2,
    borderRadius: radius.button,
    backgroundColor: colors.bgControl,
  },
  radioRowSelected: { backgroundColor: colors.bgSelected },
  radioMark: {
    width: size.radioMark,
    height: size.radioMark,
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: colors.borderDefault,
  },
  radioMarkSelected: { borderColor: colors.accent, backgroundColor: colors.accent },
  radioLabel: { flex: 1 },
  sheetFooter: { gap: space.s2 },
  cameraFrame: { aspectRatio: 1, borderRadius: radius.cameraFrame, overflow: "hidden" },
  band: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.s3,
    paddingHorizontal: space.s4,
    paddingVertical: space.s2,
    backgroundColor: colors.problemSoft,
  },
  bandText: { flex: 1 },
  buttonCompact: { paddingHorizontal: space.s3 },
  buttonLarge: { minHeight: size.primaryAction, gap: space.s2 },
  backButton: {
    width: size.touchTarget,
    height: size.touchTarget,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.button,
  },
  pressed: { opacity: 0.8 },
  disabled: { opacity: 0.5 },
  splitButton: {
    height: size.touchTarget,
    borderRadius: radius.button,
    flexDirection: "row",
    alignItems: "stretch",
    overflow: "hidden",
  },
  splitButtonOn: { backgroundColor: colors.accent },
  splitButtonOff: { backgroundColor: colors.bgControl },
  splitMain: {
    flex: 1,
    paddingHorizontal: space.s4,
    alignItems: "center",
    justifyContent: "center",
  },
  splitDivider: {
    width: StyleSheet.hairlineWidth,
    marginVertical: size.splitDividerInset,
    backgroundColor: colors.textOnAccent,
    opacity: 0.25,
  },
  splitDividerOff: { backgroundColor: colors.textDisabled },
  splitMenu: {
    width: size.touchTarget,
    alignItems: "center",
    justifyContent: "center",
  },
  todoBadge: {
    minWidth: size.badge,
    height: size.badge,
    paddingHorizontal: space.s1,
    borderRadius: radius.pill,
    backgroundColor: colors.accent,
    alignItems: "center",
    justifyContent: "center",
  },
  issueBadge: {
    minWidth: size.badge,
    height: size.badge,
    paddingHorizontal: space.s1,
    borderRadius: radius.pill,
    backgroundColor: colors.problem,
    alignItems: "center",
    justifyContent: "center",
  },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.s1,
    paddingHorizontal: space.s2,
    paddingVertical: space.px2,
    borderRadius: radius.pill,
    backgroundColor: colors.bgControl,
  },
  chipRow: { minHeight: size.chipRow, justifyContent: "center" },
  choiceCard: {
    minHeight: size.touchTarget,
    flexDirection: "row",
    alignItems: "flex-start",
    gap: space.s3,
    padding: space.s3,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: colors.borderDefault,
    backgroundColor: colors.bgCard,
  },
  choiceCardSelected: { borderColor: colors.answer, backgroundColor: colors.bgSelected },
  choiceMark: { marginTop: (lineHeight.body - size.radioMark) / 2 },
  choiceMarkSelected: { borderColor: colors.answer, backgroundColor: colors.answer },
  choiceCardText: { flex: 1, gap: space.px2 },
  choiceCardName: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: space.s2 },
  dashList: { gap: space.s1 },
  dashItem: { flexDirection: "row", gap: space.s2 },
  dashText: { flex: 1 },
  tagList: { flexDirection: "row", flexWrap: "wrap", gap: space.px6 },
  tag: {
    maxWidth: "100%",
    paddingHorizontal: space.s2,
    paddingVertical: space.px2,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.borderDefault,
    backgroundColor: colors.bgControl,
  },
  disclosure: {
    borderRadius: radius.button,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    backgroundColor: colors.bgControl,
  },
  disclosureHead: {
    minHeight: size.touchTarget,
    flexDirection: "row",
    alignItems: "center",
    gap: space.s2,
    paddingHorizontal: space.s3,
  },
  disclosureBody: { paddingHorizontal: space.s3, paddingBottom: space.s3 },
  sentStatus: {
    gap: space.px6,
    padding: space.s3,
    borderRadius: radius.button,
    borderWidth: 1,
    borderColor: colors.borderDefault,
    backgroundColor: colors.bgCard,
  },
  sentState: { flexDirection: "row", alignItems: "center", gap: space.s2 },
  externalLink: { flexDirection: "row", alignItems: "center", gap: space.s1 },
  linkButton: {
    alignSelf: "flex-start",
    height: size.linkButton,
    paddingHorizontal: space.s3,
    borderRadius: radius.button,
    backgroundColor: colors.bgControl,
    flexDirection: "row",
    alignItems: "center",
    gap: space.s2,
  },
  raisedBox: {
    backgroundColor: colors.bgRaised,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: colors.borderDefault,
    padding: space.s3 + space.px2,
    gap: space.s3,
  },
  pill: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: space.s1,
    paddingHorizontal: space.s2,
    paddingVertical: space.px2,
    borderRadius: radius.pill,
  },
  dot: { width: size.dot, height: size.dot, borderRadius: radius.full },
  dotDone: { opacity: 0.5 },
  switchRow: {
    minHeight: size.touchTarget,
    flexDirection: "row",
    alignItems: "center",
    gap: space.s3,
  },
  switchLabel: { flex: 1 },
  cardPress: {
    ...StyleSheet.absoluteFill,
    borderRadius: radius.card,
  },
  cardPressed: { backgroundColor: colors.bgSelected },
  cardInfo: { gap: space.s2, pointerEvents: "none" },
  cardInfoGrow: { flex: 1 },
  cardFooter: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.s2,
    pointerEvents: "box-none",
  },
  cardActions: { flexDirection: "row", gap: space.s2, pointerEvents: "box-none" },
  pressableRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.s2,
    paddingVertical: space.s2,
    paddingHorizontal: space.s2,
    marginHorizontal: -space.s2,
    borderRadius: radius.button,
  },
  grow: { flexGrow: 1, flexShrink: 1 },
  fieldGrow: { flexGrow: 1 },
  radioOpen: {
    borderRadius: radius.button,
    borderWidth: 1,
    borderColor: colors.accent,
    paddingBottom: space.s3,
    gap: space.s2,
  },
  radioContent: { paddingHorizontal: space.s3 },
  radioContentOnly: { flexGrow: 1 },
  radioContentBare: { paddingHorizontal: 0, flexGrow: 1 },
  textButton: { minHeight: size.touchTarget, justifyContent: "center" },
  stepList: { gap: space.s3 },
  stepRow: { flexDirection: "row", alignItems: "center", gap: space.s3 },
  stepNumber: {
    width: size.stepNumber,
    height: size.stepNumber,
    borderRadius: radius.full,
    backgroundColor: colors.bgControl,
    alignItems: "center",
    justifyContent: "center",
  },
  stepText: { flex: 1 },
  folded: {
    padding: space.s3,
    gap: space.s1,
    borderRadius: radius.card,
    backgroundColor: colors.bgControl,
  },
  iconButton: {
    width: size.touchTarget,
    height: size.touchTarget,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.button,
  },
  problemDot: {
    position: "absolute",
    top: (size.touchTarget - size.iconButtonIcon) / 2 - space.px2,
    right: (size.touchTarget - size.iconButtonIcon) / 2 - space.px2,
    width: size.issueDot,
    height: size.issueDot,
    borderRadius: radius.full,
    backgroundColor: colors.problem,
  },
  pickerButton: {
    minHeight: size.touchTarget,
    flexDirection: "row",
    alignItems: "center",
    gap: space.px6,
    flexShrink: 1,
  },
  choiceChips: { flexDirection: "row", flexWrap: "wrap", gap: space.s2 },
  choiceChip: {
    height: size.choiceChip,
    paddingHorizontal: space.s3,
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: colors.borderDefault,
    justifyContent: "center",
  },
  choiceChipSelected: { backgroundColor: colors.bgSelected, borderColor: colors.bgSelected },
  tabBar: {
    flexDirection: "row",
    paddingHorizontal: space.s2,
    paddingTop: space.s1,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.borderDefault,
    backgroundColor: colors.bgCard,
  },
  tabItem: {
    flex: 1,
    minHeight: size.tabItem,
    alignItems: "center",
    justifyContent: "center",
    gap: space.px2,
  },
  tabIcon: { width: size.tabIcon, height: size.tabIcon },
  tabBadge: { position: "absolute", top: -space.s1, left: size.tabIcon - space.s2 },
  linkTile: {
    flex: 1,
    minHeight: size.linkTile,
    padding: space.s3,
    gap: space.px6,
    borderRadius: radius.card,
    backgroundColor: colors.bgControl,
  },
  actionList: { borderRadius: radius.card, backgroundColor: colors.bgControl },
  listRow: {
    minHeight: size.listRow,
    paddingHorizontal: space.s3 + space.px2,
    flexDirection: "row",
    alignItems: "center",
    gap: space.s2,
  },
  listRowDivided: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.borderDefault,
  },
  listLabel: { flex: 1 },
  sheetHead: { gap: space.s1, paddingTop: space.s2, marginTop: -space.s2 },
  sheetFill: { flexGrow: 1, maxHeight: undefined },
  sheetContentFill: { flexGrow: 1 },
  sendRow: { flexDirection: "row", alignItems: "center", gap: space.s3 },
  sendNote: { flex: 1 },
  sheetRoot: { flex: 1, justifyContent: "flex-end" },
  sheetBackdrop: { ...StyleSheet.absoluteFill, backgroundColor: colors.backdrop },
  sheetBody: { flexShrink: 1 },
  sheetContent: { gap: space.s3 },
  meterTrack: {
    height: size.meterHeight,
    borderRadius: radius.full,
    backgroundColor: colors.meterTrack,
    overflow: "hidden",
  },
  meterFill: { height: size.meterHeight, backgroundColor: colors.meterFill },
  sheet: {
    maxHeight: "85%",
    backgroundColor: colors.bgRaised,
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
    paddingHorizontal: space.s4,
    paddingTop: space.s2,
    gap: space.s3,
  },
  segment: {
    flexDirection: "row",
    padding: space.px2,
    borderRadius: radius.segmentOuter,
    backgroundColor: colors.bgControl,
  },
  segmentItem: {
    flex: 1,
    minHeight: size.segmentItem,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: space.px6,
    borderRadius: radius.segmentInner,
  },
  segmentItemSelected: { backgroundColor: colors.bgSelected },
  segmentDot: { width: size.segmentDot, height: size.segmentDot, borderRadius: radius.full },
  dock: {
    gap: space.s2,
    marginHorizontal: -space.s4,
    paddingHorizontal: space.s4,
    paddingTop: space.s3,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.borderDefault,
  },
  foldedBand: {
    minHeight: size.touchTarget,
    flexDirection: "row",
    alignItems: "center",
    gap: space.s2,
    paddingHorizontal: space.s3,
    borderRadius: radius.button,
    backgroundColor: colors.bgControl,
  },
  foldedBandLabel: { flex: 1 },
  factCells: { flexDirection: "row", gap: space.s2 },
  factCell: {
    flex: 1,
    gap: space.px2,
    paddingHorizontal: space.s3,
    paddingVertical: space.s2,
    borderRadius: radius.card,
    backgroundColor: colors.bgControl,
  },
  definitionRow: {
    flexDirection: "row",
    gap: space.s3,
    paddingVertical: space.s2,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.borderSubtle,
  },
  definitionLabel: { width: size.definitionLabel },
  definitionValue: { flex: 1, gap: space.s1, alignItems: "flex-start" },
  sheetHandle: {
    alignSelf: "center",
    marginBottom: space.s2,
    width: size.sheetHandleWidth,
    height: size.sheetHandleHeight,
    borderRadius: radius.full,
    backgroundColor: colors.borderDefault,
  },
});
