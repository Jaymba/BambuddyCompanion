# Deploying Bambuddy Go

Bambuddy Go runs as one small container on the same VM as Bambuddy. nginx in
that container serves the app and passes `/api/` through to Bambuddy at
`127.0.0.1:8000`. Cloudflare Tunnel and Cloudflare Access sit in front, exactly
as they do for Bambuddy today.

```
iPhone ──► print.jaystoltzfus.com ──► Cloudflare Access ──► Tunnel ──► nginx :8080 ──► Bambuddy :8000
```

The hostname `print.jaystoltzfus.com` is a placeholder until you confirm it.

## 1. Put the code on the VM

```sh
git clone <repo-url> ~/bambuddy-go
cd ~/bambuddy-go
```

For a private repo, the VM needs read access: a GitHub deploy key, or `gh auth login`.
Copying the folder over with `scp` or `rsync` works too.

## 2. Start it

```sh
docker compose up -d --build
```

The container uses host networking, the same as Bambuddy. nginx listens on
`127.0.0.1:8080`, so only the VM itself can reach it.

Check it from the VM:

```sh
curl -s http://127.0.0.1:8080/healthz                    # ok
curl -s http://127.0.0.1:8080/api/v1/updates/version     # {"version":"1.4.0",...}
curl -sI http://127.0.0.1:8080/signin | head -n 3        # 302, Location: /
```

If the second command fails, Bambuddy isn't answering on `127.0.0.1:8000`.
Check `docker ps` and Bambuddy's `PORT` setting.

## 3. Add the Tunnel hostname

In the Cloudflare dashboard: **Zero Trust → Networks → Tunnels →** your tunnel **→ Public hostnames → Add a public hostname**.

- Subdomain `print`, domain `jaystoltzfus.com`
- Service type `HTTP`, URL: see below

**Tunnel target.** Look at the existing `bambuddy.jaystoltzfus.com` hostname in
the same tunnel and copy its host, changing the port to `8080`:

| Existing Bambuddy hostname points at             | New hostname URL     | Change in `docker-compose.yml` |
| ------------------------------------------------ | -------------------- | ------------------------------ |
| `localhost:8000` or `127.0.0.1:8000`             | `localhost:8080`     | none                           |
| An IP, e.g. `10.x.x.x:8000` or `172.17.0.1:8000` | same IP, port `8080` | `LISTEN: 0.0.0.0:8080`         |

The second case means `cloudflared` runs in a bridge-network container or on
another machine, so nginx has to listen beyond `127.0.0.1`. That exposes port
8080 on your LAN, which is no more open than Bambuddy's port 8000 already is.
After changing `LISTEN`, run `docker compose up -d` again.

No extra tunnel settings are needed for the WebSocket or the camera stream.

## 4. Protect it with Cloudflare Access

**Zero Trust → Access → Applications → Add an application → Self-hosted.**

- Application domain: `print.jaystoltzfus.com`
- Policy: the same as the Bambuddy application (your email, with the email PIN and Google login methods)
- **Session duration: as long as you're comfortable with, e.g. 1 month.** A short
  session means the home-screen app asks you to sign in often.

## 5. Install on the iPhone

1. Open `https://print.jaystoltzfus.com` in **Safari** and sign in.
2. Share button → **Add to Home Screen**.
3. Open it from the home screen. It should open full-screen, without Safari's address bar.

## 6. Phase 0 checklist

Do these on the iPhone, from the home-screen app:

1. **Connected.** Tap ⓘ in the header. The About sheet says _Connected to Bambuddy 1.4.0_ and lists your printer.
2. **Live.** The header pill says _Live_. While a print runs, the progress and temperatures update on their own every few seconds.
3. **Camera over cellular.** Turn Wi-Fi off, choose **Live** under the camera, and the stream plays.
4. **Session expiry.**
   1. In Cloudflare, revoke your session: **Zero Trust → My Team → Users →** you **→ Revoke session**,
      or the application's **Revoke existing tokens**.
   2. Close the home-screen app fully (swipe it away) and open it again.
   3. You should see **Session expired**. Tap **Sign in again**, sign in with Google inside the app,
      and land back on the app, connected.

If step 4 gets stuck or bounces you into Safari, note exactly where. That's the
riskiest part of the project, and it decides how the rest is built.

## 7. Phase 1 checklist (printer view)

On cellular, from the home-screen app:

1. **Snapshot.** The camera starts in **Snapshot** and the picture refreshes every 10 s or so.
   The label in its corner says how old the picture is.
2. **Live and frame rate.** Choose **Live**, then try **2**, **5**, **10** and **30 fps**. Each switch takes
   a few seconds, then the video runs at the new rate. Close the app fully and reopen it: it
   remembers your choice.
3. **Full screen.** Tap the picture. It fills the screen; turn the phone sideways and it follows.
   The ✕ closes it.
4. **Progress.** While a print runs: name and cover, progress bar, time left, finish time and
   layer update on their own. Temperatures, the AMS trays (the one in use outlined) and the chips
   (door, light, FarmLoop, Wi-Fi) match the printer.
5. **Errors.** Open the printer's door during a print: a _front door is open_ banner appears. ✕
   hides it in the app only.
6. **Idle.** When nothing is printing: the last print with its picture, and what's next in the queue.
7. **The stream stops when you leave.** With **Live** on, go to the home screen. On the VM:

   ```sh
   curl -s http://127.0.0.1:8000/api/v1/printers/1/camera/status
   ```

   should show `"active":false` within a few seconds. Return to the app and the video starts again.

## 8. Phase 2 checklist (actions and queue)

These send real commands to the printer. Try them with a short test print.

1. **Pause and resume.** **Pause** asks first, then the printer pauses and the button turns into
   **Resume**.
2. **Stop.** **Stop** opens a sheet; a quick tap on **Hold to stop** does nothing. Hold it for about
   a second to stop the print. A queue job then shows as _Cancelled_ under **Queue → Done**.
3. **Chamber light.** The switch turns the light on and off.
4. **Plate is clear.** After a print finishes (with Bambuddy's _require plate clear_ setting on),
   **Plate is clear — start next** appears. It asks first, then the next job starts.
5. **Queue.** Under **Queue → Up next**:
   - press and hold a job's ⠿ handle, then drag it to a new place;
   - ⋯ → **Move to top**;
   - ⋯ → **Turn FarmLoop on/off**, and the FarmLoop badge follows;
   - ⋯ → **Start** on a held job;
   - ⋯ → **Cancel** (it moves to **Done**) and **Delete** (it's gone).

   Check each change in Bambuddy's own queue page too.

6. **After a failed print.** Jobs that needed the print to succeed are skipped, and a banner offers
   **Put back in the queue**.

## 9. Phase 3 checklist (new print and FarmLoop)

1. **Pick a file.** **New** lists the library, newest first, with **Most printed**, search and
   folders. Files that still need slicing are greyed out.
2. **Upload.** **Upload from phone** with a sliced `.gcode.3mf` from the Files app: it uploads
   and goes straight on to the next step. An STL lands in the library as _Needs slicing_.
3. **Filament.** Each filament the file needs shows the tray it'll use. Tap one to pick another
   tray; a different colour or material is flagged.
4. **The real test, a 2-copy FarmLoop job.** Pick a short print, set **Copies** to 2, leave
   **FarmLoop** on (no warnings under it), and queue it. Both copies should print one after the
   other, with the part pushed off in between and no "Plate is clear" needed.

   If the second copy doesn't start on its own, don't change anything yet: note what the Printer
   tab says and what Bambuddy's queue shows (PLAN §6).

## 10. Phase 4 checklist (slicing, plate check, notifications)

1. **Slice an STL.** **New** → pick an STL (marked _Needs slicing_). The defaults
   should read _Bambu Lab P2S 0.4 nozzle_, _0.20mm Standard @BBL P2S_ and the
   preset for the spool you'll print with; tap a row to change it. **Slice**
   shows progress for a minute or two, then carries on to Filament with the
   sliced file.
2. **Slice a Bambu Studio project.** Pick an unsliced `.3mf` made for the P2S:
   _Use the file's own settings_ is on. Slice it and queue it.
3. **Plate check.** Optional, after calibrating plate detection in Bambuddy with
   an empty plate. Then **Check the plate with the camera** in the _Plate is clear_
   sheet, or on a FarmLoop job's review, should say whether the plate looks empty.
4. **Notifications.** Set up Notify! as in [NOTIFICATIONS.md](NOTIFICATIONS.md); a
   Live Activity should appear on the Lock Screen with the next print.

## 11. Library tab checklist

1. **Browse.** **Library** shows your folders, then the top-level files. Open a
   folder; the breadcrumb at the top takes you back.
2. **Details.** Tap a file: its time, filament, print history and, for a
   multi-plate file, its plates.
3. **Print from here.** **Print…** opens **New** with the file already chosen.
4. **Tidy up.** Rename a file, move it to another folder, and delete one you
   don't need. Deleted files go to Bambuddy's trash: check they're there in
   Bambuddy's library.
5. **Upload into a folder.** Open a folder, **Upload from phone**: the file
   lands in that folder.

## Updating

```sh
cd ~/bambuddy-go
git pull
docker compose up -d --build
```

The app picks up the new version the next time it's opened. Occasionally it
takes one extra launch, because the service worker updates in the background.

## Troubleshooting

- **Camera freezes after the first frame:** something between the phone and
  nginx is buffering. nginx has buffering off for the stream; check for other proxies.
- **Header stays on "Reconnecting":** the WebSocket isn't getting through.
  From the VM: `curl -si -H 'Connection: Upgrade' -H 'Upgrade: websocket' -H 'Sec-WebSocket-Version: 13' -H 'Sec-WebSocket-Key: dGVzdA==' http://127.0.0.1:8080/api/v1/ws | head -n 1`
  should print `HTTP/1.1 101 Switching Protocols`.
- **"Can't reach Bambuddy":** the tunnel or Bambuddy is down, or the phone has no signal.
- **Logs:** `docker logs -f bambuddy-go`
