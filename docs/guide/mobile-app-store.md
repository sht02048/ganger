# TestFlight and the App Store

This guide builds the iOS app for the App Store with EAS Build, uploads it to App Store Connect with EAS Submit, and shares it through TestFlight or releases it on the App Store. Steps 1 to 5 are the same for both. Step 6 covers TestFlight. [Release on the App Store](#release-on-the-app-store) covers the first App Store submission, and you can go there straight from step 5 without external TestFlight testing. [Ship a change with EAS Update](#ship-a-change-with-eas-update) covers changes that need no new build.

A stable release (a `vX.Y.Z` tag) ships the iOS app too, once you set up the `mobile-release` environment: the Release workflow publishes an EAS Update when a store build with the same native code exists, and otherwise makes a new store build and uploads it to App Store Connect. Submitting for App Review stays manual. See [Ship with a release](#ship-with-a-release). You can still run every step below by hand.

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

The build also turns on EAS Update: `app.config.ts` points the app at `https://u.expo.dev/<GANGER_EXPO_PROJECT_ID>`, sets the runtime version with the `fingerprint` policy, and the `production` profile puts the build on the `production` channel (`preview` builds use the `preview` channel). See [Ship a change with EAS Update](#ship-a-change-with-eas-update). The first build with EAS Update goes through App Review like any other build.

Export compliance is already answered: `app.json` sets `ITSAppUsesNonExemptEncryption` to `false`, because the app uses only the encryption built into iOS (HTTPS and the keychain). App Store Connect does not ask about it for each build.

## 5. Upload to App Store Connect

```sh
eas submit --platform ios --profile production --latest
```

`--latest` uploads your most recent iOS build. Leave it out to pick a build from a list.

The `submit.production` profile in `eas.json` is empty on purpose: the App Store Connect app ID (`ascAppId`), your Apple ID, and your team ID are account values and stay out of the repository. Run `eas submit` in an interactive shell, and it finds them:

- Without `ascAppId`, EAS Submit signs in to your Apple account, looks for the App Store Connect app with your bundle ID, and creates it if it does not exist ([EAS CLI: `IosSubmitCommand`](https://github.com/expo/eas-cli/blob/main/packages/eas-cli/src/submit/ios/IosSubmitCommand.ts), [expo.fyi/asc-app-id](https://expo.fyi/asc-app-id)).
- To upload, EAS uses an App Store Connect API key. The first time, it offers to create one in your team and keeps it in your EAS credentials for the app, like the push key. Later uploads use that key ([Expo: submit to the Apple App Store](https://docs.expo.dev/submit/ios/)). To see or replace it, run `eas credentials --platform ios`.
- `eas submit --non-interactive` stops without `ascAppId`. Do not add it to `eas.json` in a shared repository; run the upload yourself instead. The Release workflow adds it to its own copy of `eas.json` from the `ASC_APP_ID` secret while it runs ([Ship with a release](#ship-with-a-release)).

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

## Ship with a release

When a stable tag such as `v1.2.0` starts **Release** ([Releasing](../releasing.md)), its `mobile` job ships the iOS app from the tagged commit:

1. It computes the iOS fingerprint of the tagged commit with the EAS `production` environment and `GANGER_MOBILE_BUILD=release`, the same values the `production` build profile uses, so it is the same hash EAS records for a production build.
2. It looks for a `production` build of the app with that fingerprint that is a finished store build.
3. If there is one, it publishes an EAS Update to the `production` channel with the tag as the message, as in [Publish](#publish). Users of that store build get the change without App Review. Keep such releases to what [may go out as an update](#what-may-go-out-as-an-update).
4. If there is none, the native code changed since the last store build. It makes a new store build (`eas build --profile production --auto-submit`), and EAS uploads it to App Store Connect when the build finishes. Then submit it for review yourself, as in [Release on the App Store](#release-on-the-app-store).

The job summary of the run shows the path it took, the fingerprint, the builds it compared, and a link to the update group or the build. Release candidates (`v1.2.0-rc.1`) do not ship the app. The job does not hold up the desktop release: if it fails, the GitHub Release is still created, and you can publish the update or build by hand.

### Set up the `mobile-release` environment

Without it, the `mobile` job writes the notice 「모바일 배포 건너뜀: 비밀값 없음」 with the missing names and ends without failing, so forks and self-hosted copies release the desktop app as before.

1. Do steps 1 to 5 above once by hand, so the EAS `production` environment has the four build values, EAS has the distribution certificate, the provisioning profiles, and the App Store Connect API key, and the app exists in App Store Connect.
2. Check that EAS keeps an App Store Connect API key for the app. Run this, choose the `production` build profile, and open the App Store Connect API key menu; a key must be set for EAS Submit. If none is, let EAS create one there:

   ```sh
   cd apps/mobile
   set -a; source .env; set +a
   eas credentials --platform ios
   ```

3. Find the app's Apple ID in App Store Connect under **App Information > General Information > Apple ID** (a number such as `1234567890`). This is `ascAppId`.
4. Create an Expo access token for the account that owns the project: on [expo.dev](https://expo.dev), open **Account settings > Access tokens**, and create a robot user token with the **Developer** role, or a personal access token.
5. Create the `mobile-release` environment, allow only `v*` tags to use it, and store the values. Replace `OWNER/REPO` with your repository:

   ```sh
   gh api --method PUT repos/OWNER/REPO/environments/mobile-release \
     -F 'deployment_branch_policy[protected_branches]=false' \
     -F 'deployment_branch_policy[custom_branch_policies]=true'
   gh api --method POST repos/OWNER/REPO/environments/mobile-release/deployment-branch-policies \
     -f name='v*' -f type=tag
   gh secret set EXPO_TOKEN --env mobile-release --repo OWNER/REPO
   gh secret set ASC_APP_ID --env mobile-release --repo OWNER/REPO --body <apple-id>
   gh variable set GANGER_EXPO_PROJECT_ID --env mobile-release --repo OWNER/REPO --body "$GANGER_EXPO_PROJECT_ID"
   ```

`GANGER_EXPO_PROJECT_ID` is a variable, not a secret: EAS CLI needs the project ID to read the other build values from the EAS `production` environment.

## Release on the App Store

You can submit a build for App Store release without external TestFlight testing. Steps 1 to 5 are the same: build with the `production` profile and upload with `eas submit`. Then, in App Store Connect, open your app's **App Store** tab and the version page under **iOS App** (for example **1.0 Prepare for Submission**). Fill in the version page and the pages below, choose the build under **Build**, then select **Add for Review** and submit.

### Store information

Some fields are on the version page and some are on **App Information** or **Pricing and Availability**. Write the store text in Korean, the app's primary language.

| Field                                       | Rule                                        | What to enter                                                                                                                         |
| ------------------------------------------- | ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| Name (**App Information**)                  | 2 to 30 characters, unique on the App Store | `Ganger`, or another name if it is taken                                                                                              |
| Subtitle (**App Information**)              | Up to 30 characters, optional               | One line on what the app does                                                                                                         |
| Description                                 | Required, up to 4,000 characters            | What the app shows, and that it needs a Ganger server on your Mac (see [Store wording](#store-wording))                               |
| Keywords                                    | Required, up to 100 bytes                   | Korean takes 3 bytes per character, so about 30 Korean characters fill it. Leave out the app name and other apps' or companies' names |
| Promotional text                            | Up to 170 characters, optional              | You can change it later without a new submission                                                                                      |
| Support URL                                 | Required                                    | The repository's GitHub Issues, for example `https://github.com/acme/ganger/issues`                                                   |
| Privacy Policy URL (**App Information**)    | Required for iOS apps                       | The same address as `GANGER_PRIVACY_POLICY_URL`, for example `https://github.com/acme/ganger/blob/main/docs/privacy.md`               |
| Copyright                                   | Required, the year and then the owner       | For example `2026 Acme`. App Store Connect adds the © symbol                                                                          |
| Category (**App Information**)              | Primary required                            | **Developer Tools** or **Productivity**                                                                                               |
| Content Rights (**App Information**)        | Whether the app shows third-party content   | **No**. The app shows only data from the user's own server                                                                            |
| Age Rating (**App Information**)            | Required questionnaire                      | See [Age rating](#age-rating)                                                                                                         |
| Price (**Pricing and Availability**)        |                                             | Free. A free app needs no Paid Apps Agreement, bank, or tax information                                                               |
| Availability (**Pricing and Availability**) | Countries and regions                       | We recommend removing China mainland (see below)                                                                                      |

Sources: [App information](https://developer.apple.com/help/app-store-connect/reference/app-information/app-information/), [Platform version information](https://developer.apple.com/help/app-store-connect/reference/app-information/platform-version-information/).

**China mainland.** Every app available in China mainland must complete the declarations on the **App Compliance** page, and existing apps that have not completed and verified them by January 31, 2027 are no longer available there ([China mainland compliance](https://developer.apple.com/help/app-store-connect/manage-compliance-information/view-china-mainland-compliance-information)). Removing China mainland from **Availability** avoids this. If you keep it, complete both declarations: Ganger has no AI-generated content and no end-to-end encrypted messaging.

### Age rating

In **App Information > Age Rating**, answer the questionnaire. Ganger has no user-generated content, messaging, social media, web browsing, shared location, dating, or mature content, so every answer is **No** or **None**, and the result is likely **4+**. Check the rating App Store Connect shows before you save.

The questionnaire has new questions:

- Social media features.
- **Shared Location** and **Dating and Relationships**. Every app must answer them by January 12, 2027, even without an update ([Upcoming: new age rating content descriptors](https://developer.apple.com/news/?id=yxkh08us), [release notes](https://developer.apple.com/help/app-store-connect/release-notes/)).

For Korea, App Review may contact you if Korea's Games Rating and Administration Committee (GRAC) issues a different rating. Then you add its Rating Classification Number next to **Republic of Korea** under **Age Ratings** and submit a new version ([Set an app age rating](https://developer.apple.com/help/app-store-connect/manage-app-information/set-an-app-age-rating)). Until then you do not need to do anything for Korea.

Every question is defined in [Age ratings values and definitions](https://developer.apple.com/help/app-store-connect/reference/app-information/age-ratings-values-and-definitions).

### Screenshots

| Rule          | Value                                                                                   |
| ------------- | --------------------------------------------------------------------------------------- |
| Required size | iPhone **Dynamic Island (medium display)**: 1206 × 2622 or 1179 × 2556 pixels, portrait |
| Count         | 1 to 10                                                                                 |
| Format        | `.png`, `.jpg`, or `.jpeg`, with no alpha channel                                       |
| iPad          | Not needed. The app is iPhone only (`supportsTablet` is `false` in `app.json`)          |

Guideline 2.3.3 asks for screenshots of the app in use, not only a start or sign-in screen. Take them in demo mode: tap **서버 없이 둘러보기** (explore without a server) on the first screen, then capture the Dashboard, a run's details, Runners, and Settings. Demo mode shows sample data built into the app and needs no server. In the iOS Simulator, **File > Save Screen** saves a screenshot at the device's full size.

From April 2027, Apple may require iPhone Duo screenshots for your submission. The [screenshot specifications](https://developer.apple.com/help/app-store-connect/reference/app-information/screenshot-specifications/) require them for apps built with the iOS 27.1 SDK or later, and the EAS `sdk-58` image uses Xcode 27.1, which Expo's page marks as a release candidate ([EAS infrastructure](https://docs.expo.dev/build-reference/infrastructure/)). The October 5, 2026 entry in the [release notes](https://developer.apple.com/help/app-store-connect/release-notes/) says any app submitted from April 2027. Either way, plan to add them for a submission from April 2027, and check the app on an iPhone Duo simulator before you take them.

### Store wording

Guideline 2.2 keeps demos, betas, and trial versions off the App Store. Do not describe the app as a demo, test, or beta in the name, subtitle, description, keywords, or screenshots. Describe it as what it is: the iPhone app for a Ganger server you run on your Mac. Mentioning the in-app demo mode, as a way to look around before you connect, is fine.

### App Privacy

Answer **App Privacy** as described in [App Store Connect information](#app-store-connect-information): **Data Not Collected**, or **Identifiers > Device ID**, used for **App Functionality** and not linked to the user.

### Compliance

Open **Business > Agreements > Compliance**.

| Item                      | What to do                                                                                                                                                                                                                                                                                            |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Digital Services Act (EU) | Declare whether you are a trader. This is required even if you do not distribute in the EU; without it, the app is removed from EU storefronts. A trader's address, phone number, and email are shown on the EU product page. If you have no commercial activity, you may be a non-trader. You decide |
| Korea                     | Developers based in Korea provide identity information under the Korean e-commerce act. Apple's page does not say what a free app needs, so enter what App Store Connect asks for                                                                                                                     |

Sources: [DSA trader requirements](https://developer.apple.com/help/app-store-connect/manage-compliance-information/manage-european-union-digital-services-act-trader-requirements/), [Korea compliance](https://developer.apple.com/help/app-store-connect/manage-compliance-information/manage-korea-compliance-information/).

### App Review Information

On the version page, under **App Review Information**:

- **Sign-in required**: off. The app has no accounts.
- **Contact information**: a name, an email, and a phone number in international format with `+` and the country code, for example `+82 10 0000 0000`. The field does not accept numbers only.
- **Notes**: the [review notes](#review-notes) below. The field holds up to 4,000 bytes.
- **Attachment** (optional): a short screen recording of the app in demo mode.

The most likely rejection is guideline 2.1: the reviewer cannot use a Ganger server and so cannot see what the app does. Demo mode, the notes, and the recording are there for that.

Sources: [Platform version information](https://developer.apple.com/help/app-store-connect/reference/app-information/platform-version-information/), [App Review Guidelines](https://developer.apple.com/app-store/review/guidelines/).

### Release option

Under **App Store Version Release**, choose **Manually release this version**. After approval, the version waits in **Pending Developer Release**. Use that time to check the build that will ship:

1. In **TestFlight > Internal Testing**, add the same build to an internal group. Internal testing needs no review.
2. Install it from TestFlight on a real iPhone and connect it to your server.
3. Check that the app opens (store signing) and that a notification from your server arrives, also on a locked phone (APNs production environment).
4. Back on the version page, select **Release This Version**.

Source: [Release options](https://developer.apple.com/help/app-store-connect/manage-your-apps-availability/select-an-app-store-version-release-option/).

### After you submit

- **Privacy manifest email.** After an upload, Apple may email you about privacy manifest problems, such as a Required Reason API used without a reason. Add the missing entries to `ios.privacyManifests` in the app configuration and build again ([Expo: Apple privacy](https://docs.expo.dev/guides/apple-privacy/)).
- **Review time.** Most reviews finish within 24 to 48 hours ([App Review](https://developer.apple.com/distribute/app-review/)).
- **Rejection.** Answer App Review in App Store Connect, in the messages on the app's **App Review** page, fix what they found, and submit again. If you disagree, you can appeal once per submission to the App Review Board. For a 2.1 rejection (the reviewer could not use a server), point to demo mode and the review notes, and attach a demo-mode recording.

### Versions

The app version follows the root `package.json` version, as in [step 3](#3-version-and-build-number), and EAS gives each upload a new build number. A release candidate and its final release share one app version (`0.9.0-rc.1` and `0.9.0` are both `0.9.0`).

Each App Store release is its own version in App Store Connect. Apple's help pages we checked do not say whether a version number already released on the App Store can take a new build, so do not count on it. Before you build the next store update, release a new Ganger version with **Prepare release** ([Releasing](../releasing.md)), update your checkout to it, and build from that.

## Ship a change with EAS Update

An installed release build (preview, TestFlight, or App Store) checks for an update when it starts. An update replaces only the JavaScript and the assets, so a change to them reaches users without a new build or App Review. A change to native code still needs a new build and a review. Development builds (`GANGER_MOBILE_BUILD=development`) never take updates; they load JavaScript from Metro.

### Choose: update or new build

The runtime version decides. With the `fingerprint` policy it is a hash of the native parts of the app: native libraries, config plugins, and the app configuration. An installed build takes only updates with its own runtime version, so an update can never reach a build whose native code does not match it.

- **Only JavaScript or assets changed** (screens, wording, logic in `apps/mobile/src` or `packages/*`): publish an update.
- **Native code changed**: build, upload, and submit for review again, as in steps 4 and 5 and [Release on the App Store](#release-on-the-app-store). This includes adding or upgrading a library with native code, a new permission or `infoPlist` entry, a change to the notification extension (`apps/mobile/ios-extension`, `apps/mobile/plugins`), a new config plugin, and an Expo SDK upgrade.

When you are not sure, compare fingerprints. Find the ID of the build your users have (`eas build:list --platform ios --profile production`), then compare it with your checkout and the `production` environment:

```sh
cd apps/mobile
set -a; source .env; set +a
eas fingerprint:compare --build-id <BUILD-ID> --environment production
```

If the fingerprints match, an update reaches that build. If they differ, the command lists what changed; make a new build. To print the local fingerprint without EAS, run `npx expo-updates fingerprint:generate --platform ios` with the production values in your shell. A release version from **Prepare release** alone does not change the fingerprint: the app version is left out of it.

### Publish

```sh
cd apps/mobile
set -a; source .env; set +a
eas update --channel production --environment production --platform ios --message "<what changed>"
```

`--environment production` builds the update with the same EAS variables as the production build, so the runtime version matches. Without it, or with different values, the runtime version differs and no build takes the update.

To try an update first, publish it to the `preview` channel with `--environment preview` and open a preview build. A release build downloads an update in the background and runs it on the next launch, so close the app fully and open it again, up to twice, before you expect to see the change.

To take an update back, publish the previous commit again, or run `eas update:rollback` ([Expo: rollbacks](https://docs.expo.dev/eas-update/rollbacks/)).

### What may go out as an update

Apple allows downloaded JavaScript only when it does not change the app's purpose: [App Review Guideline 2.5.2](https://developer.apple.com/app-store/review/guidelines/#software-requirements) and section 3.3.1(B) of the [Apple Developer Program License Agreement](https://developer.apple.com/support/terms/apple-developer-program-license-agreement/). Keep updates to fixes and changes inside what App Review saw: wording, layout, bug fixes, and improvements to the existing screens. Do not ship as an update a change that gives the app a new purpose or a feature outside its App Store description, or that would change your review notes or App Privacy answers. Make a new build and send it to App Review instead.

Sources: [Expo: EAS Update](https://docs.expo.dev/eas-update/getting-started/), [Expo: runtime versions](https://docs.expo.dev/eas-update/runtime-versions/).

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

External TestFlight testing goes through Beta App Review and an App Store release goes through App Review. Neither reviewer can reach a Ganger server. The app has a demo mode with sample data for that. Paste this into **Review Notes** in **TestFlight > Test Information**, or into **Notes** under **App Review Information** on the App Store version page, and change it if your build differs:

```text
Ganger is a client for a self-hosted Ganger server that the user runs on their own Mac. The app has no accounts and no sign-in. It connects to the user's server with a one-time code shown as a QR code in the server's Settings.

The first screen, "맥의 Ganger와 연결해요" (Connect to Ganger on your Mac), shows three steps and two ways to connect: "QR 읽기" (Scan QR) uses the camera, and "코드 붙여 넣어 연결" (Paste code to connect) accepts the same code as text for people who do not allow the camera.

Demo mode: to review the app without a server, tap the small underlined link at the very bottom of the first screen, "서버 없이 둘러보기" (Explore without a server).
1. The app shows every screen with sample data built into the app: the Dashboard of runs, run details, Runners, and Settings (gear icon at the top right). A "데모" (demo) label marks demo screens.
2. Actions such as answering a question or opening a pull request link show a demo message and send nothing.
3. To leave demo mode, open Settings and tap "데모 끝내기" (End demo).

Push notifications: after the first connection, the app explains notifications on one screen with a "계속" (Continue) button, then iOS asks for permission. Notifications are optional and can be turned on or off in Settings. The user's own server sends them, through Expo's push service and APNs, when a coding agent needs the user (a question, a permission request, or a human check), when a run fails or is disconnected, or when a runner has a problem. They need a connected server: in demo mode the notification switches in Settings are shown but change nothing.

The app is in Korean. The camera is used only to scan the connection QR code. Settings has a link to the privacy policy.
```

## Minimum server version

Testers may run an older or newer Ganger server than the app was built with. The app checks this through contract versions in `packages/api/src/contract.ts`, not through release versions:

- The server sends its contract version (`CONTRACT_VERSION`) and the oldest app contract it accepts (`MIN_CLIENT_CONTRACT_VERSION`, sent as `minClientContractVersion`) with every response.
- The app has its own contract version (`APP_CONTRACT_VERSION`, the same number when the app was built) and the oldest server contract it needs (`MIN_SERVER_CONTRACT_VERSION`).
- They work together when the server's contract version is at least the app's `MIN_SERVER_CONTRACT_VERSION` and the app's contract version is at least the server's `MIN_CLIENT_CONTRACT_VERSION`. Otherwise the app asks to update the app or the server, keeps the last data it showed, and turns off actions.
- From contract 11 the app also sends its own contract version in the `x-ganger-contract-version` header with every request. The server remembers the last version each device sent for push, reads the header for each request, and sends a value an older app cannot read only to apps that sent a high enough version. The late signal notification (`late-signal`, contract 11) works this way: older apps don't see it in the notification feed, the notification overview, or push. Requests without the header count as an older app.

Raise the numbers in the change that changes the mobile API, not at release time:

- Adding to the API (a new field or endpoint that older apps can ignore): raise `CONTRACT_VERSION`.
- Removing something from the API or changing what it means: raise `CONTRACT_VERSION` and raise `MIN_CLIENT_CONTRACT_VERSION` to the new number, so older apps ask to be updated.
- When the app starts to need something a server added: raise `MIN_SERVER_CONTRACT_VERSION` to the contract version of the first server that has it, so older servers ask to be updated.

Before you upload a build, check `MIN_SERVER_CONTRACT_VERSION` against the servers your testers run. If it went up since the last TestFlight build, tell testers to update the Ganger server first.
