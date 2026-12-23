import { adminApi } from "@fonoteka/core/contracts";
import { UiHttpApi } from "effect/ui";

import { TagSuggestionsTag } from "../../domain/tag-suggestion.js";
import { FonotekaAdmin } from "../services/fonoteka-admin.js";

export class DismissTagSuggestion extends UiHttpApi.CommandService<DismissTagSuggestion>()(
  "fonoteka-admin/dismiss-tag-suggestion",
  {
    api: adminApi.api,
    client: FonotekaAdmin,
    endpoint: "dismissTagSuggestion",
    group: "capabilities",
    invalidates: () => [TagSuggestionsTag],
  }
) {}
