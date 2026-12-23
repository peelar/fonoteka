import { adminApi } from "@fonoteka/core/contracts";
import { UiHttpApi } from "effect/ui";

import { NotesTag } from "../../domain/note.js";
import { TagSuggestionsTag } from "../../domain/tag-suggestion.js";
import { TaxonomyTag } from "../../domain/taxonomy.js";
import { FonotekaAdmin } from "../services/fonoteka-admin.js";

export class AcceptTagSuggestion extends UiHttpApi.CommandService<AcceptTagSuggestion>()(
  "fonoteka-admin/accept-tag-suggestion",
  {
    api: adminApi.api,
    client: FonotekaAdmin,
    endpoint: "acceptTagSuggestion",
    group: "capabilities",
    invalidates: () => [TaxonomyTag, TagSuggestionsTag, NotesTag],
  }
) {}
