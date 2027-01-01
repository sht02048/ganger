import { prerequisiteKind } from "@ganger/app/prerequisites";
import type { UsageWindowKind } from "@ganger/core";
import { useTranslations } from "use-intl";
import domain from "../messages/ko/domain.json" with { type: "json" };
import { useTime } from "./format/time";
import type { QueuedReason } from "@ganger/app/runs/model";
import { endsWithFinalConsonant } from "./home/particle";

export function useAgentName(): (agent: string) => string {
  const t = useTranslations("domain.agent");
  return (agent) => {
    switch (agent) {
      case "claude":
      case "codex":
        return t(agent);
      default:
        return agent;
    }
  };
}

export interface PrerequisiteLabelInput {
  id: string;
  name: string;
  project: string | null;
}

export function usePrerequisiteName(): (prerequisite: PrerequisiteLabelInput) => string {
  const t = useTranslations("domain.runnerPrerequisite");
  return (prerequisite) => {
    const kind = prerequisiteKind(prerequisite.id);
    switch (kind.kind) {
      case "orca-service":
        return t("orca-service");
      case "github-push":
        return t("github-push", { project: prerequisite.project ?? kind.projectId });
      case "other":
        return prerequisite.name;
    }
  };
}

type KnownProvider = keyof typeof domain.usage.provider;

function isKnownProvider(provider: string): provider is KnownProvider {
  return Object.hasOwn(domain.usage.provider, provider);
}

export function useUsageNames(): {
  provider: (id: string) => string;
  window: (kind: UsageWindowKind) => string;
} {
  const t = useTranslations("domain.usage");
  return {
    provider: (id) => (isKnownProvider(id) ? t(`provider.${id}`) : id),
    window: (kind) => t(`window.${kind}`),
  };
}

function finalOf(word: string): "yes" | "no" {
  return endsWithFinalConsonant(word) ? "yes" : "no";
}

export function useQueuedReasonText(): (reason: QueuedReason) => string {
  const t = useTranslations("domain.queuedReason");
  const names = useUsageNames();
  const { duration } = useTime();
  return (reason) => {
    switch (reason.kind) {
      case "no-capacity":
        return t("no-capacity", { runner: reason.runner });
      case "usage-limit":
        return t("usage-limit", {
          provider: names.provider(reason.provider),
          duration: duration(reason.resetsInMs),
        });
      case "starting":
      case "behind":
      case "runner-offline":
      case "project-missing":
      case "assignment-blocked":
      case "team-runner-missing":
      case "team-slots-short":
      case "team-capacity-short":
        return t(reason.kind);
      case "blockers-waiting": {
        const [first, ...rest] = reason.blockers;
        if (first === undefined) return t("behind");
        return rest.length > 0
          ? t("blockers-waiting-more", { ticket: first.key, more: rest.length })
          : t("blockers-waiting", { ticket: first.key, final: finalOf(first.key) });
      }
      case "blockers-stuck": {
        if (reason.blocker === null) return t("blocker-unreadable-unknown");
        const values = { ticket: reason.blocker.key, final: finalOf(reason.blocker.key) };
        return t(`blocker-${reason.cause}`, values);
      }
    }
  };
}
