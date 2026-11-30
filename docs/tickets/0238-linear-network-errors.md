---
status: done
blocked_by: []
---

# 0238 서버 Mac 에서 Linear 요청이 시간마다 5~15번 network 오류로 실패한다

## 배경

- 운영자 서버(v0.7.1 데스크톱)의 로그에 `LinearTrackerError: adapter error: network kind=network` 가 하루 내내 시간마다 5~15번 났다(코디네이터 확인 2026-11-30). 대부분 바로 할당 라벨 읽기(`auto_assign.list_labeled_failed`)이고, 런 결과 코멘트(`run.result_comment_failed`), 대기 런의 선행 티켓 읽기(`run.blockers_read_failed`)도 있었다.
- 같은 서버에서 `curl` 로는 Linear 응답까지 2~6초(그중 TLS 까지 1.5~2초) 걸려 닿았다. 30초 제한(`REQUEST_TIMEOUT_MS`)에 닿을 만큼은 아니어서 원인을 몰랐다.

## 조사

[research 0021](../research/0021-linear-network-errors.md). 실패의 거의 전부가 Node happy eyeballs 의 `AggregateError ETIMEDOUT` 이었다. IPv6 경로가 없는 서버에서 IPv4 연결이 250ms 를 넘으면, 연결 시도가 0.5초 만에 실패로 끝난다. 로컬에서 같은 오류를 재현했다.

## 결정

- `LinearClient.request` 가 연결 단계 실패(요청이 나가지 않음)는 조회·쓰기 모두, 연결 뒤 끊김과 5xx 는 조회만 0.5초·1.5초 기다려 두 번 다시 시도한다.
- 30초 타임아웃, unauthorized, rate-limited, not-found, `LinearApiError` 는 다시 시도하지 않는다.
- 쓰기를 연결 뒤 실패에서 다시 보내지 않는 까닭: Linear 가 이미 적용했는지 알 수 없고 `commentCreate` 는 두 번 받으면 코멘트를 두 개 단다. 런 결과 코멘트는 worker 가 다음 바퀴에 런 ID 로 기존 코멘트를 먼저 찾고 다시 달아, 빠지지 않고 중복되지도 않는다.
- `fetch` 오류의 원인 코드는 이미 JSON 로그의 `err.cause` 에 남는다. 5xx 만 HTTP 상태가 빠져, 그 상태를 오류의 `cause` 로도 넘긴다.
- 쿼리 문자열이 `query` 로 시작할 때만 조회로 본다. 모르는 모양은 쓰기로 다뤄 다시 보내지 않는다.

## 고칠 파일

- `packages/tracker-linear/src/client.ts`: 다시 시도, `failedBeforeSending`.
- `packages/tracker-linear/src/tracker.ts`: `retryDelaysMs` 를 client 로 넘김.
- 시험: `packages/tracker-linear/src/client.test.ts`, `tracker.test.ts`(기존 시험은 다시 시도 없이 돈다).

## 머지 위험

- two-way: 저장 형식을 바꾸지 않는다. 되돌리면 다시 시도만 없어진다.
- blast radius: 작음. Linear 요청이 실패할 때만 동작이 바뀌고, 운영자 서버의 실패(0.5초 안에 나는 연결 실패)에서는 한 요청이 2초쯤 더 걸린다. 늦게 나는 실패가 세 번 겹치면 한 요청이 최대 약 92초 걸릴 수 있다(research 0021 「근거」).

## 후속 후보

research 0021 「후속 티켓 후보」: 서버 프로세스의 연결 시도 시간(`autoSelectFamilyAttemptTimeout`) 늘리기, `ganger logs` 사람용 줄에 원인 보이기, 30초 타임아웃 2건 다시 보기, 다시 시도의 시간 상한, 쓰기 판정을 명시 인자로.

## 완료 조건

- [x] network 분류와 로그에 남는 원인을 조사 문서에 적음.
- [x] 로컬 재현: 연결 끊김, 응답 전 닫힘, 본문 중간 끊김, 연결 거절, DNS, 연결 제한, 느린 응답, keep-alive 닫힘, happy eyeballs.
- [x] 운영자 서버 확인 명령과 결과(환경 값 없이).
- [x] 단위 시험: 조회 다시 시도(연결 단계, 끊김, 5xx, 세 번 실패), 타임아웃 다시 시도 안 함, 쓰기는 연결 단계만 다시 시도, 인증·요청 제한 다시 시도 안 함, `query` 로 시작하지 않으면 쓰기로 다룸, 5xx 의 HTTP 상태를 원인으로 남김, 기다림, 실제 `fetch` 오류로 연결 단계 가르기.
