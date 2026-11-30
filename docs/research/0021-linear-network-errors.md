# 0021 Linear 요청의 network 오류

티켓 [0238](../tickets/0238-linear-network-errors.md)의 조사다. 서버 Mac 에서 Linear 요청이 시간마다 5~15번 `LinearTrackerError: adapter error: network kind=network` 로 실패한 까닭을 찾고, 다시 시도 규칙을 정했다.

## 요약

- 실패의 거의 전부(208건 중 205건)가 `TypeError: fetch failed` ← `AggregateError` (code `ETIMEDOUT`)였다. Node 의 happy eyeballs(`autoSelectFamily`)가 주소마다 250ms 만 기다리고 다음 주소로 넘어가다가, 마지막 IPv6 주소가 바로 실패해 연결 전체를 실패로 끝낸 것이다. undici 의 연결 제한 시간(10초)이나 `REQUEST_TIMEOUT_MS`(30초)와는 상관없다.
- 조건: 서버의 IPv6 경로가 없고(바로 실패), IPv4 TCP 연결이 가끔 250ms 를 넘는다. 이 둘이 겹치면 IPv4 로는 조금 늦게라도 닿았을 요청이 0.5초 만에 실패한다.
- 고친 것: `LinearClient` 가 연결 단계 실패는 모든 요청에서, 그 밖의 network 실패는 조회에서만 짧게(0.5초, 1.5초) 두 번 다시 시도한다. 쓰기(mutation)는 요청이 나간 뒤 실패하면 다시 시도하지 않는다.
- 남은 것: 근본 원인(250ms 시도 시간)은 프로세스 전체 설정이라 후속 티켓 후보로 둔다.
- 0241 뒤: 서버 진입점(web, worker, CLI, 데스크톱 주 프로세스)이 시도 시간을 2500ms 로 올린다(아래 「0241 에서 한 것」).

## 무엇을 network 로 분류하나

`packages/tracker-linear/src/client.ts` 의 `LinearClient.request`(0238 전 기준):

| 경우                                                                         | 분류                                                  |
| ---------------------------------------------------------------------------- | ----------------------------------------------------- |
| `fetch` 가 던짐(연결 실패, DNS 실패, 연결 끊김, `AbortSignal.timeout(30초)`) | `network`, `cause` 에 던진 값                         |
| `response.text()` 가 던짐(본문 받는 중 끊김)                                 | `network`, `cause` 에 던진 값                         |
| HTTP 401·403, GraphQL `AUTHENTICATION_ERROR`·`FORBIDDEN`                     | `unauthorized`                                        |
| HTTP 429, GraphQL `RATELIMITED`                                              | `rate-limited`(`Retry-After` 초)                      |
| GraphQL `INPUT_ERROR` + "not found"                                          | `not-found`                                           |
| HTTP 5xx(위에 걸리지 않은 것)                                                | `network`, `cause` 는 `Error("Linear 응답 HTTP 5xx")` |
| 그 밖의 GraphQL 오류, 모양이 틀린 응답                                       | `LinearApiError`(network 아님)                        |

요청 제한 응답(429·`RATELIMITED`)은 network 보다 먼저 걸러 `rate-limited` 가 된다. 운영자 로그의 network 오류 208건 중 207건은 `fetch` 가 던진 값이었다. 원인이 없는 1건은 5xx 응답일 수 있다. 0238 전에는 5xx 를 `detail.cause` 에만 담고 오류의 `cause` 로 넘기지 않아, `serializeError` 가 HTTP 상태를 로그에 남기지 않았다.

### 로그에 원인이 이미 남는다

`@ganger/log` 의 `serializeError` 가 `err.cause` 를 깊이 3까지 `name`·`code`·`message` 로 JSON 줄에 남긴다(`packages/log/src/line.ts`). 토큰·응답 본문은 들어가지 않는다(요청 헤더와 본문은 오류에 없고, 문자열은 `scrubText` 를 지난다). 그래서 `fetch` 오류의 원인 코드를 남기려고 client 를 고칠 필요는 없었다. 5xx 는 0238 에서 `Error("Linear 응답 HTTP 5xx")` 를 오류의 `cause` 로도 넘겨 로그에 상태가 남게 했다.

다만 사람이 읽는 `ganger logs` 줄(`humanLine`)은 맨 바깥 오류의 `name: message kind=...` 만 보여 준다. 운영자가 처음 본 `adapter error: network kind=network` 가 이 줄이다. `--json` 이나 `jq` 로 봐야 원인이 보인다. 후속 후보 2.

## 운영자 서버에서 확인한 것

코디네이터가 SSH 로 돌렸다(2026-11-30). 명령은 아래와 같다. 환경 값(주소, 호스트)은 이 문서에 옮기지 않았다.

```sh
cat ~/.ganger/logs/worker.jsonl* ~/.ganger/logs/web.jsonl* 2>/dev/null \
  | jq -r 'select(.err.kind=="network") | [.event, (.err.cause.name//"-"), (.err.cause.code//"-"),
      (.err.cause.cause.name//"-"), (.err.cause.cause.code//"-")] | @tsv' \
  | sort | uniq -c | sort -rn
cat ~/.ganger/logs/worker.jsonl* | jq -r 'select(.err.kind=="network") | .t[0:16]' | sort | uniq -c
pmset -g log | grep -E " (Sleep|Wake|DarkWake|Maintenance) " | tail -60
curl -4 -so /dev/null -w '%{time_connect} %{time_appconnect}\n' https://api.linear.app/graphql
curl -6 -so /dev/null -w '%{http_code}\n' https://api.linear.app/graphql
```

결과:

- 원인: `auto_assign.list_labeled_failed` 198, `run.blockers_read_failed` 3, `run.result_comment_failed` 2, `run.tracker_update_failed` 1, `run.start_failed` 1. 모두 `TypeError: fetch failed` ← `AggregateError` `ETIMEDOUT`. 그 밖에 `TimeoutError`(30초) 2건, 원인 없음 1건.
- 몰림 없음: 한 분에 1건씩, 10~30분 간격으로 고르게 났다. 동시 요청 수나 요청 제한 탓이 아니다.
- 잠자기 없음: `pmset` 기록에 잠자기·깨기가 없고 잠자기 막기(0084)가 켜져 있었다. 잠든 뒤 낡은 연결 탓이 아니다.
- DNS: `api.linear.app` 은 IPv4·IPv6 주소를 함께 준다. `curl -6` 은 바로 실패하고(IPv6 경로 없음), `curl -4` 는 닿지만 TLS 까지 1.5~2초로 느리다.
- 런 결과 코멘트 실패 2건도 같은 `ETIMEDOUT` 이었다.

`list_labeled_failed` 가 많은 까닭은 그 요청이 가장 자주 나가서다. worker 는 바로 할당 라벨마다 60초에 한 번 `listLabeledTickets` 를 부른다(`apps/worker/src/auto-assign.ts` `POLL_CORRECTION_INTERVAL_MS`). 라벨 하나면 시간당 60번 중 5~15번, 곧 새 연결의 1~2.5할이 실패한 셈이다(라벨이 여럿이면 요청이 더 많아 비율은 낮다). undici 는 서버가 `Keep-Alive` 시간을 알려 주지 않으면 쉬는 연결을 4초 뒤 닫아, 60초마다 부르는 요청은 매번 새로 연결한다(Linear 의 HTTP/1.1 응답에는 `Connection: keep-alive` 만 있고 시간이 없다).

## 로컬 재현

Node 24.22.3(undici 7.30.2). 가짜 서버와 `net.connect` 로 확인했다. 스크립트는 저장소에 두지 않았고, 같은 조건을 `client.test.ts` 시험이 고정한다.

| 조건                                                      | `fetch` 가 던진 값                                                                                                                 |
| --------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| 요청을 받자 RST                                           | `TypeError: fetch failed` ← `ECONNRESET`(syscall `read`)                                                                           |
| 요청을 받고 응답 없이 닫음                                | `TypeError: fetch failed` ← `SocketError` `UND_ERR_SOCKET`                                                                         |
| 본문 중간에 닫음                                          | `TypeError: terminated` ← `SocketError` `UND_ERR_SOCKET`(`response.text()` 에서)                                                   |
| 닫힌 포트                                                 | `TypeError: fetch failed` ← `ECONNREFUSED`(syscall `connect`)                                                                      |
| 없는 호스트                                               | `TypeError: fetch failed` ← `ENOTFOUND`(syscall `getaddrinfo`)                                                                     |
| 닿지 않는 주소 하나                                       | 10.5초 뒤 `ConnectTimeoutError` `UND_ERR_CONNECT_TIMEOUT`                                                                          |
| 응답 3초, 제한 1초                                        | `TimeoutError`                                                                                                                     |
| 응답 3초, 제한 30초                                       | 성공(느릴 뿐)                                                                                                                      |
| 서버 쉬는 연결 1초에 닫기, 0.99~1.01초 뒤 다시 요청(40번) | 모두 성공                                                                                                                          |
| **느린 IPv4 먼저, 막힌 IPv6 나중**                        | **257ms 뒤 `AggregateError` `ETIMEDOUT`** (`[ETIMEDOUT connect <v4>, EHOSTUNREACH connect <v6>]`)                                  |
| 막힌 IPv6 먼저, 느린 IPv4 나중                            | `net.connect` 로는 마지막 주소에 시도 시간이 없어 OS 연결 제한(75초)까지 기다림. `fetch` 에서는 undici 연결 제한(10초)이 먼저 걸림 |

마지막 두 줄이 핵심이다. `net.getDefaultAutoSelectFamilyAttemptTimeout()` 은 250ms, `getDefaultAutoSelectFamily()` 는 `true` 다. Node 는 주소를 IPv4·IPv6 번갈아 두고, 마지막이 아닌 주소에는 250ms 만 준다. 운영자 서버처럼 IPv4 가 먼저이고 IPv6 가 바로 실패하면, IPv4 연결이 250ms 를 넘는 순간 그 요청은 실패한다. 운영자 로그의 `AggregateError ETIMEDOUT` 과 모양이 같다.

느린 TLS(1.5~2초)는 연결 뒤 일이라 이 실패와 직접 상관은 없다. 다만 같은 경로의 IPv4 TCP 연결도 가끔 250ms 를 넘는다는 정황이다. 데스크톱 앱은 서버를 Electron 의 Node(`ELECTRON_RUN_AS_NODE`)로 띄운다. 이 Electron 의 Node 기본값은 로컬에서 따로 재지 못했지만(Electron 바이너리를 받지 않았다), 운영자 로그의 `AggregateError` 가 happy eyeballs 경로에서만 나오므로 같은 기본값이 쓰인 것으로 본다. 확인하려면 운영자 Mac 에서:

```sh
ELECTRON_RUN_AS_NODE=1 /Applications/Ganger.app/Contents/MacOS/Ganger \
  -p "[process.versions.node, require('net').getDefaultAutoSelectFamilyAttemptTimeout()].join(' ')"
```

### 0241 에서 한 것

티켓 [0241](../tickets/0241-autoselectfamily-timeout.md). Electron 45.2.3 의 Node(24.22.2, undici 7.30.1)를 로컬에서 위 확인 명령으로 쟀다: `getDefaultAutoSelectFamily()` 는 `true`, 시도 시간은 250ms 로 Node 24.22.3 과 같다. 운영자 서버 v0.7.1 도 같은 Electron 버전이다.

느린 IPv4 를 실제로 만들었다. 127.0.0.1 에 backlog 1 로 듣는 서버의 이벤트 루프를 0.7초 막고 연결 대기열을 채우면, 새 연결의 SYN 이 버려지고 1초 뒤 다시 보낸 SYN 으로 약 1.07초에 연결된다. 주소는 IPv4(이 서버) 먼저, IPv6(`::1`, 닫힌 포트) 나중으로 돌려준다. 결과(Node 24.22.3 과 Electron 의 `fetch`, 각 3번):

| 시도 시간   | 결과                                                                 |
| ----------- | -------------------------------------------------------------------- |
| 기본(250ms) | 약 265ms 뒤 `TypeError: fetch failed` ← `AggregateError` `ETIMEDOUT` |
| 1000ms      | 약 1015ms 뒤 같은 실패                                               |
| 2500ms      | 약 1080ms 에 성공                                                    |

`fetch` 는 `autoSelectFamily` 를 넘기지 않아 `net` 의 기본값을 따른다. 그래서 진입점에서 기본값만 바꾸면 Linear·GitHub·푸시 `fetch` 가 함께 바뀐다. 값과 그 대가는 티켓 0241 「결정」에 적었다.

## 다시 시도 규칙

### 결정

`LinearClient.request` 가 정한다. 기다림은 0.5초, 1.5초로 두 번 다시 시도한다(모두 세 번). 요청마다 30초 제한은 따로 건다.

| 실패                                                              | 조회(query) | 쓰기(mutation) |
| ----------------------------------------------------------------- | ----------- | -------------- |
| 연결 단계(아래)                                                   | 다시 시도   | 다시 시도      |
| 연결 뒤 끊김(`ECONNRESET`, `UND_ERR_SOCKET`, 본문 중간 끊김), 5xx | 다시 시도   | 하지 않음      |
| 30초 타임아웃(`TimeoutError`)                                     | 하지 않음   | 하지 않음      |
| unauthorized, rate-limited, not-found, `LinearApiError`           | 하지 않음   | 하지 않음      |

연결 단계는 `failedBeforeSending` 이 원인 사슬에서 찾는다: `syscall` 이 `connect`·`getaddrinfo` 인 오류, `UND_ERR_CONNECT_TIMEOUT`, 안의 오류가 모두 연결 단계인 `AggregateError`.

### 근거

- 조회는 Linear 데이터를 바꾸지 않아 몇 번 보내도 같다. 다시 시도해도 해가 없다.
- 연결 단계에서 실패하면 HTTP 요청 바이트가 서버에 가지 않았다. 쓰기도 두 번 적용될 수 없다. 운영자 서버의 실패는 거의 모두(208건 중 205건) 이 경우라 코멘트·상태 바꾸기도 다시 시도로 살아난다.
- 연결 뒤 끊김과 5xx 는 Linear 가 쓰기를 이미 적용했는지 알 수 없다. `commentCreate` 는 같은 입력을 두 번 받으면 코멘트를 두 개 단다. 그래서 쓰기는 다시 보내지 않는다.
- 30초를 이미 기다린 요청을 또 보내면 worker 한 바퀴(10초 간격)가 1분 넘게 막힌다. 다음 바퀴가 다시 부르므로 여기서 기다리지 않는다.
- 다른 실패도 늦게 나면 한 요청이 길어질 수 있다. 연결 제한(`UND_ERR_CONNECT_TIMEOUT`, 약 10초)이 세 번이면 약 33초, 조회가 30초 제한 직전에 끊기기를 세 번 하면 약 92초다. 쪽을 넘기며 읽는 조회는 쪽마다 쌓인다. 운영자 서버의 실패는 0.5초 안에 나는 `AggregateError` 라 이 경우가 아니다. 이런 실패가 늘면 첫 시도부터 지난 시간으로 다시 시도를 멈추는 상한을 더한다(후속 후보 4).
- 요청 제한은 worker 의 `ConnectionPause`(`apps/worker/src/adapters.ts`)가 `Retry-After` 만큼 연결을 쉬게 한다. 여기서 다시 보내면 그 규칙과 겹친다.
- 다시 시도 두 번이면, 한 번에 1~2.5할 실패하던 새 연결이 세 번 모두 실패할 확률은 약 0.1~1.6%다(시도가 서로 독립이라 가정).

### 런 결과 코멘트는 영영 빠지나

빠지지 않는다. 늦어질 뿐이다(`apps/worker/src/after-run.ts`).

- worker 는 바퀴마다 끝난 런 가운데 `records.trackerComment` 가 비어 있는 런의 결과 코멘트를 다시 단다.
- 달기 전에 `findResultComment` 가 티켓 코멘트를 모두 읽어 런 ID 가 든 코멘트를 찾는다. 있으면 새로 달지 않고 그 코멘트를 기록한다. 그래서 응답을 못 받은 쓰기가 실제로는 적용됐어도 다음 바퀴에 두 번 달지 않는다.
- 단 코멘트 ID 를 DB 에 못 쓰면 `unrecordedComments` 에 들고 있다가 다음 바퀴에 다시 쓴다.

운영자 로그의 코멘트 실패 2건도 다음 바퀴(10초 뒤)에 다시 시도됐을 것이다. 0238 뒤로는 연결 단계 실패면 그 바퀴 안에서 살아난다. 상태 바꾸기(`issueUpdate` 의 `stateId`)는 같은 값을 두 번 넣어도 결과가 같다. 그래도 규칙을 하나로 두려고 쓰기는 모두 같은 규칙을 따른다.

### 다른 호출부

Settings 의 트래커 프로젝트·라벨·상태 읽기(`packages/app/src/tracker-reads.ts`)도 같은 `LinearClient` 조회라 다시 시도를 함께 받는다. 화면 UX 는 이 티켓에서 고치지 않았다.

## 후속 티켓 후보

1. **연결 시도 시간 늘리기.** 0241 에서 했다. 근본 원인은 250ms 시도 시간이다. 서버 프로세스(web, worker, `ganger start`)의 진입에서 `net.setDefaultAutoSelectFamilyAttemptTimeout` 을 더 길게(예: 1~2초) 잡으면 GitHub·푸시 등 다른 `fetch` 도 함께 낫는다. 프로세스 전체 설정이고 이 티켓의 범위(`packages/tracker-linear`, worker 의 Linear 호출부) 밖이라 따로 한다. 같은 Mac 에서 GitHub 요청도 같은 오류가 나는지 먼저 로그로 확인한다.
2. **`ganger logs` 사람용 줄에 맨 안쪽 원인 보이기.** `humanLine` 이 `err.cause` 의 가장 안쪽 `name`·`code`(예: `AggregateError ETIMEDOUT`)를 붙이면 운영자가 `--json` 없이 원인을 본다. `packages/log` 를 고친다.
3. **30초 타임아웃 2건.** 느린 TLS 와 겹쳐 생긴 것으로 보이지만 근거가 적다. 1번 뒤에도 남는지 본다.
4. **다시 시도의 시간 상한.** 위 「근거」의 늦은 실패가 실제로 보이면, 첫 시도부터 정한 시간이 지나면 다시 시도하지 않게 한다.
5. **쓰기 판정을 명시 인자로.** 지금은 쿼리 문자열이 `query` 로 시작할 때만 조회로 보고 나머지는 쓰기로 다룬다. 모르는 모양은 다시 보내지 않는 쪽이다. 조회도 앞에 다른 정의를 두면 다시 시도를 잃으니, 그런 요청을 더할 때 `request` 가 읽기·쓰기를 인자로 받게 바꾼다.

## 출처

- Node.js `net` 문서: `autoSelectFamily`, `autoSelectFamilyAttemptTimeout`, `net.setDefaultAutoSelectFamilyAttemptTimeout`.
- undici `Client` 문서: `keepAliveTimeout`(기본 4초), `connect.timeout`(기본 10초).
- 로컬 재현: Node 24.22.3, undici 7.30.2, 2026-11-30.
