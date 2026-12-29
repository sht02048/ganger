import * as stylex from "@stylexjs/stylex";
import { Menu as SdkMenu, MenuContent, MenuTrigger } from "@ui-sdk/react/menu";
import { useRef, type ReactNode } from "react";
import { cx } from "../cx";
import { colors, fontSize, fontWeight, motion, radius, size, space } from "../tokens.stylex";
import { ChevronDownIcon, MergeIcon } from "./icons";
import { MenuItem } from "./menu";
import { popupStyles } from "./popup-styles";
import { Spinner } from "./spinner";
import { Tooltip } from "./tooltip";
import { touchTargetStyles } from "./touch-target";

export interface MergeButtonOption<T extends string> {
  value: T;
  label: string;
}

export interface MergeButtonProps<T extends string> {
  children: ReactNode;
  onClick: () => void;
  options: ReadonlyArray<MergeButtonOption<T>>;
  onPick: (value: T) => void;
  menuLabel: string;
  disabledReason: string | null;
  busy: { active: boolean; label: ReactNode };
}

export function MergeButton<T extends string>({
  children,
  onClick,
  options,
  onPick,
  menuLabel,
  disabledReason,
  busy,
}: MergeButtonProps<T>) {
  const mainRef = useRef<HTMLButtonElement>(null);
  const off = disabledReason !== null;
  const inert = off || busy.active;
  const split = options.length > 1;
  return (
    <div data-merge-button="" {...stylex.props(styles.group, off && styles.off)}>
      <Tooltip
        content={disabledReason ?? ""}
        disabled={!off}
        side="bottom"
        render={
          <button
            type="button"
            ref={mainRef}
            data-variant="merge"
            aria-busy={busy.active}
            aria-disabled={inert}
            onClick={() => {
              if (!inert) onClick();
            }}
            className={cx(
              styles.part,
              styles.main,
              split && styles.mainSplit,
              touchTargetStyles.coarse,
              inert && styles.inert,
            )}
          />
        }
      >
        <span {...stylex.props(styles.labels)}>
          <span
            {...(busy.active ? { "aria-hidden": true } : {})}
            {...stylex.props(styles.label, busy.active && styles.labelHidden)}
          >
            <MergeIcon />
            {children}
          </span>
          <span
            {...(busy.active ? {} : { "aria-hidden": true })}
            {...stylex.props(styles.label, !busy.active && styles.labelHidden)}
          >
            {busy.active ? <Spinner tone="current" /> : null}
            {busy.label}
          </span>
        </span>
      </Tooltip>
      {split ? (
        <SdkMenu>
          <MenuTrigger
            aria-label={menuLabel}
            disabled={inert}
            className={cx(
              styles.part,
              styles.menuPart,
              touchTargetStyles.coarse,
              inert && styles.inert,
            )}
          >
            <ChevronDownIcon />
          </MenuTrigger>
          <MenuContent
            side="bottom"
            align="end"
            sideOffset={6}
            finalFocus={() => mainRef.current}
            className={cx(popupStyles.content)}
          >
            {options.map((option) => (
              <MenuItem
                key={option.value}
                value={option.value}
                onSelect={() => onPick(option.value)}
              >
                <MergeIcon />
                {option.label}
              </MenuItem>
            ))}
          </MenuContent>
        </SdkMenu>
      ) : null}
    </div>
  );
}

const styles = stylex.create({
  group: { display: "inline-flex", alignItems: "stretch", flexShrink: 0 },
  off: { opacity: 0.5 },
  part: {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    height: size.mergeButton,
    paddingBlock: 0,
    borderWidth: 0,
    backgroundColor: {
      default: colors.progressStrong,
      ":hover": { default: null, "@media (hover: hover)": colors.progressStrongHover },
    },
    color: colors.textPrimary,
    font: "inherit",
    fontSize: fontSize.label,
    fontWeight: fontWeight.medium,
    whiteSpace: "nowrap",
    cursor: "pointer",
    transitionProperty: "background-color",
    transitionDuration: motion.durationFast,
    transitionTimingFunction: motion.easeOut,
    outline: { default: "none", ":focus-visible": `2px solid ${colors.accentText}` },
    outlineOffset: 2,
  },
  main: { paddingInline: space.s3, borderRadius: radius.pill },
  mainSplit: { borderStartEndRadius: 0, borderEndEndRadius: 0 },
  menuPart: {
    paddingInline: space.px6,
    borderRadius: radius.pill,
    borderStartStartRadius: 0,
    borderEndStartRadius: 0,
    borderInlineStartWidth: 1,
    borderInlineStartStyle: "solid",
    borderInlineStartColor: colors.progressStrongHover,
  },
  inert: {
    backgroundColor: { default: colors.progressStrong, ":hover": colors.progressStrong },
    cursor: "not-allowed",
  },
  labels: { display: "grid" },
  label: {
    gridArea: "1 / 1",
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    gap: space.px6,
  },
  labelHidden: { visibility: "hidden" },
});
