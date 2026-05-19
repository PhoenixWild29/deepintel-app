# Strategic Revenue Engine: Brand and Property Entity Layer

**Order:** 5 of N (build after Order 4 Knowledge Base Layer is live; the Knowledge Base corpus becomes a citation source for entity reference content)
**Author:** Sam Shamber
**Date:** May 13, 2026
**Purpose:** Promote sponsorship from a stream of feed items to a structured relational domain model. Brand, Property, and Sponsorship become first-class entities with designation language, categories, rights fees, term dates, AOR, and activation assets as structured fields. This is the gap Dave's survey and the external read on the app both identified as the single biggest weakness of the current build.

This is a product spec. It describes what to build. Engineering decisions are the engineer's call.

---

## 0. Read these docs first

Before building anything, read the four canonical docs in this folder:

1. `Strategic_Revenue_Engine_Plan.md`
2. `Strategic_Revenue_Engine_Overview_for_Steve.md`
3. `Strategic_Revenue_Engine_Deferred_Items.md`
4. `Strategic_Revenue_Engine_Prototype_Spec.md`

Plus the prior layers:

5. `Spec_Order_1_Comms_History_Layer.md`
6. `Spec_Order_2_Strategy_Oversight_Agent.md`
7. `Spec_Order_3_Strategy_Dev_Agent.md`
8. `Spec_Order_4_Knowledge_Base_Layer.md`

And the relevant existing code:

- `src/types/index.ts` (the canonical type definitions for items, deals, accounts, account_people)
- `supabase/migrations/0001_init.sql` through the latest migration (the existing schema)
- `src/lib/sources/*` (the seven source agents that produce items today)
- `src/components/DeepIntelApp.tsx` (the tab structure and feed UI)

---

## 1. What we are building

Today the app treats sponsorship as a stream. A new deal is announced; a row lands in `items`. A renewal is upcoming; a row lands in `deals`. Both tables are time-stamped and signal-shaped. Neither expresses the relationship between a Brand (the company that pays for sponsorship) and a Property (the league, team, venue, event, athlete, or media surface that is sponsored). That relationship is the entity the business actually operates on, and it does not exist as a queryable thing in the current build.

This layer introduces three canonical entities and the supporting structured fields:

1. **Brand:** a company that buys sponsorship inventory. Wells Fargo, Anheuser-Busch, Capital One.
2. **Property:** a sponsorable asset. PGA TOUR, the Masters, SoFi Stadium, an NFL team, an individual athlete, a podcast property.
3. **Sponsorship:** a specific relationship between a Brand and a Property. Has designation language, category, term dates, rights fees, AOR, activation assets, status.

Every existing `items` row that describes a sponsorship event (signal_category in [`deals`, `property`, `athlete`, etc.] depending on the existing enum) gets linked to a Sponsorship row when the linkage is resolvable. Every existing `deals` row is reframed as the operational lifecycle of a Sponsorship row, not the canonical record itself.

The Revenue Engine, the Team Feed, Deal Ops, and Ask DeepIntel all gain entity-aware views. The Knowledge Base corpus (Order 4) gains the ability to cite entity IDs alongside `corpus_id`, so a chatbot answer can say "Wells Fargo's PGA TOUR sponsorship runs through 2030 [sponsorship_id:abc123]."

---

## 2. The six additions

### 2.1 Brand entity

A new `brands` table. Required concepts (engineer chooses exact columns and types):

- A stable brand ID
- Canonical name (one authoritative form)
- Aliases (an array of alternative names: legal entity, marketing name, common abbreviations)
- Parent company (nullable; links to another brand row when this brand is owned by a larger company)
- Vertical / industry (enum: financial-services, beverages, automotive, tech, consumer-goods, etc.; controlled vocabulary, not free text)
- Country / region
- AOR (agency of record) name and AOR contact (nullable; promoted to a separate `agencies` entity in a later order if scale warrants)
- Public website
- Notes (free-form, admin-edited)
- A relationship link to the existing `accounts` table when applicable, so account-level CRM/comms history stays connected

Brand rows are admin-curated; not auto-created from signals. Promotion of a brand candidate from an item to the canonical `brands` table is an admin action with a confirmation step (parallel to the Knowledge Base corpus-promotion path from Order 4).

### 2.2 Property entity

A new `properties` table. Required concepts:

- A stable property ID
- Canonical name
- Aliases
- Property kind (enum: league, team, venue, event, athlete, media_property, tour, conference, league_subproperty)
- Parent property (nullable; e.g. "Atlanta Falcons" has parent "NFL"; "The Masters" has parent "PGA TOUR" or stands alone depending on how the business models it)
- Sport / category (enum: NFL, NBA, MLB, NHL, golf, tennis, racing, esports, etc.; controlled vocabulary)
- Geography
- Public website
- Notes

Properties are also admin-curated. Promotion path same as Brand.

### 2.3 Sponsorship entity

A new `sponsorships` table. This is the load-bearing one. Required concepts:

- A stable sponsorship ID
- `brand_id` (required FK to `brands`)
- `property_id` (required FK to `properties`)
- **Designation:** one of a controlled vocabulary. Initial enum: `title_sponsor`, `presenting_sponsor`, `official_partner`, `official_supplier`, `proud_partner`, `powered_by`, `in_association_with`, `media_partner`, `founding_partner`, `marketing_partner`, `unspecified`. The literal designation language as published ("Presented By Capital One", "Official Beer of the NFL", "Powered By AWS") is stored separately as `designation_text` so we can keep the marketing string verbatim. The enum is for sorting and filtering; the text is for accurate display and citation.
- **Sponsorship category:** controlled vocabulary describing what the sponsor pays for (e.g. `naming_rights`, `jersey_patch`, `entitlement`, `category_exclusivity`, `presenting_partnership`, `supplier`, `media`, `activation_only`).
- **Term:** `start_date`, `end_date`, optional `renewal_target_date`.
- **Rights fees:** `annual_value` (nullable; only populated when publicly disclosed), `currency`, `value_source` (link to the source item or corpus item where the figure was disclosed; required if `annual_value` is non-null).
- **Status:** enum: `active`, `expired`, `terminated_early`, `announced_not_started`, `rumored`, `negotiating`.
- **Source items:** the array of `item_id`s in the existing items table that contributed to building this sponsorship row (announcement, renewal, extension, termination). Append-only.
- **Activation assets:** a sibling table `sponsorship_activations` with rows per asset: `asset_kind` (enum: `tv_spot`, `print_ad`, `digital_campaign`, `in_venue_signage`, `merchandise`, `event_activation`, `social_post`, `pr_campaign`, `other`), `asset_url` or `asset_file_ref`, `published_at`, `notes`. This is Steve's "capture the activation campaigns and collateral that came with the deal" ask, made structured.
- **Deal linkage:** `deal_id` nullable FK to the existing `deals` table. A `Sponsorship` represents the canonical relationship; a `Deal` represents the operational lifecycle (renewal task, owner, escalation). One Sponsorship can have many Deals over time; one Deal is for exactly one Sponsorship. When this layer ships, every existing Deal gets migrated to point at the right Sponsorship.

### 2.4 Resolver agent and backfill

Two operations are needed at ingest time and once at backfill time.

**Resolver agent:** when a new `items` row is inserted whose source category implies a sponsorship event, an entity-resolution pass runs. The pass:

- Reads the item headline and ai_summary
- Looks for brand and property mentions
- Tries to match each mention against `brands.canonical_name` and `brands.aliases`, then `properties.canonical_name` and `properties.aliases`
- If both a Brand and a Property are matched with high confidence, attempts to find an existing `sponsorships` row that ties them; if found, appends the item to that sponsorship's `source_items`; if not found, creates a candidate Sponsorship row with status `rumored` for admin review
- If either Brand or Property is unmatched, surfaces a candidate brand/property for admin promotion

The resolver uses heuristic matching first (exact, fuzzy, alias hit) and falls back to an LLM call only when heuristic confidence is low. Same fail-soft posture as the search route: if the LLM call fails, the item still lands in `items` normally; the entity link is just missing and can be added later.

**Backfill:** a one-time job walks every existing `items` row with relevant source_category values and runs them through the resolver. Same for every existing `deals` row; each is associated to a Sponsorship (creating the Sponsorship if not present, attaching to it if present). The backfill writes its decisions to an admin-reviewable queue rather than committing automatically.

### 2.5 The entity-resolution system prompt (verbatim, locked)

The resolver's LLM fallback uses this system prompt verbatim. Same locked-prompt discipline as Orders 1, 2, 3, 4.

> You are the SportsBiz Sponsorship Entity Resolver. You read a single sponsorship-signal item (headline, ai_summary, source_name, published_at) and a candidate set of existing Brand and Property rows pulled by heuristic match. Your job is to decide which Brand the item is about and which Property is being sponsored, returning structured JSON only.
>
> Hard rules:
>
> - Output is a JSON object with the exact shape: `{ "brand_match": { "brand_id": "<id or null>", "confidence": 0..1, "rationale": "<one sentence>" }, "property_match": { "property_id": "<id or null>", "confidence": 0..1, "rationale": "<one sentence>" }, "is_sponsorship_event": true | false }`. No prose outside the JSON.
> - Return `brand_id: null` when none of the candidates is a confident match. Do not invent IDs. Do not match a candidate when the headline is about a different brand.
> - Return `is_sponsorship_event: false` if the item is unrelated to a sponsorship transaction (e.g. it is industry news, regulatory news, or a personnel move). The downstream pipeline will skip resolution for non-sponsorship items.
> - Confidence is a 0 to 1 float. Be conservative. Below 0.7 is "low confidence" downstream and will be queued for admin review rather than auto-linked.
> - Rationale must cite specific tokens from the item. Generic rationales like "matches the brand name" are not acceptable; cite the actual phrase.
> - Do not propose new Brand or Property rows in this output. Creation of new canonical rows is an admin-only action; this resolver only matches against existing rows.

### 2.6 UI surfaces

Four UI changes, each on an existing tab. No new tab.

**Team Feed** gains entity badges on each item card. When an item is linked to a Brand and/or Property, badges appear under the headline. Clicking a badge filters the feed to that entity. Clicking a badge while filtered scrolls to a sticky "Brand: Wells Fargo" or "Property: PGA TOUR" header at the top with the canonical record summary and a link to the entity detail view.

**Brand detail view** is a new route (`/brand/<brand_id>`) reachable from any Brand badge. It shows:

```
+-----------------------------------------------------------------+
| WELLS FARGO                                                      |
| Financial services · United States · AOR: BBDO New York          |
+-----------------------------------------------------------------+
| Active sponsorships (4)                                          |
|   PGA TOUR     Title sponsor       2020 to 2030    $12M / yr     |
|   ACC Football Official Partner    2022 to 2027    Undisclosed   |
|   ...                                                            |
+-----------------------------------------------------------------+
| Recent signals (15)                                              |
|   [normal feed cards, filtered to this brand]                    |
+-----------------------------------------------------------------+
| Activation assets (12)                                           |
|   [thumbnail grid of campaign creative, in-venue signage, etc.]  |
+-----------------------------------------------------------------+
```

**Property detail view** is the mirror (`/property/<property_id>`). Same layout, pivoted to show all sponsors of that property.

**Revenue Engine** gains entity awareness on the prospect picker. When a candidate signal is selected, the Implementation.md generator receives the linked Brand and Property records as structured input alongside Strategy.md, the signal, and Comms History. The Outreach generator receives the same. This is the structural fix for "outreach should know that Wells Fargo already sponsors PGA TOUR and should not pitch a competing golf property."

**Deal Ops** is mostly unchanged operationally, but each deal card now shows the Brand and Property canonical names with links to their detail views.

---

## 3. Content rules

- **Brand, Property, and Sponsorship are real or absent.** Admin-curated creation only. The resolver proposes candidates; humans canonicalize. No fabricated brands, properties, or sponsorships in the system of record.
- **Designation enum is controlled; designation_text is verbatim.** The enum supports sorting and filtering. The marketing string is preserved exactly as published for accurate display and citation. Both fields exist; neither replaces the other.
- **Rights fees are sourced or null.** If `annual_value` is non-null, `value_source` must point to a real item or corpus row. No estimated or "industry-typical" values in the system of record.
- **Activation assets are real or absent.** If an asset is in `sponsorship_activations`, it has a real URL or a real file reference. No placeholder rows.
- **Status reflects current reality.** A sponsorship that ended is `expired`. A sponsorship that was announced but has not started is `announced_not_started`. A sponsorship that was rumored but never confirmed gets `terminated_early` only if there is a source confirming it did not happen; otherwise it stays `rumored` until either confirmed or quietly dropped during admin curation.
- **AOR is current or null.** Agency relationships rotate; the AOR field reflects the latest known agency and includes a `last_updated` timestamp. Historical AORs live in a separate audit table if the business decides to track them.
- **Resolver decisions are auditable.** Every resolver run logs the candidate brand IDs considered, the candidate property IDs considered, the chosen IDs (if any), the confidence scores, and whether the LLM fallback was invoked. Same audit pattern as the curator from Ask DeepIntel.
- **Deletion is rare and gated.** Brands, Properties, and Sponsorships have a soft-delete flag; admin role required to set it; deletion does not cascade to source items. Source items always survive entity deletion.

---

## 4. Migration and backfill notes

The backfill is the largest operational risk in this layer. Three rules:

- **Backfill writes to a review queue, not to canonical tables.** Every resolver decision lands in a `resolver_review_queue` table. An admin batch-approves or rejects. Only approved decisions promote to canonical Brand, Property, and Sponsorship rows.
- **Existing Deals are not migrated automatically.** Each Deal gets a candidate Sponsorship link in the review queue. Admin approval moves the link to canonical.
- **No silent data overwrites.** The migration must not touch existing items, deals, ai_summary, severity, tags, or any Reasoner-owned field. Entity links are additive only.

A staged rollout is appropriate: turn on the resolver for new items first (forward-only mode), validate quality for a week, then run the backfill on historical items with the review queue.

---

## 5. Why this layer matters

Dave's survey said: "A persistent challenge in sponsorship intelligence is accurately answering foundational questions such as: which sponsors are associated with a given property, and which properties are sponsored by a given brand. In practice, this information is often incomplete, outdated, or simply incorrect across publicly available sources."

The current app cannot answer those questions. A user can search for "Wells Fargo" in Ask DeepIntel and get back recent signals that mention Wells Fargo. A user cannot ask "what does Wells Fargo currently sponsor" and get a structured answer. That answer requires the relational model in this layer.

Steve's survey said: "Briefing me via a well-organized app of each day's deals in the sponsorship space. I would like to know of the names of the key stakeholders, their contact info, the size of the deal, duration, reasons for sponsorship, was it a resigning or a new contract, and other pertinent sponsorship activities in that brand's portfolio."

The phrase "that brand's portfolio" is the operational ask. A brand portfolio view is exactly what the Brand detail page in §2.6 delivers. Without this layer, every briefing item is a standalone card; with this layer, each card is a node in the brand's portfolio and clicking through tells the whole story.

Steve also asked for "agents that capture and display the activation (marketing, advertising and promotional) campaigns and related collateral assets that were used in their deals." That is `sponsorship_activations` in §2.3.

For the Revenue Engine specifically, entity awareness fixes a current quality risk. The Outreach generator today knows about Strategy.md, the prospect signal, and Comms History. It does not know that the prospect's parent brand already sponsors a competing property. With Sponsorship entities feeding Implementation.md and Outreach.mds, that conflict becomes a fact the generator can reason about rather than something that has to be caught by the Oversight Agent after the fact.

For the Knowledge Base (Order 4), Sponsorship entities become citable. A user can ask "Has Capital One ever sponsored a college bowl game?" and get a paragraph answer with `[sponsorship_id:...]` citations to specific past relationships, not just to news items that happen to mention both.

For Steve and Jason: this is the layer that turns the app from a smart feed reader into a domain-aware intelligence system. It is also the precondition for the SportsBiz-relevance score (currently per-query on the curator output) to become a per-entity property that ranks brands and properties against the SportsBiz product fit on an ongoing basis.

---

*End of spec. Build after Order 4 Knowledge Base Layer is live. Order 6 (People and Relationship Intelligence) depends on this layer being in place because it walks Brand-to-Property-to-Person relationships.*
