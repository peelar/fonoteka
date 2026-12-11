import { browserApi } from "@fonoteka/core/contracts";
import { AsyncResult } from "effect/reactivity";
import { UiHttpApi } from "effect/ui";

import { isProcessing, NotesTag } from "../../domain/note.js";
import { FonotekaBrowser } from "../services/fonoteka-browser.js";

export class GetNote extends UiHttpApi.QueryService<GetNote>()(
  "fonoteka-browser/get-note",
  {
    api: browserApi.api,
    client: FonotekaBrowser,
    endpoint: "getNote",
    group: "capabilities",
    refetchInterval: (result) =>
      AsyncResult.isSuccess(result) && isProcessing(result.value)
        ? "3 seconds"
        : undefined,
    staleTime: "3 seconds",
    tags: [NotesTag],
  }
) {}
