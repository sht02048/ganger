---
status: done
blocked_by: []
---

# 0241 서버 프로세스의 happy eyeballs 시도 시간 늘리기

## 배경

- [0238](0238-linear-network-errors.md)([research 0021](../research/0021-linear-network-errors.md))에서 운영자 서버의 Linear network 실패 208건 중 205건이 Node happy eyeballs(`autoSelectFamily`)의 `AggregateError` `ETIMEDOUT` 이었다. 서버 Mac 은 IPv6 경로가 없고 IPv4 연결이 느려, 주소마다 250ms 인 기본 시도 시간 안에 연결하지 못하면 요청 전체가 실패한다.
- 0238 은 `LinearClient` 의 다시 시도로 증상만 줄였다. 같은 프로세스의 다른 `fetch`(GitHub 릴리스 확인, 모바일 푸시, webhook 주소 확인 등)는 그대로다.

## 결정

- 서버가 도는 모든 Node 진입점이 import 다음 첫 문장으로 `lengthenConnectAttempts()`(`packages/app/src/network/connect-attempt.ts`)를 부른다. import 하는 모듈은 불러올 때 연결하지 않아, 첫 요청보다 먼저 값이 바뀐다. `net.setDefaultAutoSelectFamilyAttemptTimeout` 을 2500ms 로 올린다.
  - web(`apps/web/src/server.ts`), worker(`apps/worker/src/main.ts`), CLI(`apps/cli/src/cli.ts`: `ganger start`·`ganger mcp`), 데스크톱 Electron 주 프로세스(`apps/desktop/src/main/main.ts`: 업데이트 확인 `fetch`). 서버 배포물과 데스크톱 앱이 띄우는 서버는 같은 web·worker·CLI 진입점을 쓴다.
- 값 2500ms 의 근거:
  - 첫 SYN 이 하나 버려지면 macOS·Linux 는 1초 뒤에 다시 보내, 연결이 1초를 넘는다. 1000ms 이하로는 패킷 하나만 잃어도 실패한다(로컬 재현에서 1000ms 도 실패).
  - 운영자 서버의 IPv4 는 TLS 까지 1.5~2초라 왕복 시간이 길다. SYN 하나를 잃고 왕복이 1초를 넘어도 버티게 2500ms 로 둔다.
  - 대가: IPv6 가 먼저 오는데 그 경로가 응답 없이 막힌 서버는 새 연결마다 IPv4 로 넘어가기 전에 최대 2.5초를 기다린다(전에는 250ms). 바로 거절되는 경로는 기다리지 않는다. undici 연결 제한(10초) 안이다.
- 이미 더 긴 값이면 줄이지 않는다. 운영자는 `NODE_OPTIONS=--network-family-autoselection-attempt-timeout=<ms>` 로 더 길게 잡을 수 있다. 그래서 Ganger 환경 변수는 따로 두지 않는다(설정 값이 아니라 고정 동작이고, Node 가 이미 바꾸는 길을 준다).
- `fetch`(undici)는 `autoSelectFamily` 를 따로 넘기지 않으면 `net.connect` 의 기본값을 쓴다. Node 24.22.3(undici 7.30.2)과 데스크톱의 Electron 45.2.3(Node 24.22.2, undici 7.30.1)에서 실제 `fetch` 로 확인했다. dispatcher 를 따로 둘 필요는 없다.

## 고칠 파일

- `packages/app/src/network/connect-attempt.ts`(새 파일), 시험 `connect-attempt.test.ts`.
- 진입점 네 곳: `apps/web/src/server.ts`, `apps/worker/src/main.ts`, `apps/cli/src/cli.ts`, `apps/desktop/src/main/main.ts`.
- 문서: `docs/research/0021-linear-network-errors.md`, `docs/guide/troubleshooting.md`.

## 머지 위험

- two-way: 저장 형식을 바꾸지 않는다. 되돌리면 Node 기본값(250ms)으로 돌아간다.
- blast radius: 작음. 주소가 여럿인 호스트에 새로 연결할 때, 첫 주소가 늦게 닿는 경우에만 동작이 바뀐다(전에는 실패, 이제는 2.5초까지 기다림).

## 완료 조건

- [x] 진입점 네 곳이 import 다음 첫 문장으로 `lengthenConnectAttempts()` 를 부르는 단위 시험.
- [x] 함수 시험: 250ms 를 2500ms 로 올림, 더 긴 값은 그대로, 인자 없이 `node:net` 기본값을 바꿈.
- [x] 로컬 재현(느린 IPv4 + 막힌 IPv6): 기본값과 1000ms 는 `AggregateError` `ETIMEDOUT`, 2500ms 는 성공. Node 24 와 Electron 의 `fetch` 모두.
- [x] Electron 의 기본값을 로컬에서 잼(250ms).
- [x] 빌드한 web·worker·CLI 진입점을 띄워 값이 2500ms 인지 확인.
- [x] research 0021 과 docs/guide 에 한 줄.
