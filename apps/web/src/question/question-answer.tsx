import { QuestionForm } from "@ganger/ui";
import { readQuestion } from "@ganger/app/question";
import type { QuestionRefName } from "@ganger/app/question";
import { useTranslations } from "use-intl";

export function refNameText(
  name: QuestionRefName,
  t: ReturnType<typeof useTranslations<"question">>,
): string {
  switch (name.kind) {
    case "pull-request":
      return t("structure.refName.pullRequest", { number: name.number });
    case "issue":
      return t("structure.refName.issue", { number: name.number });
    case "ci-run":
      return t("structure.refName.ciRun");
    case "commit":
      return t("structure.refName.commit", { sha: name.sha });
    case "link":
    case "text":
      return name.text;
  }
}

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
              refs: structure.refs.map((ref) => ({
                text: refNameText(ref.name, t),
                href: ref.href,
              })),
              labels: {
                reasons: t("structure.reasons"),
                effects: t("structure.effects"),
                refs: t("structure.refs"),
                recommended: t("structure.recommended"),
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
        send: t("send"),
        sending: t("sending"),
        failed: t("failed"),
      }}
      onSend={onSend}
    />
  );
}
