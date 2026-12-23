# Deploying Bambuddy Go

Bambuddy Go runs as one small container on the same machine as Bambuddy. nginx
in that container serves the app and passes `/api/` through to Bambuddy at
`127.0.0.1:8000`. Cloudflare Tunnel and Cloudflare Access sit in front, the same
way they do for Bambuddy. A second small container, the capture service, takes
the training photos of the plate (§13) and records a clip of the end of each
print (§14); nginx passes `/training/` and `/clips/` to it.

```
iPhone ──► print.example.com ──► Cloudflare Access ──► Tunnel ──► nginx :8080 ──► Bambuddy :8000
```

Throughout this guide, replace `print.example.com` with the hostname you choose
for Bambuddy Go, and `bambuddy.example.com` with the one Bambuddy already uses.

## 1. Put the code on the server

```sh
git clone <repo-url> ~/bambuddy-go
cd ~/bambuddy-go
```

For a private repo, the server needs read access: a GitHub deploy key, or
`gh auth login`. Copying the folder over with `scp` or `rsync` works too.

## 2. Start it

First make the folders for the training photos (§13) and print clips (§14).
The capture service runs as user 1000 and has to be able to write there; if
Docker made the folders itself, they would belong to root.

```sh
mkdir -p training clips && sudo chown 1000:1000 training clips
docker compose up -d --build
```

The container uses host networking, the same as Bambuddy's own compose file.
nginx listens on `127.0.0.1:8080`, so only the server itself can reach it.

Check it from the server:

```sh
curl -s http://127.0.0.1:8080/healthz                    # ok
curl -s http://127.0.0.1:8080/api/v1/updates/version     # {"version":"…",...}
curl -sI http://127.0.0.1:8080/signin | head -n 3        # 302, Location: /
```

If the second command fails, Bambuddy isn't answering on `127.0.0.1:8000`.
Check `docker ps` and Bambuddy's `PORT` setting.

## 3. Add the Tunnel hostname

In the Cloudflare dashboard: **Zero Trust → Networks → Tunnels →** your tunnel
**→ Public hostnames → Add a public hostname**.

- The subdomain and domain of `print.example.com`
- Service type `HTTP`, URL: see below

**Tunnel target.** Look at the hostname the same tunnel already uses for
Bambuddy (`bambuddy.example.com`) and copy its host, changing the port to `8080`:

| Bambuddy's hostname points at          | New hostname URL     | Change in `docker-compose.yml` |
| -------------------------------------- | -------------------- | ------------------------------ |
| `localhost:8000` or `127.0.0.1:8000`   | `localhost:8080`     | none                           |
| An IP address, e.g. `<server-ip>:8000` | same IP, port `8080` | `LISTEN: 0.0.0.0:8080`         |

The second case means `cloudflared` runs in a bridge-network container or on
another machine, so nginx has to listen beyond `127.0.0.1`. That opens port
8080 on your network, which is no more open than Bambuddy's port 8000 already
is. After changing `LISTEN`, run `docker compose up -d` again.

No extra tunnel settings are needed for the WebSocket or the camera stream.

## 4. Protect it with Cloudflare Access

**Zero Trust → Access → Applications → Add an application → Self-hosted.**

- Application domain: `print.example.com`
- Policy: the same as your Bambuddy application (who may sign in, and how)
- **Session duration: as long as you're comfortable with, e.g. 1 month.** A short
  session means the home-screen app asks you to sign in often.

## 5. Install on the iPhone

1. Open `https://print.example.com` in **Safari** and sign in.
2. Share button → **Add to Home Screen**.
3. Open it from the home screen. It should open full-screen, without Safari's address bar.

## 6. Phase 0 checklist

Do these on the iPhone, from the home-screen app:

1. **Connected.** Tap ⓘ in the header. The About sheet says _Connected to Bambuddy_
   with its version, and lists your printers.
2. **Live.** The header pill says _Live_. While a print runs, the progress and
   temperatures update on their own every few seconds.
3. **Camera over cellular.** Turn Wi-Fi off, choose **Live** under the camera,
   and the stream plays.
4. **Session expiry.**
   1. In Cloudflare, revoke your session: **Zero Trust → My Team → Users →** you
      **→ Revoke session**, or the application's **Revoke existing tokens**.
   2. Close the home-screen app fully (swipe it away) and open it again.
   3. You should see **Session expired**. Tap **Sign in again**, sign in inside
      the app, and land back on the app, connected.

If step 4 gets stuck or bounces you into Safari, note exactly where. That's the
riskiest part of the project, and it decides how the rest is built.

## 7. Phase 1 checklist (printer view)

On cellular, from the home-screen app:

1. **Snapshot.** The camera starts in **Snapshot** and the picture refreshes
   every 10 s or so. The label in its corner says how old the picture is.
2. **Live and frame rate.** Choose **Live**, then try **2**, **5**, **10** and
   **30 fps**. Each switch takes a few seconds, then the video runs at the new
   rate. Close the app fully and reopen it: it remembers your choice.
3. **Full screen.** Tap the picture. It fills the screen; turn the phone
   sideways and it follows. The ✕ closes it.
4. **Progress.** While a print runs: name and cover, progress bar, time left,
   finish time and layer update on their own. Temperatures, the AMS trays (the
   one in use outlined) and the chips (door, FarmLoop, Wi-Fi) match the printer.
5. **Errors.** Open the printer's door during a print: a _front door is open_
   banner appears. ✕ hides it in the app only.
6. **Idle.** When nothing is printing: the last print with its picture, and
   what's next in the queue.
7. **The stream stops when you leave.** With **Live** on, go to the home screen.
   On the server, with your printer's ID (from `/api/v1/printers/`):

   ```sh
   curl -s http://127.0.0.1:8000/api/v1/printers/<printer-id>/camera/status
   ```

   should show `"active":false` within a few seconds. Return to the app and the
   video starts again.

## 8. Phase 2 checklist (actions and queue)

These send real commands to the printer. Try them with a short test print.

1. **Pause and resume.** **Pause** asks first, then the printer pauses and the
   button turns into **Resume**.
2. **Stop.** **Stop** opens a sheet; a quick tap on **Hold to stop** does
   nothing. Hold it for about a second to stop the print. A queue job then
   shows as _Cancelled_ under **Queue → Done**.
3. **Chamber light.** The switch turns the light on and off.
4. **Plate is clear.** After a print finishes (with Bambuddy's _require plate
   clear_ setting on), **Plate is clear — start next** appears. It asks first,
   then the next job starts.
5. **Queue.** Under **Queue → Up next**:
   - press and hold a job's ⠿ handle, then drag it to a new place;
   - ⋯ → **Move to top**;
   - ⋯ → **Turn FarmLoop on/off**, and the FarmLoop badge follows;
   - ⋯ → **Start** on a held job;
   - ⋯ → **Cancel** (it moves to **Done**) and **Delete** (it's gone).

   Check each change in Bambuddy's own queue page too.

6. **After a failed print.** Jobs that needed the print to succeed are skipped,
   and a banner offers **Put back in the queue**.
7. **Print speed.** While printing, **Print speed** under Pause and Stop:
   pick **Sport**. It's selected at once, and within a few seconds the
   printer's screen shows Sport and the time left drops. Put it back to
   **Standard**.

## 9. Phase 3 checklist (new print and FarmLoop)

1. **Pick a file.** Prints start in **Library**: tap a file, then **Print…**.
   The print steps take the Library tab's place; **Back** on the first step or
   **Cancel** returns to the same folder.
2. **Upload.** **Upload from phone** with a sliced `.gcode.3mf` from the Files
   app: it uploads and opens its details, ready for **Print…**.
3. **Filament.** Each filament the file needs shows the tray it'll use. Tap one
   to pick another tray; a different colour or material is flagged.
4. **The real test, a 2-copy FarmLoop job.** Pick a short print, set **Copies**
   to 2, leave **FarmLoop** on (no warnings under it), and queue it. Both copies
   should print one after the other, with the part pushed off in between and no
   "Plate is clear" needed.

   If the second copy doesn't start on its own, don't change anything yet: note
   what the Printer tab says and what Bambuddy's queue shows (PLAN §6).

5. **Print size guard.** On the review, the print's size is shown. A file taller than the
   height limit, or reaching within the side clearance of the left or right edge of the bed
   (`PRINT_LIMITS` in `src/config.ts`), shows a red warning and **Queue anyway**.
6. **FarmLoop clearance gate.** First measure the inner edges of the FarmLoop
   posts (X from the bed's left edge) and set `FARMLOOP_CLEARANCE.minX`/`maxX`
   in `src/config.ts`. Then, with FarmLoop on, pick a file whose part reaches
   behind Y 210 mm, or one with a prime tower at the back. Options should say
   _This job will be queued with FarmLoop off_ with the check and the
   distance, the review should show _Off for this job_ and **… without
   FarmLoop**, and the queued job should have no FarmLoop badge. A small part
   in the middle of the plate should queue with FarmLoop on. In the queue, ⋯ →
   **Turn FarmLoop on** for a job that fails should be refused with the reason.

## 10. Phase 4 checklist (slicing, plate check, notifications)

1. **Slice an STL.** **Library** → an STL (marked _Needs slicing_) →
   **Slice and print…**. The
   defaults should be your printer's preset (_Bambu Lab <model> 0.4 nozzle_ for
   the standard nozzle), the _0.20mm Standard_ process for it, and the preset
   for the spool you'll print with; tap a row to change it. Set **Plate** to
   the build plate you're using; the next slice remembers it. **Slice** shows
   progress for a minute or two, then carries on to Filament with the sliced
   file.
2. **Slice a Bambu Studio project.** Pick an unsliced `.3mf` made for your
   printer: _Use the file's own settings_ is on. Slice it and queue it.
3. **Plate check.** Optional, after calibrating plate detection in Bambuddy with
   an empty plate. Then **Check the plate with the camera** in the _Plate is
   clear_ sheet, or on a FarmLoop job's review, should say whether the plate
   looks empty.
4. **Notifications.** Set up Notify! as in [NOTIFICATIONS.md](NOTIFICATIONS.md);
   a Live Activity should appear on the Lock Screen with the next print.

## 11. Library tab checklist

1. **Browse.** **Library** shows your folders, then the top-level files. Open a
   folder; the breadcrumb at the top takes you back.
2. **Details.** Tap a file: its time, filament, print history and, for a
   multi-plate file, its plates.
3. **Print from here.** **Print…** opens the print steps with the file already
   chosen.
4. **Tidy up.** Rename a file, move it to another folder, and delete one you
   don't need. Deleted files go to Bambuddy's trash: check they're there in
   Bambuddy's library.
5. **Upload into a folder.** Open a folder, **Upload from phone**: the file
   lands in that folder.
6. **MakerWorld.** In the MakerWorld app, open a model, then Share → Copy Link.
   In **Library**, **Import from MakerWorld** → **Paste**: the model and its
   print profiles appear. **Import** one: after up to a minute it opens in
   the MakerWorld folder, ready for **Slice and print…**. Find the same model
   again: that profile now says **Open**. If the sheet says Bambuddy isn't
   signed in to Bambu Cloud, sign in under Bambuddy's settings first.

## 12. AMS tab checklist

1. **Units.** **AMS** shows each AMS by its letter (and the name you gave it in
   Bambuddy), its model, and its humidity and temperature, worded against the
   thresholds in Bambuddy's settings.
2. **Slots.** Each slot shows its filament, the colour name and brand when a
   spool from Bambuddy's inventory (or Spoolman) is assigned to it, what's left
   (percent from the RFID tag, grams from the inventory), and its nozzle and
   drying temperatures. The slot the printer is using says **In use**.
3. **Live.** During a print, the percent on the slot in use goes down without
   reloading.
4. **Drying.** **Dry…** opens on Bambuddy's suggestion for the spools loaded,
   with the reasons. Lower the time to 1 h and tap **Dry at … for 1 h**.
   Within a minute the card shows a _Drying_ line with the time left, and
   the printer's screen shows the AMS drying. **Stop** → **Stop drying** ends
   it. If the AMS refuses (filament in its outlet, for example), **Dry…** is
   greyed out with the reason.

## 13. Training photos

The capture service photographs the plate around each FarmLoop push-off: a
_before_ photo when the end G-code starts (the part still on the plate) and an
_after_ photo when the print finishes. You sort the after photos in the app.
How it works: PLAN.md §7.6.

1. **The folder.** If you set up before Dec 23, 2026, make the photos folder
   (once), then start the new container:

   ```sh
   cd ~/bambuddy-go
   mkdir -p training && sudo chown 1000:1000 training
   docker compose up -d --build
   docker logs bambuddy-go-capture   # "Watching 1 printer(s) at http://127.0.0.1:8000"
   curl -s http://127.0.0.1:8080/training/health    # ok, through nginx
   ```

2. **The end G-code.** In Bambuddy, _Settings → G-code snippets → P2S → End
   G-code_, around the push-off:
   1. move the bed to the photo height (the same every time), then `M400`;
   2. `M140 S1`: this is the signal for the before photo;
   3. `G4 S10`: hold still while the photo is taken;
   4. the push-off;
   5. finish with the bed back at the photo height, for the after photo.

   Don't use `M140 S0` in place of `S1`: no photo would be taken.

3. **A first pair.** Print something small with FarmLoop on. In the app,
   **ⓘ → Training photos**: the _Last one_ time updates as each photo is taken,
   and after the print one photo is waiting to sort, with its before photo
   beside it. Check both are sharp, lit and taken at the same bed height.
4. **Sort.** Swipe right if the plate is empty, left if anything is on it, even
   a thin string. **Discard** a photo that's blurred, dark or blocked.
   **Undo** takes the last one back. Tap **Black on black**, **Thin strings**
   or **Small parts** before filing a photo that shows one.
5. **Hard cases.** The _Collected_ table shows how many of each you have. To add
   more, set one up by hand (a black part on the black plate, a few strings, a
   small part), put the bed at the photo height, and use **Take a photo now**.
6. **Getting the photos out.** They're in `~/bambuddy-go/training/`, one
   folder per label: `empty/` and `occupied/` for training, plus `unsorted/`
   and `discarded/`. Each photo has a `.json` beside it with what was
   printing. To copy them to your computer:

   ```sh
   rsync -av <server>:bambuddy-go/training/ ./training/
   ```

   Move photos between folders only through the app while the service is
   running; it reads the folders when it starts.

If the photos come out blurred because the bed is still moving, add
`BEFORE_DELAY_MS: 2000` (or `AFTER_DELAY_MS`) under the capture service's
`environment:` in `docker-compose.yml`, then `docker compose up -d`.

## 14. Print clips checklist

The capture service records the camera while a printer prints and keeps the
last 3 minutes. When the print finishes, fails or pauses, it saves them as a
video. How it works: PLAN.md §7.7.

1. **The folder.** If you set up before this was added, make the clips folder
   (once), then rebuild, which also adds ffmpeg to the capture service:

   ```sh
   cd ~/bambuddy-go
   mkdir -p clips && sudo chown 1000:1000 clips
   docker compose up -d --build
   docker logs bambuddy-go-capture   # "0 clip(s) in /clips", and no "Can't run ffmpeg"
   ```

2. **While printing.** Start a print. **ⓘ → Print clips** says _Recording P2S_.
   The Printer tab's Live view now stays at 5 fps whatever you pick (it says
   so on the video); that's the recorder sharing the stream.
3. **Memory.** During the print, `docker stats bambuddy-go-capture` should
   show roughly 250–300 MB once 3 minutes are buffered. If the VM can't spare
   that, lower `CLIP_FPS` (e.g. 3) or `CLIP_SECONDS` in `docker-compose.yml`.
4. **After it finishes.** Within a minute, **Queue → Done** shows a ▶ on the
   job. It plays the last 3 minutes, ending with the bend and the push-off.
   If the push is cut short at the end, raise `CLIP_AFTER_SECONDS` (e.g. 20).
   `docker logs bambuddy-go-capture` says how long the clip took to encode.
5. **A pause.** Pause a print for a moment and resume it: a _Paused_ clip
   appears in **ⓘ → Print clips** straight away, and the job gets a second
   clip when it ends.
6. **Getting clips out.** **Download** under a clip saves the video. On the
   server they're in `~/bambuddy-go/clips/`. The oldest are deleted after 30
   days or past 20 GB (`CLIP_KEEP_DAYS`, `CLIP_MAX_GB`).
7. **The light.** If the chamber light now stays on for whole prints, that's
   Bambuddy's camera-light setting reacting to the recorder's stream; turn it
   off in Bambuddy if you don't want that.

To change a setting, edit it under the capture service's `environment:` in
`docker-compose.yml`, then `docker compose up -d`. `CLIPS: "off"` turns clips
off altogether.

## Updating Bambuddy Go

1. Commit and push your changes. GitHub Actions checks every push: formatting,
   lint, type-check, build and the Docker image.
2. On the server:

   ```sh
   cd ~/bambuddy-go
   git pull
   docker compose up -d --build
   ```

3. On the phone, just open the app, or switch back to it. It looks for a new
   version each time it comes on screen and, within a few seconds, reloads
   into it and says _Bambuddy Go updated_. If you're in the middle of something
   (a sheet open, an upload, a print being set up, the camera full screen), it
   waits until you leave the app. **About → Check for updates** does it on
   demand. About's _Built_ line shows which version you're running.

   Versions built before Dec 22, 2026 can't do this. Updating from one of those
   takes two relaunches: swipe the app away, open it, wait a few seconds, then
   swipe it away and open it again.

### Going back to an earlier version

If an update breaks something, go back to the last commit that worked:

```sh
cd ~/bambuddy-go
git log --oneline              # find the last good commit
git checkout <commit>
docker compose up -d --build
```

When you're ready to move forward again: `git checkout main`, then `git pull`
and rebuild as above.

## When Bambuddy updates

Updating Bambuddy's own container needs nothing from Bambuddy Go: nginx passes
requests straight through. What matters is whether Bambuddy changed its API.
The app warns you: the About sheet (ⓘ) shows a notice when Bambuddy's version
differs from the one the app's API types were generated from.

When you see that notice, on your development machine:

1. Make sure `.env.local` points at Bambuddy's address on your network
   (`BAMBUDDY_URL=http://<server-ip>:8000`, see `.env.example`).
2. `npm run gen:api` reads Bambuddy's API description and regenerates
   `src/api/schema.d.ts`, recording the new version.
3. `npm run typecheck`: anything Bambuddy renamed or removed shows up as an error.
4. `npm run dev` and go through the main screens against the real Bambuddy.
5. Commit, push, and update the server as above.

Four pieces copy Bambuddy's own logic, so a change there won't show up as a
type error. If matching, slicing or the AMS tab starts behaving differently
from Bambuddy's own pages, compare these with Bambuddy's current versions:

| In this app                | Copied from Bambuddy                                                                                                                   |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `src/lib/filamentMatch.ts` | `frontend/src/hooks/useFilamentMapping.ts`, `utils/amsHelpers.ts` (filament → tray)                                                    |
| `src/lib/slicePresets.ts`  | `frontend/src/utils/slicePresetPicker.ts`, `utils/slicerPrinterMatch.ts` (presets)                                                     |
| `src/lib/trays.ts`         | `frontend/src/utils/trayIds.ts` (tray numbering); AMS models from `backend/app/services/bambu_mqtt.py`                                 |
| `src/lib/ams.ts`           | `frontend/src/api/client.ts` (AMS status and drying codes), `pages/PrintersPage.tsx` (thresholds)                                      |
| `src/lib/drying.ts`        | `backend/app/services/drying_plan.py` (material table), `drying_preflight.py` (refusal reasons), `frontend/src/utils/dryingPresets.ts` |
| `src/lib/makerworld.ts`    | `frontend/src/pages/MakerworldPage.tsx` (MakerWorld fields read); link check in `services/model_providers/makerworld/url.py`           |

## Updating the app's libraries

Every few months, `npm outdated` lists newer versions of the packages the app
uses. After updating, run `npm run lint`, `npm run typecheck` and
`npm run build`, or push and let GitHub Actions run them.

Keep TypeScript on 5.9 for now: the linting tools (typescript-eslint) don't
support TypeScript 7 yet.

## Troubleshooting

- **Camera freezes after the first frame:** something between the phone and
  nginx is buffering. nginx has buffering off for the stream; check for other proxies.
- **Header stays on "Reconnecting":** the WebSocket isn't getting through.
  From the server: `curl -si -H 'Connection: Upgrade' -H 'Upgrade: websocket' -H 'Sec-WebSocket-Version: 13' -H 'Sec-WebSocket-Key: dGVzdA==' http://127.0.0.1:8080/api/v1/ws | head -n 1`
  should print `HTTP/1.1 101 Switching Protocols`.
- **"Can't reach Bambuddy":** the tunnel or Bambuddy is down, or the phone has no signal.
- **Training photos: "Can't reach the capture service":** check
  `docker ps` shows `bambuddy-go-capture` running. If it keeps restarting,
  `docker logs bambuddy-go-capture` says why; usually the `training` folder
  isn't writable by user 1000 (§2).
- **No training photos after a print:** `docker logs bambuddy-go-capture`
  shows each trigger. No "End G-code started" line means the end G-code
  didn't set the bed to 1 °C while printing (§13 step 2). A failed or
  cancelled print gets no after photo.
- **No print clips:** **ⓘ → Print clips** says why. "Can't run ffmpeg": the
  capture service wasn't rebuilt (`docker compose up -d --build`). "Can't use
  /clips": the `clips` folder isn't writable by user 1000 (§2). "Can't get the
  camera": Bambuddy's camera stream isn't answering; check the camera in
  Bambuddy.
- **Logs:** `docker logs -f bambuddy-go`, and `docker logs -f bambuddy-go-capture` for the capture service.
