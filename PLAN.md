# Bambuddy Go — Build Plan

A mobile-first PWA for checking on and running my Bambu P2S from my phone, built on top of my self-hosted Bambuddy instance. This is a **separate app**, not a change to Bambuddy itself.

> **For Claude Code:** read this whole file before starting. Build in the phases at the bottom, one at a time, and stop at the end of each phase so I can test on my phone. The API notes were checked against Bambuddy commit `e066161` (Dec 17, 2026), most recently on Dec 20, 2026. My instance runs **v1.4.0**. `e066161` is 7 commits past the `v1.4.0` tag, and none of those commits touch the routes, schemas or scheduler used here. Every endpoint below also appears in my instance's API browser (*Settings → API Keys → API Browser*). Before coding against an endpoint, confirm it in Bambuddy's source (`github.com/maziggy/bambuddy`: routes in `backend/app/api/routes/`, schemas in `backend/app/schemas/`) or in my instance's Swagger UI at `/docs`, since Bambuddy changes often.

---

## 1. Goals

1. **Printer view** — live camera, progress, time left, layer, temperatures, AMS slots, door state, errors.
2. **Queue view** — see what's queued, printing and finished; reorder, start now, cancel; turn FarmLoop on/off per job.
3. **New print** — pick a file in the Library tab (or upload one from the phone), choose plate, filament slots, quantity and options, and queue it.
4. **FarmLoop** — easy to switch on, on by default, and set up so a multi-copy job actually loops without stopping for plate confirmation.
5. Feels like a native app on iPhone: installable to the home screen, fast, thumb-friendly, works in portrait one-handed.

**Non-goals (for now):** replacing Bambuddy's full UI, settings, filament inventory, archives/stats, user management, slicing settings, editing the FarmLoop G-code itself (that stays in Bambuddy's settings).

---

## 2. Current environment

- Bambuddy runs in Docker on an Ubuntu Server VM on my Proxmox host, listening on port `8000`. Its compose file uses **`network_mode: host`**, so it is on the VM's own network stack, not a Docker network.
- Public access is through a **Cloudflare Tunnel** at `bambuddy.jaystoltzfus.com`, protected by **Cloudflare Access** (email PIN + Google SSO).
- **Bambuddy's own login is turned off** (auth disabled), so no API keys or stream tokens are needed today.
- Printer: **Bambu P2S**, 0.4 mm nozzle, with AMS, in LAN-only + Developer Mode. Only printer for now.
- **FarmLoop Stage 1** (push-off only) via Bambuddy's G-code Injection: *Settings → G-code snippets → P2S → End G-code* (Start G-code left empty).
- The slicer sidecar is running (port 3001), so Bambuddy can slice STL/3MF. STEP can't be sliced: Bambuddy 1.4 refuses it because the OrcaSlicer and Bambu Studio CLIs only read STL and 3MF.

---

## 3. Architecture

### 3.1 Why its own subdomain

Bambuddy already ships its own PWA with a service worker scoped to `/` on `bambuddy.jaystoltzfus.com`. If this app lived under a path on that domain (e.g. `/go`), Bambuddy's service worker would cache this app's pages and could serve Bambuddy's cached page when offline. So this app gets **its own hostname**, its own service worker, its own home-screen identity.

### 3.2 Layout

```
iPhone (PWA)
   │  https://print.jaystoltzfus.com   ← placeholder hostname, confirm with me
   ▼
Cloudflare Tunnel  ──(Cloudflare Access app, long session)
   ▼
Bambuddy VM : nginx container (host networking, listens on 127.0.0.1:8080)
   ├── /            → static build of this app (Vite dist/)
   ├── /signin      → 302 to /  (forces a real trip through Cloudflare Access, see §8)
   ├── /api/        → reverse proxy to Bambuddy at 127.0.0.1:8000/api/
   │                   (includes the /api/v1/ws WebSocket and MJPEG camera stream)
   ├── /training/   → capture service at 127.0.0.1:8081 (training photos, §7.6)
   └── /notifications/ → the same capture service (notifications, §7.7)
```

From the browser's point of view everything is **one origin**, so:
- No CORS config in Bambuddy.
- Cloudflare Access's cookie covers both the app and the API.
- No API key or tokens while Bambuddy auth is off.

### 3.3 nginx requirements

- Serve `dist/` with SPA fallback (`try_files $uri /index.html`).
- `index.html`, `sw.js` and `manifest.webmanifest`: `Cache-Control: no-cache`. Hashed assets: long cache, immutable.
- `location = /signin { return 302 /; }` with `Cache-Control: no-store`.
- `/api/` → `proxy_pass http://127.0.0.1:8000;`. This only works because the nginx container also uses host networking (§3.4). In a bridge-network container, `127.0.0.1` would be nginx itself.
- **WebSocket** on `/api/v1/ws`: `proxy_http_version 1.1`, `Upgrade` / `Connection: upgrade` headers, long `proxy_read_timeout` (e.g. 1h).
- **MJPEG camera** on `/api/v1/printers/*/camera/stream`: `proxy_buffering off`, `proxy_cache off`, long `proxy_read_timeout`. Without buffering off the stream freezes.
- `client_max_body_size` large enough for 3MF/STL uploads (e.g. 500M).

### 3.4 Deployment

- Own GitHub repo (name: `bambuddy-go` unless I say otherwise).
- Multi-stage Dockerfile: Node build → `nginx:alpine` serving `dist/` with the config above.
- `docker-compose.yml` with one service, `restart: unless-stopped`, **`network_mode: host`** (same as Bambuddy), nginx listening on `127.0.0.1:8080`. No `ports:` mapping; Docker ignores it in host mode.
- Write `DEPLOY.md` covering:
  - building/pulling on the VM (build from git if the repo is private, unless I set up a GHCR token);
  - adding the Tunnel public hostname. The target depends on how `cloudflared` runs on the VM (open item §11): `http://localhost:8080` works if it runs on the host or in a host-network container; a bridge-network `cloudflared` container can't reach `127.0.0.1` on the host;
  - creating the Cloudflare Access application for the new hostname with a long session duration (so the home-screen app isn't bounced to sign in often);
  - updating.

### 3.5 Local development

- Vite dev server with a proxy for `/api` (including `ws: true`) to Bambuddy **on the LAN** (`http://<vm-ip>:8000`), configured with an env var like `BAMBUDDY_URL`. Going through the Cloudflare hostname in dev won't work because of Access.
- Provide a **mock mode** (env flag) with fixture data for printer status, queue and library so UI work can happen without the printer. Never send printer commands in mock mode.
- **API types:** generate them instead of copying by hand. FastAPI publishes Bambuddy's schema at `/openapi.json` (at the root, not under `/api/v1`, so production nginx doesn't expose it). Swagger UI for trying calls by hand is at `$BAMBUDDY_URL/docs`. Add an npm script that runs `openapi-typescript` against `$BAMBUDDY_URL/openapi.json`, commit the output, and record which Bambuddy version it came from.

---

## 4. Tech stack

- **Vite + React + TypeScript** (same as Bambuddy, so its frontend in `frontend/src/` is a useful reference). Bambuddy is on Vite 8; make sure the Vite version picked here works with `vite-plugin-pwa`.
- **TanStack Query** for REST data (queue, library, printers); WebSocket pushes are merged into the printer-status cache.
- **Tailwind CSS** for styling. Dark theme by default (printer garage use), with light theme following the system setting.
- **vite-plugin-pwa** (Workbox) for the manifest and service worker.
- **dnd-kit** with its touch sensor for queue reordering.
- **openapi-typescript** for API types (§3.5).
- **TypeScript 5.9**, not 7: typescript-eslint supports TypeScript below 6.1 and openapi-typescript expects 5.x. (Vite's own starter has moved to TypeScript 7 with oxlint; revisit when typescript-eslint catches up.)
- Lint with ESLint + Prettier; type-check in CI (GitHub Actions: lint, type-check, build).
- No backend of our own beyond nginx. One exception, agreed Dec 23, 2026: the **capture service** for training photos (§7.6). The photos have to be taken mid-print, usually with the phone locked, and an iOS home-screen app can't run in the background. The same service sends the app's notifications (§7.7, also Dec 23), for the same reason.

---

## 5. Bambuddy API reference

All paths are under the API prefix **`/api/v1`**. Auth is off today; see §9 for when it gets turned on.

### 5.1 Printers & live status

| Purpose | Method & path | Notes |
|---|---|---|
| List printers | `GET /printers/` | Use to find printer IDs. |
| Printer detail | `GET /printers/{id}` | Includes the printer's own `require_plate_clear` override (`null` = follow the app setting). See §6. |
| Status snapshot | `GET /printers/{id}/status` | `PrinterStatus`: `connected`, `state`, `subtask_name`, `progress`, `remaining_time` (**minutes**, from MQTT `mc_remaining_time`), `layer_num`, `total_layers`, `temperatures`, `cover_url`, `hms_errors`, `ams`, `vt_tray`, `door_open`, `chamber_light`, `wifi_signal` (dBm), `speed_level`, `print_options`, **`awaiting_plate_clear`**, … |
| Live updates | WebSocket `/api/v1/ws` | Messages are JSON with `type`. **`printer_status` carries only the fields that changed**: `{type, printer_id, data}`. Merge `data` into the cached snapshot (`{...old, ...data}`), and keep the old `wifi_signal` when the new one is null, as Bambuddy's `frontend/src/hooks/useWebSocket.ts` does. Never replace the cache with `data`. Send `{"type":"ping"}` every ~30 s; the server answers `{"type":"pong"}`. Ignore unknown types. Reconnect with backoff; refetch the snapshot on reconnect and when the app returns to the foreground. |
| Other WS events | `print_start`, `print_complete`, `queue_item_acked`, `queue_item_failed`, `queue_item_uploading`, `queue_item_upload_progress`, `plate_not_empty`, `plate_check_failed`, `printer_plates_changed`, `library_files_changed` | **There is no queue-changed event.** Use these to trigger refetches (§7.2). |
| Pause | `POST /printers/{id}/print/pause` | Confirm dialog. |
| Resume | `POST /printers/{id}/print/resume` | |
| Stop | `POST /printers/{id}/print/stop` | Confirm dialog, red, hold-to-confirm or two-step. If the current print is a queue item, prefer `POST /queue/{item_id}/stop` so the queue record ends correctly (confirm in Phase 2). |
| Mark plate cleared | `POST /printers/{id}/clear-plate` | Releases the scheduler's plate-clear gate so the next queued job can start. Returns 400 if the printer isn't waiting; only offer it when `awaiting_plate_clear` is true. |
| Chamber light | `POST /printers/{id}/chamber-light?on=true\|false` | |
| Print speed | `POST /printers/{id}/print-speed?mode=1..4` | 1 Silent (50 %), 2 Standard, 3 Sport (~124 %), 4 Ludicrous (~166 %). Current preset in `PrinterStatus.speed_level`. Bambuddy offers it only while printing or paused. |
| AMS drying plan | `GET /printers/{id}/ams/{ams_id}/drying-plan` | What Bambuddy would dry this AMS at for the spools in it (the plan its auto-drying uses): `temp`, `hours`, `filament`, `inlet_safe_temp` (safe with every spool loaded), `pull_out_slots` (spools to unload to dry at `temp`), and per tray `temp`, `limiting`, `fully_dryable`. Lower values while printing (`printing: true`). |
| Start drying | `POST /printers/{id}/drying/start?ams_id=&temp=&duration=&filament=&rotate_tray=` | `temp` 45–85 (AMS 2 Pro tops out at 65, AMS HT at 85), `duration` 1–24 h. **409** with the AMS's own reason (`dry_sf_reason`: filament in the outlet, no power, busy); **400** on P1P/P1S, which only dry from their screen (`PrinterStatus.drying_screen_only`). `supports_drying` says whether the model and firmware can (P2S from 01.02). The printer can accept it and still not dry, so watch `dry_time`. |
| Stop drying | `POST /printers/{id}/drying/stop?ams_id=` | |
| Clear HMS errors | `POST /printers/{id}/hms/clear` | Clears on the printer. "Dismiss" in the app should only hide the error locally unless I choose otherwise. |
| Print cover image | `GET /printers/{id}/cover` | Thumbnail of the current job. |
| Last finished job | `GET /archives/last-per-printer` | Latest print of every printer (list of archives). Drives the idle state in §7.1. |
| Bambuddy version | `GET /updates/version` | No login needed. Show in an About sheet; warn if it differs from the version the API types were generated from. |

### 5.2 Camera

| Purpose | Method & path | Notes |
|---|---|---|
| Live stream | `GET /printers/{id}/camera/stream?fps=5` | `multipart/x-mixed-replace` MJPEG; use directly as an `<img src>`. Bambuddy builds the P2S stream from RTSP with ffmpeg; `fps` defaults to 10 and is capped at 30 (5 for A1/P1). **Measured on my P2S: 150–300 KB per frame depending on the scene and light, so 5 fps ≈ 1.25 MB/s ≈ 4.5 GB/hour** (the app's estimates use 250 KB). Bambuddy runs **one shared stream per printer, at the frame rate of the viewer who started it**, and keeps it for 5 s after the last viewer leaves. To change the frame rate, close the stream and call `/camera/stop` until it no longer answers `skipped: true`, then reopen (measured: a 2 → 10 fps switch delivers 10.3 fps, first frame after ~4 s). While another viewer (e.g. Bambuddy's own page) is attached, the rate can't change; the app says so on the video. |
| Stop stream | `POST /printers/{id}/camera/stop` | Bambuddy counts viewers and **ignores this while any viewer is still attached**. The stream really ends ~5 s after the last HTTP connection closes. So: first remove the `<img>` (or set `src` to an empty data URI), *then* `navigator.sendBeacon` this endpoint (it accepts POST for that reason). |
| Camera status | `GET /printers/{id}/camera/status` | Use to verify the stream stopped (Phase 1). |
| Snapshot | `GET /printers/{id}/camera/snapshot` | Single full-quality JPEG, **~235 KB, ~2.5 s to capture** on my P2S (it opens its own RTSP connection; while a live viewer is attached it returns the live frame instead). Bambuddy's camera wall polls it every 8 s. Holds no stream open, so nothing to stop. If Bambuddy's *camera light* setting is on, each capture holds the chamber light on, with a 15 s grace so polling doesn't make it flash. |
| Plate empty check | `GET /printers/{id}/camera/check-plate?plate_type=…&include_debug_image=true` | Vision check vs. a calibrated empty-plate reference (up to 5 references, per plate type). Needs chamber light on and calibration done in Bambuddy ("Manage plate detection calibration" → "Calibrate Empty Plate"). Treat as advisory. **Uncalibrated, it still answers `is_empty: true` with `confidence: 0` and `needs_calibration: true`**, so check that flag first. ~2.4 s. Mine is not calibrated yet (checked Dec 20, 2026). |

The service worker must **not** see camera requests at all (Safari can't stream through a service worker; Bambuddy's own SW skips them for the same reason). See §8.

### 5.3 Queue

| Purpose | Method & path | Notes |
|---|---|---|
| List | `GET /queue/?status=pending,printing&printer_id=1` | `status` takes several values comma-separated; `printer_id=-1` means unassigned. Sorted by `position` (one order across all printers). Items have `status`: `pending`, `printing`, `completed`, `failed`, `skipped`, `cancelled`, plus `position`, `waiting_reason`, `library_file_name`, `library_file_thumbnail`, `archive_name`, `archive_thumbnail`, `print_time_seconds`, `filament_type`, `filament_color`, `filament_used_grams`, `gcode_injection`, `clears_plate`, `manual_start`, `batch_id`, `batch_name`, `error_message`. |
| Create | `POST /queue/` | See §5.5. |
| Update | `PATCH /queue/{item_id}` | e.g. `{ "gcode_injection": true, "clears_plate": true }`. |
| Reorder | `POST /queue/reorder` | Body: `{"items": [{"id": 12, "position": 1}, …]}`. Only `pending` items move. Positions are **one order across all printers**, so compute them from the full list, not one printer's slice. |
| Start a held job | `POST /queue/{item_id}/start?skip_filament_check=` | Releases a `manual_start` ("Held") item to the scheduler. **409** with `detail.code` `insufficient_filament` or `unmatched_filament` when the loaded filament won't do; ask, then retry with `skip_filament_check=true`. |
| Skip preheat | `POST /queue/{item_id}/start-now` | **Not "jump the queue"**: it only cuts short a job's queue preheat or heat soak, and answers 409 when the job isn't heating. `PrinterStatus.queue_preheat.queue_item_id` says which job is preheating. To run a job next, reorder it to the top. |
| Cancel (pending) | `POST /queue/{item_id}/cancel` | |
| Stop (printing) | `POST /queue/{item_id}/stop` | Sends the stop and closes the queue record as cancelled ("Stopped by user"). Confirmed better than the printer stop for queue jobs. |
| Delete | `DELETE /queue/{item_id}` | |
| History | `GET /queue/history` | For the "Done" tab. Paginated: returns `items` plus a total. Params: `printer_id`, `status` (one of completed/failed/skipped/cancelled), `sort_by` (`date`/`name`/`printer`), `reverse`, `limit` (default 50), `offset`. |
| Batches | `GET /queue/batches`, `GET /queue/batches/{id}` | Quantity > 1 creates a batch; show batches as a group with "3 of 10". |
| Resume after failure | `POST /queue/printer/{printer_id}/resume` | After a failed print, Bambuddy moves this printer's jobs that need a successful previous print to **`skipped`**, with `error_message` "Previous print failed or was aborted". This puts them all back to pending (whatever their age) and clears the gate; returns `{acknowledged, restored}`. |
| Bulk update | `PATCH /queue/bulk` | `{item_ids: [...], ...fields}`: the same change to several items, e.g. FarmLoop on every copy of a batch. |

### 5.4 Library

| Purpose | Method & path | Notes |
|---|---|---|
| Folders | `GET /library/folders` | Tree, with `file_count` per folder. |
| New folder | `POST /library/folders` | `{name, parent_id}`. |
| Files | `GET /library/files` | **No search, sort or "recent" params.** Filters: `folder_id`, `recursive`, `include_root`, `tag_ids`, `project_id`. For Recent and Search, fetch once with **`include_root=false` and no `folder_id`**, which returns every file in every folder (`recursive=true` only works together with a `folder_id`; checked on 1.4.0), and sort/filter in the app by `created_at` or `print_count`. A file is printable when `file_type` is `gcode.3mf` (or `gcode`); `3mf`, `stl` and `step` need slicing. `folder_name` comes back null, so names come from `GET /library/folders`. Each file has `filename`, `print_name`, `thumbnail_path`, `print_time_seconds`, `filament_used_grams`, `sliced_for_model`, `clears_plate`, `created_at`, `print_count`. |
| File detail | `GET /library/files/{id}` | Adds `notes`, `last_printed_at`, `photos` to the list entry. |
| Rename | `PUT /library/files/{id}` | `{filename}` (the app keeps the extension). Same body also takes `folder_id`, `notes`, `clears_plate`. |
| Move | `POST /library/files/move` | `{file_ids, folder_id}`; `null` is the top level. |
| Delete | `DELETE /library/files/{id}` | **Moves the file to Bambuddy's trash** (soft delete, restorable until the trash is swept). A file in an external folder skips the trash: Bambuddy drops its record and the file stays on disk. |
| Thumbnail | `GET /library/files/{id}/thumbnail` | |
| Plates | `GET /library/files/{id}/plates` | Multi-plate 3MF. |
| Plate thumbnail | `GET /library/files/{id}/plate-thumbnail/{plate_index}` | |
| Filament needs | `GET /library/files/{id}/filament-requirements?plate_id=…` | Drives the AMS slot mapping step. |
| Upload | `POST /library/files?folder_id=…&clears_plate=…` | `multipart/form-data`, field `file`. Bambuddy decides `file_type` (and so whether it's sliced) from the content. **Cloudflare's proxy refuses bodies over 100 MB** on its free and Pro plans, so bigger files have to go in through Bambuddy on the LAN. |
| Slice (Phase 4) | `POST /library/files/{id}/slice` | Returns 202 with a `job_id`. Takes a `SliceRequest` body (`backend/app/schemas/slicer.py`): printer, process and filament presets as `PresetRef`s (one filament preset per **project** slot, from `filament-requirements?full_slots=true`; an STL has one), `filament_colours`, `plate` (multi-plate only), `use_embedded_settings`, … The refs are required even with `use_embedded_settings`. The app sends what Bambuddy's own slice dialog sends and leaves `export_3mf`, `auto_orient` and `auto_arrange` to their defaults. **STEP is refused** (400): the CLI slicers only read STL and 3MF. |
| Slicer presets (Phase 4) | `GET /slicer/presets`, `GET /slicer/printer-models`, `GET /slicer/loaded-spools` | Feed the preset step (§7.3). Presets come in four tiers (local, orca_cloud, cloud, standard); mine has only **standard**: 80 printer, 265 process, 2,247 filament presets, ~4.5 s to list. Standard preset ids are their names ("Bambu PLA Basic @BBL P2S"), and every filament and process preset lists its `compatible_printers`. |
| Slice job | `GET /slice-jobs/{job_id}` | `status`, `progress`, and `result` when completed (holds the new library file id) or `error_detail` when failed. Jobs live only in memory: a 404 means the job expired (e.g. Bambuddy restarted). |

Note: `POST /library/files/{id}/print` is **gone (410)**. Always create a queue item instead.

### 5.5 Creating a print (POST /queue/)

Key fields of `PrintQueueItemCreate` (see `backend/app/schemas/print_queue.py`):

```jsonc
{
  "library_file_id": 123,        // or archive_id for reprints
  "printer_id": 1,
  "plate_id": 1,                 // 1-indexed; null = plate 1
  "ams_mapping": [0, -1, 2],     // position = filament slot-1, value = global tray ID, -1 = unused
  "quantity": 5,                 // >1 creates a batch
  "gcode_injection": true,       // FarmLoop end G-code gets injected at dispatch
  "clears_plate": true,          // job clears its own plate → no "confirm plate cleared" wait (see §6)
  "manual_start": false,
  "insert_at_top": false,
  "require_previous_success": true, // schema default is false; this app sends true for FarmLoop jobs
  "bed_levelling": "auto",       // "auto" | "on" | "off"
  "flow_cali": "auto",
  "vibration_cali": true,
  "timelapse": false,
  "use_ams": true,
  "label": null
}
```

**Global tray IDs** (from Bambuddy's `frontend/src/utils/trayIds.ts`): AMS / AMS 2 Pro slot = `ams_id * 4 + slot`; AMS-HT = its `ams_id` (128–135); external spool = 254 (or 255). Reuse that file's logic rather than writing a new one.

`clears_plate: null` means "take it from the library file". Always send an explicit `true`/`false` from this app.

Checked against Bambuddy's own print dialog and `add_to_queue` (Dec 20, 2026):
- **Quantity > 1:** one request; Bambuddy creates the batch and that many queue items itself. (Its dialog pre-creates the batch with per-plate targets first; not needed for one plate.)
- **Top of the queue:** `insert_at_top: true` with `insert_position: 1`; the items behind move down by the quantity. Bambuddy's dialog calls this "ASAP".
- **`skip_filament_check: true`** when the user deliberately picked a different material for a slot, as Bambuddy's dialog does, so the scheduler doesn't hold the job over it.
- **Filament matching** is ported from Bambuddy's `useFilamentMapping.ts` and `amsHelpers.ts` (variant + colour first, then the exact colour, a similar one within 40 per RGB channel, ranked by CIEDE2000; then fallbacks). No `ams_mapping` is sent when the printer's trays aren't known, so Bambuddy maps at dispatch.

### 5.6 Webhook endpoints (not for this app; for iOS Shortcuts in Phase 4)

Bambuddy also has a small webhook API (*Settings → API Keys → Webhook Endpoints*):

| Purpose | Method & path |
|---|---|
| Add to queue | `POST /webhook/queue/add` |
| Start next queued job | `POST /webhook/printer/{id}/start` |
| Stop print | `POST /webhook/printer/{id}/stop` |
| Cancel print | `POST /webhook/printer/{id}/cancel` |
| Printer status | `GET /webhook/printer/{id}/status` |
| Queue status | `GET /webhook/queue` |

- These **always require an API key** in `X-API-Key`, even with Bambuddy's login off. No key exists yet.
- `queue/add` only takes an `archive_id` (a reprint) plus `printer_id`, `scheduled_time`, `require_previous_success` and `auto_off_after`. It can't queue library files or set `gcode_injection`/`clears_plate`, so it can't create FarmLoop jobs.
- **The app uses the full API in §5.1–5.5, not these.**
- They fit iOS Shortcuts well, e.g. "What's my printer doing?" → `GET /webhook/printer/{id}/status`, which includes `remaining_seconds`.
- A Shortcut going through the public hostname is stopped by Cloudflare Access. It needs an Access **service token**, sent as `CF-Access-Client-Id` and `CF-Access-Client-Secret` headers, plus a Service Auth policy. Otherwise the Shortcut only works on home Wi-Fi against the LAN address.

---

## 6. FarmLoop behavior (important)

How it works in Bambuddy today (checked in `backend/app/main.py` `_finishing_job_clears_plate` / `_job_skips_plate_confirmation` and `services/print_scheduler.py` `finish_needs_plate_confirmation`):

- The queue item's **`gcode_injection`** flag decides whether the P2S's start/end snippets from Bambuddy's settings get injected into the 3MF when the job is sent.
- After every finished print, Bambuddy raises a "waiting for plate clear" gate (`awaiting_plate_clear`). Whether the scheduler **honours** that gate depends on:
  1. **The printer's own setting** (`require_plate_clear` on the printer). If it is set to on *or* off, it decides on its own and **the job's `clears_plate` is ignored**.
  2. Otherwise **the app setting** `require_plate_clear` (default **off**). If it is off, the scheduler never waits, FarmLoop or not.
  3. If the app setting is on and the printer follows it, a job with `clears_plate: true` lifts the gate, **but only when the print completed successfully** and Bambuddy can positively match the finishing job (exactly one `printing` queue item on that printer, whose name matches what the printer reports). A failed or cancelled copy keeps the gate up, so the loop pauses.
- `gcode_injection` alone does **not** skip the wait.

**Required Bambuddy configuration (I'll set this):** app setting *require plate clear* **on**, and the P2S's own plate-clear setting on **follow app setting**. Then FarmLoop jobs loop on their own and everything else waits for "Plate is clear". With the app setting off, a non-FarmLoop job would be followed straight away by the next job, printing onto an occupied plate.

So in this app:
1. **FarmLoop switch** (on by default for the P2S) sets **both** `gcode_injection: true` and `clears_plate: true`. Turning it off sets both to false. FarmLoop jobs also send `require_previous_success: true` as a second safeguard.
2. Show a FarmLoop badge on queue items that have it.
3. The FarmLoop switch is also available on existing pending queue items (PATCH both fields).
4. On the printer view, when `awaiting_plate_clear` is true, show a big **"Plate is clear — start next"** button (`POST /printers/{id}/clear-plate`), optionally preceded by the camera plate check.
5. Remember my last FarmLoop choice per printer in `localStorage` (wrapped in try/catch).
6. Warnings on the FarmLoop switch, read from `GET /api/v1/settings/` and `GET /printers/{id}`:
   - **No end G-code** for the printer's model: `gcode_snippets` is a JSON *string* shaped `{"P2S": {"start_gcode": "...", "end_gcode": "..."}}`. Show "No FarmLoop G-code set for P2S in Bambuddy".
   - **App setting `require_plate_clear` off:** "Bambuddy won't wait for plate clearing on any job."
   - **Printer override set** (not null): "This printer's own plate-clear setting overrides FarmLoop."

**Clearance gate** (added Dec 23, 2026): the push-off G-code can't tell whether it can clear the plate, because it never knows where the parts are. So before a job goes into the queue with FarmLoop on, the app reads the parts' outlines and the print's height from the sliced file (§7.3, the same range reads as the size guard) and checks:
- the back edge of every part, and of the prime tower, is in front of **Y 210 mm**, which keeps the toolhead's landing zone behind the parts clear;
- the print is no taller than **190 mm**;
- every part stays between the **FarmLoop posts** (X 5–251 mm, the plate-clip edges, until the posts' inner edges are measured);
- every part has an outline. Bambu Studio writes one outline per object, from its **first copy** only, so copies added as instances (same object, same rotation) have none; when `Metadata/slice_info.config` lists more parts than there are outlines, the others' positions can't be checked.

If any check fails, or the file can't be read or doesn't say, the job is queued with **FarmLoop off** (both flags false): it prints normally and waits for "Plate is clear". The Options step says so under the FarmLoop switch, naming each failed check and by how much (e.g. "Back edge: the prime tower reaches Y 249 mm, 39 mm past Y 210 mm"); the review shows *Off for this job* and the button reads "… without FarmLoop". Queueing waits until the check has finished. The switch itself, and the choice remembered per printer, are left as they were. **Turn FarmLoop on** in the queue's ⋯ menu runs the same check on the job's file (its library file, or the archive for a reprint) and refuses with the reason. The numbers are `FARMLOOP_CLEARANCE` in `src/config.ts`; the checks are `src/lib/farmLoopClearance.ts`.

Not covered: jobs queued with FarmLoop from Bambuddy's own UI (the app never sees them before the scheduler sends them), and anything that leans out above the first layer: the plate JSON holds each part's **first-layer** footprint (with its brim, if it has one), not its full extent.

**Verify during Phase 3 testing:** run a 2-copy FarmLoop job and confirm the second copy starts on its own after the push-off. If it doesn't, check the three settings above and report back before changing anything.

---

## 7. Screens

Bottom tab bar: **Printer**, **Queue**, **Library**, **AMS** (Library added Dec 20, 2026, §7.4; on Dec 21, 2026 the **New** tab was replaced by **AMS**, §7.5, and printing now starts from **Print…** in the Library, §7.3). Design for multiple printers (a compact printer switcher in the header that hides itself when there's only one), even though only the P2S exists today.

### 7.1 Printer (home)

- Camera on top, 16:9, full width. **Tap to open a full-screen overlay** that fills the viewport and follows the phone's rotation. iPhone Safari has no Fullscreen API for images and no orientation lock, so this is a CSS overlay, not real fullscreen.
- Live / Snapshot toggle (snapshot refreshes every few seconds) to save data on cellular, and a **frame-rate choice for Live: 2, 5, 10 or 30 fps** (default 5; 30 fps is roughly 25 GB an hour). Show the rough data use per hour under the controls. Remember both choices on the device; Safari can't tell cellular from Wi-Fi. Start in Snapshot until I pick otherwise.
- Under it: job name + cover thumbnail, progress bar with %, **time left and ETA clock time**, layer X / Y.
- Temperatures row: nozzle, bed, chamber (current / target).
- AMS strip: colored chips for each tray with material and remaining %, active tray highlighted.
- Status chips: door open/closed, chamber light, FarmLoop on/off for the current job, Wi-Fi signal.
- HMS errors as a dismissible red banner with the error text.
- Actions: Pause/Resume, Stop (guarded), Chamber light toggle, "Plate is clear" when `awaiting_plate_clear` is true.
- **Print speed** (added Dec 22, 2026): Silent / Standard / Sport / Ludicrous under Pause and Stop while printing or paused, with what each does. Shown at once, put back if Bambuddy refuses.
- Idle state: last finished job with its thumbnail (`GET /archives/last-per-printer`), and what's next in the queue. The "Start next in queue" shortcut is an action, so it comes with Phase 2.
- Connection indicator (WebSocket live / reconnecting / offline / session expired).

### 7.2 Queue

- Segmented control: **Up next** (pending + printing) / **Done** (history).
- Cards: thumbnail, name, est. time, filament color dot + type, FarmLoop badge, batch progress ("3 of 10"), `waiting_reason` when present.
- Drag handle to reorder (long-press to drag; dnd-kit touch sensor with a delay; `-webkit-touch-callout: none` and `user-select: none` on cards).
- Overflow menu: Start (held jobs), Skip the preheat (while preheating), Move to top, FarmLoop on/off, Cancel, Delete; Stop for the printing job. (No swipe actions in v1; swipe and drag on the same card fight each other.)
- Consecutive copies of a multi-copy job (same `batch_id`) show as one card ("×3", "2 of 5 done") and move and change together.
- When jobs were skipped after a failed print, a banner lists them with "Put back in the queue" (§5.3, resume after failure).
- Freshness: poll every 5–10 s while the tab is visible, and refetch on `print_start`, `print_complete` and `queue_item_*` WebSocket events. No pull-to-refresh (home-screen apps don't have one built in); a refresh button in the header is enough.

### 7.3 New print (step-by-step sheet)

Since Dec 21, 2026 there's no New tab: **Print…** (or **Slice and print…**) on a file in the Library opens these steps in the Library tab's place, from step 2. **Back** on the first step, or **Cancel**, returns to the same folder; queueing jumps to the Queue tab. The steps stay put while you look at another tab.

1. **Pick file** — done in the Library (§7.4): folders, search, sort, upload. (Before Dec 21 this was the New tab's own first step, with Recent files first and search.)
   - **Phase 3 accepts sliced `.3mf` only.** STL and unsliced 3MF uploads go into the library but are shown as "needs slicing" until Phase 4. `.step/.stp` once Bambuddy supports slicing them.
2. **Plate** — only if the 3MF has more than one plate; show plate thumbnails.
3. **Filament** — from `filament-requirements`, show each required filament and auto-match to loaded AMS trays by type + color, using global tray IDs (§5.5). Let me change a match by tapping. Warn on mismatches.
4. **Options** — Quantity stepper, **FarmLoop switch (default on)**, Start: "When printer is free" / "Top of queue" / "Hold (manual start)". Collapsed "Advanced": bed leveling, flow calibration, timelapse, require previous success.
5. **Review & Queue** — summary card, one big button. After success, jump to the Queue tab with the new item highlighted.

**Print size guard** (added on request): the review warns, and the button reads "Queue anyway", when the sliced plate is **taller than 190 mm** or reaches within **5 mm of the bed's left or right edge**, where the plate clips sit (X 5–251 mm on the P2S's 256 mm bed). Warnings only. The numbers are `PRINT_LIMITS` in `src/config.ts`. The size is read from the sliced 3MF with HTTP range requests (about 75 KB, not the whole file): the footprint from `Metadata/plate_<n>.json` (`bbox_all`, bed coordinates: each object's first layer, or its brim when it has one, plus the prime tower; checked in Bambu Studio's source, `Plater::priv::generate_first_layer_bbox` and `PrintObject::get_first_layer_bbox`) and the height from the G-code header's `; max_z_height:`. The Library's file details show the same check for a sliced single-plate file. Checked on my files (Dec 20, 2026): the 1 h 11 min P2S_Final is 254 mm wide, wider than the 246 mm between the clips.

**Phase 4 slicing step:** if the file needs slicing, add a **preset step** (printer, process and filament presets, or use the file's embedded settings), start the slice job, show progress from `GET /slice-jobs/{job_id}`, then continue to step 2 with the sliced result.

---

### 7.4 Library

Added on request after Phase 4: Bambuddy's file library on the phone.

- Folders as a list with a breadcrumb (Library › MakerWorld › …), sub-folders first, then the folder's files. Search covers every folder and names each hit's folder. Sort: Recent, Most printed, Name.
- **Upload from phone** puts the file in the folder you're in; **New folder** makes one there.
- **Import from MakerWorld** (added Dec 22, 2026), through Bambuddy's importer: paste a model link (or **Paste**, which also finds the link inside shared text), **Find** (`POST /makerworld/resolve`), then **Import** one print profile (`POST /makerworld/import` with `model_id`, `profile_id`, `instance_id`, `folder_id`). Each profile shows the printer it was made for, its filament count and whether it needs an AMS; profiles imported before show **Open** (from `GET /makerworld/recent-imports`, whose `source_url` ends `#profileId-…`). Into the folder you're in, or at the top level Bambuddy's own MakerWorld folder. The file opens ready for **Slice and print…** (MakerWorld files are unsliced). Downloads need Bambuddy signed in to Bambu Cloud (`GET /makerworld/status`); the sheet says so when it isn't. Images go through Bambuddy's `/makerworld/thumbnail` proxy, MakerWorld's image hosts only. Cloudflare gives up on a request after 100 s; the app says the download may still finish.
- Tapping a file opens its details: kind (sliced for which printer, needs slicing, STEP), print time, filament, how often and when it was last printed, when it was added, folder, size, notes, the filaments by slot and the plates.
- Actions: **Print…** opens the print steps with the file chosen (an unsliced one's button reads **Slice and print…** and goes to the slice step), **Rename** (extension kept), **Move**, **Delete** (to Bambuddy's trash, says so).

### 7.5 AMS

Added Dec 21, 2026, in place of the New tab. No load or unload controls; drying can be started and stopped since Dec 22, 2026 (below).

- One card per AMS unit: its letter and the name given to it in Bambuddy (`GET /printers/{id}/ams-labels`), its model from `module_type` (`ams` AMS, `ams_f1` AMS Lite, `n3f` AMS 2 Pro, `n3s` AMS HT, `n10a` AMS 3H, `n11a` AMS 3P; Bambuddy's `bambu_mqtt.py`), humidity and temperature worded Dry/Fair/Too humid and Good/Warm/Hot against Bambuddy's `ams_humidity_good/fair` and `ams_temp_good/fair` settings (defaults 40/60 % and 28/35 °C). The AMS 3H's dryer readings when present.
- Drying: `dry_time` is minutes left; when it's over 0 a _Drying_ line shows the filament, target and time left, with **Stop** (asks first). `dry_countdown_stalled` reads as "set but not running", as Bambuddy shows it.
- **Dry…** (added Dec 22, 2026) on units with a dryer (`n3f`, `n3s`, `n10a`, `n11a`) when `supports_drying`. It opens on Bambuddy's drying plan (§5.1) at the inlet-safe temperature, as its auto-drying starts, and says why: which spools hold the temperature down and which would like it hotter, spools to unload for the hotter setting (with a choice of the two), spools this AMS can't fully dry, and that it's printing. A material (Bambuddy's table, with any `drying_presets` from its settings) sets its temperature and hours for this AMS model; temperature (45 to the model's top, steps of 5) and time (1–24 h) can be changed, with a warning when it's hotter than a loaded spool should take. Optional "Turn the spools" (not on the AMS 3H). After the start, the card waits up to 90 s for the AMS to report the cycle, then says if it didn't. `dry_sf_reason` disables Dry… with the reason; screen-only printers get a note instead.
- One row per slot: filament (`tray_sub_brands`, else `tray_type`), percent left from the RFID tag (`remain`, -1 means unknown), and the colour name, brand and grams left of the spool assigned to the slot in Bambuddy's inventory or Spoolman (`GET /printers/{id}/inventory-remain`, only for slots Bambuddy counts as loaded and assigned). Nozzle range and recommended drying from the tray. **In use** from `tray_now` (255 means nothing loaded).
- The external spool has no sensor: its `remain` is ignored (it reads 0), here and in the Printer tab's strip.
- `ams_status_main` 1/2/4 shows "Changing filament…", "Reading a spool's RFID tag…", "Calibrating…". A line under the cards says whether AMS filament backup is on.
- Live with the printer status over the WebSocket. Spool grams refetch on Bambuddy's `inventory_changed`, `spool_usage_logged`, `spool_assignment_*`, `spool_auto_assigned` and print events, and every 60 s while the tab is open.
- **WebSocket quirk:** status updates send the tray temperatures (`nozzle_temp_min/max`, `drying_temp`, `drying_time`) as strings (`"55"`, `"0"`), REST as numbers. The app converts them before use.
- Not `status.ams_mapping`: despite its name it maps AMS units to nozzles, not a print's filaments to trays.

### 7.6 Training photos

Added Dec 23, 2026: photos of the build plate around each push-off, sorted into **empty** and **occupied**, to train a model that tells whether the plate is clear. It's used rarely, so it isn't a tab: **About (ⓘ) → Tools → Training photos**.

**Capture service** (`capture/server.mjs`, its own container next to nginx, §4). One file with no dependencies on Node 24. It follows Bambuddy's WebSocket (`printer_status`, partial updates merged into the last full status from REST) and takes photos with `GET /printers/{id}/camera/snapshot`:
- **Before:** while the printer is `RUNNING`, the bed target changes to the **marker, 1 °C** (`BED_MARKER`). The end G-code does this as it starts, so the part is still on the plate. Filed straight into `occupied/`.
- **After:** that same print (same `subtask_name`, within 60 min) goes from `RUNNING` to `FINISH`, so after the push-off. The plate is probably empty, but that has to be checked, so it goes into `unsorted/`. A failed or cancelled print gets no after photo.
- **Light:** if the chamber light is off, it's turned on (`POST /printers/{id}/chamber-light?on=true`), the camera gets 1.5 s to adjust, and the light goes back off afterwards.
- **Bed height:** the service can't move the bed, so the end G-code has to hold it at the same height for both photos (below).
- Each photo is `<id>.jpg` plus `<id>.json`: kind, label, hard-case tags, when it was taken and sorted, the printer, the job and its queue item, plate type, filament, the paired photo, and whether the light was turned on. The folder a photo is in *is* its label: `unsorted/`, `empty/`, `occupied/`, `discarded/`. That's the usual layout for training an image classifier, so `empty/` and `occupied/` can be used as they are.
- API under `/training/` (nginx passes it on): `GET status`, `GET photos?folder=`, `GET photos/{id}.jpg`, `POST photos/{id}/label` (`{label, tags}`), `POST capture` (`{printer_id}`, for a photo by hand), `GET health`.

**End G-code it relies on** (in Bambuddy's P2S end G-code, around the push-off):
1. Move the bed to the photo height, the same every time, and wait for the moves to finish (`M400`).
2. `M140 S1`: the marker. Turning the bed off with `S0` instead would take no photo. Nothing else should set the bed to exactly 1 °C.
3. Hold still for about 10 s (`G4 S10`), so the status update arrives and the photo is taken before anything moves. `BEFORE_DELAY_MS` can wait a little longer if photos come out blurred.
4. Push off.
5. End with the bed back at the photo height. The after photo is taken as soon as the printer reports the print finished.

**Sorting screen** (`src/components/training/TrainingSheet.tsx`). The after photos (and any taken by hand) to sort, oldest first:
- Swipe **right for empty**, **left for occupied**, or use the buttons. **Discard** files a blurred, dark or blocked photo out of both sets. **Undo** puts the last one back.
- The before photo of the same print sits beside it for comparison, with the job, time, filament and plate.
- **Hard case** chips, black on black, thin strings and small parts, tag the photo as it's filed.
- **Collected:** counts per folder and per hard case, so it's clear which cases need more photos.
- **Take a photo now** takes one of the plate as it is, for a hard case set up by hand; it joins the ones to sort.
- Results and problems show in the sheet, not as toasts, which would be hidden behind the open sheet. When the service isn't running, only this screen says so; it doesn't count against the connection to Bambuddy.

### 7.7 Notifications

Added Dec 23, 2026: Web Push notifications to each phone that turns them on, with its own choice of events. **About (ⓘ) → Tools → Notifications.** User guide: [NOTIFICATIONS.md](NOTIFICATIONS.md). Clip saved is left out while clip recording is parked (branch `clip-recording`).

**Sending** (`capture/notifications.mjs` and `capture/webpush.mjs`, in the capture service, §7.6). Web Push with VAPID (RFC 8292) and `aes128gcm` encryption (RFC 8291), on `node:crypto` alone. The keys are made on first start; they and the phones are kept in `STATE_DIR` (the `notifications` volume), the private key owner-only. A phone the push service no longer knows (404/410) is forgotten. The same notification isn't sent twice within a minute.

| Event | Source |
|---|---|
| **Print finished** | WebSocket `print_complete` with `completed`. 4 s later it reads `awaiting_plate_clear` and the pending queue for what's next: *clear the plate to start the next job (N waiting)*, *ready to come off the plate*, or *the next job starts by itself*. |
| **Plate not clear** | WebSocket `plate_not_empty` (Bambuddy's camera check paused the print). The pause it caused isn't announced again. The sheet warns when `plate_detection_enabled` is off for a printer. |
| **Door problem** | `door_open` for `DOOR_OPEN_S` (30 s) while `RUNNING` or `PREPARE`, once per opening. HMS codes `03009600…` (door open, paused for the door, Hall sensor faults) and print errors `0300404B`, `0300800F`, `03008042` (paused or stopped for the door), each once while it shows. |
| **Job paused or failed** | `PAUSE` lasting 10 s, with the HMS reasons, progress and layer; `print_complete` with `failed` or `aborted`; WebSocket `queue_item_failed`. Phones with this on also get plate and door stops. |
| **Cooldown drifting** | Below. |

**Cooldown.** The wait in the FarmLoop end G-code (§6) is fixed; the bed's cooldown changes with the room. On each print the service follows the bed from its target dropping below the release temperature while `RUNNING` (the printer's own end G-code turning it off):
- **Waited:** until the bed target becomes the marker, `M140 S1` (`BED_MARKER`, §7.6), just before the push-off.
- **Needed:** until the bed reaches the **release temperature**: Bambuddy's `bed_cooled_threshold` (35 °C by default, read hourly), or `COOLDOWN_RELEASE_C`. If the bed heats again first, or 30 min pass after the marker, it's estimated: Newton cooling toward the chamber temperature, or a straight line from the last minute's samples.
- When they differ by more than `COOLDOWN_MARGIN_MIN` (2), it says *too short* (with the bed's temperature at the push-off) or *longer than needed*, when the direction changes and then at most daily. The last 20 measurements are kept; the sheet shows the latest. Prints without the marker aren't measured.

**API** under `/notifications/` (nginx passes it on): `GET config` (public key, Bambuddy connection, phone count, door and cooldown settings, cooldown history, recent notifications), `GET|PUT|DELETE devices/{id}` (id = the first 22 characters of the base64url SHA-256 of the subscription endpoint, so a phone finds itself without storing anything; `PUT {subscription?, prefs?}`), `POST devices/{id}/test`, `POST replace` (`{old_endpoint, subscription}`, from the service worker's `pushsubscriptionchange`).

**In the app:**
- `public/push-sw.js`, imported into the generated service worker (`importScripts` with a content hash so a change reaches installed apps): shows each push, opens or focuses the app on a tap, and renews a subscription the browser replaced.
- `src/lib/push.ts` wraps the browser (`PushManager`, permission, standalone check); mock mode swaps in a fake.
- The sheet (`src/components/notifications/NotificationsSheet.tsx`) explains what's needed when it can't work: iOS asks for a home-screen app (iOS 16.4+), permission denied points to Settings. The permission request starts from the tap, as iOS requires. Each switch saves at once (optimistic, rolled back on failure). Also: the last cooldown measurement, a last-error warning, Send a test notification, Turn off on this phone, how many other phones are signed up, and the last notifications sent.

## 8. PWA & mobile details

- Manifest: name "Bambuddy Go", short name "Print", `display: standalone`, `start_url: "/"`, `scope: "/"`, unique `id`, dark theme/background colors, maskable icons + `apple-touch-icon`. **No `orientation`** (a portrait lock would block the landscape camera view). Generate an original simple icon (not Bambu's or Bambuddy's logo).
- iOS: status-bar style, safe-area insets (`env(safe-area-inset-*)`), no 300ms tap delay issues, inputs at ≥16px to avoid zoom. (`apple-mobile-web-app-capable` is legacy; the manifest is what iOS uses now, but the meta tag is harmless.)
- **Service worker:** precache the app shell only. **Register no runtime routes for `/api/`**: requests that match no route never go through the service worker, which keeps camera streaming working in Safari and ensures printer data is never served from cache. (A Workbox `NetworkOnly` route would still pass requests through the service worker.) Add `/signin` and `/api/` to `navigateFallbackDenylist` (later `/training/` and `/notifications/` too). The one addition is `push-sw.js` for notifications (§7.7), imported with `importScripts`; it handles push events only, no fetches.
- **Updates:** iOS checks for a new service worker only when a home-screen app is launched from cold, never when it comes back from the background, and that launch is already running the old version from the precache. So the service worker is built in prompt mode (a new version waits) and the app registers it itself (`src/state/updates.ts`).
  - It checks at launch, on every return to the screen (at most every 15 s) and hourly while open.
  - It switches with a reload when nothing would be lost: within 20 s of coming on screen, where the reload reads as part of opening the app, or once in the background. It never switches with a sheet open, an action or upload under way, a print being set up, or the camera full screen.
  - After the reload it says *Bambuddy Go updated*. About shows a waiting version (**Update now**) and has **Check for updates**.
- Offline: show a clear "Can't reach Bambuddy" state rather than stale data; keep last-known status visibly marked as stale with a timestamp.
- Handle `visibilitychange` / `pagehide`: on hide, tear down the camera `<img>` and beacon `/camera/stop` (§5.2), and pause WebSocket reconnect attempts; on show, reconnect and refetch.
- Touch targets ≥44px, one-handed reach for primary actions, haptics-free (not available in iOS PWAs).
- **Cloudflare Access session expiry:**
  - With an expired session, Access redirects API calls to its login domain. A normal `fetch` follows that redirect, fails CORS and throws a `TypeError`, which looks exactly like being offline. So the API client sends every request with **`redirect: "manual"`** and treats `response.type === "opaqueredirect"` as **session expired**. Also treat an HTML response where JSON was expected the same way.
  - The WebSocket can't see the redirect. When it fails to connect, make one REST call to tell "offline" from "session expired".
  - On session expired, show "Session expired — tap to sign in again". The button navigates to **`/signin`**, not `location.reload()`. A reload would be answered by the service worker's cached app shell and never reach Cloudflare. `/signin` is excluded from the service worker, so the request goes through Access (login), then nginx redirects back to `/`.
  - Home-screen apps on iOS keep their own cookies, separate from Safari. Phase 0 must prove the sign-in round trip works inside the installed app (see §10).

---

## 9. Security notes

- The app has no secrets in it. Protection comes from Cloudflare Access in front of the whole hostname.
- On the LAN, Bambuddy itself is open: it listens on the VM's port 8000 with its login off, so anyone on my network has full control. Cloudflare Access only protects the internet path. Acceptable at home; noted so it's a conscious choice.
- With Bambuddy's login off, `GET /printers/` includes each printer's LAN **`access_code`**. It reaches the phone (behind Access) because the app needs that list. The app must never display, log or persist it, and mock fixtures must not contain a real one.
- The capture service (§7.6) has no login of its own. It listens on `127.0.0.1` only, so it's reached through nginx, behind Access, like the rest. Of `GET /printers/` it keeps each printer's id and name only, never the `access_code`. It serves and moves photos only by id (letters, digits, `-`, `_`), and accepts only the four labels and short lowercase tags.
- `GET /settings/` returns all of Bambuddy's settings. The app reads `require_plate_clear` and `gcode_snippets` from it for the FarmLoop warnings and keeps nothing else. The capture service reads `bed_cooled_threshold` from it for notifications (§7.7) and keeps nothing else.
- Notifications (§7.7): the routes are behind Access like the rest, with no login of their own. The VAPID private key stays on the server, in the `notifications` volume (mode 0600). A phone's subscription is accepted only for an `https://` endpoint (loopback `http://` too, for tests), with keys of the right size, and is never returned by the API. Notifications carry the printer's name, job, temperatures and reasons, encrypted end to end through Apple's push service.
- If I turn on Bambuddy's own login later, the app will need:
  - An API key sent as `X-API-Key` (or `Authorization: Bearer bb_…`), injected by **nginx** from an env var, not stored in the frontend. The key needs `printers:clear_plate` for FarmLoop, since turning on `clears_plate` requires it.
  - A camera stream token from `POST /printers/camera/stream-token` (60-minute token, appended as `?token=`).
  - A WebSocket token from `POST /auth/ws-token` (appended as `?token=`; the server closes with code 4401 when it's missing or expired).
  Design the API client so adding these later is a small change, but don't build it now.

---

## 10. Phases

Stop after each phase for me to test on my iPhone.

### Phase 0 — Scaffold, deploy pipeline, and the risky plumbing

**Status (Dec 20, 2026):** built. Lint, type-check and build pass, and the dev proxy was tested against my Bambuddy (REST, WebSocket, MJPEG, `/signin`). Waiting on deployment and the iPhone checklist in DEPLOY.md §6. The Docker image hasn't been test-built yet.

- Repo, Vite + React + TS + Tailwind, ESLint/Prettier, GitHub Actions (lint, type-check, build).
- Dockerfile + nginx config (host networking) + compose, `DEPLOY.md`.
- Dev proxy + mock mode with fixtures; generated API types (§3.5).
- Typed API client (with `redirect: "manual"` and session-expiry detection) + WebSocket client with reconnect and partial-update merging.
- **Done when**, on my iPhone, from the new hostname:
  1. The placeholder page installs to the home screen and shows "Connected to Bambuddy" with the printer's name from `GET /printers/`.
  2. The WebSocket indicator shows "live" through the Tunnel.
  3. A camera stream plays over **cellular** through the Tunnel and nginx.
  4. Session expiry works end to end: I revoke my session in the Cloudflare dashboard, relaunch the home-screen app, see "Session expired", tap sign in, complete Google SSO *inside* the app, and land back in the app connected.

### Phase 1 — Printer view (read-only)

**Status (Dec 20, 2026):** built. Tested against my Bambuddy through the dev server in a phone-size headless Chrome: snapshot mode opens no stream; live at 2 fps and 10 fps delivers that rate; hiding the app ends the stream at once (`camera/status` → `active: false`) and returning restarts it. Waiting on the iPhone checklist in DEPLOY.md §7, together with Phase 0's.

- Everything in §7.1 except the action buttons.
- Bottom tab bar in place; Queue and New are placeholders until Phases 2 and 3. Bambuddy's version and the app build moved to an About sheet (ⓘ in the header).
- **Done when:** the camera and live progress update on my phone over cellular, and the stream stops when I leave the app (confirmed with `GET /printers/{id}/camera/status` or Bambuddy's logs).

### Phase 2 — Printer actions + Queue

**Status (Dec 20, 2026):** built. Every action was exercised in mock mode in a phone-size headless Chrome (19 checks: pause/resume, hold-to-stop, light, plate clear, move to top, touch drag, FarmLoop on a batch, held start with the filament prompt, cancel, delete, Done list, skipped-jobs banner). Against my Bambuddy, only read-only: the Queue and Done lists render my real jobs, with every command blocked in the browser. Waiting on the iPhone checklist in DEPLOY.md §8.

- Pause/Resume/Stop, chamber light, plate-clear button.
- Queue tab per §7.2, including FarmLoop toggle on pending items and reorder.
- **Done when:** I can reorder, start a held job, cancel, and flip FarmLoop on a queued item from my phone. ("Start now" turned out to mean "skip the preheat" in Bambuddy, §5.3.)

### Phase 3 — New print + FarmLoop loop

**Status (Dec 20, 2026):** built. In mock mode in a phone-size headless Chrome (20 checks): library list with search, sort, folders, "needs slicing" and "sliced for another model"; multi-plate pick; filament auto-match and manual tray picks; FarmLoop on by default and remembered per printer; the three warnings; copies, top of queue; queueing jumps to the Queue tab with the new job highlighted; upload of a sliced file continues, an STL doesn't. Against my Bambuddy, read-only: my 15 library files list with thumbnails, Benchy's white PLA matches the yellow PLA in A3 (the tray Bambuddy itself picked), and no warnings show because my settings are now right. Waiting on the 2-copy FarmLoop test in DEPLOY.md §9.

- §7.3 flow from the library and phone upload (sliced `.3mf` only), AMS mapping, quantity/batches.
- FarmLoop defaults, both-flags behavior and setting warnings from §6.
- **Done when:** I can queue a 2-copy FarmLoop job from my phone and both copies print with the plate pushed off in between, no manual confirmation.

### Phase 4 — Polish

**Status (Dec 20, 2026):** built. In mock mode (15 checks): an STL and an unsliced 3MF go through the slice step with the right defaults, a loaded spool sets its preset, progress shows, the sliced file carries on through the usual steps, a failed slice explains itself, the plate check reads "looks empty" or explains that calibration is missing. Against my Bambuddy, read-only: my STL gets *Bambu Lab P2S 0.4 nozzle*, *0.20mm Standard @BBL P2S* and the preset for the spool in use; my unsliced P2S_Final asks for its plate, then offers "Use the file's own settings" (on). Notifications: [NOTIFICATIONS.md](NOTIFICATIONS.md) recommended **Notify!** (Live Activities), with ntfy for photos (since Dec 23, the app sends its own, §7.7). Shortcuts: [SHORTCUTS.md](SHORTCUTS.md). Waiting on the checklist in DEPLOY.md §10.

How the slice step picks presets (ported from Bambuddy's `slicePresetPicker.ts`, compatibility simplified to `compatible_printers` plus the "@BBL <model>" in the name):
- **Printer:** the one the 3MF was made with, else "Bambu Lab <model> <nozzle> nozzle".
- **Process:** the 3MF's own if it fits the printer, else the compatible one nearest 0.20 mm (preferring "Standard" on a tie, where Bambuddy takes the first alphabetically).
- **Filament:** per project slot, the right material on the right printer, nearest colour, higher tier. An STL's single slot takes the spool in use, by Bambu's naming ("Bambu PLA Basic @BBL P2S", "Generic PETG @BBL P2S").
- **"Use the file's own settings":** offered and on when a 3MF was made for the chosen printer preset.
- **Build plate** (added on request): Auto (the process preset's own plate), Cool Plate, Cool Plate SuperTack, Engineering Plate, Smooth PEI / High Temp Plate or Textured PEI Plate, Bambuddy's list, sent as `bed_type` (the slicer's `curr_bed_type` names; any other name slices as Cool Plate). Remembered per printer. Not sent with the file's own settings, which carry their own plate: the row says so instead.

- Slicing flow for STL and unsliced 3MF, including the preset step (§7.3). STEP shows why it can't be sliced.
- Camera plate check before starting a FarmLoop job.
- **Notifications:** use Bambuddy's built-in providers instead of building Web Push, which would need a server with signing keys (VAPID) and contradicts "no backend beyond nginx". *(Changed Dec 23, 2026: with the capture service in place, the app sends its own, §7.7. Notify! stays as an option for Live Activities.)* Bambuddy supports ntfy, Pushover, Bark, Telegram, Gotify and others, plus **Notify!**, an iOS app with Live Activities and Lock Screen widgets. Recommend one and document the setup; note that iOS opens notification links in Safari, not in the home-screen app.
- iOS Shortcut ideas (e.g. "What's my printer doing?"): research only. Start from the webhook endpoints in §5.6 and the Cloudflare service-token requirement noted there.

---

### Library tab (after Phase 4)

**Status (Dec 20, 2026):** built (§7.4). In mock mode (18 checks): folders and breadcrumb, an empty folder, search across folders, details with plates and filaments, Print… into the New tab, rename, move, delete, upload into a folder, new folder. Phases 2–4 walkthroughs still pass (54 checks). Against my Bambuddy, read-only: the top level (MakerWorld, 8 files, plus 7 files), the MakerWorld folder and a file's details (PETG 13 g + TPU 3 g) are right. Waiting on DEPLOY.md §11.

---

### AMS tab, New tab removed (Dec 21, 2026)

**Status (Dec 21, 2026):** built (§7.3, §7.5). In mock mode: the AMS tab (20 checks, including a `?scenario=drying` with a named, drying, humid AMS that's changing filament, and offline), and the earlier walkthroughs moved to start from the Library (Phase 2 19, Phase 3 17, Phase 4 15, Library 20, plate type 8, size guard 6). Against my Bambuddy, read-only: AMS 2 Pro at 16 % and 26.6 °C; A1 Candy Red PLA Silk+ 92 % / 920 g, A2 black PETG (no RFID), A3 Sunflower Yellow PLA Basic in use, A4 Blue TPU for AMS 100 % / 1.0 kg, external TPU; Print… on Benchy opens the filament step and Cancel returns to the Library. Waiting on DEPLOY.md §12.

---

### Drying, print speed, MakerWorld import (Dec 22, 2026)

**Status (Dec 22, 2026):** built (§5.1, §7.1, §7.4, §7.5). In mock mode (54 checks): the speed presets (and none when not printing); the drying sheet's suggestion and reasons, materials, steppers and limits, start, the running cycle and Stop, a blocked AMS (`?scenario=dry-blocked`) and the unload-first choice (`?scenario=dry-pullout`); MakerWorld links that aren't, a missing model, Paste with the link inside shared text, the profiles, importing into Bambuddy's MakerWorld folder and into an open folder, Open for an imported profile, on into Slice and print…, and Bambuddy not signed in (`?scenario=makerworld-signed-out`). Earlier walkthroughs unchanged (105 checks). Against my Bambuddy, read-only (nothing started or looked up): P2S firmware 01.03 dries from the app; the plan for AMS A is 45 °C for 12 h, held by the PLA in A1 and A3, with the PETG in A2 and the TPU for AMS in A4 wanting 65 °C and the TPU not fully dryable; Bambuddy is signed in to Bambu Cloud; speed is hidden while the printer isn't printing. Waiting on DEPLOY.md §7, §11 and §12.

---

### Updates without relaunching (Dec 22, 2026)

**Status (Dec 22, 2026):** built (§8). On real production builds (mock data), with five builds served in turn on one port (16 checks): coming back to the app loads a new version by itself and says *Bambuddy Go updated*; an open sheet holds it back; mid-use it waits for the background; About's Check for updates says when there's nothing new, finds a new version and Update now loads it; a sheet open on return lets it through once closed; opening from cold starts on the cached version and switches within seconds. Waiting on the phone: this one deploy still needs two relaunches, because the installed version can't do this yet.

---

### FarmLoop clearance gate (Dec 23, 2026)

**Status (Dec 23, 2026):** built (§6). The app's own reading and checks were run in Node on three P2S files from Bambu Studio 2.09: a Benchy and a 3-part cereal box clear (back edges at Y 136 and Y 200); the 256 mm-deep poop bin riser is stopped at the back edge, 45.9 mm past Y 210. Each check reads about 75 KB in 4 range requests. In mock mode in a phone-size headless Chromium (24 checks): Benchy queues with FarmLoop on; Hinge test (too tall) queues with both flags off, says by how much, and leaves the remembered choice alone; Phone stand's prime tower (plate 1) and its four instance-copied feet (plate 2) are caught; turning FarmLoop off clears the notice; `?scenario=size-unreadable` fails closed and **Check again** recovers; in the queue, FarmLoop on is refused for Hinge test and Phone stand and goes through for all three Cable clips copies. Waiting on DEPLOY.md §9 step 6, and on the posts being measured.

### Training photos (Dec 23, 2026)

**Status (Dec 23, 2026):** built (§7.6). The capture service against a stand-in Bambuddy (REST and WebSocket, 36 checks): a before photo when the marker is set mid-print and an after photo, paired with it, when that print finishes, with the job's details; none without the marker, for a failed print, or for the marker while idle; the light turned on and back off, or left alone when already on; a camera failure reported with the light restored; photos served, filed, moved back and tagged; bad labels, tags and ids refused; a photo by hand; the counts the same after a restart; Bambuddy down when the service starts (as after a reboot) is reported once and reconnected by itself when it comes up. (Node's WebSocket reports a refused connection with `error` alone, never `close`, so the service retries on either.) The sorting screen in mock mode in a phone-size headless Chromium (44 checks): opened from About; swipes right and left (a short drag files nothing), the buttons, Discard, Undo with its tag kept, the hard-case chips and the counts that follow; Take a photo now; a refused sort comes back to sort and says why (`?scenario=capture-sort-fails`); the service not running (`?scenario=capture-down`) and not reaching Bambuddy (`?scenario=capture-disconnected`). End to end, the dev app (not mock) through its proxy to the real service on a seeded before/after pair (15 checks): both photos load, a swipe moves the files to `empty/` with the tag and sort time in the `.json`, Undo and Discard move them on, and the reason Bambuddy is out of reach shows. Waiting on the end G-code (§7.6) and DEPLOY.md §13.

### Notifications (Dec 23, 2026)

**Status (Dec 23, 2026):** built (§7.7). The encryption and signing checked against the `http_ece` library and by verifying the JWT (18 checks). The events against a stand-in Bambuddy with a fake clock (59 checks): signing up, its checks and per-phone choices; a test push; a gone phone forgotten; finished, with each kind of what's next; plate not clear, its pause not announced twice whichever arrives first; a pause after 10 s and not a short one; the door open 30 s once per opening, door faults and door stops; failed, stopped and a queued job that couldn't start; the cooldown short, long, estimated after a reheat, said again only when it changes or a day later; renewing a subscription. The real service as its own process against a stand-in Bambuddy and push service (17 checks): sign-up and a test through it, `print_complete` and a door left open over the WebSocket arrive decrypted, training photos still answer, the keys and phones kept over a restart, the access code never logged. The sheet in mock mode in a phone-size headless Chromium (28 checks, 4 runs in a row): turn on, the switches saved and rolled back, test, turn off; not installed, unsupported, denied, the service down, a test that fails, plate check off; About's Tools; Training photos unchanged. Not yet tried with a real iPhone and Apple's push service. Waiting on DEPLOY.md §14.

---

## 11. Open items to confirm with me

- The FarmLoop posts' inner edges, for `FARMLOOP_CLEARANCE.minX`/`maxX` in `src/config.ts` (the plate-clip edges, X 5–251 mm, until measured).
- The bed height for training photos, and the end G-code lines around the push-off that hold it there and set the marker (§7.6).
- Final hostname (placeholder: `print.jaystoltzfus.com`).
- Repo name, and whether it's public or private (decides whether the VM pulls an image from GHCR, which needs a token for a private repo, or builds from git).
- How `cloudflared` runs on the VM: on the host, in a host-network container, or in a bridge-network container (decides the Tunnel target, §3.4).
- ~~Bambuddy's app setting "require plate clear"~~: **on** (checked Dec 20, 2026).
- ~~The P2S's own plate-clear setting~~: **follows the app setting** (override `null`, checked Dec 20, 2026).
