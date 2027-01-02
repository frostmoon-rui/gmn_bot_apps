# Gateway boundaries

The gateway reads a sanitized snapshot exposed by the running host. Clients never connect to NapCat or open the bot database. Bind to loopback by default. For remote pairing require an authenticated encrypted transport. Do not open public ports automatically.

## Proposed v1 contract

| Operation | Permission | Result |
| --- | --- | --- |
| GET /v1/status | status.read | Instance alias, online state, last heartbeat and data age |
| GET /v1/diagnostics | diagnostics.read | Aggregate counters by provider and reason, with no raw content |
| GET /v1/preferences | preferences.read | Editable fields and revision |
| PATCH /v1/preferences | preferences.write | Validated values and revision, or a conflict for a stale revision |
| GET /v1/events | status.read | Server-sent status events with sequence numbers |

Start with polling. After a sequence gap fetch a fresh snapshot. Never replay pending writes on reconnect without checking their receipts. Keep provider keys and QQ credentials on the host. Exclude user identifiers, prompts, audio and image data from event payloads. Cache only static UI assets. Use short-lived authenticated sessions and per-device revocation. Avoid arbitrary shell commands and unrestricted file paths.

## Panel sensitive routes (latest pi-gmn-panel)

The panel may expose enhanced routes for Home Assistant and the authorized local audio library. Clients reaching these routes must satisfy every check, in order:

1. Cloudflare Access (RS256-signed identity) in front of the panel origin.
2. The panel's own authenticated session cookie.
3. A per-request CSRF token.
4. A same-origin check between the request and the panel origin.

API Bearer credentials are deliberately rejected on these sensitive routes. A bearer header never grants access to Home Assistant or audio library controls; it is refused even when the session cookie is otherwise valid. Clients must keep the cookie scoped to the exact panel origin and never replay or forward it elsewhere.

### Read-only diagnostics & operator controls (latest pi-gmn-panel)

- `GET /api/model-routes?lines=300|600|1000` returns aggregated per-model latency and error buckets (including `transport_error`, fallback counts, and circuit events) without exposing raw log lines.
- `GET /api/autonomy` and `GET /api/autonomy/diagnostics` expose read-only aggregate counts plus strictly allowlisted anonymous `detail_counts` filter/skip reasons, never raw chat text.
- `POST /api/qq/watchdog/unlock` requires an authenticated panel session and CSRF token to clear a risk-control lockout after manual checks without forcing a container restart.

## Client resilience & external link boundaries (v0.2.x)

- **Origin-pinned recovery**: On transport failure, load timeout, TLS validation error, or gateway `502`/`503`/`504` responses, Desktop and Android clients render a self-contained local diagnostic page (`default-src 'none'`, zero inline scripts, HTML-escaped error context) whose retry link stays pinned to the validated panel origin. Pressing `F5` on the Desktop error screen retries `origin + "/"` rather than reloading the local `data:` page.
- **Strict Android TLS rejection**: Android `WebViewClient.onReceivedSslError` always calls `handler.cancel()` (never `proceed()`) and renders the local TLS diagnostic page so invalid certificates fail closed without a blank screen.
- **External link handoff**: Desktop `setWindowOpenHandler` and post-pin cross-origin navigation refuse to load foreign origins inside the Electron shell and only hand strictly validated `https://` URLs (no credentials, non-zero port) to the operating system browser.
- **Offline web launcher**: `web/index.html` performs user-triggered connectivity probes strictly to the validated panel origin with an `AbortController` timeout, aborts in-flight probes on `pagehide`, and makes zero external CDN fetches.
