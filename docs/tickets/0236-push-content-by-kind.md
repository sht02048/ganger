---
status: doing
blocked_by: []
---

# 0236 모바일 푸시 알림에 종류별 내용 담기와 런별 묶기

## 배경

- 운영자 보고(2026-11-30): 휴대폰 푸시가 제목 "Question · DEE-94", 본문 "DEE-94" 뿐이라 무엇을 해야 하는지 알 수 없다.
- worker(`apps/worker/src/push.ts`)는 알림 사건 번호만 Expo로 보내고(ADR [0016](../adr/0016-mobile-push-via-expo.md)), 기기의 NSE(`apps/mobile/ios-extension/NotificationService.swift`)가 기기 토큰으로 `GET /api/v1/notification-events/:id`를 읽어 제목 `"{종류} · {티켓 키}"`, 본문 `detail ?? subject`를 넣는다.
- 그런데 `packages/app/src/notifications/causes.ts`의 런 원인은 `subject: run.ticketKey, detail: null`이라 본문에 티켓 키가 한 번 더 나왔다.

## 운영자 결정(2026-11-30, 시안 확정)

- 제목은 지금처럼 `{종류} · {티켓 키}`, 러너는 `Runner Issue · {러너 이름}`.
- 부제(iOS `subtitle`)는 런 알림이면 티켓 제목, 없으면 부제를 두지 않는다. Workspace 이름은 붙이지 않는다.
- 본문은 종류별로 아래 「본문」대로 쓰고 서버에서 300자로 자른다. iOS가 접힌 알림을 4줄쯤에서 자르고 길게 누르면 다 보인다.
- 같은 런의 알림은 iOS `threadIdentifier`를 런 ID로, 러너 알림은 러너 ID로 두어 묶는다. 묶음 요약은 iOS 기본을 쓴다.
- 길게 눌러 펼친 알림의 "답하기"(앱 열기)는 지금 category 그대로다. 알림 안에서 답 쓰기는 다음 티켓이다.

## 결정

### 내용은 읽을 때 원인에서 계산한다

`notification_events`에 칸을 더하지 않는다(DB 변경 없음). 알림 사건의 `cause` 키는 원인 하나(`question:{런}:{질문}` 등)를 가리키고, 사건이 열려 있는 동안 서버는 같은 원인을 늘 다시 계산한다(`loadNotificationCauses`). 그래서 v1 알림 응답을 만들 때 지금 원인 목록에서 같은 키를 찾아 티켓 제목과 본문을 싣는다.

- 사건이 생길 때 저장하는 길도 봤다. 칸이 없어 마이그레이션(one-way)이 필요하고, 기존 `detail` 칸을 본문으로 바꿔 쓰면 사용량 한도 사건의 `detail`(공급자 이름)을 읽는 옛 데스크톱 앱의 뜻이 바뀐다.
- 열린 사건은 원인이 살아 있으니 같은 내용이 나온다. 질문·허용 요청·Human Check는 원인 키가 그 질문 하나를 가리켜 다른 질문의 내용이 섞이지 않는다. 러너의 Offline 시각과 한도가 풀리는 시각은 읽을 때의 값이라 더 맞다.
- 해결된 사건은 원인이 없어 `ticketTitle`·`body`가 null이다. 해결된 사건의 알림은 조용한 푸시로 지워지고(M33) 데스크톱도 새로 열린 사건만 띄워 보일 일이 없다.

### 본문

계산은 `packages/app/src/notifications/content.ts` 한 곳, 문구는 `packages/app/src/notifications/messages.ts`에 둔다.

- Question: 질문 문장, 선택지가 있으면 다음 줄에 `1) … 2) …`.
- Permission: 허용을 기다리는 명령·도구 설명(InputWait permission의 detail). 비었으면 기본 문장.
- Human Check: `PR #N · ` + 확인할 내용. PR이 없으면 내용만, 내용이 비었으면 기본 문장.
- Failed: 에이전트 결과에서 고른 멈춘 이유(Stats 실패 이유와 같은 말). 에이전트가 실패를 보고했고 보고가 있으면 보고의 첫 줄을 이어 붙인다. 이유를 모르면 기본 문장.
- Disconnected: 러너 이름과 "다시 닿으면 이어 가요".
- Runner Issue: Offline은 Offline이 된 시각, GitHub 인증은 다시 인증해야 한다는 말, 사용량 한도는 공급자와 풀리는 시각. 시각은 서버 시간대의 "15:30", 오늘이 아니면 "12월 2일 15:30"이다.
- 앞뒤 공백을 지우고 300자(코드 포인트)를 넘으면 299자 + "…"로 자른다.

### v1 응답

- 알림 사건 응답(`notificationRecordSchema`)에 `ticketTitle`(문자열 또는 null)과 `body`(문자열 또는 null)를 선택 칸으로 더한다. 서버는 늘 싣고, 옛 서버 응답에는 없다.
- 0194 규칙대로 더하는 변경이라 계약 N(`CONTRACT_VERSION`)만 4에서 5로 올린다. M은 그대로라 옛 앱이 막히지 않는다. 옛 앱은 모르는 칸을 버리고, 앱이 이 칸 없이도 동작하므로 S도 그대로다.
- `subject`·`detail`의 뜻은 그대로다(런은 티켓 키·null, 러너는 러너 이름·사용량 한도면 공급자).

### NSE

- 응답에 `body`가 있으면 본문으로, `ticketTitle`이 있으면 `subtitle`로 쓴다. 없으면 지금처럼 `detail ?? subject`(사용량 한도는 `subject · detail`)다.
- 러너 알림 제목을 `Runner Issue · {러너 이름}`으로 한다(러너 이름은 옛 서버도 `subject`로 준다).
- `threadIdentifier`를 런 알림은 `run-{런 ID}`, 러너 알림은 `runner-{러너 ID}`로 둔다. 옛 서버도 대상 ID를 주므로 옛 서버에서도 묶인다.
- 앱이 앞에 있을 때 `expo-notifications`는 NSE가 채운 같은 알림을 보이므로 따로 고칠 것이 없다.

### 데스크톱·웹

데스크톱 알림은 `apps/desktop/src/core/notification-text.ts`가 종류와 `subject`로 문장을 스스로 만들어 새 칸을 읽지 않는다. 그래서 이번에 바뀌지 않는다. 웹 화면은 알림 사건을 보이지 않는다.

## 완료 조건

- [ ] 종류별 본문·부제 계산을 시험한다(질문+선택지, 선택지 없음, 티켓 제목 없음, PR 없는 Human Check, Failed 이유 있음/없음, 긴 문장 자르기, 러너 3종).
- [ ] v1 알림 사건 응답의 새 칸과 옛 앱 호환(새 칸이 없거나 있어도 파싱됨)을 시험한다.
- [ ] NSE가 subtitle, body, threadIdentifier를 채우고 옛 서버 응답이면 지금처럼 동작한다. 저장소에 Swift 단위 시험이 없어 PR에 수동 확인 절차를 적는다.
- [ ] `docs/guide/mobile.md`에 알림에 보이는 것, 잠금 화면에서 내용 숨기기, iCloud 비공개 릴레이·Tailscale DNS 연결 문제를 적는다.
- [ ] 모바일 연결 실패 문구에 비공개 릴레이·Tailscale DNS 확인을 더한다.
- [ ] 스펙 0002·ADR 0016에 바뀐 응답 칸을 적는다.
