import { Effect } from "effect";
import { Migrator, SqlClient } from "effect/sql";

export const migrations = Migrator.fromRecord({
  "0001_create_notes": Effect.gen(function* createNotes() {
    const sql = yield* SqlClient.SqlClient;

    yield* sql`
      CREATE TABLE notes (
        id TEXT PRIMARY KEY,
        idempotency_key TEXT NOT NULL UNIQUE,
        device_id TEXT,
        recorded_at INTEGER NOT NULL,
        received_at INTEGER NOT NULL,
        audio_key TEXT NOT NULL,
        content_type TEXT NOT NULL,
        byte_length INTEGER NOT NULL,
        sha256 TEXT NOT NULL
      )
    `;
    yield* sql`CREATE INDEX notes_by_received ON notes (received_at DESC, id DESC)`;
    yield* sql`
      CREATE TABLE note_states (
        note_id TEXT NOT NULL REFERENCES notes (id),
        seq INTEGER NOT NULL,
        state TEXT NOT NULL,
        attempt INTEGER NOT NULL,
        failure TEXT,
        changed_at INTEGER NOT NULL,
        PRIMARY KEY (note_id, seq)
      )
    `;
  }),
  "0002_create_devices": Effect.gen(function* createDevices() {
    const sql = yield* SqlClient.SqlClient;

    yield* sql`
      CREATE TABLE devices (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        token_sha256 TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        revoked_at INTEGER
      )
    `;
  }),
  "0003_create_derivations": Effect.gen(function* createDerivations() {
    const sql = yield* SqlClient.SqlClient;

    yield* sql`
      CREATE TABLE transcripts (
        note_id TEXT PRIMARY KEY REFERENCES notes (id),
        text TEXT NOT NULL,
        language TEXT,
        model TEXT NOT NULL,
        created_at INTEGER NOT NULL
      )
    `;
    yield* sql`
      CREATE TABLE classifications (
        note_id TEXT PRIMARY KEY REFERENCES notes (id),
        title TEXT NOT NULL,
        summary TEXT NOT NULL,
        model TEXT NOT NULL,
        created_at INTEGER NOT NULL
      )
    `;
    yield* sql`
      CREATE TABLE note_tags (
        note_id TEXT NOT NULL REFERENCES notes (id),
        tag TEXT NOT NULL,
        PRIMARY KEY (note_id, tag)
      )
    `;
    yield* sql`CREATE INDEX note_tags_by_tag ON note_tags (tag, note_id)`;
    yield* sql`
      CREATE VIRTUAL TABLE notes_fts USING fts5(
        note_id UNINDEXED, title, summary, transcript, tags,
        tokenize = 'porter unicode61'
      )
    `;
  }),
  "0004_add_note_duration": Effect.gen(function* addNoteDuration() {
    const sql = yield* SqlClient.SqlClient;

    yield* sql`ALTER TABLE notes ADD COLUMN duration_ms INTEGER`;
  }),
  "0005_create_taxonomy": Effect.gen(function* createTaxonomy() {
    const sql = yield* SqlClient.SqlClient;

    yield* sql`
      CREATE TABLE taxonomy (
        tag TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        description TEXT NOT NULL,
        tone TEXT NOT NULL,
        position INTEGER NOT NULL
      )
    `;
    yield* sql`CREATE INDEX taxonomy_by_position ON taxonomy (position)`;
  }),
  "0006_create_people": Effect.gen(function* createPeople() {
    const sql = yield* SqlClient.SqlClient;

    yield* sql`
      CREATE TABLE people (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        email TEXT NOT NULL UNIQUE,
        email_verified INTEGER NOT NULL DEFAULT 0,
        image TEXT,
        role TEXT NOT NULL DEFAULT 'member',
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      )
    `;
    yield* sql`CREATE INDEX people_by_created ON people (created_at, id)`;
    yield* sql`
      CREATE TABLE sessions (
        id TEXT PRIMARY KEY,
        token TEXT NOT NULL UNIQUE,
        user_id TEXT NOT NULL REFERENCES people (id),
        expires_at INTEGER NOT NULL,
        ip_address TEXT,
        user_agent TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      )
    `;
    yield* sql`CREATE INDEX sessions_by_user ON sessions (user_id)`;
    yield* sql`
      CREATE TABLE accounts (
        id TEXT PRIMARY KEY,
        account_id TEXT NOT NULL,
        provider_id TEXT NOT NULL,
        user_id TEXT NOT NULL REFERENCES people (id),
        access_token TEXT,
        refresh_token TEXT,
        id_token TEXT,
        access_token_expires_at INTEGER,
        refresh_token_expires_at INTEGER,
        scope TEXT,
        password TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      )
    `;
    yield* sql`CREATE INDEX accounts_by_user ON accounts (user_id)`;
    yield* sql`
      CREATE TABLE verifications (
        id TEXT PRIMARY KEY,
        identifier TEXT NOT NULL,
        value TEXT NOT NULL,
        expires_at INTEGER NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      )
    `;
    yield* sql`CREATE INDEX verifications_by_identifier ON verifications (identifier)`;
    yield* sql`
      CREATE TABLE invitations (
        id TEXT PRIMARY KEY,
        token_sha256 TEXT NOT NULL UNIQUE,
        role TEXT NOT NULL,
        email TEXT,
        invited_by TEXT,
        created_at INTEGER NOT NULL,
        expires_at INTEGER NOT NULL,
        accepted_at INTEGER,
        person_id TEXT
      )
    `;
    yield* sql`ALTER TABLE notes ADD COLUMN owner_id TEXT`;
    yield* sql`CREATE INDEX notes_by_owner ON notes (owner_id, received_at DESC, id DESC)`;
    yield* sql`ALTER TABLE devices ADD COLUMN owner_id TEXT`;
    yield* sql`CREATE INDEX devices_by_owner ON devices (owner_id, created_at DESC, id DESC)`;
  }),
  "0007_add_visibility_and_resets": Effect.gen(function* addVisibility() {
    const sql = yield* SqlClient.SqlClient;

    yield* sql`ALTER TABLE notes ADD COLUMN visibility TEXT NOT NULL DEFAULT 'workspace'`;
    yield* sql`
      CREATE TABLE password_resets (
        id TEXT PRIMARY KEY,
        token_sha256 TEXT NOT NULL UNIQUE,
        person_id TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        expires_at INTEGER NOT NULL,
        used_at INTEGER
      )
    `;
  }),
  "0008_create_dictionary": Effect.gen(function* createDictionary() {
    const sql = yield* SqlClient.SqlClient;

    yield* sql`
      CREATE TABLE dictionary (
        term TEXT PRIMARY KEY,
        position INTEGER NOT NULL
      )
    `;
    yield* sql`CREATE INDEX dictionary_by_position ON dictionary (position)`;
  }),
  "0009_create_transcript_edits": Effect.gen(function* createTranscriptEdits() {
    const sql = yield* SqlClient.SqlClient;

    yield* sql`
      CREATE TABLE transcript_edits (
        note_id TEXT PRIMARY KEY,
        text TEXT NOT NULL,
        edited_by TEXT,
        edited_at INTEGER NOT NULL
      )
    `;
  }),
  "0010_create_corrections_and_settings": Effect.gen(
    function* createCorrectionsAndSettings() {
      const sql = yield* SqlClient.SqlClient;

      yield* sql`
        CREATE TABLE corrections (
          note_id TEXT PRIMARY KEY,
          text TEXT NOT NULL,
          model TEXT NOT NULL,
          created_at INTEGER NOT NULL
        )
      `;
      yield* sql`
        CREATE TABLE workspace_settings (
          id INTEGER PRIMARY KEY CHECK (id = 1),
          correct_transcripts INTEGER NOT NULL
        )
      `;
    }
  ),
  "0011_create_share_links": Effect.gen(function* createShareLinks() {
    const sql = yield* SqlClient.SqlClient;

    yield* sql`
      CREATE TABLE share_links (
        note_id TEXT PRIMARY KEY,
        token_sha256 TEXT NOT NULL UNIQUE,
        created_by TEXT,
        created_at INTEGER NOT NULL
      )
    `;
  }),
  "0012_fold_search_index": Effect.gen(function* foldSearchIndex() {
    const sql = yield* SqlClient.SqlClient;

    yield* sql`
      CREATE VIRTUAL TABLE notes_search USING fts5(
        note_id UNINDEXED, title, summary, transcript, tags,
        tokenize = 'unicode61 remove_diacritics 2'
      )
    `;
    yield* sql`
      CREATE VIRTUAL TABLE notes_search_vocab USING fts5vocab(notes_search, 'row')
    `;
    yield* sql`
      INSERT INTO notes_search (note_id, title, summary, transcript, tags)
      SELECT note_id, title, summary, transcript, tags FROM notes_fts
    `;
    yield* sql`DROP TABLE notes_fts`;
  }),
  "0013_create_tag_suggestions": Effect.gen(function* createTagSuggestions() {
    const sql = yield* SqlClient.SqlClient;

    yield* sql`
      CREATE TABLE tag_scans (
        reader TEXT PRIMARY KEY,
        scanned_at INTEGER NOT NULL,
        note_count INTEGER NOT NULL,
        failure TEXT
      )
    `;
    yield* sql`
      CREATE TABLE tag_suggestions (
        reader TEXT NOT NULL,
        tag TEXT NOT NULL,
        name TEXT NOT NULL,
        description TEXT NOT NULL,
        model TEXT NOT NULL,
        position INTEGER NOT NULL,
        created_at INTEGER NOT NULL,
        PRIMARY KEY (reader, tag)
      )
    `;
    yield* sql`
      CREATE TABLE tag_suggestion_notes (
        reader TEXT NOT NULL,
        tag TEXT NOT NULL,
        note_id TEXT NOT NULL,
        position INTEGER NOT NULL,
        PRIMARY KEY (reader, tag, note_id)
      )
    `;
    yield* sql`CREATE INDEX tag_suggestion_notes_by_note ON tag_suggestion_notes (note_id)`;
    yield* sql`
      CREATE TABLE dismissed_tags (
        reader TEXT NOT NULL,
        tag TEXT NOT NULL,
        name TEXT NOT NULL,
        PRIMARY KEY (reader, tag)
      )
    `;
  }),
});
