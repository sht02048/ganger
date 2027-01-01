import * as stylex from "@stylexjs/stylex";
import {
  Dialog as SdkDialog,
  DialogBackdrop,
  DialogClose as SdkDialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@ui-sdk/react/dialog";
import { useCallback, type MouseEvent, type ReactNode } from "react";
import { cx } from "../cx";
import { windowRegion } from "../window-frame";
import { BusyLabels, buttonStyles, compactButtonStyle, type ButtonVariant } from "./button";
import { RowControlsContext, useRowControlTabIndex } from "./row-controls";
import {
  colors,
  fontSize,
  fontWeight,
  lineHeight,
  motion,
  radius,
  shadow,
  size,
  space,
} from "../tokens.stylex";

export interface DialogProps {
  trigger?: ReactNode;
  finalFocus?: () => HTMLElement | null;
  triggerVariant?: ButtonVariant;
  triggerBusy?: { active: boolean; label: ReactNode };
  triggerCompact?: boolean;
  triggerBlock?: boolean;
  title: ReactNode;
  description?: ReactNode;
  descriptionClamped?: boolean;
  children?: ReactNode;
  actions: ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  scrollBody?: boolean;
  status?: ReactNode;
  statusHidden?: boolean;
  wide?: boolean;
  anchorTop?: boolean;
  steadyActions?: boolean;
}

const ANCHOR_TOP = "--ganger-dialog-top";
const STEADY_HEIGHT = "--ganger-dialog-height";
const ANCHOR_EDGE = 16;

function anchorAtOpenedTop(node: HTMLElement, steady: boolean) {
  if (steady && node.style.getPropertyValue(STEADY_HEIGHT) === "") {
    node.style.setProperty(STEADY_HEIGHT, `${node.offsetHeight}px`);
  }
  const place = () => {
    const centered = Math.max(ANCHOR_EDGE, (window.innerHeight - node.offsetHeight) / 2);
    const current = Number.parseFloat(node.style.getPropertyValue(ANCHOR_TOP));
    const top = Number.isNaN(current) ? centered : Math.min(current, centered);
    node.style.setProperty(ANCHOR_TOP, `${Math.round(top)}px`);
  };
  place();
  window.addEventListener("resize", place);
  return () => window.removeEventListener("resize", place);
}

export function Dialog({
  trigger,
  triggerVariant = "secondary",
  triggerBusy,
  triggerCompact = false,
  triggerBlock = false,
  title,
  description,
  descriptionClamped = false,
  children,
  actions,
  open,
  onOpenChange,
  scrollBody = false,
  status,
  statusHidden = false,
  finalFocus,
  wide = false,
  anchorTop = false,
  steadyActions = false,
}: DialogProps) {
  const steady = steadyActions && scrollBody;
  const anchor = useCallback(
    (node: HTMLElement | null) => {
      if (node === null) return undefined;
      return anchorAtOpenedTop(node, steady);
    },
    [steady],
  );
  const rowControl = useRowControlTabIndex();
  return (
    <SdkDialog
      {...(open === undefined ? {} : { open })}
      {...(onOpenChange === undefined
        ? {}
        : { onOpenChange: (next: boolean) => onOpenChange(next) })}
    >
      {trigger === undefined ? null : (
        <DialogTrigger
          {...rowControl}
          {...(triggerBusy === undefined
            ? {}
            : { "aria-busy": triggerBusy.active, "aria-disabled": triggerBusy.active })}
          {...(triggerBusy?.active === true
            ? {
                onClickCapture: (event: MouseEvent) => {
                  event.preventDefault();
                  event.stopPropagation();
                },
              }
            : {})}
          data-variant={triggerVariant}
          className={cx(
            ...buttonStyles(triggerVariant, triggerBusy?.active === true),
            triggerCompact && compactButtonStyle,
            triggerBlock && styles.triggerBlock,
          )}
        >
          {triggerBusy === undefined ? (
            trigger
          ) : (
            <BusyLabels busy={triggerBusy}>{trigger}</BusyLabels>
          )}
        </DialogTrigger>
      )}
      <DialogBackdrop {...windowRegion("no-drag")} className={cx(styles.backdrop)} />
      <RowControlsContext value={false}>
        <DialogContent
          {...windowRegion("no-drag")}
          {...(finalFocus === undefined ? {} : { finalFocus })}
          {...(anchorTop || steady ? { ref: anchor } : {})}
          className={cx(
            styles.content,
            scrollBody && styles.contentFits,
            wide && styles.contentWide,
            anchorTop && styles.contentAnchored,
            anchorTop && scrollBody && styles.contentAnchoredFits,
            steady && styles.contentSteady,
          )}
        >
          <div {...stylex.props(styles.head)}>
            <DialogTitle className={cx(styles.title)}>{title}</DialogTitle>
            {description === undefined ? null : (
              <DialogDescription
                className={cx(styles.description, descriptionClamped && styles.descriptionClamped)}
              >
                {description}
              </DialogDescription>
            )}
          </div>
          {scrollBody ? (
            <div
              onFocus={(event) => event.target.scrollIntoView({ block: "nearest" })}
              {...stylex.props(styles.body)}
            >
              {children}
            </div>
          ) : (
            children
          )}
          {status === undefined ? null : (
            <div
              {...(statusHidden ? { "aria-hidden": true } : {})}
              {...stylex.props(styles.status, statusHidden && styles.statusHidden)}
            >
              {status}
            </div>
          )}
          <div {...stylex.props(styles.actions)}>{actions}</div>
        </DialogContent>
      </RowControlsContext>
    </SdkDialog>
  );
}

export interface DialogCloseProps {
  variant?: ButtonVariant;
  children: ReactNode;
  onClick?: () => void;
}

export function DialogClose({ variant = "secondary", children, onClick }: DialogCloseProps) {
  return (
    <SdkDialogClose
      {...(onClick === undefined ? {} : { onClick })}
      data-variant={variant}
      className={cx(...buttonStyles(variant))}
    >
      {children}
    </SdkDialogClose>
  );
}

const REDUCED = "@media (prefers-reduced-motion: reduce)";
const STARTING = ":is([data-starting-style])";
const ENDING = ":is([data-ending-style])";

const styles = stylex.create({
  triggerBlock: { width: "100%", height: size.touchRow },
  backdrop: {
    position: "fixed",
    inset: 0,
    zIndex: 200,
    backgroundColor: colors.backdrop,
    opacity: { default: 1, [STARTING]: 0, [ENDING]: 0 },
    transitionProperty: "opacity",
    transitionDuration: {
      default: motion.durationDialogOpen,
      [ENDING]: motion.durationDialogClose,
      [REDUCED]: motion.durationReducedFade,
    },
    transitionTimingFunction: motion.easeOut,
  },
  content: {
    position: "fixed",
    top: "50%",
    left: "50%",
    zIndex: 201,
    display: "flex",
    flexDirection: "column",
    gap: space.s5,
    width: "min(440px, calc(100vw - 32px))",
    padding: space.s6,
    borderWidth: 0,
    borderRadius: radius.card,
    backgroundColor: colors.bgRaised,
    boxShadow: shadow.popover,
    color: colors.textPrimary,
    opacity: { default: 1, [STARTING]: 0, [ENDING]: 0 },
    transform: {
      default: "translate(-50%, -50%)",
      [STARTING]: "translate(-50%, -50%) scale(0.96)",
      [ENDING]: "translate(-50%, calc(-50% + 4px)) scale(0.98)",
      [REDUCED]: "translate(-50%, -50%)",
    },
    outline: "none",
    transitionProperty: "opacity, transform",
    transitionDuration: {
      default: motion.durationDialogOpen,
      [ENDING]: motion.durationDialogClose,
      [REDUCED]: motion.durationReducedFade,
    },
    transitionTimingFunction: motion.easeOut,
  },
  contentFits: { maxHeight: "calc(100dvh - 32px)" },
  contentAnchored: {
    top: `var(${ANCHOR_TOP}, 50%)`,
    transform: {
      default: "translateX(-50%)",
      [STARTING]: "translateX(-50%) scale(0.96)",
      [ENDING]: "translate(-50%, 4px) scale(0.98)",
      [REDUCED]: "translateX(-50%)",
    },
    transformOrigin: "top center",
  },
  contentAnchoredFits: { maxHeight: `calc(100dvh - var(${ANCHOR_TOP}, 16px) - 16px)` },
  contentSteady: {
    height: `var(${STEADY_HEIGHT})`,
  },
  contentWide: { width: `min(${size.noticeWidth}, calc(100vw - 32px))` },
  body: {
    display: "flex",
    flexDirection: "column",
    gap: space.s5,
    flexGrow: 1,
    flexShrink: 1,
    minHeight: 0,
    marginInline: `calc(-1 * ${space.s2})`,
    paddingInline: space.s2,
    paddingBlock: space.s3,
    borderBlockWidth: 1,
    borderBlockStyle: "solid",
    borderBlockColor: colors.borderDefault,
    borderInlineWidth: 0,
    overflowY: "auto",
    overscrollBehavior: "contain",
  },
  head: { display: "flex", flexDirection: "column", gap: space.s2, flexShrink: 0 },
  status: { flexShrink: 0 },
  statusHidden: { visibility: "hidden" },
  title: {
    margin: 0,
    fontSize: fontSize.panel,
    fontWeight: fontWeight.semibold,
    lineHeight: lineHeight.snug,
  },
  description: {
    margin: 0,
    color: colors.textSecondary,
    fontSize: fontSize.body,
    lineHeight: lineHeight.relaxed,
    textWrap: "pretty",
  },
  descriptionClamped: {
    display: "-webkit-box",
    WebkitBoxOrient: "vertical",
    WebkitLineClamp: 2,
    overflow: "hidden",
    overflowWrap: "anywhere",
  },
  actions: {
    display: "flex",
    flexShrink: 0,
    justifyContent: "flex-end",
    gap: space.s2,
  },
});
