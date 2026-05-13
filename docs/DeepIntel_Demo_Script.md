**DEMO SCRIPT v2**

**Walking Steve, Dave, and Jason Through DeepIntel --- The Live App**

20-25 minute walkthrough (was 12-15 before the Revenue Engine layer
landed). Updated for v0.1 live as of May 13, 2026 --- main `81184fe`:
real data refreshing every 4 hours, **seven source agents**, per-persona
recommended actions with attribution, stadium-dark UI, real Supabase
Auth login gate, AI morning summary, semantic search with synthesis,
plus three feature surfaces that didn't exist when this script was
first drafted: Deal Ops, the full Revenue Engine (per-prospect
Implementation + Outreach generation with Strategy Oversight Agent +
Reviewer flag-resolution loop + High-flag approval block), and the
`/strategy-admin` Strategy Dev surface (versioned Reviewer-approved
Strategy.md with version history + diff view).

> **For the Revenue Engine + Strategy admin walkthrough sequence,
> use the more current `Strategic_Revenue_Engine/Strategic_Revenue_Engine_Demo_Walkthrough.md`**
> --- it's a step-by-step script for the Order 1--3 surfaces, designed
> to follow on from this DeepIntel briefing walkthrough.

**Setup before the meeting**

1.  Open the live URL in Chrome (or Safari/Edge --- anything modern).
    Confirm the stadium-dark UI loads. The dark navy background with
    cyan + gold accents looks intentional, not unfinished.

2.  Start on Steve\'s view, My Briefing tab. That makes Steve see
    himself in the product within the first 10 seconds.

3.  Have these tabs open in the background as backup:
    SportsBiz_AI_Productivity_Framework.pptx,
    DeepIntel_Architecture_Deep_Dive.docx, DeepIntel_Live_Spec.docx,
    DeepIntel_Progress_Addendum.docx. If anyone wants to go deeper on
    any single point, you have it ready.

4.  If you\'ve recently triggered the cron, mention the timestamp on the
    items (\"these were pulled 23 minutes ago\") to drive home that this
    isn\'t a recorded demo --- it\'s running live.

**The narrative arc --- five beats, \~12 minutes**

**Beat 1 (\~3 min): \"Here\'s what your morning looks like\"**

Open the landing page. Steve\'s view. My Briefing tab. The greeting
reads \"Good morning, Steve.\" The top of the briefing summarizes the
count and source streams. Read the lead aloud:

> \[The greeting now reads \"Good morning, \[Name\].\" followed by a 3-5
> sentence Claude-written morning brief in italic with an accent-blue
> stripe - what matters today, what\'s noise, and a \"Watch this week\"
> line. Read whichever sentence is most pointed in the room aloud.\]

Walk through the Top items. Each card shows: the source category badge
(lowercase like \"CAPITAL / M&A\"), the severity dot (which actually
pulses on Critical), the time stamp (\"23 min ago\"), the source name,
the headline (clickable to the actual source URL), the AI summary, and a
recommended-action panel highlighted in accent blue.

Pick whichever Top-3 item lands hardest in the meeting. Lean into the
recommended-action panel --- that\'s the leverage:

> *\"Notice the recommended action isn\'t generic. It names me
> specifically. The model knows I\'m Steve and what I should do with
> this signal.\"*

Then click the headline link to open the actual source article in a new
tab. Confirm to the room that yes, this is a real news item --- not a
mockup.

**Beat 2 (\~3 min): \"And here\'s how it changes by role\"**

Click Sign Out in the header, then on the login screen click the
\"Dave\" quick-login card. The whole briefing reshuffles. Different
greeting, different top items, different sections.

Pick out one item that appears in BOTH Steve\'s and Dave\'s briefings (a
Wells Fargo earnings signal usually qualifies). Open the action card.
Read the action aloud:

> *\"Same item. Different action. Watch.\"*

Switch back to Steve. Open the same item. The action is materially
different --- Steve gets the strategic angle, Dave gets the
account-management angle, Sarah would get the specific Wells Fargo
deliverable angle, Jason would get the AI/competitive angle. Same source
data, four different jobs.

Sign out and log in as Sarah (the placeholder Wells Fargo Account
Manager) - her top items will be heavily Wells-Fargo-specific. Repeat
for Jason --- his top items will skew toward Anthropic, Goose, AI
ecosystem, regulatory.

> *\"Per-persona action attribution is the architectural piece Steve
> already loved. Same source corpus, four genuinely useful briefings.\"*

**Beat 3 (\~3 min): \"And here\'s the team feed --- the new app surface
you asked for\"**

Click the Team Feed tab.

> *\"This is what you asked me to build, Steve. Same intelligence, but
> every employee can browse the full set, search, filter.\"*

Demonstrate the filter chips. Click \"COMPETITOR INTEL\" --- the feed
narrows to Genius Sports, Relo Metrics, Kantar items. Click \"BRAND
SAFETY\" or \"REGULATORY\" --- different slice. Click \"All sources\" to
reset.

Switch the sort dropdown from \"Highest severity\" to \"Most recent.\"
Items reshuffle by time.

On the team feed, point out the attribution label on each action card:

> *\"Recommended action --- STEVE\" or \"Recommended action --- SARAH\"
> --- shown in cyan caps.*

That tells anyone in the team feed who SHOULD be acting on each item,
even when they\'re not the viewer. Coordination layer, not just an
aggregation.

Click any item to expand its action inline. Hit thumbs-up or thumbs-down
on a card. Tell the room: \"Those signals feed the Evaluator agent that
retrains the per-persona source weights weekly. Each person\'s briefing
tightens over time without anyone touching a config file.\"

**Beat 4 (\~2 min): \"Ask anything\"**

Click Ask. Type:

> \"competitor moves in AI\" - neither word literally matches most
> items, but the semantic search returns Anthropic / Relo Metrics /
> TwelveLabs items ranked by relevance. Above the results, a 2-paragraph
> Claude-written synthesis interprets the matched set as a coherent
> story.

Returns semantically-ranked items across every source - match by
meaning, not vocabulary. The synthesis panel above the results is where
to spend the demo time: \"Read this aloud - Claude wrote a two-paragraph
analyst note interpreting the result set, distinguishing what deserves
action from what\'s context.\" Powered by pgvector + OpenAI embeddings
under the hood; Claude does the synthesis layer.

Try one of the suggested chips like \"FTC\" or \"PGA\" to show the
variety.

**Beat 5 (\~2 min): \"And here\'s how fast this was to build\"**

Close with the speed + cost claim:

> *\"Real working app. Hosted on Vercel. Refreshed by a Vercel Cron
> every four hours. Every item scored by Claude Sonnet 4.6 against a
> system prompt that knows our six anchor sponsors, our product line,
> our competitors, and what each of you specifically cares about. Total
> operating cost right now: \$10--25 a month. Built and reviewed by two
> AI agents working as a pair --- Claude Code as the build agent, Codex
> as the reviewer. Same two-agent loop pattern that took the CompoundIQ
> project\'s QA false-positive rate from 28% to 0%.\"*

If anyone asks \"can this be real for our actual users?\" --- the answer
is: real personas, real watchlists, and real Slack alert routing are a
one-week change once we have your workspace access. Internal Signals
from AssetROI is a two-to-three-week wire-up once we have access to the
AssetROI database.

**Things worth pointing out (depending on who asks)**

**If anyone asks about the design / UI**

\"Stadium-dark theme --- ESPN/arena vibe. Custom navy palette, cyan and
gold accents, Inter for body text and Bebas Neue for the all-caps
display labels. The severity dots on Critical items pulse.
Critical-severity cards get a red glow. Looks production-grade rather
than prototype, on purpose --- the framing matters when this is what
people see every morning.\"

**If Jason asks about the LLM cost economics**

\"Per-item cost is \$0.001--0.003. The system prompt is deliberately
over 2048 tokens to trip Sonnet 4.6\'s prompt cache. Cached prefix
shares across all \~30 calls in a cron run, so the per-item user prompt
is the only thing that counts toward marginal billing. We\'re processing
roughly 5,400 items a month at the v0.1 cron rate.\"

**If Jason asks about the cron architecture**

\"Vercel Cron triggers every 4 hours. The cron route is critical to get
right --- it returns NDJSON streaming with a 10-second heartbeat ticker.
Vercel\'s edge proxy enforces a 60-second response-start timeout
independent of \`maxDuration\`, so without periodic output, the
connection dies before the 60--90 second refresh finishes. Caught and
fixed in production by the two-agent review loop.\"

**If anyone asks about the source agents**

\"Six are live in v0.1, all free public APIs. Google News RSS --- 22
hand-curated SportsBiz queries. SEC EDGAR --- 8-K, 10-Q, 10-K, DEF 14A
filings for the five publicly-traded anchor sponsors. Federal Register
--- FTC endorsement rulings, sports betting laws, NIL legislation,
AI-advertising compliance. Reddit --- r/sportsbiz, r/CFB, r/golf,
r/marketing. Same source-agent abstraction makes adding the next four
--- PR Newswire, HackerNews, GDELT, paid sources like Crunchbase Pro ---
about 30 lines of code per agent.\"

**If Steve asks about the path to production for actual SportsBiz use**

\"Three things to wire: real personas (replaces Sarah, takes a day),
Supabase Auth so each user only sees their own briefing (one PR), and
Slack alerts on critical severity once we have workspace access.
Internal Signals from AssetROI is the strategic moat --- that\'s the
feed nobody else can build, and it ships once we have access to the
existing database.\"

**Anticipated questions and answers**

**\"How do we know the AI isn\'t making things up?\"**

Three layers of defense. (1) Every item carries the source URL ---
clickable, verifiable, traceable. The AI never invents source material.
(2) The Reasoner is given strict JSON output requirements with explicit
severity rubric and rules for source-category assignment. (3) The
Reflector agent (v0.2) runs a separate hallucination + dedup pass that
re-checks every claim against the retrieved sources. Right now that\'s
inline in the Reasoner; splitting it out is the next architectural
improvement.

**\"What about sponsor data isolation?\"**

Today, all data is public --- there\'s no sponsor-private information
being stored. When we add Internal Signals from AssetROI in v0.2, the
architecture pattern is per-sponsor MCP servers with strict OAuth
scoping, RLS policies in Postgres, and per-query context activation so
one sponsor\'s data can never appear in another sponsor\'s briefing.
Block playbook, same pattern they use across 100+ internal MCP servers.

**\"What does this cost?\"**

\$10--25/month right now (Anthropic API + Vercel free tier + Supabase
free tier). Plan for \$50/month as the working budget for v0.1. When we
add paid sources (Crunchbase Pro, NewsAPI, IEG Sponsorship Report, On3
NIL, Twitter/X), it moves to \~\$1,500--3,000/month. Compare against one
human analyst doing this work manually for one anchor sponsor:
\$200K+/year. We cover all six anchors at \<15% of that, marginal cost
of sponsor #7 is near-zero.

**\"How does this interact with what Ryan and TJ built?\"**

Their app proved the vibe-coding speed. DeepIntel proves the underlying
data architecture and the per-persona reasoning layer. Combine the two
--- Ryan and TJ\'s design sensibility plus the DeepIntel data layer ---
and you have a productizable customer-facing intel app within Q3. Same
Goose + MCP + Recipes stack underneath, just wrapped in a customer
harness instead of an internal tool.

**\"Where do we go from here?\"**

V0.2 priority list (8 items, ranked by leverage): real-time Slack alerts
(deferred - no Slack workspace access yet) → Supabase Auth → Reflector
split → Evaluator wired → Internal Signals → Goose orchestrator →
semantic search → paid data sources. Each is one PR. The two-agent
review loop ships them at roughly one per day at sustained pace.

**Tactical notes for the room**

- Always start on Steve\'s view. Make him see himself in the product
  within 10 seconds.

- If you hit a UI bug, lean in: \"This is a v0.1 prototype shipped over
  a weekend. Two-agent review loop will catch it before the next
  deploy.\"

- If Jason asks technical questions, hand him the keyboard for 30
  seconds. Engineers trust what they can poke at.

- If Steve says \"this is the app I was talking about\" --- pause. Let
  him take ownership of the idea. Don\'t talk over the moment.

- Don\'t over-narrate. The product should sell itself. Let silences
  breathe.

- Close with the explicit ask: \"Where do you want this to live? In
  SportsBiz directly as a product, or as the operating system underneath
  everything else the Center of Excellence builds? Both work. I have a
  draft architecture for either path.\"

**The close**

> *\"This is the front door for the AI Center of Excellence. Every
> employee feels it every morning. Every customer eventually buys it.
> The architecture is already proven --- Block built it, Calacanis lives
> it. We adapted it for sports. With real personas wired and your team
> behind it, this is in production for actual SportsBiz use within a
> couple weeks.\"*

New beats since v2 of this script

Two product surfaces shipped in mid-May 2026 that deserve their own
moments in the walkthrough. Slot these into the existing arc as
described:

Open with the morning brief (slot before Beat 1)

Before walking the Top items, point at the italic 3-5 sentence brief
directly under \"Good morning, Steve.\" Read whichever sentence lands
hardest aloud. Then say:

\"That paragraph isn\'t a template. Claude wrote it this morning,
specifically for me, looking at my top items today. Different briefing,
different brief - Sarah\'s opens by telling her to call her Wells
contact today; Jason\'s opens with the Genius Sports / Legend
competitive overlap. Same source data, four different analyst notes.\"

This is the strongest \"this is intelligence, not aggregation\" beat in
the demo. Don\'t skip it.

Beat 4 update - Ask synthesis is the moment

When you click Ask, type \"competitor moves in AI\" - a phrase no item
in the data literally contains. Hit Enter. Two things happen:

\(1\) The result list returns items about Anthropic / Genius Sports /
Relo Metrics ranked by similarity, not keyword - the semantic search
works.

\(2\) Above the results, a 2-paragraph synthesis appears in italic with
an accent stripe. Read it aloud. It interprets the matched items as a
coherent story - \"the dominant signal is X\", \"two items deserve
attention\", \"the rest is context, skip\", and a \"Watch this:\" line
if a real ongoing thread exists.

\"This is the part that\'s actually new. The keyword search was v0.1;
this is meaning-based retrieval plus an analyst-layer synthesis on top.
Type any phrase - even something the items don\'t literally contain -
and the model interprets the matched set for you. Skip the cards, read
the synthesis, decide what to open.\"

Setup change - login gate

The persona switcher in the header is gone. To switch personas during
the demo: click \"Sign Out\" in the top-right of the header, then on the
login screen click the quick-login card for the next persona. Demo creds
are visible on the login page itself so there\'s no fumbling - username
is the persona name, password is name+2026 (e.g. steve2026).

When narrating the switch, lean into it: \"I\'ll sign out, log back in
as Dave - same app, but the briefing now belongs to Dave.\" That\'s a
cleaner UX moment than the dropdown was.

Late-May 2026 update --- Sales Intel + Deal Ops beats

Five new beats for the demo arc. Slot them into the existing walkthrough
as described:

Beat 2.5 --- Account chips (slot after Top Items)

After walking the morning brief and the top items, point at the cyan
account chips on a card. Say:

\"Every card now shows which public companies DeepIntel pulled out of
the headline. This is the sales-tool layer Dave asked about ---
company-level only, no contact info, per Steve\'s privacy concern. Wells
Fargo lights up here, PGA TOUR there, AWS on the Bundesliga deal.
Companies, not people.\"

Beat 2.6 --- \"Recommended for X\" + the owner-correction loop

Find a card with a gold \"RECOMMENDED FOR X\" badge that names a persona
other than yours. Click the badge. The popover opens. Pick a different
persona. The badge flips to emerald with a checkmark and \"(corrected)\"
appended. Say:

\"This is the part that I want to spend a beat on. Dave said in our last
meeting: make the tool more proactive --- have it learn which team
member is right for which deal. That\'s exactly what this is. I just
told the system Sarah owns Wells Fargo, not Dave. From the next cron
forward, every Wells Fargo card routes to Sarah. The system gets smarter
as we use it. No HubSpot needed --- though when Dave gives me HubSpot
access, that becomes the seed signal instead of the heuristic.\"

This is the strongest \"learning system, not a static rule book\" beat
in the demo. Don\'t skip it.

Beat 3.5 --- Sports Tech Investments filter

Open the Team Feed. Click the lime SPORTS TECH INVESTMENTS chip. The
feed reshuffles to investment-only items. Say:

\"Dave asked for sports-tech investment connectivity in the last
meeting. This is that. New source category, dedicated chip, real items
today --- DAZN acquiring ViewLift, Diamond Kinetics raising \$12M,
SportVot Series A. Steve\'s briefing weights this at 0.95, Jason\'s at
0.9, Sarah\'s at 0.3 --- different priority by role.\"

Beat 5 --- DEAL OPS tab (NEW arc segment)

Click the DEAL OPS tab. The three panels load. Walk the Upcoming
Renewals first. Pick the AAA NASCAR deal showing \"renewal in N days.\"
Say:

\"Dave asked for six-month renewal alerts in the last meeting --- this
is that, plus the dashboard around it. AAA NASCAR ends October 15; the
system generated a renewal task for Dave 180 days out. If the task ages
past 14 days without a follow-up, it shows in Escalations. If due_date
passes, it shows in Overdue. Click Mark Followed Up --- the system
records the touch and resets the aging clock. Daily cron at 09:00 UTC
drives the whole thing.\"

Note for the room: the demo deals are public-knowledge sponsorship facts
with plausible end dates. Real renewals from HubSpot once Dave provides
workspace access.

Setup change --- security posture

If anyone asks about security before HubSpot lands real CRM data ---
Steve specifically called this out --- point at the RLS hardening. Every
database table is now service-role-only by default. Anon and public
roles are denied at the database layer, so even if the API has a bug
that exposed the anon key, no data leaks. \"Defense in depth before
HubSpot\" was Steve\'s literal phrase; this is what satisfies it.
