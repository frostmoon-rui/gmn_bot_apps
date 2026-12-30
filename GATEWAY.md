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
