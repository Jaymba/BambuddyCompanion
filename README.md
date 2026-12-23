# Bambuddy Go

A mobile-first PWA for checking on and running a Bambu printer from your phone,
built on a self-hosted [Bambuddy](https://github.com/maziggy/bambuddy) instance.
See [PLAN.md](PLAN.md) for the design and phases, [DEPLOY.md](DEPLOY.md) to run it,
[NOTIFICATIONS.md](NOTIFICATIONS.md) for phone alerts and [SHORTCUTS.md](SHORTCUTS.md)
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

The training photos and print clips screens (**ⓘ → Training photos**,
**ⓘ → Print clips**, and the ▶ on jobs in **Queue → Done**) talk to the capture
service in `capture/`, not to Bambuddy. To use them in dev, run the service
(`node capture/server.mjs` from here, with `BAMBUDDY_URL` set and ffmpeg
installed; photos and clips go in `training/` and `clips/`, which git ignores)
and set `CAPTURE_URL` in `.env.local`.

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
training photos screen, and `capture-down` and `clips-off` for print clips.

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
  components/   UI by tab: printer/ + camera/, queue/, library/, newprint/; training/ and clips/ (from About); shared bits in ui/
capture/        Capture service for training photos and print clips (its own container)
nginx/          nginx config template used by the Docker image
```
