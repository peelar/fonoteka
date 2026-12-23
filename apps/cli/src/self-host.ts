import { localAudioArchiveLayer } from "@fonoteka/audio";
import { jevClassifierLayer, TagThresholdSchema } from "@fonoteka/classify";
import type { JevClassifierOptions } from "@fonoteka/classify";
import {
  Classifier,
  ConfigService,
  CurrentWorkspace,
  NoteProcessor,
  operator,
  ProcessingSteps,
  Summarizer,
  Corrector,
  TagSuggester,
  Transcriber,
  WorkspaceIdSchema,
} from "@fonoteka/core";
import type { WorkspaceId } from "@fonoteka/core";
import { openAiCorrectorLayer } from "@fonoteka/correct";
import { openAiTagSuggesterLayer } from "@fonoteka/suggest";
import { openAiSummarizerLayer } from "@fonoteka/summarize";
import {
  DictionaryFieldSchema,
  LanguagesFromStringSchema,
  openAiTranscriberLayer,
} from "@fonoteka/transcribe";
import type { DictionaryField } from "@fonoteka/transcribe";
import { localVaultLayer } from "@fonoteka/vault";
import {
  Config,
  Effect,
  FileSystem,
  Layer,
  Option,
  Path,
  Redacted,
  Schema,
} from "effect";
import { SecureRandom } from "effect/crypto";
import { FetchHttpClient } from "effect/http";

import { BrowserConfig } from "./browser-auth.js";
import { ServedWorkspace } from "./served-workspace.js";

export const DEFAULT_WORKSPACE =
  Schema.decodeSync(WorkspaceIdSchema)("default");

export interface ProviderOptions {
  readonly apiKey: Redacted.Redacted | undefined;
  readonly baseUrl: string;
  readonly model: string;
}

const provider = (prefix: string, defaultModel: string) =>
  Config.all({
    apiKey: Config.Redacted(`${prefix}_API_KEY`).pipe(Config.option),
    baseUrl: Config.String(`${prefix}_URL`).pipe(Config.option),
    model: Config.String(`${prefix}_MODEL`).pipe(
      Config.withDefault(defaultModel)
    ),
  }).pipe(
    Config.map(({ apiKey, baseUrl, model }) =>
      baseUrl.pipe(
        Option.map((url): ProviderOptions => ({
          apiKey: Option.getOrUndefined(apiKey),
          baseUrl: url,
          model,
        }))
      )
    )
  );

const optionalKey = (name: string) =>
  Config.Redacted(name).pipe(
    Config.option,
    Config.map(Option.filter((key) => Redacted.value(key).trim() !== ""))
  );

const jevProvider = optionalKey("FONOTEKA_JEV_API_KEY").pipe(
  Config.flatMap(
    Option.match({
      onNone: () => Config.succeed(Option.none<JevClassifierOptions>()),
      onSome: (apiKey) =>
        Config.all({
          baseUrl: Config.String("FONOTEKA_JEV_URL").pipe(
            Config.withDefault("https://openrouter.ai/api/v1")
          ),
          model: Config.String("FONOTEKA_JEV_MODEL").pipe(
            Config.withDefault("typesafe/jev-1.14")
          ),
          threshold: Config.schema(
            TagThresholdSchema,
            "FONOTEKA_JEV_THRESHOLD"
          ).pipe(Config.withDefault(0.5)),
        }).pipe(
          Config.map((configured) => Option.some({ ...configured, apiKey }))
        ),
    })
  )
);

const summarizerProvider = optionalKey("FONOTEKA_SUMMARIZER_API_KEY").pipe(
  Config.flatMap(
    Option.match({
      onNone: () => Config.succeed(Option.none<ProviderOptions>()),
      onSome: (apiKey) =>
        Config.all({
          baseUrl: Config.String("FONOTEKA_SUMMARIZER_URL").pipe(
            Config.withDefault("https://openrouter.ai/api/v1")
          ),
          model: Config.String("FONOTEKA_SUMMARIZER_MODEL").pipe(
            Config.withDefault("deepseek/deepseek-v4.1-flash")
          ),
        }).pipe(
          Config.map((configured) => Option.some({ ...configured, apiKey }))
        ),
    })
  )
);

const correctorProvider = optionalKey("FONOTEKA_CORRECTOR_API_KEY").pipe(
  Config.flatMap(
    Option.match({
      onNone: () => Config.succeed(Option.none<ProviderOptions>()),
      onSome: (apiKey) =>
        Config.all({
          baseUrl: Config.String("FONOTEKA_CORRECTOR_URL").pipe(
            Config.withDefault("https://openrouter.ai/api/v1")
          ),
          model: Config.String("FONOTEKA_CORRECTOR_MODEL").pipe(
            Config.withDefault("google/gemini-3.6-flash")
          ),
        }).pipe(
          Config.map((configured) => Option.some({ ...configured, apiKey }))
        ),
    })
  )
);

const tagSuggesterProvider = optionalKey("FONOTEKA_TAG_SUGGESTER_API_KEY").pipe(
  Config.flatMap(
    Option.match({
      onNone: () => Config.succeed(Option.none<ProviderOptions>()),
      onSome: (apiKey) =>
        Config.all({
          baseUrl: Config.String("FONOTEKA_TAG_SUGGESTER_URL").pipe(
            Config.withDefault("https://openrouter.ai/api/v1")
          ),
          model: Config.String("FONOTEKA_TAG_SUGGESTER_MODEL").pipe(
            Config.withDefault("google/gemini-3.6-flash")
          ),
        }).pipe(
          Config.map((configured) => Option.some({ ...configured, apiKey }))
        ),
    })
  )
);

const MIN_SECRET_LENGTH = 32;

export class SelfHostConfig extends ConfigService.Service<SelfHostConfig>()(
  "@fonoteka/cli/SelfHostConfig",
  {
    authSecret: Config.Redacted("FONOTEKA_AUTH_SECRET").pipe(Config.option),
    corrector: correctorProvider,
    directory: Config.String("FONOTEKA_DATA_DIR").pipe(
      Config.withDefault("./data")
    ),
    jev: jevProvider,
    summarizer: summarizerProvider,
    tagSuggester: tagSuggesterProvider,
    transcriber: provider("FONOTEKA_TRANSCRIBER", "whisper-1"),
    transcriberDictionary: Config.schema(
      DictionaryFieldSchema,
      "FONOTEKA_TRANSCRIBER_DICTIONARY"
    ).pipe(Config.withDefault("prompt" as const)),
    transcriberLanguages: Config.schema(
      LanguagesFromStringSchema,
      "FONOTEKA_TRANSCRIBER_LANGUAGES"
    ).pipe(Config.withDefault([])),
    transcriberVadFilter: Config.Boolean(
      "FONOTEKA_TRANSCRIBER_VAD_FILTER"
    ).pipe(Config.option, Config.map(Option.getOrUndefined)),
    workspace: Config.schema(WorkspaceIdSchema, "FONOTEKA_WORKSPACE").pipe(
      Config.withDefault(DEFAULT_WORKSPACE)
    ),
  }
) {}

export interface SelfHostOptions {
  readonly authSecret: Redacted.Redacted;
  readonly corrector?: Option.Option<ProviderOptions> | undefined;
  readonly summarizer?: Option.Option<ProviderOptions> | undefined;
  readonly directory: string;
  readonly jev?: Option.Option<JevClassifierOptions> | undefined;
  readonly publicUrl?: Option.Option<URL> | undefined;
  readonly tagSuggester?: Option.Option<ProviderOptions> | undefined;
  readonly transcriber?: Option.Option<ProviderOptions> | undefined;
  readonly transcriberDictionary?: DictionaryField | undefined;
  readonly transcriberLanguages?: readonly string[] | undefined;
  readonly transcriberVadFilter?: boolean | undefined;
  readonly workspace: WorkspaceId;
}

const transcriberLayerFor = (
  options: Option.Option<ProviderOptions>,
  dictionaryField: DictionaryField | undefined,
  languages: readonly string[],
  vadFilter: boolean | undefined
) =>
  Option.match(options, {
    onNone: () => Transcriber.disabledLayer,
    onSome: (configured) =>
      openAiTranscriberLayer({
        ...configured,
        dictionaryField,
        languages,
        vadFilter,
      }).pipe(Layer.provide(FetchHttpClient.layer)),
  });

const summarizerLayerFor = (options: Option.Option<ProviderOptions>) =>
  Option.match(options, {
    onNone: () => Summarizer.disabledLayer,
    onSome: (configured) =>
      openAiSummarizerLayer(configured).pipe(
        Layer.provide(FetchHttpClient.layer)
      ),
  });

const correctorLayerFor = (options: Option.Option<ProviderOptions>) =>
  Option.match(options, {
    onNone: () => Corrector.disabledLayer,
    onSome: (configured) =>
      openAiCorrectorLayer(configured).pipe(
        Layer.provide(FetchHttpClient.layer)
      ),
  });

const tagSuggesterLayerFor = (options: Option.Option<ProviderOptions>) =>
  Option.match(options, {
    onNone: () => TagSuggester.disabledLayer,
    onSome: (configured) =>
      openAiTagSuggesterLayer(configured).pipe(
        Layer.provide(FetchHttpClient.layer)
      ),
  });

export const selfHostLayer = (options: SelfHostOptions) => {
  const classifier = Option.match(options.jev ?? Option.none(), {
    onNone: () => Classifier.disabledLayer,
    onSome: (configured) =>
      jevClassifierLayer(configured).pipe(Layer.provide(FetchHttpClient.layer)),
  });

  const summarizer = summarizerLayerFor(options.summarizer ?? Option.none());

  const foundations = Layer.mergeAll(
    localVaultLayer({
      auth: {
        baseUrl: (options.publicUrl ?? Option.none()).pipe(
          Option.map((url) => url.origin)
        ),
        secret: options.authSecret,
      },
      directory: options.directory,
    }),
    localAudioArchiveLayer({ directory: options.directory }),
    transcriberLayerFor(
      options.transcriber ?? Option.none(),
      options.transcriberDictionary,
      options.transcriberLanguages ?? [],
      options.transcriberVadFilter
    ),
    classifier,
    summarizer,
    correctorLayerFor(options.corrector ?? Option.none()),
    tagSuggesterLayerFor(options.tagSuggester ?? Option.none())
  );

  const processing = NoteProcessor.layer.pipe(
    Layer.provideMerge(ProcessingSteps.layer),
    Layer.provideMerge(foundations)
  );

  return Layer.mergeAll(
    processing,
    Layer.succeed(CurrentWorkspace, operator(options.workspace)),
    Layer.succeed(ServedWorkspace, options.workspace)
  );
};

export const storedAuthSecret = Effect.fn("storedAuthSecret")(
  function* storedAuthSecret(directory: string) {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const file = path.join(directory, "auth-secret");

    if (yield* fs.exists(file)) {
      return Redacted.make((yield* fs.readFileString(file)).trim());
    }

    const random = yield* SecureRandom.SecureRandom;

    const parts = yield* Effect.all([random.uuidV4(), random.uuidV4()]).pipe(
      Effect.orDie
    );

    const secret = parts.join("").replaceAll("-", "");

    yield* fs.makeDirectory(directory, { recursive: true });
    yield* fs.writeFileString(file, `${secret}\n`, { mode: 0o600 });

    return Redacted.make(secret);
  }
);

export const selfHostFromConfig = Layer.unwrap(
  Effect.gen(function* readSelfHostConfig() {
    const config = yield* SelfHostConfig;
    const browser = yield* BrowserConfig;

    const authSecret = yield* Option.match(config.authSecret, {
      onNone: () => storedAuthSecret(config.directory),
      onSome: Effect.succeed,
    });

    if (Redacted.value(authSecret).length < MIN_SECRET_LENGTH) {
      return yield* Effect.die(
        new Error(
          `FONOTEKA_AUTH_SECRET must be at least ${MIN_SECRET_LENGTH} characters. Generate one with \`openssl rand -hex 32\`, or unset it to let Fonoteka keep one in the data directory.`
        )
      );
    }

    return selfHostLayer({
      ...config,
      authSecret,
      publicUrl: browser.publicUrl,
    });
  })
).pipe(Layer.provide(Layer.merge(SelfHostConfig.layer, BrowserConfig.layer)));
