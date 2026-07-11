# DeepIntel to Quick Sales Agent: Integration Workflow

**Prepared:** July 10, 2026. The complete workflow connecting DeepIntel (the intelligence engine) to the SportsBiz Sales and Marketing Agent in Amazon Quick (the daily working surface). Written for two readers at once: the humans running the system, and the build agents implementing it. Detailed build tasks live in the Master Build Spec (Sales_Agent_Program_Master_Build_Spec_2026-07-10); this document is the connective tissue: how information actually flows, through which of three mechanisms, and why.

## 1. The one-paragraph answer

Yes, DeepIntel connects to the Quick agent, and it connects three ways, not one. Slow-changing knowledge is uploaded as reference documents. Fresh daily signal arrives as a generated digest document. Live on-demand answers come later through a direct Action connection. The three mechanisms are deliberate: each carries the kind of information it is best at, and the agent stays fully functional if any one of them is unavailable. "Connect DeepIntel directly to the agent" is the third mechanism, and it is real, but it is the graduation step, not the starting point.

## 2. The full picture

```
  SOURCES                     DEEPINTEL                        COUPLINGS                QUICK AGENT
                        (intelligence engine)                                       (working surface)

  Trade press RSS   -->  Source agents (4h cron)                                    SportsBiz Sales and
  League newsrooms  -->        |                                                    Marketing Agent
  Google News       -->  Reasoner scoring                 [1] Reference docs        (sportsbiz-quick)
  SEC EDGAR         -->  (severity/category/routing)          universe, roster,          |
  PR wires          -->        |                              account dossier            |  Pipeline Brief
  HubSpot (read)    -->  Account resolver              --------------------->           |  Proposed Updates
  DigiDeck alerts   -->  Sponsorship resolver                                            |  Drafted Outreach
  Agent mailbox     -->  Entity graph                     [2] Daily digest               |
  Curated watchlist -->  (brands/properties/deals/           top signals, hot            v
  Podcast data      -->   people/warm paths)                 leads, renewals,        Ryan and Dave
                               |                             venue opportunities    review and approve;
                         Hot-lead scorer               --------------------->       humans send and
                         Deal Ops / renewals                                        humans write.
                         Morning briefs                   [3] Actions (live query)
                         Cited retrieval               --------------------->
                                                           ask, portfolio, people,
                                                           renewals, comms history
```

Governance runs the full width: DeepIntel's oversight agent blocks ungrounded drafts on its side; the Quick agent proposes and never executes on its side; humans approve every consequential step in between.

## 3. Mechanism 1: reference documents (stable knowledge)

**What it is.** Files uploaded to the agent's Reference documents panel in the Quick builder. The agent reads them on every conversation. Limits: 10 files, roughly 100k extracted characters total.

**What belongs here.** Knowledge that changes weekly or slower: the Tier 1 target-account universe, the client roster and rules of engagement, and the DeepIntel account dossier (deal book, verified decision-makers, property intelligence, provenance rules). Currently loaded: all three, verified 7/10.

**What must never go here.** Daily news, engagement events, anything with a shelf life of days. It will not fit and it will always be stale.

**Refresh procedure (human, about two minutes).** Regenerate the dossier export from DeepIntel; in the agent edit page, delete the old chip, upload the new file, click "Launch chat agent" (Launch is the save button; "Update preview" does not persist), wait for the success toast, reload the page and confirm the new chip. Cadence: weekly, or after material graph changes (new verified people, new deals, big sponsorship detections).

**Build-agent task.** Automate the dossier export as a generated file (same generator as the digest, different template). Human still performs the upload until connectors allow otherwise. Acceptance: one command or endpoint yields the current dossier as markdown under 10k characters with provenance rules intact.

## 4. Mechanism 2: the daily digest (fresh signal; the workhorse)

**What it is.** One markdown document DeepIntel generates on a schedule, containing everything the sales agent should know about the last day: top items by severity for the sales personas (with source names), new sponsorship detections from the resolver, the hot-lead top 5 with per-factor explanations, renewals due and overdue from Deal Ops, and the venue-opportunity list. Every line carries a source tag so the Quick agent can cite it downstream.

**Why it is the primary coupling.** It needs no Quick configuration at all: the agent's instructions already treat any attached inbox document as citable input. It is auditable (the digest file IS the record of what the agent knew). It scales with every new DeepIntel capability automatically: when a new source agent or scorer ships, its output appears in the digest with zero changes on the Quick side.

**Delivery today (manual bridge).** The digest file drops into the Sales Agent Inbox folder; the prep script stitches it into the combined daily inputs file along with call notes and transcripts; the combined file is attached to the agent's chat. Same proven flow as the PM agent.

**Delivery after the mailbox (automatic).** DeepIntel emails the digest to the dedicated sales-agent@ mailbox (Sanjeev creates it; read-only Quick email connector per the AWS controls plan). The same mailbox also receives forwarded emails, meeting transcripts, DigiDeck alerts, and newsletter subscriptions, making it the single curated input stream.

**Build-agent tasks.** (1) The digest generator: a scheduled job (rides the existing cron) assembling the five sections from data already in the database; auth via the fail-closed CRON_SECRET pattern. (2) Delivery: write to a target the bridge can reach now; add SMTP/send-to-mailbox when the mailbox exists. (3) Every item must carry source name and date; hot leads must carry factor breakdowns. Acceptance: digest generates on schedule with all five sections populated or honestly empty ("no new detections today"), and a copy is retained per run for audit.

## 5. Mechanism 3: direct connection via Actions (live queries; the end state)

**What it is.** The Quick agent's ACTIONS panel supports linking action connectors (MCP or OpenAPI). Wrapping a small read-only slice of DeepIntel's API as a connector lets the agent query DeepIntel live, mid-conversation: "What is the latest on Visa, and who do we know there?" answered from the graph as of this minute, not as of the last digest.

**The five endpoints to expose (read-only, no write surface at all):**

1. `ask` : cited search over the item store and knowledge base (query in, ranked cited items out).
2. `get-account-portfolio` : a brand's sponsorships, designations, terms, and activation flags from the entity graph.
3. `get-people` : verified decision-makers and warm paths for an account, with provenance.
4. `get-renewals` : Deal Ops upcoming, overdue, and escalated items.
5. `get-comms-history` : prior outreach touches for an account (so drafts respect history live).

**Prerequisites, in order, all of them real.** (1) Service authentication on DeepIntel: a dedicated API token for the connector with read-only scope; the four-persona demo auth does not qualify. (2) Infrastructure ownership: DeepIntel moves off personal Vercel/Supabase onto SportsBiz accounts before it becomes a production dependency of the sales workflow. (3) Connector governance: the connector is created in the enterprise Quick admin (the Link-actions picker is empty today because no connectors exist in the workspace yet; creation is an admin step under the controls agreed with AWS: least privilege, inspectable scope, admin visibility, Mission Control cost tracking). (4) A verification pass in the workspace confirming the agent calls the action, cites its output, and degrades gracefully when the action is unavailable.

**Build-agent tasks.** Define the OpenAPI spec (or MCP tool set) for the five endpoints; implement token auth with a distinct service identity and audit logging of connector reads; return responses shaped for citation (every payload carries source names and dates, mirroring the digest discipline). Acceptance: with the connector linked, the agent answers an account question with live graph data and a citation; with the connector unlinked or down, the same question falls back to reference docs and the last digest without error.

## 6. The routing rule (memorize this one)

When deciding where any piece of information should flow: **stable knowledge goes in reference documents; daily signal goes in the digest; on-demand depth goes through Actions.** If it changes slower than weekly, it is reference material. If the agent should know it tomorrow morning without being asked, it is digest material. If it is only needed when a human asks a specific question, it is Action material. Anything that does not fit one of the three does not belong in the agent's context at all; it belongs in DeepIntel's UI.

## 7. Failure behavior (why the loose coupling is the feature)

If DeepIntel is down, mid-migration, or mid-deploy: the Quick agent loses nothing it already had. Reference documents still load, the last digest is still in the inbox, and briefs still generate with a visible "latest digest: <date>" freshness signal. The Action simply fails closed and the agent says the live source is unavailable. No mechanism depends on another; each can ship, break, or be upgraded independently. This is also the honest answer to "can we connect it directly": yes, and we will, but the system is designed so the direct connection is an enhancement, never a single point of failure.

## 8. Who does what

| Actor | Responsibility |
|---|---|
| DeepIntel (automatic) | Ingest sources, score, resolve entities, score hot leads, generate the digest and dossier exports |
| Sam (today) | Run the bridge: drop the digest and daily docs in the inbox, run the prep script, attach the combined file; refresh reference docs weekly |
| Sanjeev | sales-agent@ mailbox, read-only email connector, action-connector creation in Quick admin when Mechanism 3 is ready |
| Jason | HubSpot view-only connector findings; prompt updates with Sam from the vision doc |
| Ryan and Dave | Consume briefs, approve or reject every proposal, feed back what is useful (the evolutionary loop) |
| The Quick agent | Reads, synthesizes, cites, proposes; never sends, never writes |
| Build agents | The tasks in sections 3 to 5, plus the Master Build Spec workstreams that feed them |

## 9. Operating rhythm once everything is live

Morning: the cron has already run; the digest lands in the mailbox; the combined inputs assemble; Ryan opens the agent and gets the pipeline brief with last night's market intelligence cited inline. During the day: Ryan asks account questions; the agent answers from references, the digest, and (once linked) live Actions; drafts queue for approval; approved outreach is sent by a human from a human mailbox. Weekly: dossier refresh; hot-lead factor review against Dave's buy-signals doc; the prioritization loop with Jason decides what the build agents ship next.

## 10. Sequence to get there from today

1. Digest generator and bridge delivery (Mechanism 2 in manual mode): ships with Workstream A/G of the Master Build Spec; highest value, no dependencies.
2. Mailbox delivery: when Sanjeev creates sales-agent@.
3. Dossier export automation (Mechanism 1 upkeep): small, anytime.
4. Service auth plus infrastructure migration on DeepIntel: the two gates for Mechanism 3.
5. Action connector creation and verification in the enterprise workspace: last, after the gates.

