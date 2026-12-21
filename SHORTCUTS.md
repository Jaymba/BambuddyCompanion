# iOS Shortcuts (research)

Research only; nothing here is built into the app. It covers how an iPhone
Shortcut, or Siri ("Hey Siri, what's my printer doing?"), could talk to
Bambuddy from anywhere. Checked against Bambuddy's `api/routes/webhook.py`
(Dec 2026) and Cloudflare's service-token docs.

In the examples, replace `print.example.com` with your Bambuddy Go hostname,
`bambuddy.example.com` with Bambuddy's, and `<printer-id>` with your printer's
ID (the `id` for it in `GET /api/v1/printers/`).

## Why not reuse the app's sign-in

The home-screen app gets through Cloudflare Access with a cookie that only it
can see. A Shortcut has no such cookie, so a request from it lands on the
Cloudflare sign-in page. It needs two credentials of its own:

1. **A Cloudflare Access service token**, so Access lets it through.
2. **A Bambuddy API key**, because the webhook endpoints always require one, even
   with Bambuddy's login off (PLAN §5.6).

## Bambuddy's webhook endpoints

All under `/api/v1/webhook`, with the key in an `X-API-Key` header.

| Shortcut idea               | Request                             | Key permission        |
| --------------------------- | ----------------------------------- | --------------------- |
| What's my printer doing?    | `GET /printer/<printer-id>/status`  | `can_read_status`     |
| What's in the queue?        | `GET /queue`                        | `can_read_status`     |
| Start the next held job     | `POST /printer/<printer-id>/start`  | `can_control_printer` |
| Stop the print              | `POST /printer/<printer-id>/stop`   | `can_control_printer` |
| Print an archived job again | `POST /queue/add` with `archive_id` | `can_queue`           |

- **`start`** releases the next _held_ (manual-start) job, the same as Start in
  the queue. It doesn't jump the queue.
- **`/queue/add`** can only reprint an archived job. It can't queue a library
  file or set FarmLoop; use the app for those.
- **`status`** includes `state`, `current_print`, `progress`, `remaining_seconds`,
  `layer_num` and `total_layers`.

## Setup

1. **API key in Bambuddy.** _Settings → API Keys_: create a key with only the
   permissions your Shortcuts need. A read-only key (`can_read_status`) for the
   status Shortcut is safest.
2. **Service token in Cloudflare.** In Zero Trust, open **Service Tokens** (under
   Access, _Service credentials_) and create one. Copy the **Client ID** and
   **Client Secret**; the secret is shown only once. Pick how long the token lasts.
3. **Let it through Access.** Add a policy to the Access application of the
   hostname the Shortcut will call: action **Service Auth**, include **Service
   Token** → your token. Without the Service Auth action, Access still asks for a
   sign-in. Either hostname works: `print.example.com` passes `/api/` on to
   Bambuddy, the same as `bambuddy.example.com`.

## Example: "What's my printer doing?"

In the Shortcuts app:

1. **Get Contents of URL**: `https://print.example.com/api/v1/webhook/printer/<printer-id>/status`,
   method GET, headers:
   - `CF-Access-Client-Id`: the token's Client ID
   - `CF-Access-Client-Secret`: the token's Client Secret
   - `X-API-Key`: the Bambuddy key
2. **Get Dictionary Value** `state`, `current_print`, `progress` and
   `remaining_seconds` from the result.
3. **Calculate** `remaining_seconds / 60` for minutes.
4. **Text**: "The printer is [state], [current_print] at [progress]%, about [minutes] minutes left."
5. **Speak Text** or **Show Result**.

Name it "What's my printer doing" and Siri runs it by that phrase. For **Stop
the print**, put **Ask for Confirmation** before the request.

## Security

- The Shortcut holds all three secrets in plain text. Anyone who has the
  Shortcut file, or your unlocked phone, can use them. Don't share it.
- Give the key only the permissions that Shortcut needs.
- If the phone is lost, delete the service token in Cloudflare and the API key in
  Bambuddy. Both stop working at once.
