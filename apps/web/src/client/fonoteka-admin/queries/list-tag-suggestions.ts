import { adminApi } from "@fonoteka/core/contracts";
import { UiHttpApi } from "effect/ui";

import { TagSuggestionsTag } from "../../domain/tag-suggestion.js";
import { FonotekaAdmin } from "../services/fonoteka-admin.js";

export class ListTagSuggestions extends UiHttpApi.QueryService<ListTagSuggestions>()(
  "fonoteka-admin/list-tag-suggestions",
  {
    api: adminApi.api,
    client: FonotekaAdmin,
    endpoint: "listTagSuggestions",
    group: "capabilities",
    staleTime: "1 minute",
    tags: [TagSuggestionsTag],
  }
) {}
