# Bambuddy Go

A mobile-first PWA for checking on and running a Bambu printer from your phone,
built on a self-hosted [Bambuddy](https://github.com/maziggy/bambuddy) instance.
See [PLAN.md](PLAN.md) for the design and phases, [DEPLOY.md](DEPLOY.md) to run it,
[NOTIFICATIONS.md](NOTIFICATIONS.md) for notifications and [SHORTCUTS.md](SHORTCUTS.md)
for Siri and Shortcuts ideas.

## Development

Requires Node 22.12 or newer.

```sh
npm install
cp .env.example .env.local   # then set BAMBUDDY_URL to Bambuddy's LAN address
npm run dev                  # http://localhost:5173, /api proxied to Bambuddy
```

`.env.local` is ignored by git. It's only used by the dev server and `gen:api`;
the deployed app reaches Bambuddy through nginx on the same VM.

The training photos and notifications screens (**ⓘ → Training photos**,
**ⓘ → Notifications**) talk to the capture service in `capture/`, not to
Bambuddy. To use them in dev, run the service (`node capture/server.mjs` from
here, with `BAMBUDDY_URL` set; photos go in `training/` and the push keys in
`notifications/`, which git ignores) and set `CAPTURE_URL` in `.env.local`.
Turning notifications on needs a production build on HTTPS, so in dev the sheet
only says so; mock mode fakes the phone's side.

The dev server also listens on your LAN, so you can open it on your phone at
`http://<this-pc's-ip>:5173`. The service worker and home-screen install only
work over HTTPS, so test those on the deployed hostname.

### Mock mode

```sh
npm run dev:mock
```

Runs on fixture data with a fake live feed. Nothing is sent to Bambuddy, so no
printer commands can go out. Commands change the local fixtures instead, so every button can be tried. Add
`?scenario=` and one of `idle`, `plate`, `failed`, `offline`, `farmloop-off`,
`slice-fail`, `plate-uncalibrated` or `size-unreadable` to the URL to see other states;
`capture-down`, `capture-disconnected` and `capture-sort-fails` are for the
training photos screen; `notify-down`, `notify-install`, `notify-unsupported`,
`notify-denied`, `notify-test-fails` and `plate-check-off` for the
notifications screen.

### Scripts

| Script                                        | What it does                                                                                  |
| --------------------------------------------- | --------------------------------------------------------------------------------------------- |
| `npm run dev` / `dev:mock`                    | Dev server, real or mock                                                                      |
| `npm run build`                               | Type-check and build to `dist/`                                                               |
| `npm run lint` / `typecheck` / `format:check` | What CI runs                                                                                  |
| `npm run format`                              | Format everything with Prettier                                                               |
| `npm run gen:api`                             | Regenerate `src/api/schema.d.ts` from Bambuddy's OpenAPI schema. Run after updating Bambuddy. |
| `npm run gen:icons`                           | Re-render the PNG icons from `public/icon.svg`                                                |

## Layout

```
src/
  api/          REST client, WebSocket client, generated types, mock mode
  live/         WebSocket → query cache wiring
  state/        Connection state (live / offline / session expired)
  lib/          Formatting, stored preferences, AMS trays, filament matching, queue logic
  lib/push.ts   The browser's push subscription (Web Push)
  components/   UI by tab: printer/ + camera/, queue/, library/, newprint/; training/ and notifications/ (from About); shared bits in ui/
public/push-sw.js  Push handling, imported into the generated service worker
capture/        Capture service for training photos and notifications (its own container)
nginx/          nginx config template used by the Docker image
```
