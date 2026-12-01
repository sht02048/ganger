import { QuestionForm } from "@ganger/ui";
import { readQuestion } from "@ganger/app/question";
import { useTranslations } from "use-intl";

export function QuestionAnswer({
  body,
  options,
  onSend,
}: {
  body: string;
  options: ReadonlyArray<string>;
  onSend: (answer: string) => Promise<void>;
}) {
  const t = useTranslations("question");
  const { lead, choices, after, structure } = readQuestion(body, options);
  return (
    <QuestionForm
      lead={lead}
      choices={choices}
      after={after}
      {...(structure === undefined
        ? {}
        : {
            structure: {
              reasons: structure.reasons,
              refs: structure.refs,
              source: structure.source,
              labels: {
                reasons: t("structure.reasons"),
                effects: t("structure.effects"),
                refs: t("structure.refs"),
                source: t("structure.source"),
                recommended: t("structure.recommended"),
                noteLabel: t("structure.noteLabel"),
                notePlaceholder: t("structure.notePlaceholder"),
                preselected: t("structure.preselected"),
              },
            },
          })}
      labels={{
        other: t("other"),
        otherLabel: t("otherLabel"),
        otherPlaceholder: t("otherPlaceholder"),
        answerLabel: t("answerLabel"),
        pick: t("pick"),
        empty: t("empty"),
        note: t("note"),
        shortcut: t("shortcut"),
        send: t("send"),
        sending: t("sending"),
        failed: t("failed"),
      }}
      onSend={onSend}
    />
  );
}
