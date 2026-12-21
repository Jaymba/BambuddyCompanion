# Notifications

Bambuddy Go doesn't send notifications itself. A home-screen web app can only
push through Web Push, which needs a server of its own with signing keys (PLAN
§10, Phase 4). Bambuddy already sends notifications through a dozen services,
so set them up there.

Checked against Bambuddy's source (Dec 2026): `services/notification_service.py`
and the Notify! integration in `services/notify_*.py`.

## Recommendation: Notify!

[Notify!](https://getnotifyapp.com/) is an iPhone app that Bambuddy talks to
directly. It's the only option here that shows a print on the **Lock Screen and
in the Dynamic Island as a Live Activity**, with progress kept up to date
(Bambuddy refreshes it every minute). That answers "what's my printer doing?"
without opening anything. It also takes ordinary push alerts: print finished,
failed, plate needs clearing, and so on. Its website says it's free.

### Set it up

1. Install **Notify!** from the App Store and allow notifications.
2. In the app, find your **device ID** and **token** for its developer API.
   Bambuddy needs both.
3. In Bambuddy: **Settings → Notifications → Add**, choose **Notify!**, and enter:
   - **Device or group ID** and **Notify! token** from step 2.
   - **Live Activities (iOS)**: on. This needs an iOS device ID; a group ID only
     gets push alerts.
   - **Dashboard URL (optional)**, under the advanced settings:
     `https://print.example.com` (your Bambuddy Go address). This puts a button on the Live
     Activity that opens Bambuddy Go (in Safari, see below).
   - Pick the events you want alerts for. Live Activities follow every print on
     their own; the event switches only control push alerts.
4. **Test** sends a push. The Live Activity appears with the next print.

### What to know

- **No photos.** Notify! fetches a notification's photo from a link to Bambuddy,
  and Cloudflare Access blocks that link. If you want the finish photo, add
  **ntfy** as a second provider (below). It uploads the photo with the message,
  so Access doesn't get in the way.
- **Taps open Safari, not the home-screen app.** iOS opens notification and
  Live Activity links in Safari. Safari keeps its own Cloudflare sign-in,
  separate from the home-screen app, so the first tap may ask you to sign in.
- **Five Live Activities per device.** Bambuddy's integration treats that as
  Notify!'s limit, which is plenty for one printer.

## Alternatives

| Service                                                                      | Cost                            | Photo shows behind Access | Notes                                                                                                                                                                      |
| ---------------------------------------------------------------------------- | ------------------------------- | ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **ntfy**                                                                     | Free                            | Yes (uploaded)            | Open source. Works out of the box with the public ntfy.sh server; a self-hosted server needs its upstream set to ntfy.sh for iPhone push. Pick a hard-to-guess topic name. |
| **Pushover**                                                                 | One-time purchase after a trial | Yes (uploaded)            | Very reliable. Has an emergency priority that keeps alerting until you acknowledge it, useful for "print failed".                                                          |
| **Telegram**                                                                 | Free                            | Yes (uploaded)            | Needs a bot (from @BotFather) and your chat ID.                                                                                                                            |
| **Bark**                                                                     | Free                            | No (link)                 | iPhone only. Like Notify!, its photo is a link that Access blocks.                                                                                                         |
| Discord, Slack, email, Gotify, Home Assistant, CallMeBot (WhatsApp), webhook |                                 | Varies                    | Also supported by Bambuddy.                                                                                                                                                |

A good pair is **Notify!** for the Lock Screen and **ntfy** for photo alerts.
