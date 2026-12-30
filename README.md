# GMN Bot Apps

Cross-platform clients for [GMN Bot](https://github.com/frostmoon-rui/gmn_bot), designed by frostmoon-rui. **Planning stage.** No installers are published yet.

Run one bot on a Raspberry Pi or a Linux server. Open the same dashboard from a phone, laptop or browser without starting a second bot or QQ session.

## First usable release

1. Pair one owner device on the local network. Show the active bot instance, QQ connection, last heartbeat, and the timestamp of the last successful refresh. Mark stale data visibly.
2. Inspect image recognition failures, speech decisions, and conversation participation using reason codes and counters. Keep message content out of diagnostics.
3. Preview a voice locally, adjust participation preferences, and pause proactive messaging. Require permission checks, explicit confirmation and an audit receipt for changes.

## Proposed distribution

| Target | First client | Later packaging |
| --- | --- | --- |
| Browser including mobile | Responsive HTML and TypeScript PWA | Installable shell with offline status |
| Linux x86_64 and ARM64 | Web client and Python gateway | Optional desktop package |
| Windows x86_64 and ARM64 | Web client | Signed Tauri tray client |
| macOS Apple silicon and Intel | Web client | Signed, notarized universal app |
| Android ARM64 and x86_64 emulator | PWA | APK with secure pairing and notifications |

32-bit x86 and ARMv7 can use a compatible browser. Native builds need separate feasibility checks.

## Implementation order

- **M1. Read-only web dashboard.** Build a versioned API and a local fixture server. Verify disconnection, stale data, wrong-account rejection and reconnection on a phone and a computer.
- **M2. Owner controls.** Add device enrollment and revocation, scoped changes, idempotency and rollback. Verify conflict handling from two clients.
- **M3. Native clients.** Reuse the web UI with Tauri 2. Validate Linux ARM64 and Android first, then Windows, macOS and Linux x86_64. Publish artifacts only for tested targets.
- **M4. Optional host management.** Package a separate Linux service. Offer a read-only monitor by default. Keep process restarts separate from normal UI operations.

See [gateway boundaries](GATEWAY.md). The bot, [autonomy engine](https://github.com/frostmoon-rui/gmn_bot_autonomy) and [Pi deployment](https://github.com/frostmoon-rui/raspberry-pi-linux) remain independent projects.
