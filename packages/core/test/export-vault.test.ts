import { NodeServices } from "@effect/platform-node";
import { expect, it } from "@effect/vitest";
import { Approval } from "@fonoteka/capability";
import { Effect, FileSystem, Layer, Option, Path, Schema } from "effect";
import * as Arbitrary from "effect/Arbitrary";

import { ArchiveUnavailable } from "../src/archive-unavailable.js";
import { AudioArchive } from "../src/audio-archive.js";
import {
  EXPORT_INDEX_DIRECTORY,
  FORMER_EXPORT_INDEX_DIRECTORY,
  EXPORT_PAGE_SIZE,
  exportVault,
} from "../src/export-vault.js";
import type { Note, NoteCursor } from "../src/note.js";
import { Vault } from "../src/vault.js";
import {
  CurrentWorkspace,
  operator,
  WorkspaceIdSchema,
} from "../src/workspace.js";
import { makeNote, readDocument, RECORDED_AT } from "./export-fixtures.js";

const workspace = Schema.decodeSync(WorkspaceIdSchema)("household");

const unused = () =>
  Effect.die(new Error("the export must not call this vault operation"));

const audioKeyOf = (note: Note) => `audio/${note.id}.wav`;

const audioOf = (note: Note) =>
  new TextEncoder().encode(`RIFF recording of ${note.id}`);

const newestFirst = (left: Note, right: Note) =>
  right.receivedAt - left.receivedAt || (right.id > left.id ? 1 : -1);

const isAfter = (note: Note, cursor: NoteCursor) =>
  note.receivedAt < cursor.receivedAt ||
  (note.receivedAt === cursor.receivedAt && note.id < cursor.id);

interface Household {
  readonly broken?: ReadonlySet<string>;
  readonly notes: readonly Note[];
}

interface Reads {
  limits: number[];
}

const portsFor = (household: Household, counted?: Reads) => {
  const reads = counted ?? { limits: [] };
  const ordered = household.notes.toSorted(newestFirst);
  const maximumReads = Math.ceil(ordered.length / EXPORT_PAGE_SIZE) + 1;

  const vault = Vault.of({
    acceptTagSuggestion: unused,
    deleteNote: unused,
    discardTranscriptEdit: unused,
    dismissTagSuggestion: unused,
    editTranscript: unused,
    failTagScan: unused,
    findAudioKey: (_workspace, id) =>
      Effect.succeed(
        Option.fromUndefinedOr(ordered.find((note) => note.id === id)).pipe(
          Option.map(audioKeyOf)
        )
      ),
    findByIdempotencyKey: unused,
    findDevice: unused,
    findProvenance: (_workspace, id) =>
      Effect.succeedSome({
        classificationModel: "text:fake-text",
        correctionModel: null,
        editedAt: null,
        language: "en",
        transcriptModel: `fake-stt for ${id}`,
      }),
    findSharedNote: unused,
    findUnfinished: unused,
    finishTagScan: unused,
    getDictionary: unused,
    getNote: unused,
    getSettings: unused,
    getTagSuggestions: unused,
    getTaxonomy: unused,
    listDevices: unused,
    listNotes: (_workspace, limit, after) => {
      reads.limits.push(limit);

      if (reads.limits.length > maximumReads) {
        return Effect.die(
          new Error(`paging did not finish within ${maximumReads} pages`)
        );
      }

      const remaining = Option.match(after, {
        onNone: () => ordered,
        onSome: (cursor) => ordered.filter((note) => isAfter(note, cursor)),
      });

      const notes = remaining.slice(0, limit);
      const last = notes.at(-1);

      return Effect.succeed({
        next:
          remaining.length > limit && last !== undefined
            ? { id: last.id, receivedAt: last.receivedAt }
            : null,
        notes,
      });
    },
    recordCapture: unused,
    recordState: unused,
    registerDevice: unused,
    revokeDevice: unused,
    saveClassification: unused,
    saveCorrection: unused,
    saveTranscript: unused,
    search: unused,
    setDictionary: unused,
    setSettings: unused,
    setTaxonomy: unused,
    setVisibility: unused,
    shareByLink: unused,
  });

  const archive = AudioArchive.of({
    get: (_workspace, audioKey) => {
      const note = ordered.find((kept) => audioKeyOf(kept) === audioKey);

      return note === undefined || household.broken?.has(note.id) === true
        ? Effect.fail(
            new ArchiveUnavailable({
              operation: "read audio",
              reason: "the disk lost the file",
              workspace,
            })
          )
        : Effect.succeed(audioOf(note));
    },
    put: unused,
    remove: unused,
  });

  return Layer.mergeAll(
    Layer.succeed(Vault, vault),
    Layer.succeed(AudioArchive, archive),
    Layer.succeed(CurrentWorkspace, operator(workspace))
  );
};

const runExport = (
  directory: string,
  household: Household,
  excludePrivate = false,
  reads?: Reads
) =>
  exportVault
    .handler({ directory, excludePrivate })
    .pipe(
      Effect.provide(Layer.merge(portsFor(household, reads), Approval.allowAll))
    );

const tempDirectory = Effect.gen(function* tempDirectory() {
  const fileSystem = yield* FileSystem.FileSystem;

  return yield* fileSystem.makeTempDirectoryScoped();
});

const hex = (bytes: Uint8Array) =>
  Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");

const readTree = Effect.fn("readTree")(function* readTree(directory: string) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const tree = new Map<string, string>();

  const entries = yield* fileSystem.readDirectory(directory, {
    recursive: true,
  });

  for (const entry of entries.toSorted()) {
    const target = path.join(directory, entry);
    const info = yield* fileSystem.stat(target);

    if (info.type === "File") {
      tree.set(
        entry.split(path.sep).join("/"),
        hex(yield* fileSystem.readFile(target))
      );
    }
  }

  return tree;
});

const visible = (tree: ReadonlyMap<string, string>) =>
  [...tree.keys()].filter((file) => !file.startsWith(EXPORT_INDEX_DIRECTORY));

const textOf = (tree: ReadonlyMap<string, string>, file: string) =>
  Buffer.from(tree.get(file) ?? "", "hex").toString("utf-8");

const documentsById = (tree: ReadonlyMap<string, string>) => {
  const found = new Map<string, string[]>();

  for (const file of visible(tree).filter((name) => name.endsWith(".md"))) {
    const id = readDocument(textOf(tree, file)).frontMatter.get("id");
    const key = String(id);

    found.set(key, [...(found.get(key) ?? []), file]);
  }

  return found;
};

const expectExactlyOnce = (
  tree: ReadonlyMap<string, string>,
  notes: readonly Note[]
) => {
  const documents = documentsById(tree);

  expect([...documents.keys()].toSorted()).toEqual(
    notes.map((note) => note.id).toSorted()
  );

  for (const note of notes) {
    const files = documents.get(note.id) ?? [];

    expect(files).toHaveLength(1);

    const audioFile = `${(files[0] ?? "").slice(0, -".md".length)}.wav`;

    expect(tree.get(audioFile)).toBe(hex(audioOf(note)));
    expect(textOf(tree, files[0] ?? "")).toContain(
      `![[${audioFile.split("/").at(-1)}]]`
    );
  }

  expect(visible(tree)).toHaveLength(notes.length * 2);
};

it.layer(NodeServices.layer)("exportVault", (test) => {
  test.effect(
    "writes every note of a vault larger than one page exactly once, reading bounded pages",
    () =>
      Effect.gen(function* paging() {
        const directory = yield* tempDirectory;
        const reads: Reads = { limits: [] };

        const notes = Array.from({ length: 230 }, (_, index) =>
          makeNote(index, { title: `Thought ${index % 7}` })
        );

        const result = yield* runExport(directory, { notes }, false, reads);
        const tree = yield* readTree(directory);

        expect(result).toEqual({
          directory,
          exported: 230,
          privateLeftOut: 0,
          skipped: 0,
          skippedNotes: [],
        });
        expect(reads.limits).toEqual([100, 100, 100]);
        expectExactlyOnce(tree, notes);
      })
  );

  test.effect(
    "includes private notes unless asked to leave them out, and counts the ones left out",
    () =>
      Effect.gen(function* privateNotes() {
        const everything = yield* tempDirectory;
        const shared = yield* tempDirectory;

        const notes = [
          makeNote(1),
          makeNote(2, { ownerName: "Ada", visibility: "private" }),
          makeNote(3),
          makeNote(4, { visibility: "private" }),
        ];

        const open = notes.filter((note) => note.visibility === "workspace");
        const all = yield* runExport(everything, { notes });
        const some = yield* runExport(shared, { notes }, true);

        expect(all.exported).toBe(4);
        expect(all.privateLeftOut).toBe(0);
        expect(some.exported).toBe(2);
        expect(some.privateLeftOut).toBe(2);
        expectExactlyOnce(yield* readTree(everything), notes);
        expectExactlyOnce(yield* readTree(shared), open);
      })
  );

  test.effect(
    "writes a note that is still processing with its recording and no transcript",
    () =>
      Effect.gen(function* unfinished() {
        const directory = yield* tempDirectory;

        const note = makeNote(1, {
          state: "transcribing",
          title: null,
          transcript: null,
        });

        yield* runExport(directory, { notes: [note] });
        const tree = yield* readTree(directory);

        expect(visible(tree)).toEqual([
          "2026/2026-12-10 0813 Recording.md",
          "2026/2026-12-10 0813 Recording.wav",
        ]);
        expect(tree.get("2026/2026-12-10 0813 Recording.wav")).toBe(
          hex(audioOf(note))
        );

        const document = readDocument(
          textOf(tree, "2026/2026-12-10 0813 Recording.md")
        );

        expect(document.frontMatter.get("state")).toBe("transcribing");
        expect(document.body).toBe(
          "\n# Recording\n\n![[2026-12-10 0813 Recording.wav]]\n"
        );
      })
  );

  test.effect(
    "writes both of two notes that share a title and a minute, and the same files on a second run",
    () =>
      Effect.gen(function* collisions() {
        const directory = yield* tempDirectory;

        const notes = [1, 2, 3].map((index) =>
          makeNote(index, { recordedAt: RECORDED_AT, title: "Shopping list" })
        );

        yield* runExport(directory, { notes });
        const first = yield* readTree(directory);
        yield* runExport(directory, { notes });
        const second = yield* readTree(directory);

        expectExactlyOnce(first, notes);
        expect(visible(first)).toEqual([
          "2026/2026-12-10 0812 Shopping list (00000001).md",
          "2026/2026-12-10 0812 Shopping list (00000001).wav",
          "2026/2026-12-10 0812 Shopping list (00000002).md",
          "2026/2026-12-10 0812 Shopping list (00000002).wav",
          "2026/2026-12-10 0812 Shopping list.md",
          "2026/2026-12-10 0812 Shopping list.wav",
        ]);
        expect(second).toEqual(first);
      })
  );

  test.effect(
    "gives the same files again after the export's own index is lost",
    () =>
      Effect.gen(function* lostIndex() {
        const fileSystem = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const directory = yield* tempDirectory;

        const notes = [1, 2].map((index) =>
          makeNote(index, { recordedAt: RECORDED_AT, title: "Shopping list" })
        );

        yield* runExport(directory, { notes });
        const first = yield* readTree(directory);
        yield* fileSystem.remove(path.join(directory, EXPORT_INDEX_DIRECTORY), {
          recursive: true,
        });
        yield* runExport(directory, { notes });

        expect(yield* readTree(directory)).toEqual(first);
      })
  );

  test.effect("keeps following an export made under the former name", () =>
    Effect.gen(function* formerName() {
      const fileSystem = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const directory = yield* tempDirectory;
      const before = makeNote(1, { title: null, transcript: null });
      const after = { ...before, title: "Leo's first full sentence" };

      yield* runExport(directory, { notes: [before] });
      yield* fileSystem.rename(
        path.join(directory, EXPORT_INDEX_DIRECTORY),
        path.join(directory, FORMER_EXPORT_INDEX_DIRECTORY)
      );
      yield* runExport(directory, { notes: [after] });

      const tree = yield* readTree(directory);

      expect(visible(tree).filter((file) => file.endsWith(".md"))).toHaveLength(
        1
      );
      expect(
        [...tree.keys()].some((file) =>
          file.startsWith(FORMER_EXPORT_INDEX_DIRECTORY)
        )
      ).toBe(false);
    })
  );

  test.effect(
    "renames a note whose title changed instead of writing it twice",
    () =>
      Effect.gen(function* retitled() {
        const directory = yield* tempDirectory;
        const before = makeNote(1, { title: null, transcript: null });
        const after = { ...before, title: "Leo's first full sentence" };
        const other = makeNote(2);

        yield* runExport(directory, { notes: [before, other] });
        yield* runExport(directory, { notes: [after, other] });
        const tree = yield* readTree(directory);

        expectExactlyOnce(tree, [after, other]);
        expect(visible(tree)).toContain(
          "2026/2026-12-10 0813 Leo's first full sentence.md"
        );
      })
  );

  test.effect(
    "skips a note whose recording cannot be read, says why, and writes the rest",
    () =>
      Effect.gen(function* brokenRecording() {
        const directory = yield* tempDirectory;
        const notes = [makeNote(1), makeNote(2), makeNote(3)];
        const [, lost] = notes;

        const result = yield* runExport(directory, {
          broken: new Set([lost?.id ?? ""]),
          notes,
        });

        expect(result.exported).toBe(2);
        expect(result.skipped).toBe(1);
        expect(result.skippedNotes).toEqual([
          {
            noteId: lost?.id,
            reason:
              "Its recording could not be read. Audio archive for household could not read audio: the disk lost the file",
          },
        ]);
        expectExactlyOnce(
          yield* readTree(directory),
          notes.filter((note) => note !== lost)
        );
      })
  );

  test.effect("writes nothing until it is approved", () =>
    Effect.gen(function* unapproved() {
      const fileSystem = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const directory = path.join(yield* tempDirectory, "export");

      const denied = yield* exportVault
        .handler({ directory, excludePrivate: false })
        .pipe(
          Effect.provide(
            Layer.merge(portsFor({ notes: [makeNote(1)] }), Approval.denyAll)
          ),
          Effect.flip
        );

      expect(exportVault.contract.needsApproval).toBe(true);
      expect(denied._tag).toBe("ApprovalDenied");
      expect(yield* fileSystem.exists(directory)).toBe(false);
    })
  );

  test.effect(
    "says which path failed when the directory cannot be written",
    () =>
      Effect.gen(function* unwritable() {
        const fileSystem = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const blocker = path.join(yield* tempDirectory, "a-file");

        yield* fileSystem.writeFileString(blocker, "in the way");

        const failure = yield* runExport(path.join(blocker, "export"), {
          notes: [makeNote(1)],
        }).pipe(Effect.flip);

        expect(failure._tag).toBe("ExportFailed");
        expect(failure.message).toContain(path.join(blocker, "export"));
        expect(failure.message).toContain("run the export again");
      })
  );

  const Scenario = Schema.Struct({
    notes: Schema.Array(
      Schema.Struct({
        minute: Schema.Int.check(Schema.isBetween({ maximum: 1, minimum: 0 })),
        private: Schema.Boolean,
        title: Schema.Literals(["Walk", "walk", "Walk?", "", "Żółw: a/b"]),
        year: Schema.Int.check(Schema.isBetween({ maximum: 1, minimum: 0 })),
      })
    ).check(Schema.isMaxLength(8)),
  });

  test.effect.prop(
    "for any vault, every note is written once under its own name and a second run changes nothing",
    { scenario: Arbitrary.schema(Scenario) },
    ({ scenario }) =>
      Effect.gen(function* anyVault() {
        const directory = yield* tempDirectory;

        const notes = scenario.notes.map((planned, index) =>
          makeNote(index, {
            recordedAt:
              RECORDED_AT +
              planned.minute * 60_000 +
              planned.year * 366 * 86_400_000,
            title: planned.title,
            transcript: null,
            visibility: planned.private ? "private" : "workspace",
          })
        );

        yield* runExport(directory, { notes });
        const first = yield* readTree(directory);
        yield* runExport(directory, { notes });

        expectExactlyOnce(first, notes);
        expect(yield* readTree(directory)).toEqual(first);
      }),
    { arbitrary: { runs: 40 } }
  );
});
