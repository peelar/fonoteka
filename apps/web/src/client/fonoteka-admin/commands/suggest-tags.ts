import { adminApi } from "@fonoteka/core/contracts";
import { UiHttpApi } from "effect/ui";

import { TagSuggestionsTag } from "../../domain/tag-suggestion.js";
import { FonotekaAdmin } from "../services/fonoteka-admin.js";

export class SuggestTags extends UiHttpApi.CommandService<SuggestTags>()(
  "fonoteka-admin/suggest-tags",
  {
    api: adminApi.api,
    client: FonotekaAdmin,
    endpoint: "suggestTags",
    group: "capabilities",
    invalidates: () => [TagSuggestionsTag],
  }
) {}
