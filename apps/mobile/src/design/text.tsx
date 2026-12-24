import type { ReactNode } from "react";
import { Platform, StyleSheet, Text as NativeText } from "react-native";

import { colors, fontFamily, fontSize, letterSpacing, lineHeight } from "./tokens";

export type TextVariant =
  | "largeTitle"
  | "page"
  | "headline"
  | "panel"
  | "choice"
  | "title"
  | "body"
  | "control"
  | "meta"
  | "small"
  | "code";
export type TextTone =
  | "primary"
  | "secondary"
  | "tertiary"
  | "disabled"
  | "accent"
  | "onAccent"
  | "onProblem"
  | "problem"
  | "answer"
  | "check";

const toneColor: Record<TextTone, string> = {
  primary: colors.textPrimary,
  secondary: colors.textSecondary,
  tertiary: colors.textTertiary,
  disabled: colors.textDisabled,
  accent: colors.accentText,
  onAccent: colors.textOnAccent,
  onProblem: colors.textOnProblem,
  problem: colors.problem,
  answer: colors.answer,
  check: colors.check,
};

export function toneColorOf(tone: TextTone): string {
  return toneColor[tone];
}

const variantTone: Record<TextVariant, TextTone> = {
  largeTitle: "primary",
  page: "primary",
  headline: "primary",
  panel: "primary",
  choice: "primary",
  title: "primary",
  body: "secondary",
  control: "primary",
  meta: "tertiary",
  small: "tertiary",
  code: "primary",
};

export function Text({
  variant = "body",
  tone,
  weight,
  numberOfLines,
  heading = false,
  underline = false,
  strikethrough = false,
  tabular = false,
  align,
  maxFontSizeMultiplier,
  accessibilityRole,
  selectable = false,
  children,
}: {
  variant?: TextVariant;
  tone?: TextTone;
  weight?: "medium" | "semibold";
  numberOfLines?: number;
  heading?: boolean;
  underline?: boolean;
  strikethrough?: boolean;
  tabular?: boolean;
  align?: "center";
  maxFontSizeMultiplier?: number;
  accessibilityRole?: "alert";
  selectable?: boolean;
  children: ReactNode;
}) {
  return (
    <NativeText
      lineBreakStrategyIOS="hangul-word"
      {...(selectable ? { selectable } : {})}
      {...(numberOfLines === undefined ? {} : { numberOfLines })}
      {...(maxFontSizeMultiplier === undefined ? {} : { maxFontSizeMultiplier })}
      {...(heading ? { accessibilityRole: "header" as const } : {})}
      {...(accessibilityRole === undefined ? {} : { accessibilityRole })}
      style={[
        styles[variant],
        weight === undefined ? null : styles[weight],
        underline ? styles.link : null,
        strikethrough ? styles.struck : null,
        tabular ? styles.tabular : null,
        align === "center" ? styles.center : null,
        { color: toneColor[tone ?? variantTone[variant]] },
      ]}
    >
      {children}
    </NativeText>
  );
}

export function TextLink({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <NativeText
      accessibilityRole="link"
      lineBreakStrategyIOS="hangul-word"
      onPress={onPress}
      style={[styles.body, styles.link, { color: colors.textPrimary }]}
    >
      {label}
    </NativeText>
  );
}

const styles = StyleSheet.create({
  link: { textDecorationLine: "underline" },
  struck: { textDecorationLine: "line-through" },
  tabular: { fontVariant: ["tabular-nums"] },
  center: { textAlign: "center" },
  medium: { fontFamily: fontFamily.medium },
  semibold: { fontFamily: fontFamily.semibold },
  largeTitle: {
    fontFamily: fontFamily.semibold,
    fontSize: fontSize.largeTitle,
    lineHeight: lineHeight.largeTitle,
    letterSpacing: letterSpacing.largeTitle,
  },
  page: { fontFamily: fontFamily.semibold, fontSize: fontSize.page, lineHeight: lineHeight.page },
  headline: {
    fontFamily: fontFamily.semibold,
    fontSize: fontSize.headline,
    lineHeight: lineHeight.headline,
  },
  choice: {
    fontFamily: fontFamily.semibold,
    fontSize: fontSize.choice,
    lineHeight: lineHeight.choice,
  },
  panel: {
    fontFamily: fontFamily.semibold,
    fontSize: fontSize.panel,
    lineHeight: lineHeight.panel,
  },
  title: { fontFamily: fontFamily.medium, fontSize: fontSize.body, lineHeight: lineHeight.body },
  body: { fontFamily: fontFamily.regular, fontSize: fontSize.body, lineHeight: lineHeight.body },
  control: {
    fontFamily: fontFamily.medium,
    fontSize: fontSize.control,
    lineHeight: lineHeight.control,
  },
  meta: { fontFamily: fontFamily.regular, fontSize: fontSize.ui, lineHeight: lineHeight.ui },
  small: { fontFamily: fontFamily.medium, fontSize: fontSize.small, lineHeight: lineHeight.small },
  code: {
    fontFamily: Platform.select({ ios: "Menlo", default: "monospace" }),
    fontSize: fontSize.ui,
    lineHeight: lineHeight.ui,
  },
});
