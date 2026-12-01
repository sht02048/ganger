# 0022 모바일 앱 App Store 출시 조사

Linear `GAN-10` 의 조사다. TestFlight 외부 테스트를 거치지 않고 iOS 앱을 App Store 에 바로 낼 때 필요한 것을 Apple·Expo 1차 문서와 `apps/mobile` 코드로 확인했다(2026-12-01). 1차 출처로 확인하지 못한 것은 **미확인**으로 적었다.

## 요약

- TestFlight 를 건너뛰고 바로 심사에 낼 수 있다. 빌드·업로드(`eas build --profile production`, `eas submit`)는 같고, App Store 탭의 버전 페이지를 채워 제출한다.
- 코드에서 업로드를 막는 문제는 찾지 못했다. 심사에서 걸릴 수 있는 것(아래 표의 「심사」)은 앱 안 개인정보 처리방침 링크가 없는 것(5.1.1(i))과 데모 모드의 외부 링크·표시였다. GAN-11에서 고쳤다(7절).
- App Store Connect 쪽에서 운영자가 정할 것이 셋 있다: App Privacy 답(푸시 토큰), EU DSA 트레이더 여부, 한국 컴플라이언스 정보. 그 밖에 콘텐츠 권리, 중국 본토 판매 여부, 연령 등급 새 질문에 답한다(2절).
- 가장 큰 반려 위험은 2.1(심사자가 서버 없이 기능을 확인할 수 없음)이다. 데모 모드, 심사 메모, 데모 화면 녹화로 대비한다.

## 1. 빌드 요건

| 항목             | 요건                                                                     | Ganger                                                                                                                                                                                          |
| ---------------- | ------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Xcode·SDK        | 2026-04-28 부터 Xcode 26 이상, iOS 26 SDK. 2027-04 부터 iOS 27 SDK(확인) | Expo SDK 58 은 Xcode 26.4 이상을 요구한다. EAS `sdk-58` 이미지는 Xcode 27.1(문서상 RC)이다                                                                                                      |
| 최소 iOS         | 업로드 대상 iOS 13 이상                                                  | Expo 모듈 podspec 이 16.4 를 요구한다. NSE 는 16.0                                                                                                                                              |
| 수출 규정        | `ITSAppUsesNonExemptEncryption`                                          | `app.json` 에 `false`(GAN-8). 앱 암호는 `expo-crypto` 의 UUID·해시뿐이다                                                                                                                        |
| Privacy Manifest | 2024-05-01 부터 Required Reason API 사유 필수                            | 앱 자체 `ios.privacyManifests` 없음. react-native·expo-constants·expo-notifications·expo-task-manager·expo-file-system 이 자기 매니페스트를 싣는다. 업로드 뒤 Apple 메일로 빠진 사유를 확인한다 |

출처: [Upcoming requirements](https://developer.apple.com/news/upcoming-requirements/), [iOS 27 SDK 요건 공지(2026-09-09)](https://developer.apple.com/news/?id=k1mtkt1k), [Submitting](https://developer.apple.com/app-store/submitting/), [Expo SDK versions](https://docs.expo.dev/versions/latest/), [EAS infrastructure](https://docs.expo.dev/build-reference/infrastructure/), [Expo: Apple privacy](https://docs.expo.dev/guides/apple-privacy/).

## 2. App Store Connect 메타데이터

| 항목                  | 요건                                                                                          | Ganger                                                                                                                                                                 |
| --------------------- | --------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 이름                  | 2~30자, 고유                                                                                  | `Ganger`. 상표 충돌 검색은 하지 않았다                                                                                                                                 |
| 부제                  | 30자                                                                                          | 선택                                                                                                                                                                   |
| 설명                  | 필수, 4,000자                                                                                 | 한국어                                                                                                                                                                 |
| 키워드                | 필수, 100바이트                                                                               | 한글은 바이트를 많이 쓴다                                                                                                                                              |
| 지원 URL              | 필수                                                                                          | 저장소 GitHub Issues                                                                                                                                                   |
| 개인정보 처리방침 URL | 필수                                                                                          | `docs/privacy.md` 의 GitHub 주소                                                                                                                                       |
| 저작권                | 필수                                                                                          | `2026 <이름>`                                                                                                                                                          |
| 연령 등급             | 필수. 4+·9+·13+·16+·18+                                                                       | 설문을 모두 "없음"으로 답하면 4+ 로 보인다. 소셜 미디어 기능 질문이 있다. Shared Location·Dating 질문이 더해졌고 모든 앱이 2027-01-12 까지 답해야 한다(아래 날짜 차이) |
| 한국 연령 등급        | 게임물관리위원회(GRAC)가 다른 등급을 매기면 App Review 가 연락한다                            | 연락이 오면 App Information › Age Ratings 의 Republic of Korea 에 등급분류번호(RCN)를 넣고 새 버전을 낸다. 그 전에는 할 일이 없다                                      |
| 콘텐츠 권리           | 서드파티 콘텐츠를 담거나 보이는지 답한다                                                      | 사용자 자기 서버의 데이터만 보이니 "아니요"                                                                                                                            |
| 판매 지역             | 중국 본토에 있는 앱은 App Compliance 신고를 마치고 검증받아야 한다. 기존 앱은 2027-01-31 까지 | 중국 본토를 빼는 것을 권한다. 남기면 AI 생성 콘텐츠·종단간 암호 메신저가 없다고 신고한다                                                                               |
| 스크린샷              | iPhone Dynamic Island(medium) 1179×2556 또는 1206×2622 최소 1장, 최대 10장, 알파 채널 없음    | iPhone 전용이라 iPad 는 필요 없다. 연결 화면만 찍지 말고 데모 모드로 채운 화면을 찍는다(2.3.3)                                                                         |
| iPhone Duo 스크린샷   | 2027-04 부터 필수. 바깥 1398×2034, 안쪽 2007×2853                                             | 적용 범위가 Apple 문서마다 다르다(아래). 2027-04 이후 제출부터 더하고, 찍기 전에 iPhone Duo 시뮬레이터로 화면을 한 번 본다                                             |
| 심사 정보             | 이름·이메일·국제 형식 전화번호(`+82…`), 메모 4,000바이트                                      | 로그인 필요는 끈다                                                                                                                                                     |
| 출시 방식             | 수동·승인 즉시·날짜 지정                                                                      | 수동을 권한다                                                                                                                                                          |

- 연령 등급 질문 날짜가 문서마다 다르다. 공지([Upcoming: new age rating content descriptors](https://developer.apple.com/news/?id=yxkh08us))는 2026-11-16 부터, Release notes 는 2026-11-19 부터라고 적었다. 마감 2027-01-12 는 둘이 같다.
- iPhone Duo 스크린샷의 적용 범위가 다르다. Screenshot specifications 는 iOS 27.1 SDK 이상으로 빌드한 앱에 2027-04 부터 필수라고 하고, Release notes(2026-10-05)는 2027-04 부터 제출하는 모든 앱이라고 한다. EAS `sdk-58` 이미지가 Xcode 27.1 이라 어느 쪽이든 Ganger 에 해당한다.

출처: [App information](https://developer.apple.com/help/app-store-connect/reference/app-information/app-information/), [Platform version information](https://developer.apple.com/help/app-store-connect/reference/app-information/platform-version-information/), [Screenshot specifications](https://developer.apple.com/help/app-store-connect/reference/app-information/screenshot-specifications/), [Age ratings](https://developer.apple.com/help/app-store-connect/reference/app-information/age-ratings-values-and-definitions), [Set an app age rating](https://developer.apple.com/help/app-store-connect/manage-app-information/set-an-app-age-rating), [China mainland compliance](https://developer.apple.com/help/app-store-connect/manage-compliance-information/view-china-mainland-compliance-information), [Release notes](https://developer.apple.com/help/app-store-connect/release-notes/).

## 3. App Privacy

- Apple 의 "수집"은 데이터를 기기 밖으로 보내 요청 처리에 필요한 시간보다 오래 개발자나 서드파티가 볼 수 있게 하는 것이다. 기기 안에서만 쓰는 데이터는 수집이 아니다.
- 앱은 사용자가 고른 자기 서버로 기기 이름·푸시 주소·행동을 보낸다. 개발자가 볼 수 없으니 수집으로 보지 않는 것이 합리적이다(판단).
- 푸시 등록 때 `getExpoPushTokenAsync` 가 APNs 토큰과 설치 ID 를 Expo 에 보낸다. Expo 가 이를 보관하면 서드파티 수집에 해당한다. Apple 문서는 푸시 토큰을 따로 다루지 않고, Expo 의 보관 정책은 확인하지 못했다(미확인).
- 고를 수 있는 답: **Data Not Collected**, 또는 보수적으로 **Identifiers › Device ID**(App Functionality, 사용자와 연결 안 됨, 추적 안 함).

출처: [App privacy details](https://developer.apple.com/app-store/app-privacy-details/), [Expo: app stores](https://docs.expo.dev/distribution/app-stores/).

## 4. 지역 규정

### EU DSA 트레이더

- 유럽에 배포하지 않아도 트레이더인지 스스로 신고해야 한다. 신고하지 않으면 EU 스토어에서 내려가고 업데이트 제출이 막힌다.
- 트레이더면 주소·전화·이메일이 EU 제품 페이지에 공개된다. 무료·광고 없음·결제 없음 오픈소스 앱은 논트레이더로 볼 여지가 크다. 최종 판단은 운영자가 한다.
- 위치: Business › Agreements › Compliance › Digital Services Act.

출처: [DSA trader requirements](https://developer.apple.com/help/app-store-connect/manage-compliance-information/manage-european-union-digital-services-act-trader-requirements/).

### 한국

- 한국에 기반을 둔 개발자는 전자상거래법에 따라 Apple 이 신원 정보를 받는다. 개인은 이메일과 사업자등록번호가 제품 페이지에 보인다. 무료 앱이 사업자등록번호 없이 되는지는 문서에 없다(미확인).
- 위치: Business › Agreements › Compliance › Korean Law.

출처: [Korea compliance](https://developer.apple.com/help/app-store-connect/manage-compliance-information/manage-korea-compliance-information/).

### 개인 개발자 계정

- 판매자 이름으로 개인 실명이 공개된다. 데스크톱 앱 서명과 같은 계정이면 같은 이름이다.
- 무료 앱은 Paid Apps Agreement·은행·세금 정보가 필요 없다.

## 5. 심사 가이드라인 위험

| 조항            | 내용                                                                                     | Ganger                                                                                                                           |
| --------------- | ---------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| 2.1             | 완성된 앱. 로그인이 있으면 데모 계정과 켜진 백엔드, 안 되면 전체 기능을 보이는 데모 모드 | 첫 화면 맨 아래 링크 「서버 없이 둘러보기」로 서버 없이 모든 화면을 본다. 가장 큰 반려 위험이라 심사 메모와 데모 녹화로 대비한다 |
| 2.3.3           | 스크린샷은 쓰는 중인 앱                                                                  | 데모 모드 화면으로 찍는다                                                                                                        |
| 4.2, 4.2.3(i)   | 최소 기능, 다른 앱 없이 동작                                                             | 서버(데스크톱 앱)가 있어야 쓰는 앱이다. 데모 모드와 메모로 설명한다                                                              |
| 5.1.1(i)        | 처리방침 링크를 메타데이터와 **앱 안**에 둔다                                            | 설정에 「개인정보 처리방침」 링크를 두었다(`GANGER_PRIVACY_POLICY_URL`). GAN-11에서 고침                                         |
| 5.1.1(ii)       | 권한 목적 문구가 분명해야 한다                                                           | 카메라 문구 「Ganger 화면의 기기 연결 QR을 읽을 때 카메라를 써요.」(`app.json`). 마이크는 끔                                     |
| 5.1.1(iv)       | 권한을 거절한 사람에게 가능하면 다른 길을 준다                                           | 카메라 없이 「코드 붙여 넣어 연결」로 QR 내용을 붙여 넣어 연결한다. GAN-12에서 고침                                              |
| HIG Privacy     | 시스템 권한 창 앞 안내 화면에는 버튼을 하나만 둔다                                       | 알림 안내 시트는 「계속」 하나다. GAN-12에서 고침                                                                                |
| 5.1.1(v)        | 계정을 만드는 앱만 계정 삭제를 둔다                                                      | 계정이 없어 해당하지 않는다                                                                                                      |
| 4.5.4, 5.1.2(i) | 푸시가 동작 필수가 아니고 마케팅 없음                                                    | 알림은 선택이고 기능 알림이다                                                                                                    |

- iPhone 전용 앱도 iPad 에서 호환 모드로 돌고, 화면이 깨지면 반려될 수 있다고 Expo 가 적었다([Expo: app stores](https://docs.expo.dev/distribution/app-stores/)). iPad 스크린샷은 필요 없지만 iPad 시뮬레이터로 한 번 본다.
- 출처: [App Review Guidelines](https://developer.apple.com/app-store/review/guidelines/), [App Review](https://developer.apple.com/distribute/app-review/), [Account deletion](https://developer.apple.com/support/offering-account-deletion-in-your-app/), [HIG: Privacy](https://developer.apple.com/design/human-interface-guidelines/privacy).

## 6. 출시 과정

- 심사는 50% 가 24시간, 90% 가 48시간 안에 끝난다.
- 반려되면 App Store Connect 의 App Review 페이지에서 심사팀과 메시지를 주고받고 다시 낸다. 이의 제기는 제출마다 한 번 App Review Board 에 한다.
- 수동 출시면 승인 뒤 Pending Developer Release 로 머문다. 그동안 같은 빌드를 TestFlight 내부 테스트(심사 없음)로 받아 스토어 서명·APNs production 푸시를 확인하고 출시한다.
- 빌드 번호는 버전 안에서 고유해야 하고 EAS 가 올린다(`appVersionSource: remote`, `autoIncrement`). 출시한 버전 번호를 다시 쓸 수 없다는 Apple 문서는 찾지 못했다(미확인). 고칠 때는 다음 릴리스 버전으로 빌드한다.

출처: [Release options](https://developer.apple.com/help/app-store-connect/manage-your-apps-availability/select-an-app-store-version-release-option/), [Expo: app versions](https://docs.expo.dev/build-reference/app-versions/).

## 7. 코드 점검 결과

업로드를 막는 문제는 찾지 못했다. 아래는 심사·품질을 위해 고칠 것이다.

| 우선 | 항목                                                                                                                                                                          | 위치                                                                                            |
| ---- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| 심사 | 앱 안 개인정보 처리방침 링크가 없다(5.1.1(i)). GAN-11에서 고침: 설정에 링크, 주소는 `GANGER_PRIVACY_POLICY_URL`                                                               | `apps/mobile/src/settings/settings-screen.tsx`                                                  |
| 고침 | 데모 PR 링크가 `example.com` 을 Safari 로 연다. 심사자에게 깨진 링크로 보인다(2.1). GAN-11에서 고침: 데모에서는 열지 않고 안내만 보인다                                       | `apps/mobile/src/demo/data.ts`, `src/runs/run-sheets.tsx`, `src/dashboard/dashboard-screen.tsx` |
| 고침 | 대시보드에 데모라는 표시가 없다. 설정 행과 토스트에만 있다. GAN-11에서 고침: 대시보드와 화면 머리에 「데모」 칩                                                               | `apps/mobile/src/app-screens.tsx`                                                               |
| 고침 | release 빌드에서 `GANGER_*` 값이 없으면 NSE·공유 키체인 없이 조용히 빌드된다. GAN-11에서 고침: 빠진 값 이름을 담아 멈춘다                                                     | `apps/mobile/app.config.ts`                                                                     |
| 고침 | `expo-dev-client` 가 일반 의존성이라 런처 네이티브 코드가 release 에도 링크된다. GAN-11에서 확인: podspec 이 런처·메뉴를 Debug 에서만 걸어 release 에 들어가지 않아 그대로 둠 | `apps/mobile/package.json`                                                                      |
| 확인 | NSE `CFBundleVersion` 이 `ios.buildNumber ?? "1"` 이라 EAS 원격 빌드 번호와 다를 수 있다. 첫 production 빌드에서 두 Info.plist 를 비교한다                                    | `apps/mobile/plugins/with-notification-service.cjs`                                             |
| 확인 | EAS 이미지가 Xcode RC 인지. 정식 Xcode 이미지를 `eas.json` 에 적을지 정한다                                                                                                   | `apps/mobile/eas.json`                                                                          |
| 낮음 | NSE 용 빈 Privacy Manifest                                                                                                                                                    | `apps/mobile/plugins/with-notification-service.cjs`                                             |

괜찮은 것: ATS `NSAllowsArbitraryLoads: false`, QR 은 HTTPS 만, 분석·크래시·`expo-updates` 없음, 개발 자동 연결은 `__DEV__` 뒤(붙여넣기 연결은 GAN-12 부터 release 에도 있다), `aps-environment`·`remote-notification`·키체인 그룹·데이터 보호는 모두 쓰임이 있다, 아이콘은 1024 알파 없음(`app-icon.test.ts`), 한국어 화면의 영어 상태 이름(Question, Failed 등)은 ADR 0010 규칙 1 대로다.

## 8. 할 일 순서

1. 코드: 앱 안 처리방침 링크, 데모 외부 링크 막기, 데모 표시, release 값 검사, `expo-dev-client` 확인(GAN-11). 카메라 없이 연결하기, 알림 안내 버튼 하나(GAN-12).
2. 문서: `docs/guide/mobile-app-store.md`(옛 `mobile-testflight.md`)에 App Store 출시 절(메타데이터, 스크린샷 찍기, 심사 메모, 반려 대응, 수동 출시 뒤 내부 테스트 확인)을 더한다(GAN-10).
3. 운영자: App Privacy 답, DSA 트레이더 신고, 한국 컴플라이언스, 연령 등급(소셜 미디어·Shared Location·Dating 질문, 한국 등급은 연락이 올 때), 콘텐츠 권리, 판매 지역(중국 본토 빼기, 2027-01-31), 스크린샷(2027-04 부터 iPhone Duo 포함), 심사 메모, 국제 형식 전화번호.
4. 첫 production 빌드 뒤: Apple 메일의 Privacy Manifest 지적, NSE 빌드 번호, iPad 호환 화면을 확인한다.

## 참고 자료

서드파티 점검 목록 [mjmirza/app-store-compliance](https://github.com/mjmirza/app-store-compliance)와 견주어 빠진 항목을 찾았다. 이 문서에 옮긴 항목은 모두 위에 적은 Apple·Expo 1차 문서로 다시 확인했다.
