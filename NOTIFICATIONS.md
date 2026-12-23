# Notifications

Since Dec 23, 2026, Bambuddy Go sends its own notifications to each phone that
turns them on. Every phone picks which events it gets. For a print shown live on the Lock
Screen, add Notify! as well (below).

## Bambuddy Go's own notifications

The capture service (the small container next to Bambuddy Go, DEPLOY.md §13
and §14) follows the printer and sends Web Push notifications. iPhones get
them through Apple's push service, like any app's notifications. Tapping one
opens Bambuddy Go from the home screen, not Safari.

### Turn them on (on each phone)

1. Open Bambuddy Go **from the home screen**. iPhones show web notifications
   only from a home-screen app (iOS 16.4 or later), never from a Safari tab.
2. **ⓘ → Notifications → Turn on notifications**, and allow them when the
   phone asks.
3. Switch off what you don't want. Each phone keeps its own choices.
4. **Send a test notification** checks the whole path.

To stop them on a phone: **Turn off on this phone**. Removing the app from the
home screen also stops them; the service notices at its next notification and
forgets that phone.

### What each one means

| Notification         | When                                                                                                                                                                                                                     |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Print finished       | A print completed. Says how long it took and what's next: _clear the plate to start the next job_ (Bambuddy is waiting for **Plate is clear**) or _the next job starts by itself_ (FarmLoop).                            |
| Plate not clear      | Bambuddy's camera check found something on the plate as a print started, and paused it. Needs **plate detection** on for the printer in Bambuddy (calibrated with an empty plate); the app warns when it's off.          |
| Door problem         | The door stood open for 30 s while printing, the printer paused or stopped the print for the door, or it reports a door-sensor fault. Opening the door while paused or after a print isn't a problem.                    |
| Job paused or failed | A print paused for any other reason (with the printer's reason when it gives one), failed, or was stopped, or a queued job couldn't start. A phone with this on also gets plate and door stops, even with those two off. |
| Cooldown drifting    | The bed's real cooldown no longer matches the wait in the FarmLoop end G-code (below).                                                                                                                                   |

A pause shorter than 10 s says nothing, and the same notification isn't sent
twice within a minute.

### Cooldown drifting

The FarmLoop end G-code waits a fixed time for the bed to cool before the
push-off. How long the bed really needs changes with the room's temperature,
so the service measures both on every FarmLoop print:

- **The wait:** from the bed switching off (the printer's own end G-code) to
  the `M140 S1` marker just before the push-off (DEPLOY.md §13, step 2).
- **The cooldown:** from the bed switching off to the bed reaching the
  **release temperature**: Bambuddy's _bed cooled_ threshold (its Settings →
  Notifications; 35 °C by default), or `COOLDOWN_RELEASE_C`. If the next
  print heats the bed before it gets there, the time is worked out from how
  fast it was cooling.

When the two differ by more than 2 minutes (`COOLDOWN_MARGIN_MIN`), you get
_Cooldown wait too short_ (pushed off while the bed was still warm) or
_Cooldown wait longer than needed_. It's said once when it starts, then at most
daily while it lasts. The Notifications sheet shows the last measurement under
the switch, so you can set the wait to match.

Prints without the marker in their end G-code aren't measured.

### Settings

In `docker-compose.yml`, under the capture service, then
`docker compose up -d`:

| Setting               | Default                   | What it does                                                                              |
| --------------------- | ------------------------- | ----------------------------------------------------------------------------------------- |
| `DOOR_OPEN_S`         | 30                        | How long the door may stand open while printing.                                          |
| `COOLDOWN_MARGIN_MIN` | 2                         | How far the cooldown may drift from the wait.                                             |
| `COOLDOWN_RELEASE_C`  | Bambuddy's threshold (35) | The bed temperature parts come off at.                                                    |
| `VAPID_SUBJECT`       | the app's address         | The contact the push services get: an `https://` URL or `mailto:` address. Rarely needed. |

### What to know

- **Keys.** The service makes its push keys on first start and keeps them, with
  the phones signed up, in the `notifications` Docker volume. If that volume is
  deleted, each phone has to turn notifications on again (the sheet says so).
- **Cloudflare Access isn't in the way.** Notifications go from the server to
  Apple and on to the phone; only the sheet's settings go through Access.
- **No photos.** iPhones don't show pictures in web notifications.
- **Reliability.** If the capture service or its connection to Bambuddy is
  down, nothing is sent; the sheet says when it can't reach Bambuddy.

## Live on the Lock Screen: Notify!

[Notify!](https://getnotifyapp.com/) is an iPhone app that Bambuddy talks to
directly. It shows a print on the **Lock Screen and in the Dynamic Island as a
Live Activity**, with progress kept up to date (Bambuddy refreshes it every
minute), which web notifications can't do. Its website says it's free.

If you use both, leave Notify!'s push alerts off (or Bambuddy Go's) so each
event arrives once.

### Set it up

1. Install **Notify!** from the App Store and allow notifications.
2. In the app, find your **device ID** and **token** for its developer API.
3. In Bambuddy: **Settings → Notifications → Add**, choose **Notify!**, and enter:
   - **Device or group ID** and **Notify! token** from step 2.
   - **Live Activities (iOS)**: on. This needs an iOS device ID; a group ID only
     gets push alerts.
   - **Dashboard URL (optional)**, under the advanced settings:
     `https://print.example.com` (your Bambuddy Go address). This puts a button
     on the Live Activity that opens Bambuddy Go (in Safari, see below).
   - Events: switch off the ones Bambuddy Go already sends. Live Activities
     follow every print on their own; the event switches only control push alerts.
4. **Test** sends a push. The Live Activity appears with the next print.

### What to know

- **Taps open Safari, not the home-screen app.** Safari keeps its own
  Cloudflare sign-in, separate from the home-screen app, so the first tap may
  ask you to sign in.
- **Five Live Activities per device**, which is plenty for one printer.

## Other services through Bambuddy

Bambuddy can also send its own notifications through ntfy, Pushover, Telegram,
Bark, Discord, Slack, email, Gotify, Home Assistant and webhooks (Settings →
Notifications). ntfy, Pushover and Telegram upload a photo with the message,
for example the finished print. Those notifications are set up in Bambuddy for
everyone at once, not per phone.
