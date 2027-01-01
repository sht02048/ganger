import type { AgentResult, RevivalSignal } from "@ganger/core";

export const notificationMessages = {
  separator: " · ",
  ellipsis: "…",
  choice: (index: number, text: string) => `${index}) ${text}`,
  permission: "에이전트가 허용을 기다려요",
  humanCheck: "에이전트가 확인을 기다려요",
  waitingForInput: "에이전트가 입력을 기다려요",
  pullRequest: (displayId: string) => `PR ${displayId}`,
  failed: {
    fallback: "런이 멈췄어요",
    reasons: {
      "reported-failure": "에이전트가 실패를 보고했어요",
      "ended-without-report": "에이전트가 중간에 멈췄어요",
      "timed-out": "최대 실행 시간을 넘겼어요",
      "stopped-waiting-for-input": "입력을 기다리다 멈췄어요",
      "runner-disconnected": "러너와 연결이 끊겼어요",
      "worktree-missing": "워크트리를 찾지 못했어요",
      "could-not-start": "런을 시작하지 못했어요",
      "team-stopped": "운영자가 팀을 멈췄어요",
      "team-failed": "팀이 실패했어요",
    } satisfies Partial<Record<AgentResult, string>>,
  },
  finished: {
    succeeded: "팀이 일을 끝냈어요",
    needsCheck: "팀이 끝냈지만 다 하지 못한 항목이 있어요",
  },
  lateSignal: {
    title: (number: number) => `${number}회차 에이전트가 늦게 보고했어요`,
    signals: {
      report: "완료 보고를 보냈어요",
      question: "질문을 보냈어요",
      permission: "Permission을 보냈어요",
      "human-check": "Human Check를 보냈어요",
      live: "다시 보여요",
    } satisfies Record<RevivalSignal, string>,
    advice: "같은 브랜치를 두 에이전트가 건드렸는지 확인해 주세요.",
  },
  disconnected: (runner: string) => `${runner} 러너에 닿지 않아요. 다시 닿으면 이어 가요.`,
  disconnectedUnknownRunner: "러너에 닿지 않아요. 다시 닿으면 이어 가요.",
  runnerOffline: (since: string) => `${since}부터 Offline이에요. 러너를 확인해 주세요.`,
  runnerOfflineUnknownSince: "Offline이에요. 러너를 확인해 주세요.",
  runnerAuth: "GitHub 인증을 다시 해야 해요. 그동안 새 런을 맡기지 않아요.",
  runnerUsageLimit: (provider: string, until: string) =>
    `${provider} 사용량 한도에 닿았어요. ${until}에 풀려요.`,
  providerName: (provider: string) => {
    if (provider === "claude") return "Claude";
    if (provider === "codex") return "Codex";
    return provider;
  },
  clock: {
    otherDay: (month: number, day: number, time: string) => `${month}월 ${day}일 ${time}`,
  },
} as const;
