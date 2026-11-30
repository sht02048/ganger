---
status: done
blocked_by: []
---

# 0242 흔들리는 시험 지우기: Tickets 할당할 수 있음 필터에서 할당 뒤 「런 보기」 포커스

## 목표

`e2e/src/tickets.test.ts`의 「Tickets 수동 할당(브라우저, 0054) > 할당할 수 있음 필터에서 할당하면 창이 닫히고, 그 티켓을 고른 채 '런 보기'로 포커스가 간다」가 PR과 상관없이 CI에서 실패해 `check`를 막는다. 운영자 결정(2026-11-20)대로 고치지 않고 지우고, 잃은 확인 범위를 여기에 남긴다.

## 실패 근거

- PR #302(0241, web 화면을 바꾸지 않음)의 CI run 46366731256 첫 시도(head `9cd7d50a`), 잡 `browser (4)`에서 `expect.poll() function didn't resolve in time`으로 실패했다.
- 실패 위치는 `e2e/src/tickets.test.ts:640`, 할당 뒤 포커스가 「런 보기」로 가는지 보는 poll(`expect.poll(focused).toBe(tickets.panel.openRun)`)이다. 그 앞의 알림과 창 닫힘 단언은 통과했다.
- 같은 시험은 로컬에서 단독으로 3번 돌려 3번 통과했다.
- 0203에서 지운 「보내는 중에는 Esc 나 취소로 창이 닫히지 않는다」도 같은 포커스 poll에서 실패했다. 0203의 「남은 의문」이 이 시험을 같은 방식으로 흔들릴 위험으로 적어 두었다.

## 할 일

- [x] 그 시험 하나만 지운다. 같은 describe와 파일의 다른 시험은 그대로 둔다.
- [x] 쓰지 않게 된 import를 지운다. 그 시험만 쓰던 `shell` 메시지 import(`apps/web/messages/ko/shell.json`)를 지웠다. 도우미 `hydrated`, `fill`, `focused`는 다른 시험도 써서 남긴다.
- [x] 잃은 확인 범위를 이미 지키는 부분과 아무도 지키지 않는 부분으로 나눠 적는다.
- [x] `scripts/browser-test-times.json`은 바꾸지 않는다. 시험 파일이 남아 `e2e/src/tickets.test.ts`의 시간을 그대로 둔다.

## 잃은 확인 범위

지운 시험은 실제 브라우저에서 「할당할 수 있음」 필터(`f=assignable`)로 첫 티켓을 고른 채 단일 할당 대화상자(`apps/web/src/tickets/assign-dialog.tsx`의 `AssignDialog`)로 할당하고, 다음을 이어서 봤다.

1. 할당 알림이 뜨고 창이 닫힌다.
2. 할당 뒤 포커스가 상세 패널의 「런 보기」로 간다(`tickets-screen.tsx`의 `assignedId`와 패널의 `focusOpenRun` 효과).
3. 그 티켓이 필터에서 빠져 목록에서 사라져도 패널은 그 티켓을 보이고, 주소의 `sel`이 남는다.

### 이미 지키는 부분

- 단일 할당 뒤 알림이 뜨는 일(브라우저): `e2e/src/operator-actions.test.ts`의 「assign: Tickets 에서 수동 할당하면 Queued 런이 하나 생기고 Runs 화면에 보인다」, `e2e/src/worker-wake.test.ts`의 `assignFromTickets`.
- 단일 할당 뒤 창이 닫히는 일(브라우저): `e2e/src/tickets.test.ts`의 「저장소 라벨이 붙은 티켓은 그 저장소를 골라 둔 채 창이 열리고, 할당하면 그 저장소로 런이 생긴다(0115)」.
- 고른 티켓이 필터에서 빠져도 패널이 그 티켓을 보이는 일(서버 렌더링 단위 시험): `apps/web/src/tickets/tickets-screen.test.tsx`의 「고른 티켓이 필터에서 빠져도 패널은 그 티켓을 보인다(0054)」. 「할당할 수 있음」 필터에서 진행 중인 런이 있는 티켓을 고른 채 그린다.
- 진행 중인 런이 있는 티켓의 패널이 할당 버튼 대신 「런 보기」를 보이는 일(서버 렌더링 단위 시험): 같은 파일의 「진행 중인 런이 있는 티켓은 할당 버튼 대신 런 보기를 보인다」.
- 보내는 동안 닫기를 눌러도 닫히지 않고 끝나면 닫히는 같은 모양의 동작: `apps/web/src/tickets/bulk-assign-dialog.test.tsx`의 「할당과 닫기(0176)」. 다른 컴포넌트(`BulkAssignDialog`)의 단위 시험이다.

### 아무도 지키지 않는 부분

- 단일 할당 뒤 포커스가 「런 보기」로 가는 일. 브라우저 시험도 단위 시험도 없다. 위의 단위 시험은 서버 렌더링 HTML만 봐 포커스 효과(`useEffect`)를 돌리지 않는다. 0203에서 이 확인을 이 시험에 맡겼으므로, 이제 이 동작을 보는 시험이 하나도 없다.
- 할당한 뒤 다시 읽어 티켓이 필터에서 빠지는 순간에도 고른 티켓과 주소의 `sel`이 남는 일. 단위 시험은 이미 빠진 상태를 그릴 뿐, 할당 전후로 바뀌는 흐름은 보지 않는다.
- 「할당할 수 있음」 필터에서 할당한 티켓이 목록에서 사라지는 일(브라우저).

### 후속 후보

- 할당 뒤 「런 보기」 포커스를 jsdom 컴포넌트 시험으로 본다. 패널에 `focusOpenRun`을 주고 `assignability`가 `active-run`이 되도록 다시 그린 뒤 `document.activeElement`가 「런 보기」 버튼인지 본다. 브라우저 다시 읽기 시간에 기대지 않아 CI 부하에 흔들리지 않는다. `apps/web/src/tickets/bulk-assign-dialog.test.tsx`가 jsdom으로 `BulkAssignDialog`를 띄우는 방식(`createRoot`, `act`, `IntlProvider`)을 따를 수 있다. 패널은 `tickets-screen.tsx` 안에 있어 패널만 띄울 수 있게 내보낼지부터 정해야 한다.

## 남은 의문

- 할당 뒤 포커스가 「런 보기」로 가지 않은 까닭은 재현하지 않아 확인하지 못했다. 0203의 「남은 의문」과 같다. 포커스는 할당 뒤 다시 읽은 티켓의 `assignability`가 `active-run`이 되어 「런 보기」 버튼이 그려져야 옮겨 간다. CI 부하로 다시 읽기가 vitest `expect.poll` 기본 제한 시간(1초)보다 늦었는지, 제품 쪽 경쟁 상태인지는 가리지 못했다. 같은 파일에서 다시 읽은 뒤 제목 포커스를 보는 「관계 행은 그 티켓을 고르고 제목으로 포커스를 옮기고, …(0164, 0181)」도 같은 방식으로 흔들릴 위험이 있다. 이 티켓에서는 고치지 않는다.

## 완료 조건

- 그 시험 하나만 빠지고 `e2e/src/tickets.test.ts`의 나머지 12개 시험이 통과한다.
- 새 시험을 더하지 않는다.
- `scripts/browser-test-times.json`은 바꾸지 않는다.
- 화면 변경 없음. DB 변경 없음. two-way.
