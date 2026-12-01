# TestFlight

This guide builds the iOS app for the App Store with EAS Build, uploads it to App Store Connect with EAS Submit, and shares it through TestFlight. It covers internal and external TestFlight testing. Releasing the app on the App Store is not covered yet.

Ganger does not build or upload the app when you release. A TestFlight build is a separate step you run when you choose to.

## Before you start

- Do steps 1 to 4 of [iPhone builds](mobile.md) first: EAS CLI, the Expo project, the build values, and the push key. TestFlight does not need step 5 (registering an iPhone).
- Use the same Apple Developer team that signs the desktop app, and the same `GANGER_IOS_BUNDLE_ID` as your other builds. App Store Connect, EAS credentials, and the shared keychain group all follow the bundle ID.
- You need the **Account Holder** or **Admin** role in App Store Connect to create the app record, and at least **App Manager** to upload builds and manage TestFlight.

## 1. Set the build values for production

The `production` build profile in `apps/mobile/eas.json` reads the four build values from the EAS `production` environment. Copy them from `apps/mobile/.env`, as in [step 3 of iPhone builds](mobile.md#3-set-the-build-values):

```sh
cd apps/mobile
set -a; source .env; set +a
eas env:set --environment production --name GANGER_EXPO_PROJECT_ID --value "$GANGER_EXPO_PROJECT_ID" --visibility plaintext --non-interactive
eas env:set --environment production --name GANGER_IOS_BUNDLE_ID --value "$GANGER_IOS_BUNDLE_ID" --visibility plaintext --non-interactive
eas env:set --environment production --name GANGER_APPLE_TEAM_ID --value "$GANGER_APPLE_TEAM_ID" --visibility plaintext --non-interactive
eas env:set --environment production --name GANGER_PRIVACY_POLICY_URL --value "$GANGER_PRIVACY_POLICY_URL" --visibility plaintext --non-interactive
eas env:list --environment production
```

`eas env:list` must list the four variables with the values in `.env`. When you change `.env` later, run the four `eas env:set` commands again. A production build stops if one of them is missing, and names it.

`GANGER_PRIVACY_POLICY_URL` must be the same address you enter as the Privacy Policy URL in App Store Connect (see [App Store Connect information](#app-store-connect-information)). The app shows it in Settings, where App Store Review looks for it.

## 2. Create the app in App Store Connect

In [App Store Connect](https://appstoreconnect.apple.com), open **Apps**, select **+ > New App**, and choose:

- **Platforms**: iOS.
- **Name**: the name on TestFlight and the App Store. It must be unique on the App Store, so `Ganger` may be taken; pick another name if it is.
- **Primary language**: Korean. The app's screens are in Korean.
- **Bundle ID**: your `GANGER_IOS_BUNDLE_ID`, for example `com.example.ganger`. If it is not in the list yet, run the first production build (step 4) and come back: EAS registers the bundle ID in your Apple team when it creates the signing credentials.
- **SKU**: any value you like, for example `ganger-ios`.

You can skip this step and let `eas submit` create the app (step 5). Creating it here lets you choose the name and language yourself.

## 3. Version and build number

The app's version follows the version of the repository: `app.config.ts` reads `version` from the root `package.json`, the file that **Prepare release** changes ([Releasing](../releasing.md)). A release candidate such as `0.9.0-rc.1` becomes version `0.9.0`, because iOS accepts only numbers.

So build after the release you want to ship: merge the release pull request, update your checkout to that version, then build. To check the version a build gets:

```sh
npx expo config --type public --json
```

The build number is separate. EAS keeps it on its servers (`"appVersionSource": "remote"` in `eas.json`) and the `production` profile adds one to it for every build (`"autoIncrement": true`), so every upload has a new build number even when the version stays the same. The `production` profile is not part of the release version files (`scripts/release-version.ts`), and the server bundle does not contain the app.

## 4. Build

```sh
set -a; source .env; set +a
eas build --profile production --platform ios
```

The `production` profile makes a store build (`"distribution": "store"`) with the release settings of a preview build: push notifications through the APNs production environment, HTTPS only, and no dev server. The first production build asks to sign in to your Apple account and creates a distribution certificate and App Store provisioning profiles for the app and its notification extension. It uses the push key from step 4 of iPhone builds, because EAS keeps iOS credentials per bundle ID.

Export compliance is already answered: `app.json` sets `ITSAppUsesNonExemptEncryption` to `false`, because the app uses only the encryption built into iOS (HTTPS and the keychain). App Store Connect does not ask about it for each build.

## 5. Upload to App Store Connect

```sh
eas submit --platform ios --profile production --latest
```

`--latest` uploads your most recent iOS build. Leave it out to pick a build from a list.

The `submit.production` profile in `eas.json` is empty on purpose: the App Store Connect app ID (`ascAppId`), your Apple ID, and your team ID are account values and stay out of the repository. Run `eas submit` in an interactive shell, and it finds them:

- Without `ascAppId`, EAS Submit signs in to your Apple account, looks for the App Store Connect app with your bundle ID, and creates it if it does not exist ([EAS CLI: `IosSubmitCommand`](https://github.com/expo/eas-cli/blob/main/packages/eas-cli/src/submit/ios/IosSubmitCommand.ts), [expo.fyi/asc-app-id](https://expo.fyi/asc-app-id)).
- To upload, EAS uses an App Store Connect API key. The first time, it offers to create one in your team and keeps it in your EAS credentials for the app, like the push key. Later uploads use that key ([Expo: submit to the Apple App Store](https://docs.expo.dev/submit/ios/)). To see or replace it, run `eas credentials --platform ios`.
- `eas submit --non-interactive` stops without `ascAppId`. Do not add it to `eas.json` in a shared repository; run the upload yourself instead.

When the upload finishes, App Store Connect processes the build. It appears under **TestFlight** after a few minutes, and Apple emails you when it is ready.

## 6. Share it on TestFlight

TestFlight has two kinds of testers.

|                     | Internal testing                                                  | External testing                                             |
| ------------------- | ----------------------------------------------------------------- | ------------------------------------------------------------ |
| Who                 | Up to 100 people on your App Store Connect team                   | Up to 10,000 people, by email or a public link               |
| Beta App Review     | Not needed                                                        | Needed for the first build of each version                   |
| When testers get it | As soon as the build is processed                                 | After the review passes                                      |
| Set up              | **TestFlight > Internal Testing**: add a group and add your users | **TestFlight > External Testing**: add a group, then a build |

To add the uploaded build to internal groups right away, pass them to `eas submit` with `--groups`.

Before you add a build to an external group, fill in **TestFlight > Test Information**: the beta app description, a feedback email, the contact details for the reviewer, and the review notes below. **Sign-in required** stays off: the app has no account to sign in to.

Testers install the **TestFlight** app, accept the invitation, and install Ganger from there. Then they connect it to their own server as in [step 8 of iPhone builds](mobile.md#8-connect-to-your-server-over-https).

A TestFlight build and a development or preview build share the bundle ID, so installing one replaces the other on an iPhone, as described in [iPhone builds](mobile.md#development-build-or-preview-build).

## App Store Connect information

| Field                                    | Value                                                                                                                 |
| ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Privacy Policy URL (**App Information**) | The [privacy policy](../privacy.md) on GitHub, for example `https://github.com/acme/ganger/blob/main/docs/privacy.md` |
| Support URL                              | The repository's GitHub Issues, for example `https://github.com/acme/ganger/issues`                                   |
| **App Privacy**                          | **Data Not Collected** (see below)                                                                                    |
| Export compliance                        | Already declared in `app.json` (`ITSAppUsesNonExemptEncryption` is `false`)                                           |

Use the URLs of the repository you build from.

**App Privacy** asks what data you, the developer, and your partners collect. The app sends data only to the Ganger server each user runs and connects to, and to Expo's push service and Apple only to deliver that server's notifications; the [privacy policy](../privacy.md) lists exactly what goes where. You run no server for the app and receive none of that data, so **Data Not Collected** fits. Registering for push sends the APNs token and an installation ID to Expo under your Expo project. If you count that as data your partner keeps, answer **Identifiers > Device ID**, used for **App Functionality** and not linked to the user, instead. If you change the app to send data anywhere else, answer again.

## Review notes

External testing goes through Beta App Review, and the reviewer cannot reach a Ganger server. The app has a demo mode with sample data for that. Paste this into **Review Notes** in **Test Information** and change it if your build differs:

```text
Ganger is a client for a self-hosted Ganger server that the user runs on their own Mac. It connects to that server by scanning a QR code shown in the server's Settings, so it has no account and no sign-in.

To review the app without a server, use the built-in demo mode:
1. Open the app. The first screen is "맥의 Ganger와 연결해요" (Connect to Ganger on your Mac).
2. Tap the small underlined link at the very bottom, "서버 없이 둘러보기" (Explore without a server), below the "QR 읽기" (Scan QR) and "코드 붙여 넣어 연결" (Paste code to connect) buttons.
3. The app shows every screen with sample data: the Dashboard of runs, run details, Runners, and Settings (gear icon at the top right).
4. Actions such as answering a question show "데모 모드" (demo mode) and send nothing.
5. To leave demo mode, open Settings and tap "데모 끝내기" (End demo).

The app is in Korean. The camera is used only to scan the connection QR code. Push notifications come from the user's own server and need a connection, so they cannot be tried in demo mode.
```

## Minimum server version

Testers may run an older or newer Ganger server than the app was built with. The app checks this through contract versions in `packages/api/src/contract.ts`, not through release versions:

- The server sends its contract version (`CONTRACT_VERSION`) and the oldest app contract it accepts (`MIN_CLIENT_CONTRACT_VERSION`, sent as `minClientContractVersion`) with every response.
- The app has its own contract version (`APP_CONTRACT_VERSION`, the same number when the app was built) and the oldest server contract it needs (`MIN_SERVER_CONTRACT_VERSION`).
- They work together when the server's contract version is at least the app's `MIN_SERVER_CONTRACT_VERSION` and the app's contract version is at least the server's `MIN_CLIENT_CONTRACT_VERSION`. Otherwise the app asks to update the app or the server, keeps the last data it showed, and turns off actions.

Raise the numbers in the change that changes the mobile API, not at release time:

- Adding to the API (a new field or endpoint that older apps can ignore): raise `CONTRACT_VERSION`.
- Removing something from the API or changing what it means: raise `CONTRACT_VERSION` and raise `MIN_CLIENT_CONTRACT_VERSION` to the new number, so older apps ask to be updated.
- When the app starts to need something a server added: raise `MIN_SERVER_CONTRACT_VERSION` to the contract version of the first server that has it, so older servers ask to be updated.

Before you upload a build, check `MIN_SERVER_CONTRACT_VERSION` against the servers your testers run. If it went up since the last TestFlight build, tell testers to update the Ganger server first.

## Out of scope

Releasing the app on the App Store (store listing, screenshots, App Review for release) is not covered here yet. Before you do, note that a release candidate and its final release share one app version (`0.9.0-rc.1` and `0.9.0` are both `0.9.0`). Once a version is live on the App Store, App Store Connect accepts no more builds with that version.
