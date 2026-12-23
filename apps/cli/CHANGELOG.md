# @fonoteka/cli

## 0.5.0

### Minor Changes

- 378f645: Fonoteka can suggest tags from your notes. Set `FONOTEKA_TAG_SUGGESTER_API_KEY` and, about once a week, a model looks for subjects that keep coming back and lists suggestions under Settings, Tags. Add one to put it on your tag list and on the notes it fits, or dismiss it for good. **Suggest now** checks at once.

### Patch Changes

- aabd460: Choose who can listen before keeping a recording: Only me (the default) or the Shared collection. The Share menu uses the same collection wording for families and other groups.
- 3633558: The invitation page names the sender when available and explains the shared voice collection and who can hear new recordings. Used and expired links now show how to get a new invitation in place of the sign-up form.

## 0.4.0

### Minor Changes

- c8437e1: Sign in with an email and password. The first `serve` prints a one-time link that creates the admin account; admins invite others from Settings with single-use links, and nobody can sign up without one. Notes are shared with everyone by default; tick "Only me" when keeping a recording, or use the lock on a note, to make it private. Everyone can register their own recorders from Settings. Admins invite and remove people, edit the workspace tags, and send one-time password reset links. The browser no longer uses Tailscale identity: `FONOTEKA_WEB_TOKEN` and `FONOTEKA_WEB_PROXY_ADDRESS` are gone. Tailscale Serve (or any TLS proxy) still provides HTTPS; set `FONOTEKA_WEB_URL` to its address. Session cookies are signed with `FONOTEKA_AUTH_SECRET`, or with a secret generated into the data directory.
- da75cbc: A `compose.yaml` at the repository root runs Fonoteka with Speaches, a local Whisper server, so a first install needs no API key: `docker compose up -d` downloads a multilingual speech model and transcribes on the same machine.
- 4bfc897: The timeline now opens with up to three notes the family shared that you have not heard yet, and one note recorded on this day a year (or several years, six, three, or one month, or a week) ago; each plays right there without leaving the timeline.
- 2169e36: Murmur is now called Fonoteka, in the app and underneath it. Your notes, recordings, accounts, and device tokens carry over.

  - Settings are named `FONOTEKA_*`. The `MURMUR_*` names still work for now, and the server log reminds you to rename them.
  - The command is `fonoteka`, the release archive is `fonoteka-linux-x64.tar.gz`, and it unpacks to `fonoteka/`.
  - The Compose service is `fonoteka` and its volume is `fonoteka-data`. The image is still `ghcr.io/peelar/murmur` and follows when the repository is renamed. **Before the first start with the new `compose.yaml`, copy your old volume into the new one**; [Upgrading from Murmur](https://github.com/peelar/murmur/blob/main/docs/self-hosting.md#upgrading-from-murmur) has the commands.
  - The MCP server reports its name as `fonoteka`, and an export directory's hidden folder becomes `.fonoteka-export` on the next export.
  - Each browser forgets which shared notes it had marked as new, once.

- 56cd300: Search forgives typos, missing Polish letters, and other word endings: "kupa" finds "kupę", and "budzet" finds "budżecie". Notes with the words as typed come first. Each result shows the passage that matched with the words highlighted, results keep their relevance order instead of being regrouped by month, and the list says "Searching…" instead of going blank while it looks. The API, CLI, and MCP `searchNotes` results gain an `excerpt` field.
- bf98c08: Add Fonoteka to your phone's home screen. On an iPhone, open the server's HTTPS address in Safari, tap Share, then Add to Home Screen; Fonoteka opens full screen with its own icon, and the layout stays clear of the notch and the home indicator. The app shell is cached, so it opens quickly and still loads without a connection; notes and recordings always come from the server.
- 98fa867: Import recordings you already have: "Import recordings" in the account menu takes audio files such as Voice Memos exports and turns each into a private note dated when it was recorded, without adding a file twice.
- e0cb232: The browser is one app: Settings, Tags, Record, and the invitation and password-reset pages no longer open a separate page with a different top bar. Your name, language, sign out and devices are under **Account** in the avatar menu. Admins find People, Tags and Dictionary as tabs under **Settings**. Dictionary terms are added one at a time and shown as chips you can remove.
- f7b383a: The notes browser speaks Polish. It follows your browser's language, and Settings → Language lets you pick English or Polski for this browser. Dates, times, and counts follow the chosen language.
- f7f368a: Share one note with someone who has no account. A note's author picks "Anyone with the link" in the Share menu and copies the address; whoever opens it hears the recording and reads its title, summary, and transcript, and sees nothing else in the archive. Making a link also shares the note with the family. A note has one link at a time: making another replaces it, and picking "Family" or "Only me" switches it off. `createShareLink` is on the browser and the CLI; recorders and MCP cannot make links.
- a126c37: The notes browser has a new home screen. On a computer, notes sit in one list by day beside the open note; on a phone, a note opens on its own page with the player docked at the bottom. The list switches between All, Private, and Shared, filters by tag and by who recorded, jumps to a month, and loads older notes as you scroll. A note shows its player with speed control, its tags, its transcript, and, for its author, who can hear it. A note that arrived since your first visit carries a quiet mark until you open it. Settings, tags, recording, invitations, and password resets work as before.
- 34f8ff6: Transcripts can be corrected automatically: after each transcription, an AI model rewrites misheard dictionary words in the grammatical form the sentence needs, so the dictionary only needs base forms such as "Ezra". Fonoteka keeps the correction only when nothing but dictionary words changed. Set `FONOTEKA_CORRECTOR_API_KEY` (and optionally `FONOTEKA_CORRECTOR_URL` and `FONOTEKA_CORRECTOR_MODEL`, default `google/gemini-3.6-flash`) to enable it; admins can switch it off on the Dictionary page. Notes now have a Re-transcribe button. A correction you typed stays when a note is re-transcribed: the note says a new transcript is ready, and you can compare it, use it, or keep yours.
- 2df8307: Correct a note's transcript with the pencil button above it. The note and search use your correction; the model's text is kept, and asking for a new transcription replaces the correction. Only the note's author can correct it, or an admin when the note has no author. When an admin replaces a misheard word, the note offers to add the corrected word to the dictionary. If the transcription model doesn't support the dictionary, notes are now transcribed without it instead of failing.
- 6695d0c: Admins can keep a dictionary of names and words that transcripts should spell exactly as written, such as a child's name. Open Dictionary from the account menu and write one term per line. Fonoteka sends the terms to the transcription model as `keyterms`, so choose a model that supports them (on OpenRouter, for example `mistralai/voxtral-mini-transcribe-3-0`). Reprocess a note to apply the dictionary to it. When the speech provider refuses a request, the note's failure now includes the provider's reason.
- 9bc3fb8: `fonoteka exportVault <directory>` writes every note as a Markdown file with its recording beside it, in a folder per year, ready to browse in a file manager or open as an Obsidian vault. Private notes are included unless you pass `--excludePrivate`; running it again into the same directory updates the same files.

### Patch Changes

- be3e9fb: Highlight the selected recording and group transcript controls under a heading.
- c4311fa: Transcript correction no longer replaces a word with a dictionary word it does not resemble, such as "Karmel" with "Ezra". Re-transcribe a note to apply this to it.
- 56d587f: An open note now shows its transcript as soon as processing finishes, instead of staying on "Transcribing…" until you leave the page. A malformed `FONOTEKA_TRANSCRIBER_LANGUAGES` now says what it expects: two-letter codes separated by commas, such as `en,pl`. The setup link greets the first admin instead of saying they were invited, and an invitation for one address fills in that address and locks it. The server no longer logs Better Auth's "Base URL could not be determined" warning when `FONOTEKA_WEB_URL` is unset; Fonoteka takes the address from each request then. The Compose file has a health check, so `docker compose up -d --wait` fails when Fonoteka cannot start.
- 6289811: Settings lists only active devices; revoked ones no longer appear. `listDevices` still returns them.
- 3a46205: On phones and tablets, Search (or Notes), a centered Record pill, and Account live in a grounded bottom action bar below a quiet Fonoteka masthead, keeping Record easy to reach one-handed without covering notes or transcripts. When a note is open, the audio player takes the bottom rail. Desktop keeps the single top bar.
- c55be71: Dialogs and the recording sheet no longer show a small black square in the middle of the screen. The server's Content-Security-Policy was blocking the styles that lay them out.
- ab2c552: Tapping the record button starts recording straight away; there is no second "Start recording" button to press. Opening or reloading the recording page itself still waits for a tap, so the microphone never turns on by itself.
- 32d4535: A note whose processing failed now shows its transcript, says it couldn't be processed, and offers Re-transcribe and Edit, so its author can retry from the note page.
- 9a0ab7b: Signing in works on every address the server is reached on when `FONOTEKA_WEB_URL` is unset. Before, only the first address used after a restart could sign in, and the others got "Fonoteka's server didn't answer". Sign-in errors now say when the address was refused or there were too many attempts.
- 2169f71: Note rows, the player, menus, dialogs, toasts, and text fields have tighter 8 px corners; filters, tags, and buttons stay round. In dark mode the selected note row and filter get a shadow made for dark paper.
- 446c976: Whisper servers such as Speaches now spell dictionary words as written: Fonoteka sends the workspace dictionary as a Whisper prompt by default. `FONOTEKA_TRANSCRIBER_DICTIONARY` chooses how it is sent. **If your transcription model supports keyterms, such as Voxtral through OpenRouter, set `FONOTEKA_TRANSCRIBER_DICTIONARY=keyterms`** to keep the previous behaviour.

## 0.3.0

### Minor Changes

- 8c980ab: Rebuild the notes browser (Field and Detail views, waveform player, tag timeline), add the approval-gated `deleteNote` and `listTaxonomy` capabilities, record note duration and device name, and make the OpenAI-compatible classifier choose only from tags set in `MURMUR_CLASSIFIER_TAGS`. Classification no longer runs without a tag list.
- 34ed1e6: Delete a note from the browser: the note page has a Delete action that asks first, then removes the note and its recording. Devices and MCP clients still cannot delete. A note that no longer exists now says so instead of a generic error.
- 4838cd6: Separate Jev tag classification from optional LLM title and summary generation. A Jev key can enable tags without any LLM credentials or requests. Each module is enabled by its own nonblank API key and disabled when that key is absent or blank. Summaries work without a taxonomy. Notes without generated titles display Recording until transcription arrives, then a truncated transcript title.

  Rename `MURMUR_CLASSIFIER_*` settings to `MURMUR_SUMMARIZER_*` to retain generated titles and summaries. The text-model tag fallback is removed; only Jev selects tags. Existing notes and generated text are preserved.

- a9918a3: Allow speech filtering to be configured for compatible transcription providers. Add an approved operator command to reprocess finished notes from their original audio. Show a completed empty transcript as unrecognized speech rather than waiting indefinitely.
- 34ed1e6: Add `MURMUR_TRANSCRIBER_LANGUAGES` so Whisper cannot save a short English note as Polish text: list the languages you speak and Murmur keeps the transcript that fits best. Send every log line to stderr so command output on stdout stays valid JSON.
- 4c13456: Add a Tags page to manage the workspace taxonomy without restarting. Tags are stored in the vault, keep their colours when reordered, and are used by both classifiers for new notes. Empty lists turn classification off. Existing note tags are preserved.

  The server no longer reads MURMUR_CLASSIFIER_TAGS or MURMUR_JEV_TAGS. After upgrading, recreate those lists through the Tags page or the setTaxonomy CLI command.

### Patch Changes

- e7f8de4: Default Jev tag decisions to typesafe/jev-1.14 and text generation to deepseek/deepseek-v4.1-flash. Provider URLs remain opt-in. Declare these defaults in the Varlock schema and document loading local credentials with varlock run. Clarify that Jev owns final tags when enabled, while the text model supplies titles and summaries.
- a9918a3: Keep the open notes list refreshed so recordings submitted by external devices appear without a page reload.
- 843d8b2: Align the notes list and detail view using one shared page layout, with tag filters on the right on desktop.
- 2d4bd23: Remove the desktop tag timeline above the notes list. Tag filters, note browsing, and the phone weekly strip remain available.

## 0.2.0

### Minor Changes

- 31d5f09: Record, preview, download, and upload microphone notes as WAV from the HTTPS browser, retaining the capture key for safe retries.
- 75b2a9d: Classify notes against a configured Jev tag taxonomy, optionally retaining titles and summaries from the existing text classifier.
- 36e46e8: Browse and search notes, read transcripts, and play recordings through a Tailscale-authenticated browser without exposing device credentials.

### Patch Changes

- 7679143: Add versioned GitHub releases with a Linux self-host package and checksums.
- 8e7e64d: Document the private CPU transcription deployment and Tailscale operator access.
- c7b4e14: Refresh installed workspace metadata after version bumps so release automation passes the repository hooks.
