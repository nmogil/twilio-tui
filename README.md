# Twilio TUI

A terminal UI for managing Twilio services -- SMS, calls, phone numbers, logs, and account profiles.

Built with TypeScript, [Bun](https://bun.sh), and [OpenTUI](https://opentui.com).

## Features

- **SMS** -- view messages and compose new ones
- **Calls** -- call history, outbound dialing, and an in-terminal softphone
- **Numbers** -- manage, search, and purchase phone numbers
- **Logs** -- live debugger log viewer with severity coloring
- **Accounts** -- switch profiles and view usage

## Prerequisites

- [Bun](https://bun.sh) installed
- [Twilio CLI](https://www.twilio.com/docs/twilio-cli/quickstart) installed and configured (`twilio login`)

### Optional (for the Voice softphone)

- `ffmpeg` — provides `ffplay` (playback) and `ffmpeg` (capture) for live audio I/O via the default device (`brew install ffmpeg`)
- `cloudflared` — auto-tunnel so Twilio webhooks can reach your laptop (`brew install cloudflared`). You can skip this if you supply your own public URL via `TWILIO_TUI_PUBLIC_URL`.
- **A wired headset.** The softphone does not do echo cancellation — open speakers will cause the far side to hear themselves.

## Getting Started

```bash
bun install
bun run dev
```

## Build

```bash
bun run build
```

## Voice / Softphone

The Calls tab includes an in-terminal softphone built on Twilio Media Streams. It pipes live μ-law audio between Twilio and your local headset via `sox`. One call at a time; a second incoming call is parked in a hold conference and can be swapped with the active call.

### Quick start

1. `brew install ffmpeg cloudflared` (if you don't already have them)
2. `bun run dev`
3. In the Calls tab, Tab to the **Voice** control row and press **s** to start. Wait for status `READY` and a public URL.
4. **Outbound**: Tab to the dialer, pick a from number, type a to number, Ctrl+Enter. Audio routes to your headset.
5. **Inbound**: Go to the Numbers tab, select a number, and press **b** to bind its voice URL to the running softphone. Then dial that number from another phone — the call appears in the Calls tab and audio routes to your headset.

### Keys (Voice control row)

- **s** — start the voice server
- **x** — stop the voice server
- **m** — toggle mute (during an active bridged call)
- **w** — swap to a parked caller

### Keys (Calls list, while a bridged call is selected)

- **e** — end the call
- **h** — hold / resume
- **m** — toggle mute

### Environment variables

| Variable | Default | Description |
|---|---|---|
| `TWILIO_TUI_VOICE_PORT` | `8787` | Local port for the HTTP TwiML endpoint and WebSocket |
| `TWILIO_TUI_AGENT_ID` | `default` | Path segment in the stream URL (`/agent/<id>`) |
| `TWILIO_TUI_PUBLIC_URL` | _unset_ | Override the auto-tunnel with your own public HTTPS URL (e.g. ngrok) |
| `TWILIO_TUI_SKIP_TUNNEL` | `0` | Set to `1` to refuse to spawn cloudflared; requires `TWILIO_TUI_PUBLIC_URL` |
| `TWILIO_TUI_AUDIO_INPUT` | `:default` | ffmpeg avfoundation audio input. Use e.g. `:1` for built-in mic, `:6` for a USB headset. List devices with `ffmpeg -f avfoundation -list_devices true -i ""`. |
| `TWILIO_TUI_VOICE_LOG` | `/tmp/twilio-tui-voice.log` | Path for the voice subsystem debug log. `tail -f` to watch live. |

### Standalone dev harness

If you want to poke at the voice server without the TUI:

```bash
TWILIO_TUI_PUBLIC_URL=https://your-tunnel.example bun run scripts/voice-dev.ts
```

Then in another shell:

```bash
curl http://localhost:8787/voice/outbound
twilio api core calls create --from <YourTwilio#> --to <YourCell#> \
  --url https://your-tunnel.example/voice/outbound
```

### Limits & notes

- One active call + one parked call. A third concurrent call is rejected with a busy signal.
- No echo cancellation — use a headset.
- `cloudflared` on the free tier rotates your public URL each session; re-bind your inbound number after restart.
- If you skip the tunnel, you're responsible for exposing `http://localhost:8787` to the public internet yourself.
