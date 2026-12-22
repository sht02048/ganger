import { SegmentedTabs } from "@ganger/ui";
import { useTranslations } from "use-intl";
import { STATS_PERIOD_DAYS } from "@ganger/app/stats/model";
import type { StatsPeriodDays } from "@ganger/app/stats/model";

export function periodPickerValue(days: number): StatsPeriodDays | null {
  return STATS_PERIOD_DAYS.find((choice) => choice === days) ?? null;
}

export function PeriodPicker({
  days,
  onChange,
}: {
  days: StatsPeriodDays;
  onChange: (days: StatsPeriodDays) => void;
}) {
  const t = useTranslations("domain.period");
  return (
    <span data-period-picker="">
      <SegmentedTabs<`${StatsPeriodDays}`>
        value={`${days}`}
        onValueChange={(next) => {
          const picked = periodPickerValue(Number(next));
          if (picked !== null) onChange(picked);
        }}
        label={t("label")}
        items={STATS_PERIOD_DAYS.map((choice) => ({
          value: `${choice}` as const,
          label: t("option", { days: choice }),
        }))}
      />
    </span>
  );
}
