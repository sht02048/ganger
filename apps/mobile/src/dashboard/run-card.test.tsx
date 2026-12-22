// @vitest-environment jsdom
import { act } from "react";
import type { ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { Dimensions, Linking } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { DashboardRun, EndedRun } from "./model";
import { RunCard, SettledRow, canClearTodo, prProblemTone, runCardLabel } from "./run-card";
import type { RunCardAction } from "./run-card";
import { colors } from "../design/tokens";

Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);

const mounted: Array<() => void> = [];

function mount(node: ReactNode): HTMLElement {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  act(() =>
    root.render(
      <SafeAreaProvider
        initialMetrics={{
          frame: { x: 0, y: 0, width: 390, height: 844 },
          insets: { top: 0, left: 0, right: 0, bottom: 0 },
        }}
      >
        {node}
      </SafeAreaProvider>,
    ),
  );
  mounted.push(() => {
    act(() => root.unmount());
    host.remove();
  });
  return host;
}

afterEach(() => {
  for (const unmount of mounted.splice(0)) unmount();
});

const base = {
  id: "run-1",
  ticketId: "ticket-1",
  ticketKey: "ACME-1",
  ticketTitle: "제목",
  trackerProject: "ACME",
  workspace: { id: "ws", name: "Payments" },
  runner: { name: "acme-runner", online: true },
  agent: "Claude",
  repo: "acme-web",
  waitMs: 0,
  executionMs: null,
  pullRequest: null,
  cancelling: false,
  control: null,
  todoTag: null,
};

const noAction = () => {};
const buttons = (host: HTMLElement) => host.querySelectorAll('[role="button"]').length;

describe("RunCard", () => {
  it("이미 답한 Question에는 답하기를 두지 않고 보낸 사실을 말한다", () => {
    const run: DashboardRun = {
      ...base,
      state: "waiting-for-input",
      waitingMs: null,
      input: {
        kind: "question",
        questionId: "q",
        body: "질문",
        summary: "질문",
        choices: [],
        answered: true,
      },
    };
    const host = mount(<RunCard run={run} onAction={noAction} />);
    expect(buttons(host)).toBe(0);
    expect(host.textContent).toContain("답을 보냈어요");
  });

  it("이미 거절한 Permission에는 거절 버튼과 허용 안내를 두지 않는다", () => {
    const run: DashboardRun = {
      ...base,
      state: "waiting-for-input",
      waitingMs: null,
      input: { kind: "permission", promptId: "p", detail: "pnpm test", denied: true },
    };
    const host = mount(<RunCard run={run} onAction={noAction} />);
    expect(buttons(host)).toBe(0);
    expect(host.textContent).toContain("거절을 보냈어요");
    expect(host.textContent).not.toContain("허용은 러너");
  });

  it("취소 중인 Paused 런에는 재개하기를 두지 않는다", () => {
    const paused: DashboardRun = {
      ...base,
      state: "paused",
      pausedMs: null,
      pauseSource: "operator",
    };
    expect(buttons(mount(<RunCard run={paused} onAction={noAction} />))).toBe(1);
    const cancelling: DashboardRun = { ...paused, cancelling: true };
    expect(buttons(mount(<RunCard run={cancelling} onAction={noAction} />))).toBe(0);
  });

  it("답하지 않은 Question은 요약 없이 answer 색 답하기를 둔다", () => {
    const actions: string[] = [];
    const run: DashboardRun = {
      ...base,
      state: "waiting-for-input",
      waitingMs: null,
      todoTag: "question",
      input: {
        kind: "question",
        questionId: "q",
        body: "어느 쪽으로 고칠까요?\n둘째 줄",
        summary: "어느 쪽으로 고칠까요?\n둘째 줄",
        choices: [],
        answered: false,
      },
    };
    const host = mount(<RunCard run={run} onAction={(action) => actions.push(action)} />);
    expect(host.textContent).not.toContain("어느 쪽으로 고칠까요?");
    const answer = host.querySelector('[aria-label="답하기"]');
    expect(answer?.getAttribute("data-testid")).toBe("button-answer");
    act(() => {
      answer?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    expect(actions).toEqual(["answer"]);
  });

  it("답하지 않은 Human Check는 내용 없이 check 색 확인하기를 둔다", () => {
    const actions: string[] = [];
    const run: DashboardRun = {
      ...base,
      state: "waiting-for-input",
      waitingMs: null,
      todoTag: "human-check",
      input: {
        kind: "human-check",
        questionId: "q",
        body: "PR을 확인해 주세요\n둘째 줄",
        answered: false,
      },
    };
    const host = mount(<RunCard run={run} onAction={(action) => actions.push(action)} />);
    expect(host.textContent).not.toContain("PR을 확인해 주세요");
    const check = host.querySelector('[aria-label="확인하기"]');
    expect(check?.getAttribute("data-testid")).toBe("button-check");
    act(() => {
      check?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    expect(actions).toEqual(["human-check"]);
  });

  it("이미 답한 Human Check는 버튼 없이 보낸 사실을 말한다", () => {
    const run: DashboardRun = {
      ...base,
      state: "waiting-for-input",
      waitingMs: null,
      todoTag: "human-check",
      input: { kind: "human-check", questionId: "q", body: "PR을 확인해 주세요", answered: true },
    };
    const host = mount(<RunCard run={run} onAction={noAction} />);
    expect(buttons(host)).toBe(0);
    expect(host.textContent).toContain("답을 보냈어요");
  });

  it("Paused 재개하기와 Permission 거절은 색을 바꾸지 않는다", () => {
    const paused: DashboardRun = {
      ...base,
      state: "paused",
      pausedMs: null,
      pauseSource: "operator",
    };
    const pausedHost = mount(<RunCard run={paused} onAction={noAction} />);
    expect(pausedHost.textContent).toContain("Ganger에서 멈춤");
    expect(pausedHost.querySelector('[aria-label="재개하기"]')?.getAttribute("data-testid")).toBe(
      "button-secondary",
    );
    const permission: DashboardRun = {
      ...base,
      state: "waiting-for-input",
      waitingMs: null,
      todoTag: "permission",
      input: { kind: "permission", promptId: "p", detail: "pnpm test", denied: false },
    };
    const permissionHost = mount(<RunCard run={permission} onAction={noAction} />);
    expect(permissionHost.textContent).toContain("pnpm test");
    expect(permissionHost.querySelector('[aria-label="거절"]')?.getAttribute("data-testid")).toBe(
      "button-danger",
    );
  });

  it("모든 Workspace를 볼 때만 Workspace 이름을 붙인다", () => {
    const run: DashboardRun = { ...base, state: "running" };
    expect(mount(<RunCard run={run} onAction={noAction} />).textContent).not.toContain("Payments");
    expect(mount(<RunCard run={run} showWorkspace onAction={noAction} />).textContent).toContain(
      "Payments",
    );
  });

  it("뒤처짐 칩은 문제 색을 쓰지 않는다", () => {
    const run: DashboardRun = {
      ...base,
      state: "running",
      pullRequest: {
        displayId: "PR-1",
        url: "https://example.com/pull/1",
        problems: [{ kind: "behind", commits: 2 }],
      },
    };
    const host = mount(<RunCard run={run} onAction={noAction} />);
    expect(host.querySelector('[data-testid="chip-neutral"]')?.textContent).toBe("2커밋 뒤");
    expect(host.querySelector('[data-testid="chip-problem"]')).toBeNull();
  });
});

describe("카드 머리(GAN-37)", () => {
  const headOf = (host: HTMLElement) => {
    const head = host.querySelector('[data-testid="card-head"]');
    if (!(head instanceof HTMLElement)) throw new Error("card-head not found");
    return head;
  };
  const failed: EndedRun = {
    ...settled,
    todoTag: "failed",
    summary: "failed",
    agentResult: "reported-failure",
    endedAgoMs: 2 * 60 * 60_000,
  };

  it("위 줄에 상태·번호·시간을, 둘째 줄에 굵은 제목만 둔다", () => {
    const run: DashboardRun = {
      ...base,
      state: "waiting-for-input",
      waitingMs: 12 * 60_000,
      todoTag: "question",
      input: {
        kind: "question",
        questionId: "q",
        body: "질문",
        summary: "질문",
        choices: [],
        answered: false,
      },
    };
    const host = mount(<RunCard run={run} onAction={noAction} />);
    const head = headOf(host);
    expect(getComputedStyle(head).flexDirection).toBe("row");
    expect([...head.children].map((child) => child.textContent)).toEqual([
      "Question",
      "ACME-1",
      "12분",
    ]);
    expect(head.querySelector('[data-testid="pill-question"]')).not.toBeNull();
    const title = head.nextElementSibling;
    expect(title?.textContent).toBe("제목");
    if (!(title instanceof HTMLElement)) throw new Error("title not found");
    expect(getComputedStyle(title).fontFamily).toBe("Pretendard-SemiBold");
    const time = host.querySelector('[data-testid="card-time"]');
    if (!(time instanceof HTMLElement)) throw new Error("card-time not found");
    expect(getComputedStyle(time).flexShrink).toBe("0");
    const digits = time.firstElementChild;
    if (!(digits instanceof HTMLElement)) throw new Error("time text not found");
    expect(getComputedStyle(digits).fontVariant).toBe("tabular-nums");
  });

  it("상태 알약이 없는 Running 카드도 같은 자리에 번호와 시간을 둔다", () => {
    const run: DashboardRun = { ...base, state: "running", executionMs: 25 * 60_000 };
    const head = headOf(mount(<RunCard run={run} onAction={noAction} />));
    expect(head.querySelector('[data-testid^="pill-"]')).toBeNull();
    expect([...head.children].map((child) => child.textContent)).toEqual(["ACME-1", "25분"]);
  });

  it("진행 중 제어 표시는 번호 다음, 시간 앞에 두고 아랫줄에서는 뺀다", () => {
    const run: DashboardRun = {
      ...base,
      state: "running",
      executionMs: 25 * 60_000,
      cancelling: true,
    };
    const host = mount(<RunCard run={run} onAction={noAction} />);
    expect([...headOf(host).children].map((child) => child.textContent)).toEqual([
      "ACME-1",
      "취소 중",
      "25분",
    ]);
    const footer = host.querySelector('[data-testid="card-footer"]');
    expect(footer?.textContent).toBe("acme-runner · acme-web");
  });

  it("버튼이 둘인 Failed 카드에서도 시간이 위 줄에 보인다", () => {
    const host = mount(<RunCard run={failed} showWorkspace onAction={noAction} />);
    expect(host.querySelectorAll('[data-testid="card-actions"] [role="button"]')).toHaveLength(2);
    expect(host.querySelector('[data-testid="card-time"]')?.textContent).toBe("2시간 전");
    expect(host.querySelector('[data-testid="card-footer"]')?.textContent).toContain(
      "acme-runner · acme-web · Payments",
    );
  });

  it("아랫줄에는 러너·레포·Workspace·PR 번호만 두고 한 줄로 줄인다", () => {
    const run: DashboardRun = {
      ...base,
      state: "running",
      executionMs: 25 * 60_000,
      pullRequest: { displayId: "#97", url: "https://example.com/pull/97", problems: [] },
    };
    const host = mount(<RunCard run={run} showWorkspace onAction={noAction} />);
    const meta = host.querySelector('[data-testid="card-footer"]');
    expect(meta?.textContent).toBe("acme-runner · acme-web · Payments · PR #97");
  });

  it("레포가 없는 예전 서버의 런은 아랫줄과 접근 이름에 에이전트를 둔다(GAN-73)", () => {
    const { repo: _repo, ...olderServer } = base;
    const run: DashboardRun = { ...olderServer, state: "running" };
    const host = mount(<RunCard run={run} onAction={noAction} onOpen={noAction} />);
    expect(host.querySelector('[data-testid="card-footer"]')?.textContent).toBe(
      "acme-runner · Claude",
    );
    expect(runCardLabel(run)).toContain("acme-runner · Claude");
  });

  it("접근 이름에는 에이전트 대신 레포를 담는다(GAN-73)", () => {
    const label = runCardLabel({ ...base, state: "running" });
    expect(label).toContain("acme-runner · acme-web");
    expect(label).not.toContain("Claude");
  });

  it("선행 티켓을 기다리는 Queued 카드는 러너를 숨기고 레포를 보인다(GAN-73)", () => {
    const run: DashboardRun = {
      ...base,
      state: "queued",
      queuedReason: {
        kind: "blockers-waiting",
        blockers: [
          { key: "ACME-9", title: "선행", stateName: "In Progress", stateCategory: "started" },
        ],
        finished: [],
      },
    };
    const host = mount(<RunCard run={run} onAction={noAction} onOpen={noAction} />);
    expect(host.querySelector('[data-testid="card-footer"]')?.textContent).toBe("acme-web");
  });

  it("접근 이름은 상태·번호·제목·시간·PR 문제 순이다", () => {
    const run: DashboardRun = {
      ...base,
      state: "running",
      executionMs: 25 * 60_000,
      pullRequest: {
        displayId: "#97",
        url: "https://example.com/pull/97",
        problems: [{ kind: "ci-failed" }],
      },
    };
    const host = mount(<RunCard run={run} onAction={noAction} onOpen={noAction} />);
    expect(host.querySelector('[data-testid="card-press"]')?.getAttribute("aria-label")).toBe(
      "Running, ACME-1, 제목, 25분, CI 실패, acme-runner · acme-web · PR #97",
    );
  });

  it("글자를 크게 키우면 버튼을 정보 줄 아래로 쌓는다", () => {
    const window = Dimensions.get("window");
    const footerDirection = (fontScale: number) => {
      vi.spyOn(Dimensions, "get").mockReturnValue({ ...window, fontScale });
      const footer = mount(<RunCard run={failed} onAction={noAction} />).querySelector(
        '[data-testid="card-footer"]',
      );
      vi.restoreAllMocks();
      if (!(footer instanceof HTMLElement)) throw new Error("card-footer not found");
      return getComputedStyle(footer).flexDirection;
    };
    expect(footerDirection(1)).toBe("row");
    expect(footerDirection(1.3)).toBe("row");
    expect(footerDirection(1.5)).toBe("column");
  });
});

describe("카드 행동 버튼 배치", () => {
  const question: DashboardRun = {
    ...base,
    state: "waiting-for-input",
    waitingMs: 12 * 60_000,
    todoTag: "question",
    input: {
      kind: "question",
      questionId: "q-1",
      body: "어느 쪽으로 할까요?",
      summary: "어느 쪽으로 할까요?",
      choices: [],
      answered: false,
    },
  };

  it("주 버튼은 카드 맨 아래 줄 오른쪽에, 같은 줄 왼쪽에 러너와 레포를 둔다", () => {
    const host = mount(<RunCard run={question} onAction={noAction} onOpen={noAction} />);
    const footer = host.querySelector('[data-testid="card-footer"]');
    if (!(footer instanceof HTMLElement)) throw new Error("card-footer not found");
    expect(getComputedStyle(footer).flexDirection).toBe("row");
    const [meta, actions] = [...footer.children];
    expect(meta?.textContent).toBe("acme-runner · acme-web");
    expect(actions?.getAttribute("data-testid")).toBe("card-actions");
    expect(actions?.querySelector('[role="button"]')?.getAttribute("aria-label")).toBe("답하기");
  });

  it("Failed 카드는 런 상세와 다시 맡기기를 오른쪽에 나란히 둔다", () => {
    const failed: EndedRun = {
      ...settled,
      todoTag: "failed",
      summary: "failed",
      agentResult: "reported-failure",
    };
    const host = mount(<RunCard run={failed} onAction={noAction} />);
    const actions = host.querySelector('[data-testid="card-actions"]');
    if (actions === null) throw new Error("card-actions not found");
    expect(getComputedStyle(actions).flexDirection).toBe("row");
    expect(getComputedStyle(actions).gap).toBe("8px");
    expect(
      [...actions.querySelectorAll('[role="button"]')].map((button) =>
        button.getAttribute("aria-label"),
      ),
    ).toEqual(["런 상세", "다시 맡기기"]);
  });

  it("행동이 없으면 버튼 묶음을 두지 않는다", () => {
    const run: DashboardRun = { ...base, state: "running" };
    const host = mount(<RunCard run={run} onAction={noAction} />);
    expect(host.querySelector('[data-testid="card-actions"]')).toBeNull();
  });
});

describe("재개 요청 중", () => {
  it("재개 버튼을 숨기고 재개하는 중을 보인다", () => {
    const run: DashboardRun = {
      ...base,
      state: "paused",
      pausedMs: null,
      pauseSource: "operator",
      control: { control: "resume", status: "pending" },
    };
    const host = mount(<RunCard run={run} onAction={noAction} />);
    expect(buttons(host)).toBe(0);
    expect(host.textContent).toContain("재개하는 중");
  });
});

const settled: EndedRun = {
  ...base,
  state: "ended",
  summary: "succeeded",
  agentResult: "reported-success",
  prState: "none",
  prReadError: null,
  endedAt: "2026-11-23T00:00:00.000Z",
  endedAgoMs: 60_000,
};

describe("SettledRow", () => {
  it("PR 이 병합돼 To do 에서 빠진 Failed 런은 끝날 때 PR 이 열려 있었어도 병합됨으로 보인다(0235)", () => {
    const run: EndedRun = {
      ...settled,
      summary: "failed",
      agentResult: "timed-out",
      prState: "open",
      todoCleared: "pr-merged",
      pullRequest: { displayId: "#9", url: "https://example.com/pull/9", problems: [] },
    };
    const host = mount(<SettledRow run={run} />);
    expect(host.textContent).toContain("Failed");
    expect(host.textContent).toContain("PR #9 병합됨");
  });

  it("끝난 런에도 열린 PR의 칩을 보인다", () => {
    const run: EndedRun = {
      ...settled,
      prState: "open",
      pullRequest: {
        displayId: "PR-1",
        url: "https://example.com/pull/1",
        problems: [{ kind: "ci-failed" }],
      },
    };
    const host = mount(<SettledRow run={run} />);
    expect(host.querySelector('[data-testid="chip-problem"]')?.textContent).toBe("CI 실패");
  });

  it("Failed 꼬리표 카드에만 다시 맡기기를 두고, 누르면 그 동작을 알린다", () => {
    const actions: string[] = [];
    const failed: EndedRun = {
      ...settled,
      todoTag: "failed",
      summary: "failed",
      agentResult: "reported-failure",
    };
    const host = mount(<RunCard run={failed} onAction={(action) => actions.push(action)} />);
    const retry = host.querySelector('[aria-label="다시 맡기기"]');
    expect(retry).not.toBeNull();
    act(() => {
      retry?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    expect(actions).toEqual(["retry"]);
    const plain = mount(<RunCard run={settled} onAction={() => undefined} />);
    expect(plain.querySelector('[aria-label="다시 맡기기"]')).toBeNull();
  });

  it("다시 맡겨 꼬리표가 없는 Failed 런은 Failed로 보인다", () => {
    const run: EndedRun = { ...settled, summary: "failed", agentResult: "reported-failure" };
    const host = mount(<SettledRow run={run} />);
    expect(host.querySelector('[data-testid="pill-failed"]')?.textContent).toBe("Failed");
  });

  it("PR 상태를 읽지 못하면 그렇게 말한다", () => {
    const run: EndedRun = {
      ...settled,
      prState: "unknown",
      prReadError: "no-access",
      pullRequest: { displayId: "PR-1", url: "https://example.com/pull/1", problems: [] },
    };
    expect(mount(<SettledRow run={run} />).textContent).toContain("PR 못 읽음");
  });
});

describe("모르는 값", () => {
  const unknownRun: DashboardRun = {
    ...base,
    state: "unknown",
    todoTag: null,
    pullRequest: null,
    cancelling: false,
    control: null,
  };

  it("모르는 상태의 런은 알 수 없는 상태로 보이고 런 상세만 열 수 있다", () => {
    const host = mount(<RunCard run={unknownRun} onAction={() => undefined} />);
    expect(host.textContent).toContain("알 수 없는 상태");
    expect(host.querySelector('[aria-label="런 상세"]')).not.toBeNull();
    expect(host.querySelector('[aria-label="재개하기"]')).toBeNull();
  });

  it.each([
    ["모르는 제어 상태", { control: "resume", status: "unknown" }],
    ["모르는 제어 종류", { control: "unknown", status: "pending" }],
  ] as const)("%s의 멈춘 런에는 재개를 보이지 않는다", (_name, control) => {
    const run: DashboardRun = {
      ...base,
      state: "paused",
      pausedMs: null,
      pauseSource: "operator",
      todoTag: null,
      control,
    };
    const host = mount(<RunCard run={run} onAction={() => undefined} />);
    expect(host.querySelector('[aria-label="재개하기"]')).toBeNull();
  });

  it("제어 실패로 멈춘 런은 다시 재개할 수 있다", () => {
    const run: DashboardRun = {
      ...base,
      state: "paused",
      pausedMs: null,
      pauseSource: "operator",
      todoTag: null,
      control: { control: "resume", status: "failed" },
    };
    const host = mount(<RunCard run={run} onAction={() => undefined} />);
    expect(host.querySelector('[aria-label="재개하기"]')).not.toBeNull();
  });

  it("모르는 PR 문제는 문제 색을 쓰지 않는다", () => {
    expect(prProblemTone({ kind: "unknown" })).toBe("neutral");
    expect(prProblemTone({ kind: "ci-failed" })).toBe("problem");
    expect(prProblemTone({ kind: "conflict" })).toBe("problem");
  });

  it("모르는 PR 문제가 여럿이어도 화면을 깨지 않는다", () => {
    const run: DashboardRun = {
      ...unknownRun,
      pullRequest: {
        displayId: "#7",
        url: "https://example.com/pull/7",
        problems: [{ kind: "unknown" }, { kind: "unknown" }],
      },
    };
    const host = mount(<RunCard run={run} onAction={() => undefined} />);
    expect(host.textContent).toContain("알 수 없는 문제");
  });
});

describe("카드 누르기", () => {
  const running: DashboardRun = { ...base, state: "running" };

  it("To do 의 Failed 런만 확인했어요를 둘 수 있고, 옛 서버가 치운 까닭 칸을 보내지 않으면 두지 않는다(0235)", () => {
    const failed: EndedRun = {
      ...settled,
      summary: "failed",
      agentResult: "timed-out",
      todoTag: "failed",
      todoCleared: null,
    };
    expect(canClearTodo(failed)).toBe(true);
    const { todoCleared: _absent, ...fromOldServer } = failed;
    expect(canClearTodo(fromOldServer)).toBe(false);
    expect(canClearTodo({ ...failed, todoTag: null, todoCleared: "operator" })).toBe(false);
    expect(canClearTodo(running)).toBe(false);
  });

  it("… 버튼 없이 카드 전체가 키·제목·상태를 접근 이름으로 가진 버튼이다", () => {
    const opened = vi.fn<() => void>();
    const host = mount(<RunCard run={running} onAction={noAction} onOpen={opened} />);
    expect(host.querySelector('[aria-label$="메뉴"]')).toBeNull();
    const card = host.querySelector('[data-testid="card-press"]');
    expect(card?.getAttribute("role")).toBe("button");
    expect(card?.getAttribute("aria-label")).toBe("Running, ACME-1, 제목, acme-runner · acme-web");
    act(() => {
      card?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    expect(opened).toHaveBeenCalledOnce();
  });

  it("접근 이름에 꼬리표와 이유 한 줄을 담는다", () => {
    const paused: DashboardRun = {
      ...base,
      state: "paused",
      pausedMs: null,
      pauseSource: "operator",
    };
    const host = mount(<RunCard run={paused} onAction={noAction} onOpen={noAction} />);
    expect(host.querySelector('[data-testid="card-press"]')?.getAttribute("aria-label")).toBe(
      "Paused, ACME-1, 제목, Ganger에서 멈춤, acme-runner · acme-web",
    );
  });

  it("접근 이름에 선행 티켓, 취소 중, Workspace, PR 같은 화면의 정보도 담는다", () => {
    const queued: DashboardRun = {
      ...base,
      state: "queued",
      cancelling: true,
      queuedReason: {
        kind: "blockers-waiting",
        blockers: [
          { key: "ACME-9", title: "선행", stateName: "In Progress", stateCategory: "started" },
        ],
        finished: [],
      },
      pullRequest: { displayId: "#7", url: "https://example.com/pull/7", problems: [] },
    };
    const host = mount(
      <RunCard run={queued} showWorkspace onAction={noAction} onOpen={noAction} />,
    );
    const label = host.querySelector('[data-testid="card-press"]')?.getAttribute("aria-label");
    for (const part of ["ACME-9", "Payments", "취소 중", "PR #7"]) {
      expect(label).toContain(part);
    }
  });

  it("카드의 주 버튼을 눌러도 카드는 열리지 않는다", () => {
    const opened = vi.fn<() => void>();
    const chosen: RunCardAction[] = [];
    const paused: DashboardRun = {
      ...base,
      state: "paused",
      pausedMs: null,
      pauseSource: "operator",
    };
    const host = mount(
      <RunCard run={paused} onAction={(action) => chosen.push(action)} onOpen={opened} />,
    );
    const resume = host.querySelector('[role="button"][aria-label="재개하기"]');
    act(() => {
      resume?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    expect(chosen).toEqual(["resume"]);
    expect(opened).not.toHaveBeenCalled();
  });

  it("끝난 런 줄도 누르면 열리고, onOpen이 없으면 버튼이 아니다", () => {
    const opened = vi.fn<() => void>();
    const row = mount(<SettledRow run={settled} onOpen={opened} />);
    const button = row.querySelector('[role="button"]');
    expect(button?.getAttribute("aria-label")).toMatch(/^ACME-1 제목, Succeeded, /);
    act(() => {
      button?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    expect(opened).toHaveBeenCalledOnce();
    expect(mount(<SettledRow run={settled} />).querySelector('[role="button"]')).toBeNull();
    expect(
      mount(<RunCard run={running} onAction={noAction} />).querySelector('[role="button"]'),
    ).toBeNull();
  });

  it("Linking을 직접 부르지 않는다", () => {
    const openURL = vi.spyOn(Linking, "openURL");
    mount(<RunCard run={running} onAction={noAction} onOpen={noAction} />);
    expect(openURL).not.toHaveBeenCalled();
    openURL.mockRestore();
  });
});

function cssColor(token: string): string {
  const probe = document.createElement("div");
  probe.style.backgroundColor = token;
  return probe.style.backgroundColor;
}

function chipsOf(host: HTMLElement): HTMLElement[] {
  return [...host.querySelectorAll<HTMLElement>('[data-testid^="blocker-chip-"]')];
}

function chipText(chip: HTMLElement): string[] {
  return [...chip.children].map((child) => child.textContent ?? "").filter((text) => text !== "");
}

function blocker(key: string, stateName: string, stateCategory: string) {
  return { key, title: key, stateName, stateCategory };
}

describe("선행 티켓 칩", () => {
  const waiting: DashboardRun = {
    ...base,
    state: "queued",
    queuedReason: {
      kind: "blockers-waiting",
      blockers: [
        blocker("ACME-3", "In Progress", "started"),
        blocker("ACME-4", "Todo", "unstarted"),
      ],
      finished: [blocker("ACME-2", "Done", "completed")],
    },
  };

  it("미완료를 먼저, 완료를 뒤에 상태대로 그린다", () => {
    const host = mount(<RunCard run={waiting} onAction={noAction} />);
    expect(chipsOf(host).map((chip) => chip.dataset["testid"])).toEqual([
      "blocker-chip-active",
      "blocker-chip-waiting",
      "blocker-chip-done",
    ]);
    expect(chipsOf(host).map((chip) => chip.getAttribute("aria-label"))).toEqual([
      "ACME-3 In Progress",
      "ACME-4 Todo",
      "ACME-2 Done",
    ]);
  });

  it("완료 티켓은 키에 취소선을 긋고 흐린 글자와 흐린 점으로 보인다", () => {
    const host = mount(<RunCard run={waiting} onAction={noAction} />);
    const done = host.querySelector<HTMLElement>('[data-testid="blocker-chip-done"]');
    const [dot, key] = done === null ? [] : [...done.children];
    if (dot === undefined || key === undefined) throw new Error("no done chip");
    const style = getComputedStyle(key);
    expect(`${style.textDecorationLine} ${style.textDecoration}`).toContain("line-through");
    expect(style.color).toBe(cssColor(colors.textTertiary));
    expect(getComputedStyle(dot).opacity).toBe("0.5");
    expect(getComputedStyle(dot).backgroundColor).toBe(cssColor(colors.merged));
  });

  it("진행 중 티켓은 진행 점, 나머지 미완료는 대기 점이고 취소선이 없다", () => {
    const host = mount(<RunCard run={waiting} onAction={noAction} />);
    for (const [state, dotColor] of [
      ["active", colors.progress],
      ["waiting", colors.idle],
    ] as const) {
      const chip = host.querySelector<HTMLElement>(`[data-testid="blocker-chip-${state}"]`);
      const [dot, key] = chip === null ? [] : [...chip.children];
      if (dot === undefined || key === undefined) throw new Error(`no ${state} chip`);
      expect(getComputedStyle(dot).backgroundColor).toBe(cssColor(dotColor));
      expect(getComputedStyle(key).textDecorationLine).not.toContain("line-through");
    }
  });

  it("멈춘 기다림의 취소 티켓은 빨간 칩에 「취소」를 보인다", () => {
    const stuck: DashboardRun = {
      ...base,
      state: "queued",
      queuedReason: {
        kind: "blockers-stuck",
        cause: "canceled",
        blocker: blocker("ACME-5", "Canceled", "canceled"),
        blockers: [
          blocker("ACME-5", "Canceled", "canceled"),
          blocker("ACME-6", "Todo", "unstarted"),
        ],
      },
    };
    const host = mount(<RunCard run={stuck} onAction={noAction} />);
    const canceled = host.querySelector<HTMLElement>('[data-testid="blocker-chip-canceled"]');
    if (canceled === null) throw new Error("no canceled chip");
    expect(chipText(canceled)).toEqual(["ACME-5", "취소"]);
    expect(canceled.getAttribute("aria-label")).toBe("ACME-5 취소");
    expect(getComputedStyle(canceled).backgroundColor).toBe(cssColor(colors.problemSoft));
    expect(chipsOf(host).map((chip) => chip.dataset["testid"])).toEqual([
      "blocker-chip-canceled",
      "blocker-chip-waiting",
    ]);
  });

  it("서로 기다림은 순환 키 칩에 「서로 기다림」을 보인다", () => {
    const cycle: DashboardRun = {
      ...base,
      state: "queued",
      queuedReason: {
        kind: "blockers-stuck",
        cause: "cycle",
        blocker: blocker("ACME-7", "Todo", "unstarted"),
        blockers: [blocker("ACME-7", "Todo", "unstarted"), blocker("ACME-8", "Todo", "unstarted")],
      },
    };
    const host = mount(<RunCard run={cycle} onAction={noAction} onOpen={noAction} />);
    const stuck = host.querySelector<HTMLElement>('[data-testid="blocker-chip-stuck"]');
    if (stuck === null) throw new Error("no stuck chip");
    expect(chipText(stuck)).toEqual(["ACME-7", "서로 기다림"]);
    expect(host.querySelector('[data-testid="card-press"]')?.getAttribute("aria-label")).toContain(
      "ACME-7 서로 기다림",
    );
    expect(host.querySelector('[data-testid="blocker-chip-waiting"]')?.textContent).toBe("ACME-8");
  });
});
