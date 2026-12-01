# 모바일 디자인 시스템

Ganger iOS 앱의 토큰과 컴포넌트 규칙이다. 웹의 `packages/ui`를 가져오지 않고 따로 둔다(스펙 [0002](../../docs/spec/0002-mobile.md) M1·M20). 낱말과 상태 색의 뜻은 웹과 같다([ADR 0010](../../docs/adr/0010-ui-words-and-visual-rules.md), [브랜드 가이드](../../packages/ui/brand/README.md)).

## 토큰

토큰은 `src/design/tokens.ts` 한 파일에 둔다. 색 값을 직접 쓸 수 있는 앱 파일은 이것뿐이고, `pnpm check:colors`가 나머지를 막는다. React Native는 oklch를 못 써서 웹 토큰을 sRGB로 바꾼 값을 적는다. `tokens.test.ts`가 웹 토큰·브랜드 가이드의 값과 같은지 비교하므로, 웹 색이 바뀌면 이 시험이 실패한다.

| 토큰      | 값                                                            |
| --------- | ------------------------------------------------------------- |
| 둥글기    | 카드 10, 버튼·세그먼트 바깥 8, 세그먼트 안 6, 시트 16, 알약 6 |
| 글꼴      | Pretendard Regular·Medium·SemiBold                            |
| 누르는 곳 | 최소 44                                                       |

## 색

- 상태 색은 ADR 0010 5번을 따른다. 보라는 사람이 답·허용, 청록은 사람이 확인, 빨강은 문제, 초록은 진행·정상, 파랑은 성공, 회색은 대기·멈춤이다.
- 뜻을 모르는 상태(`unknown`)는 어떤 상태 색도 빌리지 않고 컨트롤 면과 비활성 글자색을 쓴다.
- 노랑(Ganger Yellow)은 주 버튼, 고른 칸, 처리할 일 배지, 대상 링크(`ExternalLink`, ADR 0010 2026-11-25 갱신)에만 쓴다. 상태 색으로 쓰지 않는다.
- 노랑 위 글자는 Ink다.

## 컴포넌트

`src/design/components.tsx`와 `src/design/text.tsx`에 있다. 화면은 여기 있는 것을 쓰고, 없는 모양이 필요하면 화면에서 우회하지 않고 여기를 넓힌다.

| 컴포넌트         | 쓰는 곳                                                                                                                                                                                                                                                                                                                                                  |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Text`           | 모든 글자. `variant`로 역할을, `tone`으로 색을 고른다. `control`(14)은 `LinkButton` 글자에만 쓴다                                                                                                                                                                                                                                                        |
| `Card`           | 런·러너 카드. 멈춘 기다림과 러너 문제는 `emphasis="problem"`. `onPress`를 주면 카드 전체를 덮는 버튼(접근 이름 `accessibilityLabel`)이 뒤에 깔린다. 글은 `CardInfo`(화면 읽기에서 숨고 누르기를 뒤 버튼으로 넘김)에, 맨 아랫줄은 `CardFooter`(왼쪽 정보, 오른쪽 주 버튼)에 둔다. 주 버튼은 카드 버튼과 따로 눌리고 따로 읽힌다                           |
| `CardActions`    | `CardFooter` 오른쪽의 카드 버튼 묶음. 버튼 사이 틈을 누르면 뒤의 카드 버튼으로 넘긴다                                                                                                                                                                                                                                                                    |
| `PressableRow`   | 카드 없이 한 줄로 보이는 눌리는 줄(Done의 끝난 런 줄). 누르면 카드와 같은 `bgSelected` 면                                                                                                                                                                                                                                                                |
| `TabBar`         | Dashboard 아래의 Queued · Running · Done 탭 막대. 탭마다 아이콘 24와 이름, 높이 48, 고른 탭은 노란 글자. 처리할 일 수는 아이콘 오른쪽 위 `TodoBadge`                                                                                                                                                                                                     |
| `IconButton`     | 글자 없는 44 버튼(Dashboard 위쪽 Runners·설정). 접근 이름 필수. 문제가 있으면 `problemDot`으로 빨간 점 8                                                                                                                                                                                                                                                 |
| `PickerButton`   | 지금 고른 값과 ⌄를 보이는 버튼(Dashboard 위쪽 Workspace 고르기)                                                                                                                                                                                                                                                                                          |
| `ChoiceChips`    | 하나만 고르는 칩 묶음(Dashboard의 [전체][처리할 일만 N]). 높이 32, `hitSlop`으로 누르는 곳 44. 고른 칩은 `bgSelected` 면                                                                                                                                                                                                                                 |
| `TodoBadge`      | 처리할 일이 있는 칸에만 붙는 노란 수                                                                                                                                                                                                                                                                                                                     |
| `IssueBadge`     | 문제 러너 수를 보이는 빨간 수. 버튼 전체를 빨갛게 하지 않는다. Dashboard 위쪽은 수 대신 `IconButton`의 점을 쓴다                                                                                                                                                                                                                                         |
| `StatusPill`     | 점 + 상태 이름. 카드 하나에 상태 하나만 보인다. 모르는 값은 `unknown`                                                                                                                                                                                                                                                                                    |
| `Chip`           | 선행 티켓과 PR 칩. CI 실패·충돌은 `problem`, 뒤처짐은 중립색. 런 상세 PR 상자는 Merged에 `merged`, CI 통과에 `progress`를 쓰고 첫 줄 높이를 맞추려 `size="row"`(22)를 쓴다                                                                                                                                                                               |
| `ExternalLink`   | 대상 자체가 링크인 이름(런 상세의 "PR #412"). 노란 글씨, 굵게, ↗. 줄 높이는 그대로 두고 `hitSlop`으로 누르는 곳을 44 가까이 넓힌다                                                                                                                                                                                                                       |
| `LinkButton`     | 시트 안에서 바깥 대상을 여는 작은 버튼(런 상세의 "Linear에서 열기"). 바깥 링크 아이콘 18 + 글자 14, `bgControl` 면, 높이 36, 위아래 `hitSlop`으로 누르는 곳 44                                                                                                                                                                                           |
| `LinkTile`       | 시트 안에서 바깥 대상을 여는 큰 타일(카드 시트의 Linear 티켓, PR). `BrandMark`(Linear·GitHub 공식 마크, 글자색 단색 22) + 이름 + ↗ 붙은 설명, `bgControl` 면, 높이 64 이상. 둘이면 한 줄에 같은 폭                                                                                                                                                       |
| `ActionList`     | 시트 안 행동 목록(카드 시트의 런 상세 보기 ›, 다시 맡기기, 확인했어요). 줄 높이 48, 줄 사이 가는 구분선, `hint`는 이름 뒤 " · "로 작게. 위험 행동(런 취소)은 `tone="problem"` 항목 하나로 따로 묶어 맨 아래에 둔다                                                                                                                                       |
| `RaisedBox`      | 시트 안에서 한 대상을 묶는 상자(런 상세 PR 상자). 시트와 같은 `bgRaised` 면에 `borderDefault` 테두리(안의 무채색 칩 면과 갈리도록), 안쪽 여백 14, 안 간격 12                                                                                                                                                                                             |
| `SplitButton`    | 방식을 고를 수 있는 주 행동 하나(런 상세 PR 상자의 머지). 노란 면 하나에 높이 44, 둥글기 button. 왼쪽 넓은 칸은 행동 이름(Ink, 굵게), 오른쪽 44 칸은 ⌄(12, 방식 목록 열기), 사이에 Ink 25% 세로선(위아래 10 띄움). 방식이 하나면 ⌄ 칸 없이 버튼 하나다. 꺼지면 컨트롤 면에 비활성 글자다                                                                 |
| `Button`         | `primary`는 화면의 주 행동 하나, 카드 행동은 `secondary`, 위험은 `danger`. 답하지 않은 Question 카드의 "답하기"는 `answer`, Human Check 카드의 "확인하기"는 `check`(알약과 같은 색 계열, 티켓 0221)                                                                                                                                                      |
| `BackButton`     | 하위 화면 머리의 뒤로 버튼                                                                                                                                                                                                                                                                                                                               |
| `Meter`          | 러너의 공급자 사용량 막대                                                                                                                                                                                                                                                                                                                                |
| `SwitchRow`      | 한 줄을 다 쓰는 스위치(설정). 이름은 왼쪽, 스위치는 오른쪽 끝                                                                                                                                                                                                                                                                                            |
| `TextField`      | 이름이 붙은 입력. 답·덧붙일 말은 `multiline`을 쓴다. `grow`는 남은 높이를 채운다(키보드가 오른 시트). 둘레가 이름을 이미 보이면 `labelHidden`으로 보이는 이름만 숨긴다(접근 이름은 남는다). `ref`로 포커스를 옮긴다                                                                                                                                      |
| `RadioRow`       | 질문 선택지와 머지 방식 고르기(`Sheet` 안). 모두 같은 모양이고 고르기만 해서는 보내지 않는다. `children`을 주면 고른 선택지 상자(노란 테두리) 안에 내용을 연다(다르게 답하기의 입력칸). `contentOnly`는 줄을 빼고 내용만 남기되 같은 내용 요소를 유지해 입력칸 포커스가 남는다                                                                           |
| `TextButton`     | 면 없는 글자 버튼, 누르는 곳 44(시트 머리의 닫기, 접은 선택지 줄)                                                                                                                                                                                                                                                                                        |
| `FoldedText`     | 키보드가 오른 시트에서 요청 글을 두 줄로 접은 상자. 누르면 "전체 보기"로 펼치고 "접기"로 접는다                                                                                                                                                                                                                                                          |
| `ChoiceCard`     | 구조 질문의 선택지 카드(`Sheet` 안). 이름 + `badge`(추천은 `answer` 칩) + `좋은 점 · 치르는 값`(치르는 값은 한 단계 흐리게). 고른 카드는 보라(`answer`) 테두리와 점. 접근 이름에 배지와 영향을 함께 싣는다                                                                                                                                               |
| `DashList`       | 짧은 이유 목록(구조 질문의 이유). 줄마다 흐린 – 와 `meta` 글자                                                                                                                                                                                                                                                                                           |
| `TagList`        | 근거 칩 묶음. 줄을 넘기면 감싼다. `onPress`가 있는 칩(http 링크)만 링크로 눌리고 밝은 글자, 경로·번호는 글자로만 둔다                                                                                                                                                                                                                                    |
| `Disclosure`     | 접힌 상자(구조 질문의 "에이전트가 쓴 원문"). 머리 줄 높이 44, 누르면 "전체 보기"로 펼치고 "접기"로 접는다                                                                                                                                                                                                                                                |
| `SentStatus`     | 보낸 답의 전달 상태(답하기 시트). 전하는 중은 도는 표시, 전달되면 초록 점. 아래 줄에 보낸 답과 덧붙인 말                                                                                                                                                                                                                                                 |
| `TextLink`       | 글 안의 웹 주소. 노랑을 쓰지 않고 밑줄로 보인다                                                                                                                                                                                                                                                                                                          |
| `CameraFrame`    | QR을 읽는 카메라 미리 보기의 정사각형 틀                                                                                                                                                                                                                                                                                                                 |
| `NoticeBand`     | 화면 맨 위 문제 띠(연결 끊김, Host 거절, 업데이트 안내). 끊김은 굵은 사유와 "마지막으로 읽음 · 3 min ago" 두 줄(`detail`), 오른쪽 "다시 읽기" 버튼(`action`)                                                                                                                                                                                             |
| `usePullRefresh` | 스크롤 화면의 당겨서 새로고침(`refreshControl`). 넘긴 함수가 끝날 때까지 도는 표시를 보인다(Dashboard)                                                                                                                                                                                                                                                   |
| `Sheet`          | 아래에서 올라오는 레이어. 안의 주 행동 하나는 노란 버튼을 쓸 수 있다. `eyebrow`는 제목 위 한 줄(카드 시트의 키·상태·시간), `closeButton`은 제목 줄 오른쪽 [닫기], `fill`은 위 안전 영역 아래까지 시트를 늘린다(키보드가 오른 입력 시트). 키보드가 오르면 아래 여백을 8로 줄여 보내기 줄이 키보드 바로 위에 온다. `onDismiss`는 iOS에서 다 닫힌 뒤 부른다 |
| `SheetBody`      | `composed` 시트의 스크롤 영역                                                                                                                                                                                                                                                                                                                            |
| `SheetFooter`    | `composed` 시트 아래에 고정한 안내와 보내기                                                                                                                                                                                                                                                                                                              |
| `SheetSendRow`   | `SheetFooter` 안의 한 줄: 왼쪽 작은 안내, 오른쪽 보내기 버튼(답하기)                                                                                                                                                                                                                                                                                     |
| `RestingMascot`  | 빈 상태에만 쓴다. 목록 행, 상태 알약, 러너 문제 카드 곁에 두지 않는다                                                                                                                                                                                                                                                                                    |

`Sheet`는 떠 있는 레이어(`Modal`)라 부모의 `display: "none"`과 `aria-hidden`을 따르지 않는다. 화면을 다시 마운트하지 않고 숨겨 둘 때(`KeptScreen`)는 `ScreenShown` 문맥이 `false`가 되고, 그 안의 시트는 보이지 않는다. 열렸는지는 부른 쪽이 지녀 돌아오면 다시 열리지만, `Modal`이 닫히며 내용을 언마운트해 시트 안의 입력은 처음부터 시작한다.

## 키보드

키보드가 오르고 내림은 `src/design/keyboard.ts`의 `useKeyboardVisible`로 읽는다(iOS는 `keyboardWillShow`·`keyboardWillHide`). 입력 시트(답하기, Human Check, Permission 거절)는 키보드가 오르면 맥락 줄을 빼고 요청 글을 `FoldedText`로 접고, 답하기는 선택지를 "선택지 N개 대신 다르게 답해요 · 선택지 보기" 한 줄로 접는다. 입력칸은 같은 요소로 남아 `grow`로 남은 높이를 쓴다. 키보드가 오르내리며 입력칸을 다시 마운트하면 포커스를 잃고 키보드가 내려가므로, 접을 때는 요소를 바꾸지 말고 형제를 빼거나 모양 속성만 바꾼다.

## 문구

화면 문구는 `messages/ko.json`에 둔다(ADR 0005). 상태 이름은 GLOSSARY의 영어 용어이고, 설명 문장은 해요체다. Dashboard 머리 요약과 Queued 이유는 웹 `apps/web/messages/ko/home.json`의 문장과 같게 쓴다.

## 데모 데이터

앱 안 데모 데이터는 `src/demo/`에 둔다. 저장소의 `demo/` 패키지를 import 하지 않는다(M44, 티켓 0047). Dashboard와 Runners 데이터는 `@ganger/api`의 `V1Dashboard`, `V1Runner` 모양이고, 화면은 모르는 값까지 담는 `AppDashboard`, `AppRunner`로 읽는다.

## 서버 연결

연결과 갱신은 `src/connection/`에 둔다. 기기 토큰은 iOS 키체인(`expo-secure-store`, 이 기기에서만)에 두고, Expo web에서는 메모리에만 둔다. 개발 연결은 `__DEV__`일 때만 `EXPO_PUBLIC_GANGER_DEV_SERVER`·`EXPO_PUBLIC_GANGER_DEV_TOKEN`을 읽는다. ATS 예외는 `GANGER_MOBILE_BUILD=development`일 때만 `app.config.ts`가 더한다.

마지막 Dashboard와 런 상세의 디스크 캐시는 `src/connection/offline-cache.ts`에 둔다(M56). iOS는 백업되지 않는 캐시 폴더에 쓰고, Expo web은 탭을 닫으면 사라지는 `sessionStorage`에 쓴다. 캐시 내용은 읽을 때 `@ganger/api`의 `app*` 스키마로 다시 검사한다.
