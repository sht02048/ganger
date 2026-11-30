---
status: done
blocked_by: []
---

# 0244 흔들리는 시험 지우기: Settings 하위 ‹ 돌아가기에서 프로젝트 줄 보이기(1280)

## 목표

`e2e/src/navigation-back.test.ts`의 「앱 안 이동과 돌아가기(브라우저, 0181) > Settings 하위의 ‹ 는 Settings 로 돌아가 그 프로젝트 줄을 가리지 않고 보여 준다(1280)」가 PR과 상관없이 CI에서 실패해 `check`를 막는다. 운영자 결정(2026-11-20)대로 고치지 않고 지우고, 잃은 확인 범위를 여기에 남긴다.

## 실패 근거

- PR #306(0243, `apps/mobile`만 바꿈)의 CI run 46375585077 첫 시도(head `819f8aa4`), 잡 `browser (3)`에서 `Matcher did not succeed in time`으로 실패했다.
- 실패 위치는 `e2e/src/navigation-back.test.ts:254`, 돌아온 Settings 프로젝트 페이지에서 그 프로젝트 줄의 위·아래 끝이 다른 요소에 가리지 않는지 `document.elementFromPoint`로 보는 poll이다. 그 앞의 주소 hash 단언(`#project-…`)은 통과했다.
- 같은 시험은 로컬에서 단독으로 3번 돌려 3번 통과했다.

## 할 일

- [x] 그 시험 하나만 지운다. `it.each` 표에서 `{ width: 1280, height: 420 }` 줄만 빼고, 700·390 너비 시험과 같은 파일의 다른 시험은 그대로 둔다.
- [x] 쓰지 않게 된 import·도우미를 확인한다. 남은 700·390 시험이 같은 import(`settingsJson`, `connection`, `trackerProject`)와 도우미(`open`)를 써서 지울 것이 없다.
- [x] 잃은 확인 범위를 이미 지키는 부분과 아무도 지키지 않는 부분으로 나눠 적는다.
- [x] 0239가 바꾸는 Settings 프로젝트 화면과 겹치는지 확인해 적는다.
- [x] `scripts/browser-test-times.json`은 바꾸지 않는다. 시간은 파일 단위라 시험 파일이 남으면 그대로 둔다.

## 잃은 확인 범위

지운 시험은 실제 브라우저에서 너비 1280, 높이 420 창으로 프로젝트 상세(`/settings/projects/<연결>/<프로젝트>`)를 열고, 머리의 「프로젝트」 돌아가기 링크(`apps/web/src/settings/project-detail.tsx`의 `toProjects`)를 눌러 다음을 이어서 봤다.

1. 프로젝트 페이지(`/settings/projects`)로 옮기고 주소 hash가 그 프로젝트 줄 id(`projectRowId`)다.
2. 넓은 화면(내비가 옆에 있는 배치)에서 그 프로젝트 줄로 스크롤해, 줄의 위·아래 끝이 화면 밖이나 다른 요소 뒤에 있지 않다. 줄의 `scrollMarginTop`(`packages/ui/src/components/settings-layout.tsx`의 `row`)과 라우터 hash 스크롤이 함께 맞아야 한다.

### 이미 지키는 부분

- 좁은 화면에서 같은 흐름 전체(브라우저): 같은 `it.each`의 700·390 너비 시험이 남는다. 둘 다 1·2를 그대로 본다. 다만 내비가 위에 붙는 배치(`breakpoints.settingsNavTop`)라 `scrollMarginTop`이 `NAV_TOP_HEIGHT`인 경우만 본다.
- 돌아가기 링크의 주소가 hash를 담는 일(서버 렌더링 단위 시험): `apps/web/src/settings/settings.test.tsx`의 「프로젝트 상세는 머리에 프로젝트 › 연결 이동 경로와 프로젝트 이름을 두고, …」, 「없는 프로젝트 상세는 프로젝트 페이지로 가는 링크를 보인다」.
- hash가 담긴 Settings 주소를 만들고 읽는 일(단위 시험): 같은 파일의 `settingsHref`와 `settingsTargetOf` 시험(`#project-c1-p1`).

### 아무도 지키지 않는 부분

- 넓은 화면(내비가 옆에 있는 배치, `scrollMarginTop` 기본값 `space.s8`)에서 돌아갔을 때 그 프로젝트 줄이 보이게 스크롤되는 일. 브라우저 시험도 단위 시험도 없다.
- 창 높이가 낮아(420) 페이지가 스크롤되어야만 줄이 보이는 경우. 남은 700·390 시험은 창 높이가 500·600이다.

### 후속 후보

- 넓은 화면 경우를 다시 지키려면, hash 스크롤을 기다리는 대신 돌아온 뒤 그 줄이 보이는지를 Playwright `toBeInViewport` 같은 단언으로 넉넉한 제한 시간에 보는 시험을 따로 더할 수 있다. 먼저 CI에서 왜 늦었는지(아래 「남은 의문」)를 가려야 같은 방식으로 다시 흔들리지 않는다.

## 0239와 겹침

0239(`feat/0239-repo-picker`, 아직 `develop`에 머지 전)는 이 시험이 지나는 두 화면을 모두 바꾼다.

- 출발 화면 `apps/web/src/settings/project-detail.tsx`: 저장소 구역과 진행 줄을 바꾼다. 돌아가기 링크 `toProjects`(`rowId: projectRowId(...)`)는 바꾸지 않는다.
- 도착 화면 `apps/web/src/settings/projects-page.tsx`: 프로젝트 넣기 흐름을 `project-candidates.tsx`로 옮기며 페이지 내용을 줄인다. 프로젝트 줄 id(`projectRowId`)와 `SettingsLinkRow`는 그대로다.

화면은 겹치지만 이 시험이 기대는 링크와 줄 id는 0239에서 바뀌지 않는다. 페이지 높이와 줄 위치는 바뀔 수 있어, 남은 700·390 시험이 0239 머지 뒤에도 통과하는지 그 PR의 CI가 본다. 겹쳐도 운영자 결정대로 지운다.

## 남은 의문

- 줄이 보이지 않은 까닭은 재현하지 않아 확인하지 못했다. hash 단언은 통과했으므로 주소는 맞았다. CI 부하로 라우터의 hash 스크롤이나 데이터 읽기 뒤 레이아웃이 vitest `expect.poll` 기본 제한 시간(1초)보다 늦었는지, 다시 그리면서 줄이 밀려 스크롤 위치가 어긋나는 제품 쪽 문제인지는 가리지 못했다. 남은 700·390 시험도 같은 poll을 써 같은 방식으로 흔들릴 위험이 있다. 이 티켓에서는 고치지 않는다.

## 완료 조건

- 1280 시험 하나만 빠지고 `e2e/src/navigation-back.test.ts`의 나머지 시험이 통과한다.
- 새 시험을 더하지 않는다.
- `scripts/browser-test-times.json`은 바꾸지 않는다.
- 화면 변경 없음. DB 변경 없음. two-way.
