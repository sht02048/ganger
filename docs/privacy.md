# Privacy policy

This policy covers the Ganger iOS app. Ganger is self-hosted: you run the Ganger server on your own Mac, and the app is a client for that server.

## What the project collects

Nothing. The Ganger project and the developer who publishes the app run no server for the app, have no analytics, crash reporting, or advertising in it, and receive no data from it. The app has no account with the project.

## Where your data goes

The app sends data only to the places below.

### Your Ganger server

The app talks to the one Ganger server you connect it to, at the HTTPS address in the connection QR code. You choose that server and you control it. The app sends it:

- The one-time code from the QR code, to connect.
- The device name iOS gives the app, so the server can list your connected phones. You can see it, and disconnect the phone, in the server's Settings.
- Your notification settings and, when you turn notifications on, the phone's push address (an Expo push token).
- What you do in the app, such as answering a question from an agent or retrying a run.

The server sends back the data you see in the app: workspaces, runs, runners, and their state.

### Expo and Apple, for notifications

Notifications are optional. When you turn them on:

1. The app asks Apple Push Notification service (APNs) for a device token, as every iOS app with notifications does.
2. The app sends that device token to Expo's push service to get a push address. With it, it sends the app's bundle ID, the Expo project ID, an ID for this installation of the app, and whether the build uses the APNs development or production environment.
3. The app sends the push address to your Ganger server.

When something needs you, your server sends a notification through Expo's push service, which hands it to APNs. That notification carries only a fixed title, a short text that may include how many items need you, the app's badge count, the phone's ID on your server, and notification numbers. Your server also sends silent notifications with the same kind of numbers to remove notifications you already handled. None of them carry run, ticket, or question details. The app's notification extension reads those details directly from your server with the phone's device token. If it cannot reach your server in time, the notification shows the fixed text.

Expo's handling of push data is described in [Expo's privacy policy](https://expo.dev/privacy). Apple's is described in [Apple's privacy policy](https://www.apple.com/legal/privacy/).

## What stays on your iPhone

- The server address and the phone's device token, in the iOS keychain, readable only on this iPhone. The app and its notification extension share them.
- What the app last showed, in the app's cache folder, so it can show it when your server is out of reach.
- The push address the app last sent to your server, in the iOS keychain.

The camera is used only to read the connection QR code. The app keeps no image.

Removing the app removes its cache folder. iOS can keep keychain items after an app is removed, so disconnect first if you want them gone. **이 기기 연결 끊기** (disconnect this device) in the app's Settings, or **연결 끊기** (disconnect) in the server's Settings, removes the phone's device token from the server, and disconnecting in the app also removes it from the keychain.

## Demo mode

Demo mode shows sample data that is built into the app. It connects to no server and sends nothing.

## Changes and questions

Changes to this policy are made in this file, and its history shows every change. For questions, open an issue in this repository's GitHub Issues.
