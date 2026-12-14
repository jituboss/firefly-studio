# Push notifications

Push is off until you give Studio a Firebase project of your own. In-app and email
notifications do not need one.

## What you need

- HTTPS on the address in `APP_URL` (`localhost` also works). Browsers refuse push
  over plain HTTP, including to a LAN address.
- A free Firebase project with Cloud Messaging.

## Set it up

1. In the [Firebase console](https://console.firebase.google.com), create a project
   and add a **Web app** to it. Note `apiKey`, `appId` and `messagingSenderId`.
2. Project settings → **Cloud Messaging** → Web Push certificates → generate a key
   pair. Copy the public key.
3. Project settings → **Service accounts** → generate a new private key. It
   downloads a JSON file. That file can send messages as your project: keep it out
   of version control.
4. Set all five variables. The service account goes in **base64**:

```bash
FIREBASE_SERVICE_ACCOUNT_JSON=$(base64 < service-account.json | tr -d '\n')
FIREBASE_WEB_API_KEY=...
FIREBASE_WEB_APP_ID=...
FIREBASE_MESSAGING_SENDER_ID=...
FIREBASE_VAPID_PUBLIC_KEY=...
```

Studio refuses to start with only some of them set.

5. Restart, then on each device open **Settings → Notifications**, choose
   **Enable on this device**, and send a test.

## What leaves your server

The notification's title and text go to Google's push service on their way to the
device. Amounts are left out unless you turn them on in the same settings page.

## Not yet verified

Sending has been tested against stand-ins only, not against a real Firebase
project or physical phones. Use **Send a test** after setting it up, and check the
delivery log on the settings page if nothing arrives.

## Who runs the schedule

`SCHEDULER=inprocess` (the default) checks for events inside the app process.
`SCHEDULER=external` leaves it to your own cron:

```bash
curl -fsS -H "Authorization: Bearer $CRON_SECRET" "$APP_URL/api/cron/notifications"
```

`SCHEDULER=off` turns scheduled checks off.
