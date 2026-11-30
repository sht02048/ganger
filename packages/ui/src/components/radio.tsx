import * as stylex from "@stylexjs/stylex";
import type { KeyboardEventHandler, ReactNode } from "react";
import { colors, lineHeight, motion, radius, space } from "../tokens.stylex";

export function RadioGroup({
  labelledBy,
  describedBy,
  children,
}: {
  labelledBy?: string;
  describedBy?: string;
  children: ReactNode;
}) {
  return (
    <div
      {...(labelledBy === undefined ? {} : { role: "radiogroup", "aria-labelledby": labelledBy })}
      {...(describedBy === undefined ? {} : { "aria-describedby": describedBy })}
      {...stylex.props(styles.group)}
    >
      {children}
    </div>
  );
}

export interface RadioOptionProps {
  name: string;
  value: string;
  checked: boolean;
  onCheck: () => void;
  onKeyDown?: KeyboardEventHandler<HTMLInputElement>;
  disabled?: boolean;
  card?: boolean;
  children: ReactNode;
}

export function RadioOption({
  name,
  value,
  checked,
  onCheck,
  onKeyDown,
  disabled = false,
  card = false,
  children,
}: RadioOptionProps) {
  return (
    <label {...stylex.props(styles.option, card && styles.card, disabled && styles.disabled)}>
      <input
        type="radio"
        name={name}
        value={value}
        checked={checked}
        onChange={onCheck}
        disabled={disabled}
        {...(onKeyDown === undefined ? {} : { onKeyDown })}
        {...stylex.props(styles.radio, card && styles.cardRadio)}
      />
      <span {...stylex.props(styles.text)}>{children}</span>
    </label>
  );
}

const styles = stylex.create({
  group: { display: "flex", flexDirection: "column", gap: space.px2 },
  option: {
    display: "flex",
    alignItems: "flex-start",
    gap: space.s2,
    minWidth: 0,
    paddingBlock: space.s2,
    paddingInline: space.s2,
    borderRadius: radius.control,
    backgroundColor: {
      default: "transparent",
      ":hover": { default: null, "@media (hover: hover)": colors.bgHover },
      ":has(input:checked)": colors.bgSelected,
    },
    color: colors.textPrimary,
    cursor: "pointer",
  },
  card: {
    gap: space.s3,
    paddingBlock: space.s3,
    paddingInline: space.s3,
    borderWidth: 1,
    borderStyle: "solid",
    borderColor: {
      default: colors.borderDefault,
      ":has(input:checked)": colors.answer,
    },
    backgroundColor: {
      default: colors.bgCard,
      ":hover": { default: null, "@media (hover: hover)": colors.bgCardHover },
      ":has(input:checked)": colors.answerSoft,
    },
    transitionProperty: "background-color, border-color",
    transitionDuration: motion.durationFast,
    transitionTimingFunction: motion.easeOut,
  },
  cardRadio: { accentColor: colors.answer },
  disabled: {
    backgroundColor: "transparent",
    color: colors.textDisabled,
    cursor: "default",
  },
  radio: {
    flexShrink: 0,
    width: 16,
    height: 16,
    marginBlock: 2,
    marginInline: 0,
    accentColor: colors.accent,
  },
  text: {
    minWidth: 0,
    lineHeight: lineHeight.normal,
    whiteSpace: "normal",
    overflowWrap: "anywhere",
  },
});
