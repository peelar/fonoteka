# Self-hosting Fonoteka

Run Fonoteka on your own server, connect a speech provider, then use the browser through Tailscale. Recordings and the vault database live in your data directory. Audio goes to your configured speech provider; transcripts and tag descriptions go to your classifier if you enable one. Both providers can run locally, and the Docker Compose install below runs the speech provider on the same machine.

## Install

### Docker Compose with local transcription

[`compose.yaml`](../compose.yaml) runs Fonoteka with [Speaches](https://github.com/speaches-ai/speaches), a Whisper server, on the same machine. Audio and transcripts stay on that machine. You need Docker with Compose 2.24 or newer and about 5 GB of disk: 4 GB of images and a 500 MB speech model.

```sh
mkdir fonoteka && cd fonoteka
curl -fsSLO https://raw.githubusercontent.com/peelar/murmur/main/compose.yaml
docker compose up -d --wait
docker compose logs fonoteka
```

The first start downloads the multilingual model `Systran/faster-whisper-small` into the `speech-models` volume, then starts Fonoteka with it. The Speaches port is not published; only Fonoteka reaches it. This install needs no API key, so skip [Connect a speech provider](#connect-a-speech-provider). Fonoteka listens on `127.0.0.1:3000` of the host only; to open it from other devices, follow [Open the browser](#open-the-browser).

Put settings in a `.env` file beside `compose.yaml` and run `docker compose up -d --wait` again. Every `FONOTEKA_` variable in this guide works there, including the provider keys under [Choose optional processing modules](#choose-optional-processing-modules):

```dotenv
FONOTEKA_WEB_URL=https://fonoteka.example.com
FONOTEKA_TRANSCRIBER_LANGUAGES=en,pl
```

`--wait` returns once Fonoteka answers its health check. When Fonoteka rejects a setting it keeps restarting, and `--wait` fails with `container fonoteka-fonoteka-1 is unhealthy`. Run `docker compose logs fonoteka`: the error names the variable and what it expects. Fix `.env` and run `docker compose up -d --wait` again. Without `--wait`, Compose reports the container as started either way.

To use a larger model, set `FONOTEKA_TRANSCRIBER_MODEL` in `.env` and change the model name at the end of the `speech-model` service to match. To use a hosted provider instead, set `FONOTEKA_TRANSCRIBER_URL`, `FONOTEKA_TRANSCRIBER_API_KEY`, and `FONOTEKA_TRANSCRIBER_MODEL`, and set `FONOTEKA_TRANSCRIBER_DICTIONARY=keyterms` if the model supports keyterms (see [the dictionary](#send-the-dictionary-to-the-speech-model)).

Run CLI commands in a separate container: replace `node fonoteka/dist/cli.js` below with `docker compose run --rm --no-deps fonoteka`. Your data is in the `fonoteka-data` volume.

### Linux release

You need Linux x64 compatible with Ubuntu 24.04 and Node.js `>=24.18.0`. Download `fonoteka-linux-x64.tar.gz` and its checksum from [Releases](https://github.com/peelar/murmur/releases). In the download directory:

```sh
sha256sum -c fonoteka-linux-x64.tar.gz.sha256
tar -xzf fonoteka-linux-x64.tar.gz
node fonoteka/dist/cli.js --help
```

The archive includes the application, browser assets, and production dependencies. Run the commands below from the directory where you extracted it.

### Docker

Build from a checkout of this repository:

```sh
docker build -t fonoteka .
```

After choosing your providers below, start a container with their configuration:

```sh
docker run -d --name fonoteka \
  -p 127.0.0.1:3000:3000 \
  -v fonoteka-data:/data \
  -e FONOTEKA_TRANSCRIBER_URL \
  -e FONOTEKA_TRANSCRIBER_API_KEY \
  -e FONOTEKA_TRANSCRIBER_MODEL \
  fonoteka
```

Pass additional settings with `-e VARIABLE_NAME`. To run CLI commands in the container, replace `node fonoteka/dist/cli.js` below with `docker exec -it fonoteka node dist/cli.js`. Container configuration changes require recreating the container with the same data volume.

### Upgrading from Murmur

Fonoteka was called Murmur until version 0.3.0. Your notes, recordings, accounts, and device tokens carry over, and nobody is signed out.

Settings named `MURMUR_*` still work. Each is now `FONOTEKA_*` with the same ending, and the new name wins when both are set. The server log reminds you while it still finds old names; a later release stops reading them.

**Docker Compose.** The service is now `fonoteka` and the volume `fonoteka-data`; the image is still `ghcr.io/peelar/murmur`. A new volume starts empty, so copy the old one into it before the first start. In the directory that holds your `compose.yaml`:

```sh
docker compose down
curl -fsSLO https://raw.githubusercontent.com/peelar/murmur/main/compose.yaml
docker volume ls --filter name=murmur-data
docker compose run --rm --no-deps -v murmur_murmur-data:/old --entrypoint sh fonoteka -c 'cp -a /old/. /data/'
docker compose up -d --wait
```

Replace `murmur_murmur-data` with the name the third command prints. Your `.env` file needs no changes. The old volume stays where it was; remove it with `docker volume rm` once you have checked your notes.

**Linux release.** The archive is now `fonoteka-linux-x64.tar.gz` and unpacks to `fonoteka/`, so the command becomes `node fonoteka/dist/cli.js`. Keep `MURMUR_DATA_DIR` (or `FONOTEKA_DATA_DIR`) pointing at the same directory.

**Docker without Compose.** The image sets `FONOTEKA_DATA_DIR=/data`. Mount your existing volume at `/data` as before; a `MURMUR_DATA_DIR` you pass yourself no longer overrides it.

**Agents and exports.** The MCP server now reports its name as `fonoteka`. An export directory keeps working: the next run renames its hidden `.murmur-export` folder to `.fonoteka-export`.

## Connect a speech provider

Use an OpenAI-compatible speech-to-text endpoint, such as a local Whisper server or a hosted provider. Set its base URL, credentials if required, and model:

```sh
export FONOTEKA_TRANSCRIBER_URL=https://api.openai.com/v1
export FONOTEKA_TRANSCRIBER_API_KEY=your-api-key
export FONOTEKA_TRANSCRIBER_MODEL=whisper-1
```

For a release install, start the server in the same shell:

```sh
export FONOTEKA_DATA_DIR=/path/to/your/fonoteka-data
node fonoteka/dist/cli.js serve --port 3000
```

The server listens on loopback by default. Stop it before changing configuration, then restart it with the new settings. The Docker image starts the server itself.

Without a transcriber, recordings remain saved in the `captured` state. They can be processed when you restart the server with a provider configured, subject to the startup limit described under [Current limits](#current-limits).

## Open the browser

Fonoteka has accounts. Nobody can sign up on their own: the first account is created from a setup link, and everyone else joins from an invitation link.

On the machine that runs Fonoteka, `http://localhost:3000` works without the first two steps: browsers allow the microphone on `localhost`. Every other device needs them.

1. Put Fonoteka behind HTTPS. Microphone recording needs it. Any reverse proxy on the host that terminates HTTPS and forwards to `http://127.0.0.1:3000` works; which one, and who can reach it, is your choice. Two examples:

   - [Caddy](https://caddyserver.com/docs/quick-starts/reverse-proxy) with a domain that points at the host gets a certificate by itself: `caddy reverse-proxy --from fonoteka.example.com --to 127.0.0.1:3000`. Anyone who can reach that domain sees the sign-in page.
   - [Tailscale Serve](https://tailscale.com/docs/features/tailscale-serve) keeps Fonoteka inside your tailnet: `tailscale serve --bg http://127.0.0.1:3000`. The first time, Tailscale may ask you to enable HTTPS certificates for your tailnet. It prints the address, such as `https://your-server.your-tailnet.ts.net`; `tailscale serve status` shows it again. Only devices signed in to your tailnet can open it, so each person you invite needs Tailscale on their phone or computer.

2. Tell Fonoteka its address, so sign-in cookies, origin checks, and links use it. With Docker Compose, add it to `.env`; for a release install, export it:

   ```sh
   export FONOTEKA_WEB_URL=https://fonoteka.example.com
   ```

   Once it is set, `http://localhost:3000` redirects to that address.

   Session cookies are signed with `FONOTEKA_AUTH_SECRET` (at least 32 characters, e.g. `openssl rand -hex 32`). Leave it unset and Fonoteka generates one into `<FONOTEKA_DATA_DIR>/auth-secret` on first start. Changing it signs everyone out.

3. Start the server. While the workspace has no accounts, it prints a one-time link to the server log (valid for 24 hours, replaced on restart). Open it and choose your name, email, and password; that account is the admin. On a headless machine, `node fonoteka/dist/cli.js invitePerson --role admin` prints a link too.
4. Invite others from **Settings → People**. Each invitation is a link that works once for seven days, optionally only for one email address. Send it yourself; Fonoteka sends no email.

Notes captured by a person are private by default: only you can read them, admins included. Choose **Shared collection** before keeping a recording, or open **Share** on a note's page and choose **Share to collection**, to share it with everyone in your workspace. Everyone registers their own recorders under **Account → Devices**; a device uploads as the person who registered it. Admins edit the workspace tags and dictionary under **Settings**.

To let someone without an account hear one note, choose **Share to anyone with a link** in the same menu and send them the address. It opens only that note: the recording, its title, summary, and transcript. Making a link also shares the note with everyone in your workspace. Fonoteka shows the address once and keeps only a fingerprint of it, so copy it before you close the panel. A note has one link at a time: choosing the option again makes a new address and the old one stops working, and choosing **Share to collection** or **Only me** switches the link off. The address starts with the address you opened Fonoteka at, so the person you send it to must be able to reach your server. With Tailscale Serve that means a device signed in to your tailnet; a link for someone outside it needs Fonoteka published beyond the tailnet, for example with [Tailscale Funnel](https://tailscale.com/docs/features/tailscale-funnel) or a reverse proxy, and that exposes the sign-in page to the internet too.

When someone forgets their password, an admin chooses **Reset password** next to them in **Settings → People** and sends them the one-time link (valid for 24 hours; it signs them out everywhere). If you are the only admin and locked out, run `node fonoteka/dist/cli.js listPeople` and `node fonoteka/dist/cli.js issuePasswordReset --personId <id>` on the server.

Choose **Record**, allow microphone access, then stop and preview. **Keep** saves the recording and opens its note while processing continues. **Discard** removes the unsent recording. A failed upload keeps the recording available for retry. Unsent recordings live only in the open page; download one before leaving if you want to keep it without uploading.

To bring in recordings you already have, open the account menu and choose **Import recordings**. Pick the audio files (for example, memos shared out of Apple Voice Memos as `.m4a`; `.mp3`, `.wav`, `.ogg`, and `.flac` work too), check the date shown beside each, and choose **Start import**. Fonoteka uses the recording time stored inside an `.m4a` file; for a file without one it uses the file's own date and marks it "file date". Each file becomes a private note of yours on that day and is transcribed like any other. The browser converts and uploads one file at a time, so keep the page open; if you leave or the connection drops, choose the same files again and Fonoteka adds only the ones it does not have. A file that is not audio, has no sound, or is longer than 17 minutes is skipped with the reason and the rest continue. Like recording, importing needs Fonoteka's HTTPS address.

To delete a saved note and its recording, open it and choose the trash icon. Fonoteka asks for confirmation. Deletion is permanent.

## Choose optional processing modules

[`.env.schema`](../.env.schema) declares the Varlock settings and defaults. Tag classification and title/summary generation are separate modules. With Docker Compose, put the keys below in `.env` beside `compose.yaml`. From a source checkout, keep credentials in gitignored `.env.local` and load them with [Varlock](#load-settings-with-varlock).

| Module | Enabled by | Provider |
| --- | --- | --- |
| Tag classification | `FONOTEKA_JEV_API_KEY` | Jev 1.14 through the System One API |
| Tag suggestions | `FONOTEKA_TAG_SUGGESTER_API_KEY` | Gemini 3.6 Flash through the chat API |
| Titles and summaries | `FONOTEKA_SUMMARIZER_API_KEY` | DeepSeek V4.1 Flash through the chat API |
| Dictionary correction | `FONOTEKA_CORRECTOR_API_KEY` | Gemini 3.6 Flash through the chat API |

Dictionary correction runs after transcription when the workspace dictionary under **Settings → Dictionary** has words. It may only rewrite words that look like dictionary terms; any other change is discarded and the note keeps the speech model's text. Its defaults are `FONOTEKA_CORRECTOR_URL=https://openrouter.ai/api/v1` and `FONOTEKA_CORRECTOR_MODEL=google/gemini-3.6-flash`. It receives the transcript and the dictionary, never the audio. The speech model also gets the dictionary; see [below](#send-the-dictionary-to-the-speech-model).

### Jev tags without LLM summaries

Add only your OpenRouter key to `.env` (or `.env.local` in a source checkout):

```dotenv
FONOTEKA_JEV_API_KEY=your-openrouter-key
```

Varlock supplies `FONOTEKA_JEV_URL=https://openrouter.ai/api/v1` and `FONOTEKA_JEV_MODEL=typesafe/jev-1.14`. Leave `FONOTEKA_SUMMARIZER_API_KEY` unset. This setup makes no LLM requests.

Open **Tags**, add names and descriptions, and choose **Save**. Jev selects from this list. Empty lists skip tagging. Before transcription, a note's title is **Recording**. Once the transcript arrives, the client uses its opening sentence, truncated to 80 characters at a word boundary, as the title. It does not store a generated title or summary.

### Let a model suggest the tags

Supply a key to have a model propose tags from what you record:

```dotenv
FONOTEKA_TAG_SUGGESTER_API_KEY=your-openrouter-key
```

While `serve` runs, Fonoteka checks each admin's notes about once a week, when there are new ones, and lists up to six suggestions under **Settings → Tags**. **Suggest now** checks at once. **Add** puts the tag on the workspace list and on the existing notes it was suggested for. **Dismiss** keeps it from being suggested to you again. Nothing is filed until you choose **Add**, and new notes are filed under an added tag only when Jev is configured.

The model receives the titles and summaries (or the first 500 characters of the transcript) of the latest 200 notes that admin can read, including their own private notes, and never the audio. Suggestions from your private notes are shown only to you, but a tag you add is visible to everyone in the workspace. Its defaults are `FONOTEKA_TAG_SUGGESTER_URL=https://openrouter.ai/api/v1` and `FONOTEKA_TAG_SUGGESTER_MODEL=google/gemini-3.6-flash`. Suggestions start at six transcribed notes, and a failed check is retried a day later.

### Add generated titles and summaries

Supply the second module's key to enable generated text:

```dotenv
FONOTEKA_SUMMARIZER_API_KEY=your-openrouter-key
```

Its defaults are `FONOTEKA_SUMMARIZER_URL=https://openrouter.ai/api/v1` and `FONOTEKA_SUMMARIZER_MODEL=deepseek/deepseek-v4.1-flash`. It receives the transcript and returns only a title and summary. It never generates or changes tags. A tag list is not required for this module.

You can use each module alone or together with the others. A nonblank key turns its module on; removing or clearing the key turns it off. There are no separate enable switches. With both keys absent, notes retain transcripts and use the client title fallback.

### Load settings with Varlock

Keep speech and browser settings in the same local file. Validate and run after building:

```sh
mise x pnpm@11.3.0 -- pnpm env:check
mise x pnpm@11.3.0 -- pnpm exec varlock run -- node apps/cli/dist/cli.js serve
```

A `.env.local` file alone does not configure the CLI; `varlock run` injects local values and schema defaults. Release archives can use exported variables or Docker `--env-file`. Each module also has these built-in defaults for direct environment deployments. Restart or recreate the server after changing module settings. Saving tags needs no restart.

### Existing installations

`MURMUR_CLASSIFIER_*` is no longer read. To keep generated text, rename its URL, key, and model variables to `FONOTEKA_SUMMARIZER_*`. There is no text-model tag fallback: classification belongs exclusively to Jev. To stop generating text, leave the summarizer disabled and retain only the Jev key.

For a direct TypeSafe account, override `FONOTEKA_JEV_URL=https://api.typesafe.ai/v1`, `FONOTEKA_JEV_MODEL=jev-latest`, and the Jev key. Both supported Jev endpoints use typed [System One decisions](https://openrouter.ai/docs/guides/community/jev). Neither uses Jev Router.

Jev saves matches strictly above `FONOTEKA_JEV_THRESHOLD` (default `0.5`), ranked by probability, up to eight tags. Adjust the threshold against your own notes. The classifier receives the transcript and tag descriptions; the summarizer receives only the transcript. Their model identifiers are saved with each result. Existing notes are not reprocessed when modules change.

## Transcribe in the languages you speak

Speech providers can guess the wrong language on short recordings. Set the languages you use as comma-separated two-letter codes:

```sh
export FONOTEKA_TRANSCRIBER_LANGUAGES=en,pl
```

- One code fixes the language for every note.
- Several codes transcribe each note once per language and keep the result with the highest confidence. This takes longer and may cost more. Your provider must return per-segment `avg_logprob` confidence scores; otherwise use one code or leave the setting unset.
- Unset lets the provider detect the language.

Restart the server after changing the list. A malformed list prevents startup.

## Send the dictionary to the speech model

Fonoteka sends the words in **Settings → Dictionary** with every transcription request, so the model spells them as written. `FONOTEKA_TRANSCRIBER_DICTIONARY` says how:

- `prompt` (the default) sends the terms as a Whisper prompt, `Ignaś, Ezra, Gabi.`. Speaches, other Whisper servers, and OpenAI's `whisper-1` read it. Whisper reads only the last couple of hundred tokens of a prompt, so with a very long dictionary the first words may be dropped.
- `keyterms` sends a `keyterms[]` field instead. Set it for hosted models that support keyterms, such as Voxtral through OpenRouter; some hosted models ignore a prompt or copy it into the transcript. Whisper servers accept `keyterms[]` and ignore it.

If the provider refuses the field, Fonoteka logs a warning and transcribes the note without the dictionary.

## Speech filtering and empty transcripts

Some compatible providers, including Speaches, accept `FONOTEKA_TRANSCRIBER_VAD_FILTER=false` to disable voice activity filtering. Use this when the provider discards audible speech as silence. Unset preserves the provider default and sends no extra field; providers that do not support `vad_filter` should leave it unset. Disabling the filter makes the provider process the full recording. A completed empty result appears as “No speech was recognized in this recording.”

With speech filtering disabled, Whisper can invent words during silence. The homelab uses this setting because its detector discarded a verified spoken ESP32 recording; leave the setting unset when the provider's detector works well for your microphone.

After changing provider settings and restarting the server, an operator can rebuild a finished note from its original audio:

```sh
node fonoteka/dist/cli.js reprocessNote --noteId NOTE_ID --yes
```

For Docker, run the command in a separate container so it does not share the running server's memory allowance:

```sh
docker compose run --rm --no-deps fonoteka reprocessNote --noteId NOTE_ID --yes
```

Use the same data directory, workspace, and provider settings as the server. The command waits for processing to finish, keeps the capture and audio unchanged, and replaces its transcript and reruns the enabled processing modules. It refuses active notes and requires explicit approval.

## How tags are applied

Jev classifies against your configured tag list. Tags outside that list are discarded. Names become lowercase slugs (`Family` → `family`), and each name must produce a distinct, nonempty slug.

Open **Tags** to add tags, edit descriptions, or remove them. Each tag needs a distinct name (up to 32 characters) and a description (up to 280 characters); a workspace can have up to 24 tags. These are product limits, not measured provider limits. To change a name, remove the tag and add a new one. Removing a tag leaves existing notes and their tags intact. Removing every tag turns classification off.

Tags live in the workspace vault and apply when classification starts. Saving does not reprocess existing notes. A Jev key is required for tags. The old `MURMUR_CLASSIFIER_TAGS` and `MURMUR_JEV_TAGS` settings are no longer read; recreate those lists in the browser after upgrading.

You can also replace the list from the operator CLI:

```sh
node fonoteka/dist/cli.js setTaxonomy --tags '[{"name":"Family","description":"Stories about relatives"}]'
```

The tag editor is available to the authenticated owner through the browser and operator CLI. Devices and MCP can read the list but cannot change it.

## Send audio from a device

Issue a separate token for each client:

```sh
node fonoteka/dist/cli.js issueDeviceToken --name "kitchen dictaphone"
```

Send 16 kHz mono 16-bit PCM WAV, up to 32 MiB. Save a capture key and reuse it when retrying the same recording, so a retry does not create a second note:

```sh
CAPTURE_KEY=$(uuidgen)
curl -X POST "http://127.0.0.1:3000/notes?idempotencyKey=$CAPTURE_KEY&contentType=audio%2Fwav&recordedAt=$(date +%s)000" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: audio/wav" \
  --data-binary @memo.wav
```

Set `TOKEN` to the issued token. For a remote client, use your server's HTTPS address. Device API requests require bearer authentication; devices cannot delete notes. API documentation is served at `/docs`, with the schema at `/openapi.json`.

## Export the vault as files

Fonoteka keeps titles, transcripts, and tags in SQLite and names recordings by ID. To get a folder you can read without Fonoteka, in a file manager or as an Obsidian vault, export it:

```sh
node fonoteka/dist/cli.js exportVault /path/to/export --yes
```

Each note becomes a Markdown file with its recording beside it, in a folder per year:

```text
export/
  2026/
    2026-12-10 0812 Leo's first full sentence.md
    2026-12-10 0812 Leo's first full sentence.wav
```

The date and time are when the note was recorded, in UTC. The Markdown file starts with the note's details (who or which device recorded it, duration, audience, tags, language, and the models that wrote the text), then the title, the recording as an Obsidian embed, the summary when there is one, and the transcript as the app shows it. Notes that are still processing are written with what they have.

**Private notes are included.** Whoever runs this command on the server can already read every note in the data directory. Add `--excludePrivate` to leave out notes marked private, for example before sharing the folder.

Use the same data directory and workspace settings as the server; the server can keep running. Without `--yes` the command asks for confirmation, and refuses when it cannot ask. It ends by printing how many notes it wrote, where, and any note it skipped with the reason. Add `--json` for machine-readable output.

Run it again into the same directory to update it: the same notes get the same files, and a note whose title changed is renamed. The hidden `.fonoteka-export` folder is how the export remembers each note's file name; leave it in place. Files of notes you have since deleted in Fonoteka stay in the folder; export into an empty directory when you want an exact copy. The vault remains the system of record: editing exported files changes nothing in Fonoteka.

For Docker, mount the directory to export into and run the command in a separate container:

```sh
mkdir -p export
docker compose run --rm --no-deps --user "$(id -u):$(id -g)" \
  -v "$PWD/export:/export" fonoteka exportVault /export --yes
```

`--user` makes the exported files yours; it works when the data volume is readable and writable by that user. Without it the container runs as `node` (uid 1000), and `./export` must be writable by that user.

## Connect an agent

Configure your MCP client to launch this command over stdio on the server:

```sh
node /absolute/path/to/fonoteka/dist/cli.js mcp
```

Give the process the same `FONOTEKA_DATA_DIR`, `FONOTEKA_WORKSPACE`, and provider settings as the server. Use an absolute data path so the client's working directory does not select a different vault. MCP is a local operator connection and needs no device token. It can read and capture notes; it cannot delete them.

You can also search from the command line:

```sh
node fonoteka/dist/cli.js searchNotes --query "family" --limit 5
node fonoteka/dist/cli.js --help
```

## Data and backups

`FONOTEKA_DATA_DIR` defaults to `./data`. Each workspace has a SQLite database and an audio directory under `workspaces/<workspaceId>/`. `FONOTEKA_WORKSPACE` defaults to `default`; keep it consistent across the server and operator commands.

Stop Fonoteka before copying the whole data directory for a backup. Docker stores it in the `fonoteka-data` volume used above. Keep the database and recordings together when restoring.

## Current limits

Failed processing leaves the recording stored. Automatic retries are not available; operators can use `reprocessNote` for a ready or failed note. Startup resumes at most 100 unfinished notes in the configured workspace. The browser loads up to 1,000 notes.

Links between related notes and a hosted cloud offering are planned.

[README](../README.md) · [Development](../DEVELOPMENT.md)
