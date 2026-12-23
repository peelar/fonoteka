import {
  DeviceIdSchema,
  DeviceRecordSchema,
  DeviceSchema,
  DEFAULT_WORKSPACE_SETTINGS,
  DictionarySchema,
  DictionaryTermSchema,
  MAX_DICTIONARY_TERMS,
  MAX_TAG_SUGGESTIONS,
  MAX_TAGS,
  MAX_TAXONOMY_TAGS,
  NoteIdSchema,
  NoteProvenanceSchema,
  NoteSchema,
  planTaxonomy,
  TaxonomyEntrySchema,
  TagListSchema,
  TagScanSchema,
} from "@fonoteka/core";
import type {
  Dictionary,
  FailedTagScan,
  FinishedTagScan,
  StoredTagSuggestions,
  TagDefinition,
  DeviceId,
  DeviceRecord,
  Classification,
  PersonId,
  IdempotencyKey,
  NewCapture,
  NewShareLink,
  NoteId,
  NoteCursor,
  NotePage,
  NoteStateChange,
  Note,
  Correction,
  WorkspaceSettings,
  TranscriptEdit,
  Transcription,
  Visibility,
} from "@fonoteka/core";
import { Array as Arr, Context, Effect, Option, Schema } from "effect";
import { SqlClient, SqlSchema } from "effect/sql";

import {
  exactMatch,
  excerptOf,
  nearMatch,
  nearTerms,
  queryWords,
  SNIPPET_MARKS,
} from "./search.js";

const PAGE_PROBE = 1;

const noteColumns = (sql: SqlClient.SqlClient) => sql`
  n.id AS "id",
  n.idempotency_key AS "idempotencyKey",
  n.owner_id AS "ownerId",
  (SELECT p.name FROM people p WHERE p.id = n.owner_id) AS "ownerName",
  n.device_id AS "deviceId",
  (SELECT d.name FROM devices d WHERE d.id = n.device_id) AS "deviceName",
  n.duration_ms AS "durationMs",
  n.recorded_at AS "recordedAt",
  n.received_at AS "receivedAt",
  n.content_type AS "contentType",
  n.byte_length AS "byteLength",
  n.sha256 AS "sha256",
  (
    SELECT s.state FROM note_states s
    WHERE s.note_id = n.id
    ORDER BY s.seq DESC
    LIMIT 1
  ) AS "state",
  (SELECT c.summary FROM classifications c WHERE c.note_id = n.id) AS "summary",
  (
    SELECT json_group_array(g.tag)
    FROM (SELECT t.tag FROM note_tags t WHERE t.note_id = n.id ORDER BY t.tag) g
  ) AS "tags",
  (SELECT c.title FROM classifications c WHERE c.note_id = n.id) AS "title",
  COALESCE(
    (SELECT e.text FROM transcript_edits e WHERE e.note_id = n.id),
    (SELECT c.text FROM corrections c WHERE c.note_id = n.id),
    (SELECT t.text FROM transcripts t WHERE t.note_id = n.id)
  ) AS "transcript",
  (
    SELECT COALESCE(c.text, t.text)
    FROM transcript_edits e
    JOIN transcripts t ON t.note_id = e.note_id
    LEFT JOIN corrections c ON c.note_id = e.note_id
    WHERE e.note_id = n.id
      AND COALESCE(c.created_at, t.created_at) > e.edited_at
      AND COALESCE(c.text, t.text) <> e.text
  ) AS "newTranscript",
  EXISTS (SELECT 1 FROM share_links l WHERE l.note_id = n.id) AS "sharedByLink",
  n.visibility AS "visibility"
`;

const NoteRowSchema = Schema.Struct({
  ...NoteSchema.fields,
  sharedByLink: Schema.BooleanFromBit,
  tags: Schema.fromJsonString(Schema.Array(Schema.String)),
});

const SearchRowSchema = Schema.Struct({
  ...NoteRowSchema.fields,
  snippet: Schema.NullOr(Schema.String),
});

const VocabularyRowSchema = Schema.Struct({
  docs: Schema.Int,
  term: Schema.String,
});

const SuggestionRowSchema = Schema.Struct({
  createdAt: Schema.Int,
  description: Schema.String,
  model: Schema.String,
  name: Schema.String,
  noteIds: Schema.fromJsonString(Schema.Array(NoteIdSchema)),
  tag: Schema.String,
});

const DISMISSED_LIMIT = 100;

const VOCABULARY_LIMIT = 20_000;

const nextCharacter = (character: string) =>
  String.fromCodePoint((character.codePointAt(0) ?? 0) + 1);

type OwnerFilter = Option.Option<PersonId | null>;

const readerKey = (reader: OwnerFilter) => Option.getOrNull(reader) ?? "";

const makeWorkspaceStore = Effect.gen(function* makeWorkspaceStore() {
  const sql = yield* SqlClient.SqlClient;

  const readableBy = (alias: string, reader: OwnerFilter) =>
    Option.match(reader, {
      onNone: () => sql`1 = 1`,
      onSome: (person) =>
        sql`(${sql(`${alias}.visibility`)} = 'workspace' OR ${sql(`${alias}.owner_id`)} IS ${person})`,
    });

  const ownedBy = (column: string, owner: OwnerFilter) =>
    Option.match(owner, {
      onNone: () => sql`1 = 1`,
      onSome: (person) => sql`${sql(column)} IS ${person}`,
    });

  const findById = SqlSchema.findOneOption({
    Request: NoteIdSchema,
    Result: NoteRowSchema,
    execute: (id) =>
      sql`SELECT ${noteColumns(sql)} FROM notes n WHERE n.id = ${id}`,
  });

  const findByKey = SqlSchema.findOneOption({
    Request: Schema.String,
    Result: NoteRowSchema,
    execute: (key) =>
      sql`SELECT ${noteColumns(sql)} FROM notes n WHERE n.idempotency_key = ${key}`,
  });

  const findByShareToken = SqlSchema.findOneOption({
    Request: Schema.String,
    Result: NoteRowSchema,
    execute: (tokenSha256) => sql`
      SELECT ${noteColumns(sql)}
      FROM share_links l
      JOIN notes n ON n.id = l.note_id
      WHERE l.token_sha256 = ${tokenSha256}
    `,
  });

  const findProvenance = SqlSchema.findOneOption({
    Request: NoteIdSchema,
    Result: NoteProvenanceSchema,
    execute: (id) => sql`
      SELECT
        k.model AS "classificationModel",
        c.model AS "correctionModel",
        e.edited_at AS "editedAt",
        t.language AS "language",
        t.model AS "transcriptModel"
      FROM notes n
      LEFT JOIN transcripts t ON t.note_id = n.id
      LEFT JOIN corrections c ON c.note_id = n.id
      LEFT JOIN classifications k ON k.note_id = n.id
      LEFT JOIN transcript_edits e ON e.note_id = n.id
      WHERE n.id = ${id}
    `,
  });

  const firstPage = (limit: number, owner: OwnerFilter) =>
    SqlSchema.findAll({
      Request: Schema.Int,
      Result: NoteRowSchema,
      execute: (pageSize) => sql`
        SELECT ${noteColumns(sql)} FROM notes n
        WHERE ${readableBy("n", owner)}
        ORDER BY n.received_at DESC, n.id DESC
        LIMIT ${pageSize}
      `,
    })(limit);

  const pageAfter = (
    cursor: {
      readonly id: string;
      readonly limit: number;
      readonly receivedAt: number;
    },
    owner: OwnerFilter
  ) =>
    SqlSchema.findAll({
      Request: Schema.Struct({
        id: Schema.String,
        limit: Schema.Int,
        receivedAt: Schema.Int,
      }),
      Result: NoteRowSchema,
      execute: ({ id, limit, receivedAt }) => sql`
        SELECT ${noteColumns(sql)} FROM notes n
        WHERE ${readableBy("n", owner)}
          AND (
            n.received_at < ${receivedAt}
            OR (n.received_at = ${receivedAt} AND n.id < ${id})
          )
        ORDER BY n.received_at DESC, n.id DESC
        LIMIT ${limit}
      `,
    })(cursor);

  const findDeviceById = SqlSchema.findOneOption({
    Request: DeviceIdSchema,
    Result: DeviceRecordSchema,
    execute: (id) => sql`
      SELECT id, name, created_at AS "createdAt", revoked_at AS "revokedAt",
             owner_id AS "ownerId", token_sha256 AS "tokenSha256"
      FROM devices WHERE id = ${id}
    `,
  });

  const listDevices = (owner: OwnerFilter) =>
    SqlSchema.findAll({
      Request: Schema.Void,
      Result: DeviceSchema,
      execute: () => sql`
        SELECT id, name, created_at AS "createdAt", revoked_at AS "revokedAt",
               owner_id AS "ownerId"
        FROM devices
        WHERE ${ownedBy("owner_id", owner)}
        ORDER BY created_at DESC, id DESC LIMIT 100
      `,
    })();

  const audioKeyOf = SqlSchema.findOneOption({
    Request: NoteIdSchema,
    Result: Schema.Struct({ audioKey: Schema.String }),
    execute: (id) =>
      sql`SELECT audio_key AS "audioKey" FROM notes WHERE id = ${id}`,
  });

  const registerDevice = (device: Omit<DeviceRecord, "revokedAt">) => sql`
    INSERT INTO devices (id, name, token_sha256, created_at, revoked_at, owner_id)
    VALUES (${device.id}, ${device.name}, ${device.tokenSha256}, ${device.createdAt}, NULL, ${device.ownerId})
  `;

  const revokeDevice = (id: DeviceId, at: number) =>
    sql<{ readonly id: string }>`
      UPDATE devices SET revoked_at = ${at}
      WHERE id = ${id} AND revoked_at IS NULL
      RETURNING id
    `.pipe(Effect.map(Arr.isReadonlyArrayNonEmpty));

  const matchingNotes = (
    request: { readonly limit: number; readonly match: string },
    owner: OwnerFilter
  ) =>
    SqlSchema.findAll({
      Request: Schema.Struct({ limit: Schema.Int, match: Schema.String }),
      Result: SearchRowSchema,
      execute: ({ limit, match }) => sql`
        SELECT ${noteColumns(sql)}, f.snippet AS "snippet"
        FROM (
          SELECT
            f.note_id,
            bm25(notes_search, 0, 6, 2, 1, 3) AS rank,
            snippet(
              notes_search, -1, ${SNIPPET_MARKS.start}, ${SNIPPET_MARKS.end},
              '…', 14
            ) AS snippet
          FROM notes_search f
          JOIN notes o ON o.id = f.note_id
          WHERE notes_search MATCH ${match} AND ${readableBy("o", owner)}
          ORDER BY rank LIMIT ${limit}
        ) f
        JOIN notes n ON n.id = f.note_id
        ORDER BY f.rank
      `,
    })(request).pipe(
      Effect.map((rows) =>
        rows.map(({ snippet, ...note }) => ({
          ...note,
          excerpt: excerptOf(snippet),
        }))
      )
    );

  const vocabularyFrom = SqlSchema.findAll({
    Request: Schema.String,
    Result: VocabularyRowSchema,
    execute: (first) => sql`
      SELECT v.term AS "term", v.doc AS "docs"
      FROM notes_search_vocab v
      WHERE v.term >= ${first} AND v.term < ${nextCharacter(first)}
      LIMIT ${VOCABULARY_LIMIT}
    `,
  });

  const unfinishedIds = SqlSchema.findAll({
    Request: Schema.Int,
    Result: Schema.Struct({ id: NoteIdSchema }),
    execute: (limit) => sql`
      SELECT n.id AS "id" FROM notes n
      WHERE (
        SELECT s.state FROM note_states s
        WHERE s.note_id = n.id ORDER BY s.seq DESC LIMIT 1
      ) IN ('captured', 'transcribing', 'classifying', 'retrying')
      ORDER BY n.received_at ASC
      LIMIT ${limit}
    `,
  });

  const recordState = (id: NoteId, change: NoteStateChange) => sql`
    INSERT INTO note_states (note_id, seq, state, attempt, failure, changed_at)
    VALUES (
      ${id},
      COALESCE((SELECT MAX(s.seq) FROM note_states s WHERE s.note_id = ${id}), -1) + 1,
      ${change.state}, ${change.attempt}, ${change.failure}, ${change.at}
    )
  `;

  const reindex = (id: NoteId) =>
    Effect.gen(function* reindexNote() {
      yield* sql`DELETE FROM notes_search WHERE note_id = ${id}`;
      yield* sql`
        INSERT INTO notes_search (note_id, title, summary, transcript, tags)
        SELECT n.id, COALESCE(c.title, ''), COALESCE(c.summary, ''),
               COALESCE(e.text, r.text, t.text, ''),
               COALESCE((SELECT group_concat(g.tag, ' ') FROM note_tags g WHERE g.note_id = n.id), '')
        FROM notes n
        LEFT JOIN classifications c ON c.note_id = n.id
        LEFT JOIN transcripts t ON t.note_id = n.id
        LEFT JOIN transcript_edits e ON e.note_id = n.id
        LEFT JOIN corrections r ON r.note_id = n.id
        WHERE n.id = ${id}
      `;
    });

  const saveTranscript = (
    id: NoteId,
    transcription: Transcription,
    at: number
  ) =>
    Effect.gen(function* saveTranscriptRow() {
      yield* sql`
        INSERT INTO transcripts (note_id, text, language, model, created_at)
        VALUES (${id}, ${transcription.text}, ${transcription.language}, ${transcription.model}, ${at})
        ON CONFLICT (note_id) DO UPDATE SET
          text = excluded.text, language = excluded.language,
          model = excluded.model, created_at = excluded.created_at
      `;
      yield* sql`DELETE FROM corrections WHERE note_id = ${id}`;
      yield* reindex(id);
    }).pipe(sql.withTransaction);

  const saveCorrection = (id: NoteId, correction: Correction, at: number) =>
    Effect.gen(function* saveCorrectionRow() {
      yield* sql`
        INSERT INTO corrections (note_id, text, model, created_at)
        VALUES (${id}, ${correction.text}, ${correction.model}, ${at})
        ON CONFLICT (note_id) DO UPDATE SET
          text = excluded.text, model = excluded.model,
          created_at = excluded.created_at
      `;
      yield* reindex(id);
    }).pipe(sql.withTransaction);

  const discardTranscriptEdit = (id: NoteId) =>
    Effect.gen(function* discardTranscriptEditRow() {
      yield* sql`DELETE FROM transcript_edits WHERE note_id = ${id}`;
      yield* reindex(id);

      return yield* findById(id);
    }).pipe(sql.withTransaction);

  const storedSettings = SqlSchema.findOneOption({
    Request: Schema.Void,
    Result: Schema.Struct({ correctTranscripts: Schema.Number }),
    execute: () => sql`
      SELECT correct_transcripts AS "correctTranscripts"
      FROM workspace_settings WHERE id = 1
    `,
  });

  const getSettings = () =>
    storedSettings().pipe(
      Effect.map(
        Option.match({
          onNone: (): WorkspaceSettings => DEFAULT_WORKSPACE_SETTINGS,
          onSome: (row): WorkspaceSettings => ({
            correctTranscripts: row.correctTranscripts === 1,
          }),
        })
      )
    );

  const setSettings = (settings: WorkspaceSettings) =>
    sql`
      INSERT INTO workspace_settings (id, correct_transcripts)
      VALUES (1, ${settings.correctTranscripts ? 1 : 0})
      ON CONFLICT (id) DO UPDATE SET
        correct_transcripts = excluded.correct_transcripts
    `.pipe(Effect.andThen(getSettings()));

  const editTranscript = (id: NoteId, edit: TranscriptEdit) =>
    Effect.gen(function* editTranscriptRow() {
      const exists = yield* audioKeyOf(id);

      if (Option.isNone(exists)) {
        return Option.none<Note>();
      }

      yield* sql`
        INSERT INTO transcript_edits (note_id, text, edited_by, edited_at)
        VALUES (${id}, ${edit.text}, ${edit.editedBy}, ${edit.at})
        ON CONFLICT (note_id) DO UPDATE SET
          text = excluded.text, edited_by = excluded.edited_by,
          edited_at = excluded.edited_at
      `;
      yield* reindex(id);

      return yield* findById(id);
    }).pipe(sql.withTransaction);

  const saveClassification = (
    id: NoteId,
    classification: Classification,
    at: number
  ) =>
    Effect.gen(function* saveClassificationRows() {
      yield* sql`
        INSERT INTO classifications (note_id, title, summary, model, created_at)
        VALUES (${id}, ${classification.title}, ${classification.summary}, ${classification.model}, ${at})
        ON CONFLICT (note_id) DO UPDATE SET
          title = excluded.title, summary = excluded.summary,
          model = excluded.model, created_at = excluded.created_at
      `;
      yield* sql`DELETE FROM note_tags WHERE note_id = ${id}`;
      yield* Effect.all(
        classification.tags.map(
          (tag) =>
            sql`INSERT OR IGNORE INTO note_tags (note_id, tag) VALUES (${id}, ${tag})`
        )
      );
      yield* reindex(id);
    }).pipe(sql.withTransaction);

  const setVisibility = (
    id: NoteId,
    visibility: Visibility,
    owner: Option.Option<PersonId>
  ) =>
    Effect.gen(function* changeVisibility() {
      yield* sql`DELETE FROM share_links WHERE note_id = ${id}`;
      yield* Option.match(owner, {
        onNone: () =>
          sql`UPDATE notes SET visibility = ${visibility} WHERE id = ${id}`,
        onSome: (ownerId) =>
          sql`
            UPDATE notes
            SET visibility = ${visibility}, owner_id = COALESCE(owner_id, ${ownerId})
            WHERE id = ${id}
          `,
      });

      return yield* findById(id);
    }).pipe(sql.withTransaction);

  const shareByLink = (id: NoteId, link: NewShareLink) =>
    Effect.gen(function* shareNoteByLink() {
      yield* sql`UPDATE notes SET visibility = 'workspace' WHERE id = ${id}`;
      yield* sql`
        INSERT INTO share_links (note_id, token_sha256, created_by, created_at)
        SELECT n.id, ${link.tokenSha256}, ${link.createdBy}, ${link.at}
        FROM notes n
        WHERE n.id = ${id}
        ON CONFLICT (note_id) DO UPDATE SET
          token_sha256 = excluded.token_sha256,
          created_by = excluded.created_by,
          created_at = excluded.created_at
      `;

      return yield* findById(id);
    }).pipe(sql.withTransaction);

  const deleteNote = (id: NoteId) =>
    Effect.gen(function* deleteNoteRows() {
      const audioKey = yield* audioKeyOf(id);

      if (Option.isNone(audioKey)) {
        return Option.none<string>();
      }

      yield* sql`DELETE FROM notes_search WHERE note_id = ${id}`;
      yield* sql`DELETE FROM note_tags WHERE note_id = ${id}`;
      yield* sql`DELETE FROM classifications WHERE note_id = ${id}`;
      yield* sql`DELETE FROM transcripts WHERE note_id = ${id}`;
      yield* sql`DELETE FROM transcript_edits WHERE note_id = ${id}`;
      yield* sql`DELETE FROM corrections WHERE note_id = ${id}`;
      yield* sql`DELETE FROM note_states WHERE note_id = ${id}`;
      yield* sql`DELETE FROM share_links WHERE note_id = ${id}`;
      yield* sql`DELETE FROM tag_suggestion_notes WHERE note_id = ${id}`;
      yield* sql`DELETE FROM notes WHERE id = ${id}`;

      return Option.some(audioKey.value.audioKey);
    }).pipe(sql.withTransaction);

  const currentTaxonomy = SqlSchema.findAll({
    Request: Schema.Void,
    Result: TaxonomyEntrySchema,
    execute: () => sql`
      SELECT tag, name, description, tone FROM taxonomy
      ORDER BY position
      LIMIT ${MAX_TAXONOMY_TAGS}
    `,
  });

  const replaceTaxonomy = (definitions: readonly TagDefinition[]) =>
    Effect.gen(function* replaceTaxonomyRows() {
      const validated =
        yield* Schema.decodeUnknownEffect(TagListSchema)(definitions);

      const planned = planTaxonomy(yield* currentTaxonomy(), validated);

      yield* sql`DELETE FROM taxonomy`;
      yield* Effect.all(
        planned.map(
          (entry, position) => sql`
            INSERT INTO taxonomy (tag, name, description, tone, position)
            VALUES (${entry.tag}, ${entry.name}, ${entry.description}, ${entry.tone}, ${position})
          `
        )
      );

      return planned;
    }).pipe(sql.withTransaction);

  const latestTagScan = SqlSchema.findOneOption({
    Request: Schema.String,
    Result: TagScanSchema,
    execute: (reader) => sql`
      SELECT scanned_at AS "at", note_count AS "noteCount", failure
      FROM tag_scans WHERE reader = ${reader}
    `,
  });

  const waitingSuggestions = (reader: OwnerFilter) =>
    SqlSchema.findAll({
      Request: Schema.String,
      Result: SuggestionRowSchema,
      execute: (key) => sql`
        SELECT s.tag, s.name, s.description, s.model,
               s.created_at AS "createdAt",
               (
                 SELECT json_group_array(r.note_id)
                 FROM (
                   SELECT m.note_id
                   FROM tag_suggestion_notes m
                   JOIN notes n ON n.id = m.note_id
                   WHERE m.reader = s.reader AND m.tag = s.tag
                     AND ${readableBy("n", reader)}
                   ORDER BY m.position
                 ) r
               ) AS "noteIds"
        FROM tag_suggestions s
        WHERE s.reader = ${key}
          AND NOT EXISTS (SELECT 1 FROM taxonomy x WHERE x.tag = s.tag)
        ORDER BY s.position
        LIMIT ${MAX_TAG_SUGGESTIONS}
      `,
    })(readerKey(reader)).pipe(
      Effect.map((rows) => rows.filter(({ noteIds }) => noteIds.length > 0))
    );

  const dismissedNames = SqlSchema.findAll({
    Request: Schema.String,
    Result: Schema.Struct({ name: Schema.String }),
    execute: (reader) => sql`
      SELECT name FROM dismissed_tags
      WHERE reader = ${reader}
      ORDER BY rowid DESC
      LIMIT ${DISMISSED_LIMIT}
    `,
  });

  const getTagSuggestions = (reader: OwnerFilter) =>
    Effect.gen(function* readTagSuggestions() {
      const key = readerKey(reader);
      const scan = yield* latestTagScan(key);
      const suggestions = yield* waitingSuggestions(reader);
      const dismissed = yield* dismissedNames(key);

      return {
        dismissed: dismissed.map(({ name }) => name),
        scan: Option.getOrNull(scan),
        suggestions: suggestions.map(({ description, name, noteIds, tag }) => ({
          description,
          name,
          noteIds,
          tag,
        })),
      } satisfies StoredTagSuggestions;
    }).pipe(sql.withTransaction);

  const recordTagScan = (
    reader: string,
    scan: {
      readonly at: number;
      readonly failure: string | null;
      readonly noteCount: number;
    }
  ) => sql`
    INSERT INTO tag_scans (reader, scanned_at, note_count, failure)
    VALUES (${reader}, ${scan.at}, ${scan.noteCount}, ${scan.failure})
    ON CONFLICT (reader) DO UPDATE SET
      scanned_at = excluded.scanned_at, note_count = excluded.note_count,
      failure = excluded.failure
  `;

  const failTagScan = (reader: OwnerFilter, scan: FailedTagScan) =>
    recordTagScan(readerKey(reader), scan).pipe(Effect.asVoid);

  const finishTagScan = (reader: OwnerFilter, scan: FinishedTagScan) =>
    Effect.gen(function* replaceSuggestions() {
      const key = readerKey(reader);

      yield* sql`DELETE FROM tag_suggestion_notes WHERE reader = ${key}`;
      yield* sql`DELETE FROM tag_suggestions WHERE reader = ${key}`;
      yield* Effect.forEach(
        scan.suggestions.entries(),
        ([position, { description, name, noteIds, tag }]) =>
          Effect.gen(function* insertSuggestion() {
            const inserted = yield* sql`
              INSERT INTO tag_suggestions (
                reader, tag, name, description, model, position, created_at
              )
              SELECT ${key}, ${tag}, ${name}, ${description}, ${scan.model},
                     ${position}, ${scan.at}
              WHERE NOT EXISTS (
                SELECT 1 FROM dismissed_tags d
                WHERE d.reader = ${key} AND d.tag = ${tag}
              )
              RETURNING tag
            `;

            if (Arr.isReadonlyArrayNonEmpty(inserted)) {
              yield* Effect.forEach(
                noteIds.entries(),
                ([order, noteId]) => sql`
                  INSERT INTO tag_suggestion_notes (reader, tag, note_id, position)
                  VALUES (${key}, ${tag}, ${noteId}, ${order})
                `,
                { discard: true }
              );
            }
          }),
        { discard: true }
      );
      yield* recordTagScan(key, {
        at: scan.at,
        failure: null,
        noteCount: scan.noteCount,
      });
    }).pipe(sql.withTransaction);

  const removeSuggestion = (reader: string, tag: string) =>
    Effect.gen(function* removeSuggestionRows() {
      yield* sql`DELETE FROM tag_suggestion_notes WHERE reader = ${reader} AND tag = ${tag}`;
      yield* sql`DELETE FROM tag_suggestions WHERE reader = ${reader} AND tag = ${tag}`;
    });

  const fileUnder = (
    id: NoteId,
    suggestion: {
      readonly createdAt: number;
      readonly model: string;
      readonly tag: string;
    }
  ) =>
    Effect.gen(function* fileNote() {
      const model = `suggested:${suggestion.model}`;

      const filed = yield* sql`
        INSERT OR IGNORE INTO note_tags (note_id, tag)
        SELECT ${id}, ${suggestion.tag}
        WHERE (SELECT COUNT(*) FROM note_tags t WHERE t.note_id = ${id}) < ${MAX_TAGS}
        RETURNING note_id
      `;

      if (!Arr.isReadonlyArrayNonEmpty(filed)) {
        return 0;
      }

      yield* sql`
        INSERT INTO classifications (note_id, title, summary, model, created_at)
        VALUES (${id}, '', '', ${model}, ${suggestion.createdAt})
        ON CONFLICT (note_id) DO UPDATE SET
          model = classifications.model || ';' || excluded.model
        WHERE instr(classifications.model, excluded.model) = 0
      `;
      yield* reindex(id);

      return 1;
    });

  const acceptTagSuggestion = (reader: OwnerFilter, tag: string) =>
    Effect.gen(function* acceptSuggestion() {
      const waiting = yield* waitingSuggestions(reader);
      const suggestion = waiting.find((candidate) => candidate.tag === tag);

      if (suggestion === undefined) {
        return Option.none();
      }

      const { description, name, noteIds } = suggestion;

      const taxonomy = yield* replaceTaxonomy([
        ...(yield* currentTaxonomy()),
        { description, name },
      ]);

      const added = taxonomy.at(-1);

      if (added === undefined) {
        return Option.none();
      }

      const filed = yield* Effect.all(
        noteIds.map((id) => fileUnder(id, suggestion))
      );

      yield* removeSuggestion(readerKey(reader), tag);

      return Option.some({
        filed: filed.filter((count) => count > 0).length,
        tag: added,
      });
    }).pipe(sql.withTransaction);

  const dismissTagSuggestion = (reader: OwnerFilter, tag: string) =>
    Effect.gen(function* dismissSuggestion() {
      const key = readerKey(reader);

      const dismissed = yield* sql`
        INSERT OR IGNORE INTO dismissed_tags (reader, tag, name)
        SELECT reader, tag, name FROM tag_suggestions
        WHERE reader = ${key} AND tag = ${tag}
        RETURNING tag
      `;

      yield* removeSuggestion(key, tag);

      return Arr.isReadonlyArrayNonEmpty(dismissed);
    }).pipe(sql.withTransaction);

  const currentDictionary = SqlSchema.findAll({
    Request: Schema.Void,
    Result: Schema.Struct({ term: DictionaryTermSchema }),
    execute: () => sql`
      SELECT term FROM dictionary
      ORDER BY position
      LIMIT ${MAX_DICTIONARY_TERMS}
    `,
  });

  const getDictionary = () =>
    currentDictionary().pipe(
      Effect.map((rows): Dictionary => rows.map(({ term }) => term))
    );

  const replaceDictionary = (terms: Dictionary) =>
    Effect.gen(function* replaceDictionaryRows() {
      const validated =
        yield* Schema.decodeUnknownEffect(DictionarySchema)(terms);

      yield* sql`DELETE FROM dictionary`;
      yield* Effect.all(
        validated.map(
          (term, position) => sql`
            INSERT INTO dictionary (term, position)
            VALUES (${term}, ${position})
          `
        )
      );

      return validated;
    }).pipe(sql.withTransaction);

  const search = (query: string, limit: number, owner: OwnerFilter) =>
    Effect.gen(function* searchNotes() {
      const words = queryWords(query);

      if (!Arr.isReadonlyArrayNonEmpty(words)) {
        return [];
      }

      const exact = yield* matchingNotes(
        { limit, match: exactMatch(words) },
        owner
      );

      if (exact.length >= limit) {
        return exact;
      }

      const firsts = [...new Set(words.map((word) => word.slice(0, 1)))];

      const vocabularies = yield* Effect.all(firsts.map(vocabularyFrom));

      const vocabulary = vocabularies.flat();

      const match = nearMatch(
        words,
        new Map(words.map((word) => [word, nearTerms(word, vocabulary)]))
      );

      if (match === null) {
        return exact;
      }

      const seen = new Set(exact.map((hit) => hit.id));
      const near = yield* matchingNotes({ limit, match }, owner);

      return [...exact, ...near.filter((hit) => !seen.has(hit.id))].slice(
        0,
        limit
      );
    });

  const insertCapture = (capture: NewCapture) =>
    sql<{ readonly id: string }>`
      INSERT INTO notes (
        id, idempotency_key, device_id, recorded_at, received_at,
        audio_key, content_type, byte_length, sha256, duration_ms, owner_id,
        visibility
      ) VALUES (
        ${capture.id}, ${capture.idempotencyKey}, ${capture.deviceId},
        ${capture.recordedAt}, ${capture.receivedAt}, ${capture.audioKey},
        ${capture.contentType}, ${capture.byteLength}, ${capture.sha256},
        ${capture.durationMs}, ${capture.ownerId}, ${capture.visibility}
      )
      ON CONFLICT (idempotency_key) DO NOTHING
      RETURNING id
    `;

  const insertCapturedState = (capture: NewCapture) => sql`
    INSERT INTO note_states (note_id, seq, state, attempt, failure, changed_at)
    VALUES (${capture.id}, 0, 'captured', 0, NULL, ${capture.receivedAt})
  `;

  const record = (capture: NewCapture) =>
    Effect.gen(function* recordInTransaction() {
      const inserted = yield* insertCapture(capture);

      if (Arr.isReadonlyArrayNonEmpty(inserted)) {
        yield* insertCapturedState(capture);
      }

      const note = yield* findByKey(capture.idempotencyKey).pipe(
        Effect.flatMap(
          Option.match({
            onNone: () =>
              Effect.die(
                new Error(
                  `note for idempotency key ${capture.idempotencyKey} vanished inside its own transaction`
                )
              ),
            onSome: Effect.succeed,
          })
        )
      );

      return { inserted: Arr.isReadonlyArrayNonEmpty(inserted), note };
    }).pipe(sql.withTransaction);

  const listNotes = (
    limit: number,
    after: Option.Option<NoteCursor>,
    owner: OwnerFilter
  ) =>
    Option.match(after, {
      onNone: () => firstPage(limit + PAGE_PROBE, owner),
      onSome: (cursor) =>
        pageAfter(
          {
            id: cursor.id,
            limit: limit + PAGE_PROBE,
            receivedAt: cursor.receivedAt,
          },
          owner
        ),
    }).pipe(
      Effect.map((rows): NotePage => {
        const notes = rows.slice(0, limit);
        const last = notes.at(-1);

        return {
          next:
            rows.length > limit && last !== undefined
              ? { id: last.id, receivedAt: last.receivedAt }
              : null,
          notes,
        };
      })
    );

  return {
    acceptTagSuggestion,
    deleteNote,
    discardTranscriptEdit,
    dismissTagSuggestion,
    editTranscript,
    failTagScan,
    findAudioKey: (id: NoteId) =>
      audioKeyOf(id).pipe(Effect.map(Option.map(({ audioKey }) => audioKey))),
    findById,
    findByKey: (key: IdempotencyKey) => findByKey(key),
    findByShareToken: (tokenSha256: string) => findByShareToken(tokenSha256),
    findDevice: (id: DeviceId) => findDeviceById(id),
    findProvenance,
    findUnfinished: (limit: number) =>
      unfinishedIds(limit).pipe(Effect.map((rows) => rows.map(({ id }) => id))),
    finishTagScan,
    getDictionary,
    getSettings,
    getTagSuggestions,
    getTaxonomy: () => currentTaxonomy(),
    listDevices,
    listNotes,
    recordCapture: record,
    recordState,
    registerDevice,
    revokeDevice,
    saveClassification,
    saveCorrection,
    saveTranscript,
    search,
    setDictionary: replaceDictionary,
    setSettings,
    setTaxonomy: replaceTaxonomy,
    setVisibility,
    shareByLink,
  } as const;
});

export class WorkspaceStore extends Context.Service<
  WorkspaceStore,
  Effect.Success<typeof makeWorkspaceStore>
>()("@fonoteka/vault/WorkspaceStore", { make: makeWorkspaceStore }) {}
