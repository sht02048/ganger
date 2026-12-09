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
import type {
  GestureResponderHandlers,
  RefreshControlProps,
  TextInputProps,
  ViewProps,
} from "react-native";
import { GlassContainer, GlassView } from "expo-glass-effect";
import { LinearGradient } from "expo-linear-gradient";
import { SafeAreaInsetsContext, useSafeAreaInsets } from "react-native-safe-area-context";
import type { BlockerChipState } from "@ganger/core/blockers";

import { useAnnounce, useReduceMotion } from "./accessibility";
import { useChromeMaterial } from "./chrome-material";
import { BrandMark } from "./brand";
import type { BrandMarkName } from "./brand";
import {
  BackIcon,
  CheckMarkIcon,
  ExpandIcon,
  ExternalIcon,
  FoldIcon,
  InputKindGlyph,
  NamedIcon,
  NextIcon,
  WriteIcon,
} from "./icons";
import type { InputKindIconName } from "./icons";
import type { CheckMark } from "./icons";
import type { IconName } from "./icons";
import { useKeyboardVisible } from "./keyboard";
import { SystemSheet } from "./system-sheet";
import { Text, toneColorOf } from "./text";
import type { TextTone } from "./text";
import {
  colors,
  floatingBar,
  fontFamily,
  fontSize,
  glass,
  lineHeight,
  maxFontScale,
  motion,
  radius,
  size,
  space,
  topChrome,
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

export function CardInfo({
  children,
  grow = false,
  accessibilityLabel,
}: {
  children: ReactNode;
  grow?: boolean;
  accessibilityLabel?: string;
}) {
  const style = [styles.cardInfo, grow ? styles.cardInfoGrow : null];
  return accessibilityLabel === undefined ? (
    <View aria-hidden style={style}>
      {children}
    </View>
  ) : (
    <View accessible accessibilityLabel={accessibilityLabel} style={style}>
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
  composer = false,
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
  composer?: boolean;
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
          composer ? styles.fieldComposer : null,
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

export type StatusKind = "result" | "commit";

export interface StatusItem {
  text: string;
  kind: StatusKind;
}

export function StatusList({ label, items }: { label: string; items: ReadonlyArray<StatusItem> }) {
  return (
    <View testID="status-list" role="list" aria-label={label} style={styles.statusList}>
      {items.map((item, index) => (
        <View
          key={`${index}:${item.text}`}
          testID={`status-${item.kind}`}
          role="listitem"
          style={styles.statusRow}
        >
          <View aria-hidden style={styles.statusMark}>
            {item.kind === "commit" ? (
              <Text variant="code" tone="tertiary">
                #
              </Text>
            ) : (
              <CheckMarkIcon mark="ok" color={colors.progress} iconSize={size.checkIcon} />
            )}
          </View>
          <View style={styles.statusText}>
            {item.kind === "commit" ? (
              <Text variant="code" tone="tertiary">
                {item.text}
              </Text>
            ) : (
              <Text variant="control" tone="primary">
                {item.text}
              </Text>
            )}
          </View>
        </View>
      ))}
    </View>
  );
}

export interface NumberedItem {
  text: string;
  note: string | null;
}

export function NumberedList({
  label,
  items,
}: {
  label: string;
  items: ReadonlyArray<NumberedItem>;
}) {
  return (
    <View testID="numbered-list" role="list" aria-label={label} style={styles.numberedList}>
      {items.map((item, index) => (
        <View
          key={`${index}:${item.text}`}
          accessible
          role="listitem"
          aria-label={[`${index + 1}. ${item.text}`, item.note]
            .filter((part) => part !== null)
            .join(", ")}
          style={styles.numberedRow}
        >
          <View style={styles.listNumber}>
            <Text variant="small" tone="secondary">
              {index + 1}
            </Text>
          </View>
          <View style={styles.numberedText}>
            <Text variant="control" tone="primary">
              {item.text}
            </Text>
            {item.note === null ? null : (
              <Text variant="small" tone="tertiary">
                {item.note}
              </Text>
            )}
          </View>
        </View>
      ))}
    </View>
  );
}

export interface NoteItem {
  label: string | null;
  text: string;
}

export function NoteBox({ items, testID }: { items: ReadonlyArray<NoteItem>; testID: string }) {
  return (
    <View testID={testID} style={styles.noteBox}>
      {items.map((item, index) => (
        <View key={`${index}:${item.label ?? ""}`} style={styles.noteItem}>
          {item.label === null ? null : (
            <Text variant="small" tone="tertiary" weight="semibold">
              {item.label}
            </Text>
          )}
          <Text variant="meta" tone="secondary">
            {item.text}
          </Text>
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
  topOffset = 0,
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
      progressViewOffset={topOffset}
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
    <Glass testID="back-button" style={styles.backButton}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        onPress={onPress}
        style={({ pressed }) => [styles.backButtonPress, pressed ? styles.pressed : null]}
      >
        <BackIcon color={colors.textSecondary} iconSize={size.backIcon} />
      </Pressable>
    </Glass>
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
  todoCount = 0,
  onPress,
}: {
  icon: IconName;
  accessibilityLabel: string;
  problemDot?: boolean;
  todoCount?: number;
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
      {todoCount === 0 ? null : (
        <View aria-hidden style={styles.iconButtonBadge}>
          <TodoBadge count={todoCount} label={accessibilityLabel} />
        </View>
      )}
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
    <Glass testID="picker-capsule" style={styles.pickerCapsule}>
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
    </Glass>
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

export function Glass({ style, children, ...rest }: ViewProps) {
  const material = useChromeMaterial();
  if (material === "glass") {
    return (
      <GlassView glassEffectStyle="regular" colorScheme="dark" style={style} {...rest}>
        {children}
      </GlassView>
    );
  }
  return (
    <View style={[styles.glassSolid, style]} {...rest}>
      {children}
    </View>
  );
}

export function GlassGroup({ children, ...rest }: ViewProps) {
  const material = useChromeMaterial();
  if (material === "glass") {
    return (
      <GlassContainer spacing={space.s2} {...rest}>
        {children}
      </GlassContainer>
    );
  }
  return <View {...rest}>{children}</View>;
}

export function IconButtonGroup({ testID, children }: { testID?: string; children: ReactNode }) {
  return (
    <GlassGroup {...(testID === undefined ? {} : { testID })}>
      <Glass style={styles.iconButtonGroup}>{children}</Glass>
    </GlassGroup>
  );
}

export function TopEdgeFade({ height }: { height: number }) {
  return (
    <LinearGradient
      testID="top-edge-fade"
      colors={glass.edgeFade}
      style={[styles.topEdgeFade, { height: height + topChrome.fadeExtent }]}
    />
  );
}

export function useFloatingBarInset(): { paddingBottom: number } {
  const insets = useContext(SafeAreaInsetsContext);
  return { paddingBottom: floatingBar.height + floatingBar.float + (insets?.bottom ?? 0) };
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
  const material = useChromeMaterial();
  const lens = material === "glass" ? glass.glassLens : glass.solidLens;
  return (
    <Glass
      testID="tab-bar"
      accessibilityRole="tablist"
      accessibilityLabel={label}
      style={[styles.tabBar, { bottom: insets.bottom + floatingBar.float }]}
    >
      {options.map((option) => {
        const selected = option.value === value;
        const tone = selected ? "accent" : "tertiary";
        return (
          <Pressable
            key={option.value}
            testID={selected ? "tab-lens" : undefined}
            accessibilityRole="tab"
            accessibilityLabel={option.accessibilityLabel}
            aria-selected={selected}
            onPress={() => onChange(option.value)}
            style={({ pressed }) => [
              styles.tabItem,
              selected ? { backgroundColor: lens } : null,
              pressed ? styles.pressed : null,
            ]}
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
    </Glass>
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
  | "late-signal"
  | "runner-issue"
  | "offline"
  | "running"
  | "online"
  | "succeeded"
  | "queued"
  | "paused"
  | "canceled"
  | "resolved"
  | "unknown";

const pillColors: Record<PillStatus, { dot: string; surface: string }> = {
  question: { dot: colors.answer, surface: colors.answerSoft },
  permission: { dot: colors.answer, surface: colors.answerSoft },
  "waiting-for-input": { dot: colors.answer, surface: colors.answerSoft },
  "human-check": { dot: colors.check, surface: colors.checkSoft },
  failed: { dot: colors.problem, surface: colors.problemSoft },
  disconnected: { dot: colors.problem, surface: colors.problemSoft },
  "late-signal": { dot: colors.problem, surface: colors.problemSoft },
  "runner-issue": { dot: colors.problem, surface: colors.problemSoft },
  offline: { dot: colors.problem, surface: colors.problemSoft },
  running: { dot: colors.progress, surface: colors.progressSoft },
  online: { dot: colors.progress, surface: colors.progressSoft },
  succeeded: { dot: colors.merged, surface: colors.mergedSoft },
  queued: { dot: colors.idle, surface: colors.idleSoft },
  paused: { dot: colors.idle, surface: colors.idleSoft },
  canceled: { dot: colors.idle, surface: colors.idleSoft },
  resolved: { dot: colors.textTertiary, surface: colors.bgControl },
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

type SheetProps = {
  visible: boolean;
  title: string;
  onDismiss?: () => void;
  eyebrow?: ReactNode;
  header?: ReactNode;
  fill?: boolean;
  fixed?: boolean;
  composed?: boolean;
  children: ReactNode;
} & SheetClose;

export function Sheet(props: SheetProps) {
  return Platform.OS === "ios" ? <IosSheet {...props} /> : <ModalSheet {...props} />;
}

function IosSheet({
  visible,
  title,
  onClose,
  onDismiss,
  eyebrow,
  header,
  fill = false,
  fixed = false,
  composed = false,
  children,
}: SheetProps) {
  const screenShown = useContext(ScreenShown);
  const keyboard = useKeyboardVisible();
  return (
    <SystemSheet
      visible={visible}
      screenShown={screenShown}
      fixed={fixed}
      fill={fill}
      dismissible={onClose !== undefined}
      onSystemClose={() => onClose?.()}
      onDismiss={onDismiss}
    >
      <View
        testID="sheet"
        style={[
          styles.systemSheet,
          fixed ? styles.grow : null,
          { paddingBottom: keyboard ? space.s2 : space.s4 },
        ]}
      >
        <View testID="sheet-head" style={styles.systemSheetHead}>
          {eyebrow === undefined ? null : eyebrow}
          <Text variant="panel" heading>
            {title}
          </Text>
          {header === undefined ? null : header}
        </View>
        <SheetFixed value={fixed}>
          {composed ? children : <SheetBody>{children}</SheetBody>}
        </SheetFixed>
      </View>
    </SystemSheet>
  );
}

function ModalSheet({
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
}: SheetProps) {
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

export function AnswerRow({
  label,
  badge = null,
  plus = null,
  minus = null,
  write = false,
  accessibilityLabel,
  accessibilityHint,
  disabled = false,
  onPress,
}: {
  label: string;
  badge?: string | null;
  plus?: string | null;
  minus?: string | null;
  write?: boolean;
  accessibilityLabel: string;
  accessibilityHint?: string;
  disabled?: boolean;
  onPress: () => void;
}) {
  const hasEffect = plus !== null || minus !== null;
  return (
    <Pressable
      testID="answer-row"
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      {...(accessibilityHint === undefined ? {} : { accessibilityHint })}
      aria-disabled={disabled}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.answerRow,
        pressed && !disabled ? styles.answerRowPressed : null,
        disabled ? styles.disabled : null,
      ]}
    >
      <View style={styles.answerRowText}>
        <View style={styles.answerRowName}>
          <Text variant="choice">{label}</Text>
          {badge === null ? null : <Chip label={badge} tone="answer" />}
        </View>
        {hasEffect ? (
          <Text variant="meta" tone="secondary">
            {plus}
            {minus === null ? null : (
              <Text variant="meta" tone="tertiary">
                {plus === null ? "" : " · "}
                {minus}
              </Text>
            )}
          </Text>
        ) : null}
      </View>
      {write ? (
        <WriteIcon color={colors.textTertiary} iconSize={size.menuIcon} />
      ) : (
        <NextIcon color={colors.textTertiary} iconSize={size.menuIcon} />
      )}
    </Pressable>
  );
}

const SECOND_MS = 1_000;

export function UndoBar({
  label,
  actionLabel,
  durationMs,
  secondsLabel,
  onUndo,
}: {
  label: string;
  actionLabel: string;
  durationMs: number;
  secondsLabel: (seconds: number) => string;
  onUndo: () => void;
}) {
  const reduced = useReduceMotion();
  const [progress] = useState(() => new Animated.Value(1));
  const [secondsLeft, setSecondsLeft] = useState(() => Math.ceil(durationMs / SECOND_MS));
  useEffect(() => {
    if (reduced) return;
    const run = Animated.timing(progress, {
      toValue: 0,
      duration: durationMs,
      easing: (value) => value,
      useNativeDriver: false,
    });
    run.start();
    return () => run.stop();
  }, [progress, durationMs, reduced]);
  useEffect(() => {
    if (secondsLeft <= 1) return;
    const tick = setTimeout(() => setSecondsLeft((left) => left - 1), SECOND_MS);
    return () => clearTimeout(tick);
  }, [secondsLeft]);
  return (
    <View testID="undo-bar" accessibilityLiveRegion="polite" style={styles.undoBar}>
      <View style={styles.grow}>
        <Text variant="body" tone="primary" numberOfLines={1}>
          {label}
        </Text>
      </View>
      {reduced ? (
        <Text variant="meta" tabular>
          {secondsLabel(secondsLeft)}
        </Text>
      ) : null}
      <Button compact label={actionLabel} onPress={onUndo} />
      {reduced ? null : (
        <Animated.View
          testID="undo-line"
          style={[
            styles.undoLine,
            {
              width: progress.interpolate({ inputRange: [0, 1], outputRange: ["0%", "100%"] }),
            },
          ]}
        />
      )}
    </View>
  );
}

const inputKindTone: Record<InputKindIconName, { color: string; surface: string }> = {
  question: { color: colors.answer, surface: colors.answerSoft },
  permission: { color: colors.answer, surface: colors.answerSoft },
  "human-check": { color: colors.check, surface: colors.checkSoft },
};

export function InputKindIcon({ kind }: { kind: InputKindIconName }) {
  const look = inputKindTone[kind];
  return (
    <View testID={`kind-icon-${kind}`} style={[styles.kindIcon, { backgroundColor: look.surface }]}>
      <InputKindGlyph kind={kind} color={look.color} iconSize={size.kindGlyph} />
    </View>
  );
}

export function HistoryRow({
  kind,
  label,
  last,
  foldLabel,
  expanded,
  accessibilityLabel,
  onPress,
}: {
  kind: InputKindIconName;
  label: string;
  last: string;
  foldLabel: string;
  expanded: boolean;
  accessibilityLabel: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      testID="history-row"
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      aria-expanded={expanded}
      onPress={onPress}
      style={({ pressed }) => [styles.historyRow, pressed ? styles.pressed : null]}
    >
      <InputKindIcon kind={kind} />
      <Text variant="meta" tone="secondary" numberOfLines={1}>
        {label}
      </Text>
      <View style={styles.historyLast}>
        <Text variant="meta" numberOfLines={1}>
          {expanded ? foldLabel : last}
        </Text>
      </View>
      {expanded ? (
        <FoldIcon color={colors.textTertiary} iconSize={size.chevron} />
      ) : (
        <ExpandIcon color={colors.textTertiary} iconSize={size.chevron} />
      )}
    </Pressable>
  );
}

export type AnswerTone = "neutral" | "problem" | "check";

const answerTone: Record<AnswerTone, { tone: TextTone; surface: string }> = {
  neutral: { tone: "primary", surface: colors.bgSelected },
  problem: { tone: "problem", surface: colors.problemSoft },
  check: { tone: "check", surface: colors.checkSoft },
};

export function HistoryEntry({
  kind,
  title,
  code = false,
  answer,
  tone,
  meta,
}: {
  kind: InputKindIconName;
  title: string;
  code?: boolean;
  answer: string;
  tone: AnswerTone;
  meta: string;
}) {
  const look = answerTone[tone];
  return (
    <View testID="history-entry" style={styles.historyEntry}>
      <InputKindIcon kind={kind} />
      <View style={styles.historyEntryText}>
        <Text variant={code ? "code" : "body"} tone="primary" numberOfLines={2}>
          {title}
        </Text>
        <View
          testID={`answer-bubble-${tone}`}
          style={[styles.answerBubble, { backgroundColor: look.surface }]}
        >
          <Text variant="meta" tone={look.tone}>
            {answer}
          </Text>
        </View>
        <Text variant="small">{meta}</Text>
      </View>
    </View>
  );
}

export function CodeBlock({ text }: { text: string }) {
  return (
    <View testID="code-block" style={styles.codeBlock}>
      <Text variant="code">{text}</Text>
    </View>
  );
}

export type SentState = "sending" | "delivered" | "unconfirmed";

export function SentStatus({
  title,
  answer,
  state,
  stateLabel,
}: {
  title: string;
  answer: string;
  state: SentState;
  stateLabel: string;
}) {
  const [stateAtMount] = useState(state);
  useAnnounce(state !== stateAtMount ? stateLabel : null);
  return (
    <View
      testID="sent-status"
      accessibilityLiveRegion="polite"
      aria-busy={state === "sending"}
      style={styles.sentStatus}
    >
      <Text variant="small">{title}</Text>
      <Text variant="body" tone="primary">
        {answer}
      </Text>
      <View style={styles.sentState}>
        {state === "sending" ? (
          <ActivityIndicator size="small" color={colors.textTertiary} />
        ) : (
          <View
            style={[
              styles.dot,
              { backgroundColor: state === "delivered" ? colors.progress : colors.textDisabled },
            ]}
          />
        )}
        <Text variant="meta" tone={state === "unconfirmed" ? "secondary" : "tertiary"}>
          {stateLabel}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  answerRow: {
    minHeight: size.answerRow,
    flexDirection: "row",
    alignItems: "center",
    gap: space.s3,
    paddingHorizontal: space.s4,
    paddingVertical: space.s3,
    borderRadius: radius.card,
    backgroundColor: colors.bgControl,
  },
  answerRowPressed: { backgroundColor: colors.bgSelected },
  answerRowText: { flexGrow: 1, flexShrink: 1, flexBasis: 0, gap: space.px2 },
  answerRowName: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: space.px6 },
  undoBar: {
    minHeight: size.undoBar,
    flexDirection: "row",
    alignItems: "center",
    gap: space.s3,
    paddingLeft: space.s4,
    paddingRight: space.px6,
    borderRadius: radius.card,
    backgroundColor: colors.bgSelected,
    overflow: "hidden",
  },
  undoLine: {
    position: "absolute",
    left: 0,
    bottom: 0,
    height: size.undoLine,
    backgroundColor: colors.meterFill,
  },
  kindIcon: {
    width: size.kindIcon,
    height: size.kindIcon,
    borderRadius: radius.pill,
    alignItems: "center",
    justifyContent: "center",
  },
  historyRow: {
    minHeight: size.touchTarget,
    flexDirection: "row",
    alignItems: "center",
    gap: space.s2,
    paddingHorizontal: space.s3,
    borderRadius: radius.card,
    backgroundColor: colors.bgControl,
  },
  historyLast: { flexGrow: 1, flexShrink: 1, flexBasis: 0, alignItems: "flex-end" },
  historyEntry: {
    flexDirection: "row",
    gap: space.s3,
    paddingVertical: space.s3,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.borderDefault,
  },
  historyEntryText: { flexGrow: 1, flexShrink: 1, flexBasis: 0, gap: space.s1 },
  answerBubble: {
    alignSelf: "flex-start",
    maxWidth: "100%",
    paddingHorizontal: space.s2,
    paddingVertical: space.s1,
    borderRadius: radius.button,
  },
  codeBlock: {
    padding: space.s3,
    borderRadius: radius.button,
    backgroundColor: colors.bgCard,
  },
  sentStatus: {
    gap: space.s1,
    padding: space.s3,
    borderRadius: radius.card,
    backgroundColor: colors.bgControl,
  },
  sentState: { flexDirection: "row", alignItems: "center", gap: space.px6 },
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
  fieldComposer: {
    fontSize: fontSize.choice,
    lineHeight: lineHeight.choice,
    maxHeight: size.composerMax,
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
    borderRadius: radius.full,
  },
  backButtonPress: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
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
  dashList: { gap: space.s1 },
  dashItem: { flexDirection: "row", gap: space.s2 },
  dashText: { flex: 1 },
  statusList: { gap: space.px6 },
  statusRow: { flexDirection: "row", alignItems: "center", gap: space.s2 },
  statusMark: { width: size.checkIcon, alignItems: "center" },
  statusText: { flex: 1 },
  numberedList: { gap: space.s3 },
  numberedRow: { flexDirection: "row", alignItems: "flex-start", gap: space.s3 },
  listNumber: {
    width: size.listNumber,
    height: size.listNumber,
    borderRadius: radius.full,
    backgroundColor: colors.bgControl,
    alignItems: "center",
    justifyContent: "center",
  },
  numberedText: { flex: 1, gap: space.px2 },
  noteBox: {
    gap: space.s2,
    padding: space.s3,
    borderRadius: radius.card,
    backgroundColor: colors.bgControl,
  },
  noteItem: { gap: space.px2 },
  tagList: { flexDirection: "row", flexWrap: "wrap", gap: space.px6 },
  tagListLinked: { rowGap: size.touchTarget - TAG_HEIGHT },
  tag: {
    minHeight: size.chipRow,
    maxWidth: "100%",
    paddingHorizontal: space.s2,
    paddingVertical: space.px2,
    borderRadius: radius.pill,
    borderWidth: TAG_BORDER,
    borderColor: colors.borderDefault,
    backgroundColor: colors.bgControl,
  },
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
  iconButton: {
    width: size.touchTarget,
    height: size.touchTarget,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.button,
  },
  iconButtonBadge: {
    position: "absolute",
    top: (size.touchTarget - size.iconButtonIcon) / 2 - space.s1,
    left: (size.touchTarget + size.iconButtonIcon) / 2 - space.s2,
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
  pickerCapsule: {
    flexShrink: 1,
    borderRadius: radius.full,
  },
  pickerButton: {
    minHeight: size.touchTarget,
    flexDirection: "row",
    alignItems: "center",
    gap: space.px6,
    paddingHorizontal: space.s4,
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
  iconButtonGroup: { flexDirection: "row", borderRadius: radius.full },
  topEdgeFade: {
    position: "absolute",
    zIndex: 1,
    top: 0,
    left: 0,
    right: 0,
    pointerEvents: "none",
  },
  glassSolid: {
    backgroundColor: glass.solidFace,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: glass.solidBorder,
  },
  tabBar: {
    position: "absolute",
    left: floatingBar.sideMargin,
    right: floatingBar.sideMargin,
    height: floatingBar.height,
    flexDirection: "row",
    padding: floatingBar.inset,
    borderRadius: floatingBar.radius,
  },
  tabItem: {
    flex: 1,
    minHeight: size.tabItem,
    borderRadius: radius.full,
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
  systemSheet: { paddingHorizontal: space.s4, paddingTop: space.s5, gap: space.s3 },
  systemSheetHead: { gap: space.s1 },
  segment: {
    flexDirection: "row",
    padding: space.px2,
    borderRadius: radius.full,
    backgroundColor: colors.bgControl,
  },
  segmentItem: {
    flex: 1,
    minHeight: size.segmentItem,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: space.px6,
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: "transparent",
  },
  segmentItemSelected: { backgroundColor: colors.bgSelected, borderColor: colors.borderSelected },
  segmentDot: { width: size.segmentDot, height: size.segmentDot, borderRadius: radius.full },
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
