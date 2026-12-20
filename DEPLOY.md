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
2. **Live and frame rate.** Choose **Live**, then try **2**, **5** and **10 fps**. Each switch takes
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
