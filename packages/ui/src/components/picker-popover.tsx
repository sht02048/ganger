import * as stylex from "@stylexjs/stylex";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandGroupLabel,
  CommandInput,
  CommandItem,
  CommandList,
} from "@ui-sdk/react/command";
import { Popover as SdkPopover, PopoverContent, PopoverTrigger } from "@ui-sdk/react/popover";
import { useState, type ReactNode, type Ref } from "react";
import { cx } from "../cx";
import { buttonStyles, type ButtonVariant } from "./button";
import { fieldStyles } from "./field";
import { popupStyles } from "./popup-styles";
import { colors, fontSize, lineHeight, radius, space } from "../tokens.stylex";

export interface PickerOption {
  value: string;
  label: string;
  detail?: ReactNode;
  keywords?: ReadonlyArray<string>;
}

export interface PickerGroup {
  id: string;
  label: ReactNode;
  options: ReadonlyArray<PickerOption>;
}

export interface PickerPopoverProps {
  trigger: ReactNode;
  triggerVariant?: ButtonVariant;
  triggerRef?: Ref<HTMLButtonElement>;
  label?: string;
  describedBy?: string;
  searchLabel: string;
  searchPlaceholder: string;
  groups: ReadonlyArray<PickerGroup>;
  empty: ReactNode;
  footer?: ReactNode;
  onPick: (value: string) => void;
}

const SEARCH_SELECTOR = "[data-picker-search]";

export function PickerPopover({
  trigger,
  triggerVariant = "secondary",
  triggerRef,
  label,
  describedBy,
  searchLabel,
  searchPlaceholder,
  groups,
  empty,
  footer,
  onPick,
}: PickerPopoverProps) {
  const [open, setOpen] = useState(false);
  return (
    <SdkPopover open={open} onOpenChange={(next: boolean) => setOpen(next)}>
      <PopoverTrigger
        {...(triggerRef === undefined ? {} : { ref: triggerRef })}
        {...(label === undefined ? {} : { "aria-label": label })}
        {...(describedBy === undefined ? {} : { "aria-describedby": describedBy })}
        className={cx(...buttonStyles(triggerVariant))}
      >
        {trigger}
      </PopoverTrigger>
      <PopoverContent
        side="bottom"
        align="end"
        sideOffset={6}
        collisionPadding={16}
        initialFocus={SEARCH_SELECTOR}
        className={cx(popupStyles.content, styles.content)}
      >
        <Command
          filter="contains"
          onAction={(value: string) => {
            setOpen(false);
            onPick(value);
          }}
          className={cx(styles.command)}
          onKeyDownCapture={(event) => {
            if (event.key !== "Escape") return;
            event.preventDefault();
            event.stopPropagation();
            setOpen(false);
          }}
        >
          <CommandInput
            data-picker-search=""
            aria-label={searchLabel}
            placeholder={searchPlaceholder}
            className={cx(fieldStyles.control, styles.search)}
          />
          <CommandList className={cx(styles.list)}>
            {groups.map((group) =>
              group.options.length === 0 ? null : (
                <CommandGroup key={group.id} className={cx(styles.group)}>
                  <CommandGroupLabel className={cx(styles.groupLabel)}>
                    {group.label}
                  </CommandGroupLabel>
                  {group.options.map((option) => (
                    <CommandItem
                      key={option.value}
                      value={option.value}
                      label={option.label}
                      keywords={[...(option.keywords ?? [])]}
                      className={(s) =>
                        cx(popupStyles.item, styles.item, s.highlighted && popupStyles.highlighted)
                      }
                    >
                      <span {...stylex.props(styles.itemText)}>
                        <span {...stylex.props(styles.itemLabel)}>{option.label}</span>
                        {option.detail === undefined ? null : (
                          <span {...stylex.props(styles.itemDetail)}>{option.detail}</span>
                        )}
                      </span>
                    </CommandItem>
                  ))}
                </CommandGroup>
              ),
            )}
          </CommandList>
          <CommandEmpty className={cx(styles.empty)}>{empty}</CommandEmpty>
        </Command>
        {footer === undefined ? null : <div {...stylex.props(styles.footer)}>{footer}</div>}
      </PopoverContent>
    </SdkPopover>
  );
}

const styles = stylex.create({
  content: {
    gap: space.s2,
    width: "min(480px, calc(100vw - 32px))",
    maxHeight: "var(--available-height, 480px)",
    padding: space.s3,
    borderRadius: radius.card,
    overflow: "hidden",
  },
  command: { display: "flex", flexDirection: "column", gap: space.s2, minHeight: 0 },
  search: { width: "100%" },
  list: {
    display: "flex",
    flexDirection: "column",
    gap: space.s2,
    minHeight: 0,
    maxHeight: 320,
    overflowY: "auto",
  },
  group: { display: "flex", flexDirection: "column", gap: space.px2 },
  groupLabel: {
    paddingInline: space.s2,
    paddingBlock: space.s1,
    color: colors.textTertiary,
    fontSize: fontSize.small,
  },
  item: { height: "auto", paddingBlock: space.s2 },
  itemText: { display: "flex", flexDirection: "column", gap: space.px2, minWidth: 0 },
  itemLabel: { color: colors.textPrimary, fontSize: fontSize.ui, lineHeight: lineHeight.snug },
  itemDetail: {
    color: colors.textSecondary,
    fontSize: fontSize.small,
    lineHeight: lineHeight.snug,
  },
  empty: {
    position: { default: "static", ":empty": "absolute" },
    paddingInline: { default: space.s2, ":empty": 0 },
    paddingBlock: { default: space.s2, ":empty": 0 },
    color: colors.textSecondary,
  },
  footer: {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    gap: space.s2,
    paddingTop: space.s2,
    paddingInline: space.s2,
    borderTopWidth: 1,
    borderTopStyle: "solid",
    borderTopColor: colors.borderSubtle,
    fontSize: fontSize.ui,
  },
});
