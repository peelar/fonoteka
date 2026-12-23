<div align="center">

# Fonoteka

### Keep the voice.

**A self-hosted archive of your household's voices.** Press a button and say it: a thought on a walk, a bedtime story, your child's first full sentence. Fonoteka keeps the recording on your own server and writes it down so you can find it again.

[Self-hosting guide](docs/self-hosting.md) · [Vision](VISION.md) · [Development](DEVELOPMENT.md) · [Releases](https://github.com/peelar/murmur/releases)

<br />

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/desktop-dark.png" />
  <source media="(prefers-color-scheme: light)" srcset="docs/screenshots/desktop-light.png" />
  <img alt="Fonoteka timeline and note reader with waveform player and transcript" src="docs/screenshots/desktop-light.png" width="100%" />
</picture>

</div>

---

## Why Fonoteka

Voice memo apps bury recordings in a list of `New Recording 47.m4a`. Most dictation tools keep the text and drop the audio. Family keepsake apps hold your children's voices in a cloud you rent by the month.

Fonoteka keeps the recording, on a machine you own, for everyone in the house.

- **The recording is the record.** Audio is saved before any model runs and is never changed. Transcripts, titles, and tags are derived from it and carry the name of the model that wrote them. When a better model arrives, transcribe the same recording again.
- **Private by default, shared by choice.** A note you record is yours alone. Other accounts cannot open it, admins included. Choose **Shared collection** before keeping a recording when everyone in your workspace should hear it, or make a link for someone without an account.
- **The voice stays first.** The waveform player stays on screen while you read the transcript, with scrubbing and 1x, 1.5x, and 2x playback.
- **Recording never becomes homework.** Fonoteka does not turn what you said into tasks, reminders, or a daily digest. It writes the note down and gets out of the way.
- **One server, your files.** One Node process, one data directory, one SQLite database per workspace, one WAV file per note. No external queue and no Fonoteka cloud to sign up for. One command writes the whole archive as Markdown files with the recordings beside them, readable without Fonoteka.

---

## Inside the app

### Everyone records, each note has an audience

Each person in the house has an account and their own private notes. The timeline shows every note you can hear, by day. It opens with what the family shared since you last looked, up to three notes you can play right there, and one recording from this day a week, a month, or a year ago. No counts and no streaks: when there is nothing new, the list simply starts. Filter by audience, by who recorded it, or by tag, and search the full transcripts.

<p align="center">
  <img alt="A private note with the Share menu open: Only me, Share to family, and Share to anyone with a link. The timeline beside it opens with two notes new from the family and one from a year ago today." src="docs/screenshots/desktop-share.png" width="100%" />
</p>

**Share to anyone with a link** gives you an address to send yourself. Whoever opens it hears that one recording and reads its transcript, with no account and no way into the rest of the archive. Making a link also shares the note with the workspace. A note has one link at a time: make a new one and the old address stops working, or pick **Share to collection** or **Only me** to switch it off. The person you send it to must be able to reach your server.

Privacy holds between accounts in the app. Whoever runs the server holds the files, and the CLI and MCP server on that machine read every note.

### A recorder you built

Not every moment waits for a phone to unlock. Fonoteka takes audio from any device that can send a WAV file over HTTP, such as an ESP32 dictaphone on the kitchen counter. Each recorder has its own token and uploads as the person who registered it. A retried upload never creates a second note.

### It learns your family's names

Speech models mishear names. Add the ones that matter to the workspace dictionary and Fonoteka hands them to the speech model, so "Ignash" comes back as "Ignaś". An optional correction model can fix the names it still mishears. Correct a transcript by hand and your correction is kept beside the model's text, not over it. Set the languages you speak and Fonoteka picks the right one for each note. The app itself speaks English and Polish.

### The recordings you already have

Years of voice memos are sitting in a phone. Choose **Import recordings**, pick the files, and each one becomes a private note on the day it was recorded, transcribed and searchable like the rest. Fonoteka reads the recording time stored inside `.m4a` files and shows every date before anything uploads. Import the same file twice and nothing is added.

### On the phone in your pocket

Add Fonoteka to your home screen and it opens like an app. The interface follows the system light and dark modes, and the player docks to the bottom of the screen so the voice stays within reach while you scroll a long transcript.

<table>
  <tr>
    <td width="50%" align="center">
      <img alt="Fonoteka mobile timeline" src="docs/screenshots/mobile-timeline.png" width="320" />
      <br />
      <sub><b>Timeline on mobile</b>: one-row filters and daily groups</sub>
    </td>
    <td width="50%" align="center">
      <img alt="Fonoteka mobile note reader with docked audio player" src="docs/screenshots/mobile-note.png" width="320" />
      <br />
      <sub><b>Reading and listening</b>: docked waveform player</sub>
    </td>
  </tr>
</table>

<details>
<summary>Preview dark mode on desktop</summary>
<br />
<img alt="Fonoteka desktop in dark mode" src="docs/screenshots/desktop-dark.png" width="100%" />
</details>

---

## Quick start

You need Docker with Compose 2.24 or newer (`docker compose version` shows it) and about 5 GB of disk. No API key and nothing to sign up for.

```sh
mkdir fonoteka && cd fonoteka
curl -fsSLO https://raw.githubusercontent.com/peelar/murmur/main/compose.yaml
docker compose up -d --wait
```

This starts Fonoteka and [Speaches](https://github.com/speaches-ai/speaches), a Whisper server, on the same machine. The first start downloads about 4 GB of images and a multilingual speech model of about 500 MB, so it can take several minutes. `--wait` returns once Fonoteka answers, and fails if it cannot start; `docker compose logs fonoteka` then says why. Recordings and transcripts stay on that machine: nothing is sent anywhere unless you add a hosted model yourself. A mini PC without a GPU is enough; Fonoteka's own home install runs this pair on an Intel N100.

Fonoteka listens only on the machine it runs on, at `http://localhost:3000`. Browsers allow the microphone there, and elsewhere only over HTTPS.

**If you sit at that machine**, read the one-time setup link from the log and open it to create the admin account:

```sh
docker compose logs fonoteka
```

**If Fonoteka runs on a home server** that you reach from your phone and other computers, give it an HTTPS address first. Any HTTPS reverse proxy on the server that forwards to `http://127.0.0.1:3000` works, such as Caddy, nginx, or [Tailscale Serve](https://tailscale.com/docs/features/tailscale-serve). Then tell Fonoteka that address, in the same folder:

```sh
echo "FONOTEKA_WEB_URL=https://fonoteka.example.com" >> .env
docker compose up -d --wait
docker compose logs fonoteka
```

The setup link now starts with that address. Who can open it is up to your proxy: a public domain reaches anyone, Tailscale Serve only the devices in your tailnet.

From there, invite your household from **Settings → People** and connect a recorder under **Account → Devices**.

The [self-hosting guide](docs/self-hosting.md) covers the Linux archive, hosted speech providers, languages, recorders, backups, and agent setup.

---

## Optional models

Every model is optional and replaceable. Leave one unconfigured and recordings still save, play back, and wait to be processed later.

| Module | Configured by | Default provider |
| --- | --- | --- |
| **Transcription** | `FONOTEKA_TRANSCRIBER_URL` | Any OpenAI-compatible speech-to-text endpoint; the quick start runs one locally |
| **Dictionary correction** | `FONOTEKA_CORRECTOR_API_KEY` | OpenAI-compatible chat model (default: Gemini 3.6 Flash), allowed to change dictionary words only |
| **Tags** | `FONOTEKA_JEV_API_KEY` | Jev 1.14, choosing from a tag list you write (no LLM calls) |
| **Tag suggestions** | `FONOTEKA_TAG_SUGGESTER_API_KEY` | OpenAI-compatible chat model (default: Gemini 3.6 Flash), proposing tags for an admin to add |
| **Titles and summaries** | `FONOTEKA_SUMMARIZER_API_KEY` | OpenAI-compatible chat model (default: DeepSeek V4.1 Flash) |

The last four are off in the quick start. Their defaults are hosted endpoints, they receive text and never the audio, and each stays off until you set its key.

---

## Beyond the browser

Every capability is defined once and exposed on each surface, so none of them drifts from the others.

| Surface | What it's for |
| --- | --- |
| **Browser** | Record, browse by day, search, listen, share, correct transcripts, manage people, tags, and the dictionary. |
| **HTTP API** | Upload from your own recorders with per-device tokens and idempotent capture keys. Interactive docs at `/docs`, schema at `/openapi.json`. |
| **MCP server** | `fonoteka mcp` over stdio lets an agent on the server search and read the archive. It runs as the operator, so it reads private notes too. |
| **CLI** | Accounts, invitations, password resets, devices, reprocessing, queries, and `exportVault`, which writes every note as a Markdown file with its recording beside it. |

---

<div align="center">

Built on [rat-stack](https://ratstack.sh) with Effect, Effect UI, XState, and SQLite.

[Self-hosting](docs/self-hosting.md) · [Vision](VISION.md) · [Development](DEVELOPMENT.md) · [Releases](https://github.com/peelar/murmur/releases) · [MIT License](LICENSE)

</div>
