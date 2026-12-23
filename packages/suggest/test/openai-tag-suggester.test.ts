import { expect, it } from "@effect/vitest";
import { NoteIdSchema, TagSuggester } from "@fonoteka/core";
import { Effect, Layer, Predicate, Redacted } from "effect";
import { HttpClient, HttpClientResponse } from "effect/http";

import { openAiTagSuggesterLayer } from "../src/index.js";

const first = NoteIdSchema.make("019b4a00-0000-7000-8000-000000000001");

const second = NoteIdSchema.make("019b4a00-0000-7000-8000-000000000002");

const request = {
  dismissed: ["Zakupy"],
  notes: [
    { id: first, text: "Karmel uciekł", title: "Spacer" },
    { id: second, text: "Karmel u lekarza", title: "Weterynarz" },
  ],
  tags: [{ description: "Our family", name: "Family" }],
};

const completion = (content: string) =>
  JSON.stringify({ choices: [{ message: { content } }] });

const asked: string[] = [];

const suggesterFor = (status: number, body: string) =>
  openAiTagSuggesterLayer({
    apiKey: Redacted.make("sk-test"),
    baseUrl: "https://llm.test/v1/",
    model: "suggester-test",
  }).pipe(
    Layer.provide(
      Layer.succeed(
        HttpClient.HttpClient,
        HttpClient.make((sent) =>
          Effect.sync(() => {
            asked.push(
              Predicate.isTagged(sent.body, "Uint8Array")
                ? new TextDecoder().decode(sent.body.body)
                : ""
            );

            return HttpClientResponse.fromWeb(
              sent,
              new Response(body, {
                headers: { "content-type": "application/json" },
                status,
              })
            );
          })
        )
      )
    )
  );

it.effect(
  "sends note text without ids and maps the numbers in the answer back to notes",
  () =>
    Effect.gen(function* suggests() {
      const suggester = yield* TagSuggester;

      expect(yield* suggester.suggest(request)).toEqual({
        model: "suggester-test",
        tags: [
          { description: "The dog", name: "Karmel", noteIds: [second, first] },
        ],
      });

      const sent = asked.at(-1) ?? "";

      expect(sent).toContain("Karmel uciekł");
      expect(sent).toContain("Zakupy");
      expect(sent).not.toContain(first);
    }).pipe(
      Effect.provide(
        suggesterFor(
          200,
          completion(
            JSON.stringify({
              tags: [
                {
                  description: "The dog",
                  name: "Karmel",
                  notes: [2, 0, -1, 1, 3],
                },
              ],
            })
          )
        )
      )
    )
);

for (const [status, body] of [
  [500, "{}"],
  [200, completion("not json")],
  [200, completion(JSON.stringify({ tags: [{ name: "Karmel" }] }))],
] as const) {
  it.effect(
    `names the failure for status ${String(status)} and body ${body.slice(0, 60)}`,
    () =>
      Effect.gen(function* fails() {
        const suggester = yield* TagSuggester;
        const failure = yield* suggester.suggest(request).pipe(Effect.flip);

        expect(failure._tag).toBe("TagSuggestionFailed");
      }).pipe(Effect.provide(suggesterFor(status, body)))
  );
}
