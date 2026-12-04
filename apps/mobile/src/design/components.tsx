import { createContext, useContext, useEffect, useRef, useState } from "react";
import type { ComponentRef, ReactElement, ReactNode, Ref } from "react";
import {
  ActivityIndicator,
  Animated,
  Dimensions,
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
import type { GestureResponderHandlers, RefreshControlProps, TextInputProps } from "react-native";
import { SafeAreaInsetsContext, useSafeAreaInsets } from "react-native-safe-area-context";
import type { BlockerChipState } from "@ganger/core/blockers";

import { useAnnounce, useReduceMotion } from "./accessibility";
import { BrandMark } from "./brand";
import type { BrandMarkName } from "./brand";
import { BackIcon, CheckMarkIcon, ExpandIcon, ExternalIcon, NamedIcon } from "./icons";
import type { CheckMark } from "./icons";
import type { IconName } from "./icons";
import { useKeyboardVisible } from "./keyboard";
import { Text, toneColorOf } from "./text";
import type { TextTone } from "./text";
import {
  colors,
  fontFamily,
  fontSize,
  lineHeight,
  maxFontScale,
  motion,
  radius,
  size,
  space,
} from "./tokens";

type CardPress =
  | { onPress: () => void; accessibilityLabel: string }
  | { onPress?: never; accessibilityLabel?: never };

export function Card({
  emphasis = "none",
  accessibilityLabel,
  onPress,
  children,
}: {
  emphasis?: "none" | "problem";
  children: ReactNode;
} & CardPress) {
  return (
    <View
      testID={emphasis === "problem" ? "card-problem" : "card"}
      style={[styles.card, emphasis === "problem" ? styles.cardProblem : null]}
    >
      {onPress === undefined ? null : (
        <Pressable
          testID="card-press"
          accessibilityRole="button"
          accessibilityLabel={accessibilityLabel}
          unstable_pressDelay={motion.pressDelay}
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
      unstable_pressDelay={motion.pressDelay}
      onPress={onPress}
      style={({ pressed }) => [styles.pressableRow, pressed ? styles.cardPressed : null]}
    >
      {children}
    </Pressable>
  );
}

export function CardFooter({
  stacked = false,
  children,
}: {
  stacked?: boolean;
  children: ReactNode;
}) {
  return (
    <View
      testID="card-footer"
      style={[styles.cardFooter, stacked ? styles.cardFooterStacked : null]}
    >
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
  accessibilityHint,
  disabled = false,
  onPress,
}: {
  label: string;
  variant?: ButtonVariant;
  compact?: boolean;
  large?: boolean;
  icon?: Extract<IconName, "qr">;
  issueCount?: number;
  accessibilityLabel?: string;
  accessibilityHint?: string;
  disabled?: boolean;
  onPress?: () => void;
}) {
  return (
    <Pressable
      testID={`button-${variant}`}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      {...(accessibilityHint === undefined ? {} : { accessibilityHint })}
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
      {icon === undefined ? null : (
        <NamedIcon
          name={icon}
          color={toneColorOf(buttonColors[variant].tone)}
          iconSize={size.buttonIcon}
          strokeWidth={2}
        />
      )}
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
  returnKeyType,
  onSubmitEditing,
  keyboardType,
  autoFocus,
  spellCheck,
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
  returnKeyType?: NonNullable<TextInputProps["returnKeyType"]>;
  onSubmitEditing?: () => void;
  keyboardType?: NonNullable<TextInputProps["keyboardType"]>;
  autoFocus?: boolean;
  spellCheck?: boolean;
}) {
  return (
    <View style={[styles.field, grow ? styles.grow : null]}>
      {labelHidden ? null : (
        <View aria-hidden testID="text-field-label">
          <Text variant="meta">{label}</Text>
        </View>
      )}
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
        {...(returnKeyType === undefined ? {} : { returnKeyType })}
        {...(onSubmitEditing === undefined ? {} : { onSubmitEditing: () => onSubmitEditing() })}
        {...(keyboardType === undefined ? {} : { keyboardType })}
        {...(autoFocus === undefined ? {} : { autoFocus })}
        {...(spellCheck === undefined ? {} : { spellCheck })}
        placeholderTextColor={colors.textTertiary}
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
  const boxed = children !== undefined && children !== null;
  const row = (
    <Pressable
      accessibilityRole="radio"
      accessibilityLabel={label}
      aria-checked={selected}
      onPress={onPress}
      style={({ pressed }) => [
        styles.radioRow,
        selected ? styles.radioRowSelected : null,
        selected && !boxed ? styles.radioRowOutlined : null,
        pressed ? styles.pressed : null,
      ]}
    >
      <RadioMark selected={selected} />
      <View style={styles.radioLabel}>
        <Text variant="body" tone="primary">
          {label}
        </Text>
      </View>
    </Pressable>
  );
  if (!boxed) return row;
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

const TAG_BORDER = 1;
const TAG_HEIGHT = lineHeight.small + space.px2 * 2 + TAG_BORDER * 2;
const TAG_HIT_SLOP = {
  top: (size.touchTarget - TAG_HEIGHT) / 2,
  bottom: (size.touchTarget - TAG_HEIGHT) / 2,
  left: 0,
  right: 0,
};

export function TagList({ label, items }: { label: string; items: ReadonlyArray<TagItem> }) {
  return (
    <View
      testID="tag-list"
      accessibilityLabel={label}
      style={[
        styles.tagList,
        items.some((item) => item.onPress !== null) ? styles.tagListLinked : null,
      ]}
    >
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
            hitSlop={TAG_HIT_SLOP}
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
  const [deliveredAtMount] = useState(delivered);
  useAnnounce(delivered && !deliveredAtMount ? label : null);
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

export function BusyText({ label }: { label: string }) {
  return (
    <View testID="busy-text" aria-busy style={styles.busyText}>
      <ActivityIndicator size="small" color={colors.textTertiary} />
      <Text variant="meta">{label}</Text>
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

export function useBottomInset(): { paddingBottom: number } {
  const insets = useContext(SafeAreaInsetsContext);
  return { paddingBottom: (insets?.bottom ?? 0) + space.s4 };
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
  action?: { label: string; disabled?: boolean; onPress: () => void };
}) {
  useAnnounce(detail === undefined ? message : `${message}, ${detail}`, message);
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
        <Button
          label={action.label}
          compact
          disabled={action.disabled ?? false}
          onPress={action.onPress}
        />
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
      <BackIcon color={colors.textSecondary} iconSize={size.backIcon} />
    </Pressable>
  );
}

export function TodoBadge({ count, label }: { count: number; label: string }) {
  if (count === 0) return null;
  return (
    <View accessible accessibilityLabel={label} testID="todo-badge" style={styles.todoBadge}>
      <Text variant="small" tone="onAccent" tabular maxFontSizeMultiplier={maxFontScale.badge}>
        {count}
      </Text>
    </View>
  );
}

export function IssueBadge({ count }: { count: number }) {
  if (count === 0) return null;
  return (
    <View testID="runner-issue-badge" style={styles.issueBadge}>
      <Text variant="small" tone="onProblem" tabular maxFontSizeMultiplier={maxFontScale.badge}>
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
      <Text
        variant="small"
        tone={look.text ?? "primary"}
        numberOfLines={1}
        maxFontSizeMultiplier={maxFontScale.control}
      >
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
      accessible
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
        maxFontSizeMultiplier={maxFontScale.control}
      >
        {ticketKey}
      </Text>
      {problem ? (
        <Text
          variant="small"
          tone="problem"
          numberOfLines={1}
          maxFontSizeMultiplier={maxFontScale.control}
        >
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
      <ExternalIcon color={colors.textSecondary} iconSize={size.menuIcon} strokePx={1.875} />
      <Text variant="control" numberOfLines={1} maxFontSizeMultiplier={maxFontScale.control}>
        {label}
      </Text>
    </Pressable>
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
      <NamedIcon name={icon} color={colors.textSecondary} iconSize={size.iconButtonIcon} />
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
      <ExpandIcon color={colors.textSecondary} iconSize={size.chevron} />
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
            <Text
              variant="meta"
              tone={selected ? "primary" : "secondary"}
              tabular
              numberOfLines={1}
              maxFontSizeMultiplier={maxFontScale.control}
            >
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
  const insets = useSafeAreaInsets();
  return (
    <View
      testID="tab-bar"
      accessibilityRole="tablist"
      accessibilityLabel={label}
      style={[styles.tabBar, { paddingBottom: insets.bottom }]}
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
              <NamedIcon name={option.icon} color={toneColorOf(tone)} iconSize={size.tabIcon} />
              {option.todoCount === 0 ? null : (
                <View style={styles.tabBadge}>
                  <TodoBadge count={option.todoCount} label={option.todoLabel} />
                </View>
              )}
            </View>
            <Text variant="small" tone={tone} maxFontSizeMultiplier={maxFontScale.badge}>
              {option.label}
            </Text>
          </Pressable>
        );
      })}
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
        <Text
          variant="title"
          tone={tone}
          weight="semibold"
          numberOfLines={1}
          maxFontSizeMultiplier={maxFontScale.control}
        >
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
            <ExpandIcon
              color={disabled ? colors.textDisabled : colors.textOnAccent}
              iconSize={size.splitMenuIcon}
            />
          </Pressable>
        </>
      )}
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
      <Text
        variant="small"
        tone="primary"
        numberOfLines={1}
        maxFontSizeMultiplier={maxFontScale.control}
      >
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
    <Pressable
      testID="switch-row"
      accessibilityRole="switch"
      accessibilityLabel={label}
      aria-checked={value}
      aria-disabled={disabled}
      disabled={disabled}
      onPress={() => onChange(!value)}
      style={({ pressed }) => [styles.switchRow, pressed && !disabled ? styles.pressed : null]}
    >
      <View style={styles.switchLabel}>
        <Text variant="body" tone="primary">
          {label}
        </Text>
      </View>
      <View aria-hidden style={styles.switchControl}>
        <NativeSwitch
          value={value}
          disabled={disabled}
          trackColor={{ false: colors.switchTrack, true: colors.accent }}
          thumbColor={colors.switchThumb}
          ios_backgroundColor={colors.switchTrack}
          {...{ activeThumbColor: colors.switchThumb }}
        />
      </View>
    </Pressable>
  );
}

type SheetClose =
  | { closeLabel: string; onClose: () => void }
  | { closeLabel?: never; onClose?: never };

const SHEET_SWIPE_CLOSE_DISTANCE = size.listRow * 2;
const SHEET_SWIPE_CLOSE_VELOCITY = 0.5;

function settleSheet(offset: Animated.Value) {
  Animated.spring(offset, { toValue: 0, useNativeDriver: true }).start();
}

function useSwipeDown(onClose: (() => void) | undefined, visible: boolean, reduceMotion: boolean) {
  const close = useRef(onClose);
  const still = useRef(reduceMotion);
  useEffect(() => {
    close.current = onClose;
    still.current = reduceMotion;
  });
  const [offset] = useState(() => new Animated.Value(0));
  const [panHandlers, setPanHandlers] = useState<GestureResponderHandlers>({});
  const [swipedClosed, setSwipedClosed] = useState(0);
  useEffect(() => {
    if (swipedClosed > 0 && visible) settleSheet(offset);
  }, [swipedClosed, visible, offset]);
  useEffect(() => {
    const settle = () => settleSheet(offset);
    const closeBySwipe = (onSwipeClose: () => void) => {
      onSwipeClose();
      setSwipedClosed((count) => count + 1);
    };
    const slideOut = (onSwipeClose: () => void) => {
      if (still.current) {
        closeBySwipe(onSwipeClose);
        return;
      }
      Animated.timing(offset, {
        toValue: Dimensions.get("window").height,
        duration: motion.sheetSwipeOut,
        useNativeDriver: true,
      }).start(() => closeBySwipe(onSwipeClose));
    };
    const responder = PanResponder.create({
      onMoveShouldSetPanResponder: (_, gesture) =>
        close.current !== undefined && gesture.dy > space.s2 && gesture.dy > Math.abs(gesture.dx),
      onPanResponderMove: (_, gesture) => offset.setValue(Math.max(0, gesture.dy)),
      onPanResponderRelease: (_, gesture) => {
        const onSwipeClose = close.current;
        const closing =
          gesture.dy > SHEET_SWIPE_CLOSE_DISTANCE || gesture.vy > SHEET_SWIPE_CLOSE_VELOCITY;
        if (closing && onSwipeClose !== undefined) slideOut(onSwipeClose);
        else settle();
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
  fixed = false,
  composed = false,
  children,
}: {
  visible: boolean;
  title: string;
  onDismiss?: () => void;
  eyebrow?: ReactNode;
  header?: ReactNode;
  fill?: boolean;
  fixed?: boolean;
  composed?: boolean;
  children: ReactNode;
} & SheetClose) {
  const insets = useSafeAreaInsets();
  const screenShown = useContext(ScreenShown);
  const keyboard = useKeyboardVisible();
  const reduceMotion = useReduceMotion();
  const swipe = useSwipeDown(onClose, visible, reduceMotion);
  useEffect(() => {
    if (visible) swipe.offset.setValue(0);
  }, [visible, swipe.offset]);
  return (
    <Modal
      visible={visible && screenShown}
      transparent
      animationType={reduceMotion ? "fade" : "slide"}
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
          {...(onClose === undefined ? {} : { onAccessibilityEscape: onClose })}
          style={[
            styles.sheet,
            fill ? [styles.sheetFill, { marginTop: insets.top + space.s2 }] : null,
            fixed && !fill ? styles.sheetFixed : null,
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
          <SheetFixed value={fixed}>
            {composed ? children : <SheetBody>{children}</SheetBody>}
          </SheetFixed>
        </Animated.View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const SheetFixed = createContext(false);

export type SegmentDot = "answer" | "check" | "problem";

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
              maxFontSizeMultiplier={maxFontScale.control}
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
  tabular?: boolean;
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
            tabular={item.tabular === true}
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
  const grows = useContext(SheetFixed) || fill;
  return (
    <ScrollView
      {...(ref === undefined ? {} : { ref })}
      testID="sheet-body"
      keyboardShouldPersistTaps="handled"
      style={[styles.sheetBody, grows ? styles.grow : null]}
      contentContainerStyle={[styles.sheetContent, grows ? styles.sheetContentFill : null]}
    >
      {children}
    </ScrollView>
  );
}

export function SheetEmpty({ title, detail }: { title: string; detail?: string }) {
  return (
    <View testID="sheet-empty" style={styles.sheetEmpty}>
      <Text variant="body" tone="primary" align="center">
        {title}
      </Text>
      {detail === undefined ? null : (
        <Text variant="meta" align="center">
          {detail}
        </Text>
      )}
    </View>
  );
}

export function SheetSpacer() {
  return <View testID="sheet-spacer" style={styles.sheetSpacer} />;
}

export function LinkCard({
  mark,
  title,
  caption,
  actionLabel,
  accessibilityLabel,
  disabled = false,
  onPress,
}: {
  mark: BrandMarkName;
  title: string;
  caption: string;
  actionLabel: string;
  accessibilityLabel: string;
  disabled?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      testID={`link-card-${mark}`}
      accessibilityRole="link"
      accessibilityLabel={accessibilityLabel}
      aria-disabled={disabled}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.linkCard,
        pressed && !disabled ? styles.pressed : null,
        disabled ? styles.disabled : null,
      ]}
    >
      <BrandMark name={mark} />
      <View style={styles.linkCardText}>
        <Text variant="title" weight="semibold" numberOfLines={1}>
          {title}
        </Text>
        <Text variant="small" tone="secondary" numberOfLines={1}>
          {caption}
        </Text>
      </View>
      <Text variant="control">{actionLabel}</Text>
    </Pressable>
  );
}

export interface CheckItem {
  key: string;
  label: string;
  value: string;
  mark: CheckMark;
}

const checkMarks: Record<CheckMark, { color: string; surface: string }> = {
  ok: { color: colors.progress, surface: colors.progressSoft },
  bad: { color: colors.problem, surface: colors.problemSoft },
  none: { color: colors.textTertiary, surface: colors.bgSelected },
};

export function CheckList({ items }: { items: ReadonlyArray<CheckItem> }) {
  if (items.length === 0) return null;
  return (
    <View testID="check-list" style={styles.checkList}>
      {items.map((item, index) => {
        const look = checkMarks[item.mark];
        return (
          <View
            key={item.key}
            testID={`check-${item.key}`}
            accessible
            accessibilityLabel={`${item.label}, ${item.value}`}
            style={[styles.checkRow, index === 0 ? null : styles.listRowDivided]}
          >
            <View
              testID={`check-mark-${item.mark}`}
              style={[styles.checkMark, { backgroundColor: look.surface }]}
            >
              <CheckMarkIcon mark={item.mark} color={look.color} iconSize={size.checkIcon} />
            </View>
            <View style={styles.checkLabel}>
              <Text variant="body" tone="primary" numberOfLines={1}>
                {item.label}
              </Text>
            </View>
            <Text variant="meta" tone={item.mark === "bad" ? "problem" : "secondary"}>
              {item.value}
            </Text>
          </View>
        );
      })}
    </View>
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
    borderWidth: 1,
    borderColor: "transparent",
    backgroundColor: colors.bgControl,
  },
  radioRowSelected: { backgroundColor: colors.bgSelected },
  radioRowOutlined: { borderColor: colors.borderSelected },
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
    minHeight: size.touchTarget,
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
    minHeight: size.badge,
    paddingHorizontal: space.s1,
    borderRadius: radius.pill,
    backgroundColor: colors.accent,
    alignItems: "center",
    justifyContent: "center",
  },
  issueBadge: {
    minWidth: size.badge,
    minHeight: size.badge,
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
  tagListLinked: { rowGap: size.touchTarget - TAG_HEIGHT },
  tag: {
    maxWidth: "100%",
    paddingHorizontal: space.s2,
    paddingVertical: space.px2,
    borderRadius: radius.pill,
    borderWidth: TAG_BORDER,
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
  linkButton: {
    alignSelf: "flex-start",
    minHeight: size.linkButton,
    paddingHorizontal: space.s3,
    borderRadius: radius.button,
    backgroundColor: colors.bgControl,
    flexDirection: "row",
    alignItems: "center",
    gap: space.s2,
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
  busyText: { flexDirection: "row", alignItems: "center", gap: space.s2 },
  switchRow: {
    minHeight: size.touchTarget,
    flexDirection: "row",
    alignItems: "center",
    gap: space.s3,
  },
  switchLabel: { flex: 1 },
  switchControl: { pointerEvents: "none" },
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
  cardFooterStacked: { flexDirection: "column", alignItems: "stretch" },
  cardActions: { flexDirection: "row", gap: space.s2, pointerEvents: "box-none" },
  pressableRow: {
    minHeight: size.touchTarget,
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
    minHeight: size.choiceChip,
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
  listRowDivided: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.borderDefault,
  },
  sheetHead: { gap: space.s1, paddingTop: space.s2, marginTop: -space.s2 },
  sheetFill: { flexGrow: 1, maxHeight: undefined },
  sheetFixed: { height: "85%" },
  sheetContentFill: { flexGrow: 1 },
  sheetEmpty: { flexGrow: 1, justifyContent: "center", alignItems: "center", gap: space.s1 },
  sheetSpacer: { flexGrow: 1 },
  linkCard: {
    minHeight: size.linkCard,
    flexDirection: "row",
    alignItems: "center",
    gap: space.s3,
    paddingHorizontal: space.s3 + space.px2,
    paddingVertical: space.s3,
    borderRadius: radius.card,
    backgroundColor: colors.bgControl,
  },
  linkCardText: { flex: 1, gap: space.px2 },
  checkList: { borderRadius: radius.card, backgroundColor: colors.bgControl },
  checkRow: {
    minHeight: size.listRow,
    flexDirection: "row",
    alignItems: "center",
    gap: space.s2,
    paddingHorizontal: space.s3 + space.px2,
  },
  checkMark: {
    width: size.checkMark,
    height: size.checkMark,
    borderRadius: radius.full,
    alignItems: "center",
    justifyContent: "center",
  },
  checkLabel: { flex: 1 },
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
    borderWidth: 1,
    borderColor: "transparent",
  },
  segmentItemSelected: { backgroundColor: colors.bgSelected, borderColor: colors.borderSelected },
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
