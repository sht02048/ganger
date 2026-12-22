import * as stylex from "@stylexjs/stylex";
import {
  createContext,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from "react";
import { focusStyles } from "./focus";
import { CheckIcon, ChevronRightIcon } from "./icons";
import { textStyles } from "./text";
import { breakpoints, colors, fontWeight, motion, radius, size, space } from "../tokens.stylex";

interface ChoiceListState {
  open: string | null;
  setOpen: (id: string | null) => void;
}

const ChoiceListContext = createContext<ChoiceListState | null>(null);

export interface ChoiceListProps {
  label?: string;
  children: ReactNode;
}

export function ChoiceList({ label, children }: ChoiceListProps) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <ChoiceListContext.Provider value={{ open, setOpen }}>
      <div
        {...(label === undefined ? {} : { role: "group", "aria-label": label })}
        {...stylex.props(styles.list)}
      >
        {children}
      </div>
    </ChoiceListContext.Provider>
  );
}

export interface ChoiceOption {
  value: string;
  label: ReactNode;
  aside?: ReactNode;
  disabled?: boolean;
}

export type ChoiceWarningTone = "wait" | "problem";

export interface ChoiceRowProps {
  label: string;
  value: ReactNode;
  aside?: ReactNode;
  warning?: ReactNode;
  warningTone?: ChoiceWarningTone;
  options: ReadonlyArray<ChoiceOption>;
  selected: string;
  onSelect: (value: string) => void;
}

function useOpenState(id: string): [boolean, (open: boolean) => void] {
  const list = useContext(ChoiceListContext);
  const [alone, setAlone] = useState(false);
  if (list === null) return [alone, setAlone];
  return [list.open === id, (open) => list.setOpen(open ? id : null)];
}

export function ChoiceRow({
  label,
  value,
  aside,
  warning,
  warningTone = "wait",
  options,
  selected,
  onSelect,
}: ChoiceRowProps) {
  const id = useId();
  const labelId = `${id}-label`;
  const panelId = `${id}-options`;
  const [open, setOpen] = useOpenState(id);
  const rowRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const focusOptionOnOpen = useRef(false);

  useEffect(() => {
    if (!open || !focusOptionOnOpen.current) return;
    focusOptionOnOpen.current = false;
    panelRef.current
      ?.querySelector<HTMLElement>('[role="radio"][tabindex="0"]')
      ?.focus({ preventScroll: true });
  }, [open]);

  const enabled = options.filter((option) => option.disabled !== true);
  const tabStop =
    enabled.find((option) => option.value === selected)?.value ?? enabled[0]?.value ?? null;

  const toggle = (event: MouseEvent<HTMLButtonElement>) => {
    focusOptionOnOpen.current = !open && event.detail === 0;
    setOpen(!open);
  };

  const close = () => {
    setOpen(false);
    rowRef.current?.focus({ preventScroll: true });
  };

  const pick = (next: string) => {
    onSelect(next);
    close();
  };

  useEffect(() => {
    if (!open) return undefined;
    const onEscape = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      event.preventDefault();
      setOpen(false);
      rowRef.current?.focus({ preventScroll: true });
    };
    document.addEventListener("keydown", onEscape, true);
    return () => document.removeEventListener("keydown", onEscape, true);
  }, [open, setOpen]);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!open) return;
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    const radios = [
      ...(panelRef.current?.querySelectorAll<HTMLButtonElement>('[role="radio"]:not(:disabled)') ??
        []),
    ];
    if (radios.length === 0) return;
    event.preventDefault();
    const at = radios.findIndex((radio) => radio === document.activeElement);
    const step = event.key === "ArrowDown" ? 1 : -1;
    const from = at === -1 ? (step === 1 ? -1 : 0) : at;
    radios[(from + step + radios.length) % radios.length]?.focus({ preventScroll: true });
  };

  return (
    <div onKeyDown={onKeyDown} {...stylex.props(styles.row)}>
      <button
        ref={rowRef}
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={toggle}
        {...stylex.props(focusStyles.ringInset, styles.head)}
      >
        <span id={labelId} {...stylex.props(textStyles("meta"), styles.label)}>
          {label}
        </span>
        <span {...stylex.props(styles.main)}>
          <span {...stylex.props(styles.valueLine)}>
            <span {...stylex.props(styles.value)}>{value}</span>
            {aside === undefined || aside === null ? null : (
              <span {...stylex.props(styles.aside)}>{aside}</span>
            )}
          </span>
          {warning === undefined || warning === null ? null : (
            <span
              {...stylex.props(
                textStyles("ui", warningTone === "problem" ? "problem" : undefined),
                styles.warning,
              )}
            >
              {warning}
            </span>
          )}
        </span>
        <span aria-hidden="true" {...stylex.props(styles.chevron, open && styles.chevronOpen)}>
          <ChevronRightIcon />
        </span>
      </button>
      <div
        ref={panelRef}
        id={panelId}
        role="radiogroup"
        aria-labelledby={labelId}
        inert={!open}
        {...stylex.props(styles.panel, open ? styles.panelOpen : styles.panelClosed)}
      >
        <div {...stylex.props(styles.clip)}>
          <div {...stylex.props(styles.options, open ? styles.optionsOpen : styles.optionsClosed)}>
            {options.map((option) => {
              const checked = option.value === selected;
              const disabled = option.disabled === true;
              return (
                <button
                  key={option.value}
                  type="button"
                  role="radio"
                  aria-checked={checked}
                  disabled={disabled}
                  tabIndex={option.value === tabStop ? 0 : -1}
                  onClick={() => pick(option.value)}
                  {...stylex.props(
                    focusStyles.ringInset,
                    styles.option,
                    checked && styles.optionChecked,
                    disabled && styles.optionDisabled,
                  )}
                >
                  <span {...stylex.props(styles.optionLabel)}>{option.label}</span>
                  {option.aside === undefined || option.aside === null ? null : (
                    <span {...stylex.props(styles.aside)}>{option.aside}</span>
                  )}
                  {checked ? (
                    <span aria-hidden="true" {...stylex.props(styles.check)}>
                      <CheckIcon />
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

const REDUCED = "@media (prefers-reduced-motion: reduce)";

const styles = stylex.create({
  list: {
    display: "flex",
    flexDirection: "column",
    borderRadius: radius.card,
    backgroundColor: colors.bgCard,
    overflow: "clip",
  },
  row: {
    display: "flex",
    flexDirection: "column",
    minWidth: 0,
    borderTopWidth: { default: 0, ":not(:first-child)": 1 },
    borderTopStyle: "solid",
    borderTopColor: colors.borderSubtle,
  },
  head: {
    display: "flex",
    alignItems: "center",
    gap: space.s3,
    width: "100%",
    minHeight: size.controlLarge,
    paddingBlock: space.s3,
    paddingInline: space.s4,
    borderWidth: 0,
    borderRadius: 0,
    backgroundColor: {
      default: "transparent",
      ":hover": { default: null, "@media (hover: hover)": colors.bgCardHover },
    },
    color: colors.textPrimary,
    font: "inherit",
    textAlign: "start",
    cursor: "pointer",
    transitionProperty: "background-color",
    transitionDuration: motion.durationFast,
    transitionTimingFunction: motion.easeOut,
  },
  label: { flexShrink: 0, width: size.panelLabelColumn },
  main: {
    display: "flex",
    flexDirection: "column",
    gap: space.px2,
    flexGrow: 1,
    minWidth: 0,
  },
  valueLine: {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    columnGap: space.s2,
    rowGap: space.px2,
    minWidth: 0,
  },
  value: {
    minWidth: 0,
    overflow: "hidden",
    whiteSpace: "nowrap",
    textOverflow: "ellipsis",
    fontWeight: fontWeight.medium,
  },
  aside: { display: "inline-flex", alignItems: "center", gap: space.s2, flexShrink: 0 },
  warning: { overflowWrap: "anywhere", wordBreak: "keep-all" },
  chevron: {
    display: "inline-flex",
    flexShrink: 0,
    color: colors.textTertiary,
    transform: "rotate(0deg)",
    transitionProperty: "transform",
    transitionDuration: { default: motion.durationFast, [REDUCED]: "0s" },
    transitionTimingFunction: motion.easeOut,
  },
  chevronOpen: { transform: "rotate(90deg)" },
  panel: {
    display: "grid",
    gridTemplateColumns: "minmax(0, 1fr)",
    transitionProperty: "grid-template-rows",
    transitionTimingFunction: motion.easeOut,
  },
  panelOpen: {
    gridTemplateRows: "1fr",
    transitionDuration: { default: motion.durationItemEnter, [REDUCED]: "0s" },
  },
  panelClosed: {
    gridTemplateRows: "0fr",
    transitionDuration: { default: motion.durationItemExit, [REDUCED]: "0s" },
  },
  clip: { minHeight: 0, overflow: "clip" },
  options: {
    display: "flex",
    flexDirection: "column",
    gap: space.px2,
    paddingBottom: space.s2,
    paddingInlineEnd: space.s2,
    paddingInlineStart: {
      default: `calc(${space.s4} + ${size.panelLabelColumn} + ${space.s3} - ${space.s2})`,
      [breakpoints.narrowScreen]: space.s2,
    },
    transitionProperty: { default: "opacity, transform", [REDUCED]: "opacity" },
    transitionTimingFunction: motion.easeOut,
  },
  optionsOpen: {
    opacity: 1,
    transform: "none",
    transitionDuration: {
      default: motion.durationItemEnter,
      [REDUCED]: motion.durationReducedFade,
    },
  },
  optionsClosed: {
    opacity: 0,
    transform: { default: `translateY(calc(-1 * ${space.px6}))`, [REDUCED]: "none" },
    transitionDuration: { default: motion.durationItemExit, [REDUCED]: motion.durationReducedFade },
  },
  option: {
    display: "flex",
    alignItems: "center",
    gap: space.s2,
    minHeight: size.control,
    paddingBlock: space.px6,
    paddingInline: space.s2,
    borderWidth: 1,
    borderStyle: "solid",
    borderColor: "transparent",
    borderRadius: radius.pill,
    backgroundColor: {
      default: "transparent",
      ":hover": { default: null, "@media (hover: hover)": colors.bgCardHover },
    },
    color: colors.textPrimary,
    font: "inherit",
    textAlign: "start",
    cursor: "pointer",
    transitionProperty: "background-color",
    transitionDuration: motion.durationFast,
    transitionTimingFunction: motion.easeOut,
  },
  optionChecked: { backgroundColor: colors.bgSelected, borderColor: colors.borderSelected },
  optionDisabled: {
    backgroundColor: "transparent",
    borderColor: "transparent",
    color: colors.textDisabled,
    cursor: "not-allowed",
  },
  optionLabel: { minWidth: 0, overflowWrap: "anywhere" },
  check: {
    display: "inline-flex",
    flexShrink: 0,
    marginInlineStart: "auto",
  },
});
