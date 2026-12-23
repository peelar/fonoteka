import { expect, it } from "@effect/vitest";
import { ConfigProvider, Effect, Layer, Option, Redacted } from "effect";

import { withFormerNames } from "../src/environment.js";
import { SelfHostConfig } from "../src/self-host.js";

const configFor = (values: Record<string, string>) =>
  SelfHostConfig.layer.pipe(
    Layer.provide(ConfigProvider.layer(ConfigProvider.fromUnknown(values)))
  );

const environmentFor = (values: Record<string, string>) =>
  SelfHostConfig.layer.pipe(
    Layer.provide(
      ConfigProvider.layer(
        withFormerNames(ConfigProvider.fromEnvRecord(values))
      )
    )
  );

it.effect("still reads settings saved under their MURMUR_ names", () =>
  Effect.gen(function* formerNames() {
    const config = yield* SelfHostConfig;
    const transcriber = Option.getOrThrow(config.transcriber);

    expect(config.directory).toBe("/srv/voices");
    expect(transcriber.baseUrl).toBe("http://speaches:8000/v1");
    expect(transcriber.model).toBe("whisper-1");
    expect(config.transcriberLanguages).toEqual(["en", "pl"]);
  }).pipe(
    Effect.provide(
      environmentFor({
        MURMUR_DATA_DIR: "/srv/voices",
        MURMUR_TRANSCRIBER_LANGUAGES: "en,pl",
        MURMUR_TRANSCRIBER_URL: "http://speaches:8000/v1",
      })
    )
  )
);

it.effect("prefers a FONOTEKA_ setting over its MURMUR_ name", () =>
  Effect.gen(function* newNameWins() {
    const config = yield* SelfHostConfig;

    expect(config.directory).toBe("/srv/new");
    expect(config.transcriberDictionary).toBe("keyterms");
  }).pipe(
    Effect.provide(
      environmentFor({
        FONOTEKA_DATA_DIR: "/srv/new",
        MURMUR_DATA_DIR: "/srv/old",
        MURMUR_TRANSCRIBER_DICTIONARY: "keyterms",
      })
    )
  )
);

it.effect("needs no providers or keys for capture-only startup", () =>
  Effect.gen(function* defaults() {
    const config = yield* SelfHostConfig;

    expect(Option.isNone(config.jev)).toBe(true);
    expect(Option.isNone(config.summarizer)).toBe(true);
  }).pipe(Effect.provide(configFor({})))
);

it.effect("a tag suggester key alone enables suggestions", () =>
  Effect.gen(function* suggesterOnly() {
    const config = yield* SelfHostConfig;
    const suggester = Option.getOrThrow(config.tagSuggester);

    expect(suggester.model).toBe("google/gemini-3.6-flash");
    expect(suggester.baseUrl).toBe("https://openrouter.ai/api/v1");
    expect(Option.isNone(config.jev)).toBe(true);
    expect(Option.isNone(config.summarizer)).toBe(true);
  }).pipe(
    Effect.provide(configFor({ FONOTEKA_TAG_SUGGESTER_API_KEY: "suggest-key" }))
  )
);

it.effect("a Jev key alone enables tags without enabling LLM text", () =>
  Effect.gen(function* keyOnly() {
    const config = yield* SelfHostConfig;
    const jev = Option.getOrThrow(config.jev);

    expect(jev.model).toBe("typesafe/jev-1.14");
    expect(jev.baseUrl).toBe("https://openrouter.ai/api/v1");
    expect(jev.threshold).toBe(0.5);
    expect(Redacted.value(jev.apiKey ?? Redacted.make(""))).toBe("tag-key");
    expect(Option.isNone(config.summarizer)).toBe(true);
  }).pipe(Effect.provide(configFor({ FONOTEKA_JEV_API_KEY: "tag-key" })))
);

it.effect("a summarizer key alone enables text without enabling Jev", () =>
  Effect.gen(function* textOnly() {
    const config = yield* SelfHostConfig;
    expect(Option.isSome(config.summarizer)).toBe(true);
    expect(Option.isNone(config.jev)).toBe(true);
  }).pipe(
    Effect.provide(configFor({ FONOTEKA_SUMMARIZER_API_KEY: "text-key" }))
  )
);

for (const key of ["", "   "]) {
  it.effect(`blank keys leave both modules off: ${JSON.stringify(key)}`, () =>
    Effect.gen(function* blankKeys() {
      const config = yield* SelfHostConfig;
      expect(Option.isNone(config.jev)).toBe(true);
      expect(Option.isNone(config.summarizer)).toBe(true);
    }).pipe(
      Effect.provide(
        configFor({
          FONOTEKA_JEV_API_KEY: key,
          FONOTEKA_SUMMARIZER_API_KEY: key,
        })
      )
    )
  );
}

it.effect(
  "keeps the two enabled modules' credentials and models separate",
  () =>
    Effect.gen(function* separateSettings() {
      const config = yield* SelfHostConfig;
      const jev = Option.getOrThrow(config.jev);
      const text = Option.getOrThrow(config.summarizer);

      expect(Redacted.value(jev.apiKey ?? Redacted.make(""))).toBe("tag-key");
      expect(Redacted.value(text.apiKey ?? Redacted.make(""))).toBe("text-key");
      expect(text.model).toBe("deepseek/deepseek-v4.1-flash");
      expect(text.baseUrl).toBe("https://openrouter.ai/api/v1");
    }).pipe(
      Effect.provide(
        configFor({
          FONOTEKA_JEV_API_KEY: "tag-key",
          FONOTEKA_SUMMARIZER_API_KEY: "text-key",
        })
      )
    )
);

for (const threshold of ["1.1", "-0.1", "high"]) {
  it.effect(`rejects the enabled Jev threshold ${threshold}`, () =>
    Effect.gen(function* invalidThreshold() {
      const failure = yield* Layer.build(
        configFor({
          FONOTEKA_JEV_API_KEY: "tag-key",
          FONOTEKA_JEV_THRESHOLD: threshold,
        })
      ).pipe(Effect.flip);

      expect(failure._tag).toBe("ConfigError");
    })
  );
}

it.effect("old classifier settings cannot silently turn on text or tags", () =>
  Effect.gen(function* ignoresLegacy() {
    const config = yield* SelfHostConfig;

    expect(Option.isNone(config.jev)).toBe(true);
    expect(Option.isNone(config.summarizer)).toBe(true);
  }).pipe(
    Effect.provide(
      configFor({
        MURMUR_CLASSIFIER_API_KEY: "old-key",
        MURMUR_CLASSIFIER_MODEL: "typesafe/jev-router",
        MURMUR_CLASSIFIER_URL: "https://openrouter.ai/api/v1",
      })
    )
  )
);

it.effect(
  "leaves the transcription languages empty, so the provider detects",
  () =>
    Effect.gen(function* unset() {
      expect((yield* SelfHostConfig).transcriberLanguages).toEqual([]);
    }).pipe(Effect.provide(configFor({})))
);

it.effect("reads the languages you speak, in order", () =>
  Effect.gen(function* configured() {
    expect((yield* SelfHostConfig).transcriberLanguages).toEqual(["en", "pl"]);
  }).pipe(
    Effect.provide(configFor({ FONOTEKA_TRANSCRIBER_LANGUAGES: "en, pl" }))
  )
);

for (const invalid of ["EN", "english", "en,,pl", "e n"]) {
  it.effect(
    `rejects the transcription languages ${JSON.stringify(invalid)}`,
    () =>
      Effect.gen(function* invalidLanguages() {
        const error = yield* Layer.build(
          configFor({ FONOTEKA_TRANSCRIBER_LANGUAGES: invalid })
        ).pipe(Effect.flip);

        expect(error._tag).toBe("ConfigError");
        expect(error.message).toContain("such as en,pl");
        expect(error.message).not.toContain("Expected array");
      })
  );
}

it.effect(
  "sends the dictionary as a Whisper prompt unless told otherwise",
  () =>
    Effect.gen(function* dictionaryDefault() {
      expect((yield* SelfHostConfig).transcriberDictionary).toBe("prompt");
    }).pipe(Effect.provide(configFor({})))
);

it.effect("sends the dictionary as keyterms when asked", () =>
  Effect.gen(function* dictionaryKeyterms() {
    expect((yield* SelfHostConfig).transcriberDictionary).toBe("keyterms");
  }).pipe(
    Effect.provide(configFor({ FONOTEKA_TRANSCRIBER_DICTIONARY: "keyterms" }))
  )
);

it.effect("refuses an unknown way to send the dictionary", () =>
  Effect.gen(function* dictionaryUnknown() {
    const error = yield* Layer.build(
      configFor({ FONOTEKA_TRANSCRIBER_DICTIONARY: "keyterm" })
    ).pipe(Effect.flip);

    expect(error.message).toContain("FONOTEKA_TRANSCRIBER_DICTIONARY");
  })
);

it.effect("preserves the provider speech filter default when unset", () =>
  Effect.gen(function* unsetFilter() {
    expect((yield* SelfHostConfig).transcriberVadFilter).toBeUndefined();
  }).pipe(Effect.provide(configFor({})))
);

for (const value of ["true", "false"]) {
  it.effect(`reads the speech filter ${value}`, () =>
    Effect.gen(function* configuredFilter() {
      expect((yield* SelfHostConfig).transcriberVadFilter).toBe(
        value === "true"
      );
    }).pipe(
      Effect.provide(configFor({ FONOTEKA_TRANSCRIBER_VAD_FILTER: value }))
    )
  );
}

it.effect("rejects an invalid speech filter value", () =>
  Effect.gen(function* invalidFilter() {
    const error = yield* Layer.build(
      configFor({ FONOTEKA_TRANSCRIBER_VAD_FILTER: "maybe" })
    ).pipe(Effect.flip);

    expect(error._tag).toBe("ConfigError");
  })
);
