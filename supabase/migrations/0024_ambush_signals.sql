-- 0024_ambush_signals.sql
-- Ambush Radar AR-1: persist the competitor/ambush surface.
-- Two tables, RLS service-role-only, seeded from the CATEGORIES const in
-- src/components/AmbushRadar.tsx so the surface is populated on first load.
-- Read path is service-role via /api/ambush/signals. Human-gate writes and
-- live source feeds land in AR-2 / AR-3.

create extension if not exists pgcrypto;

create table if not exists ambush_categories (
  id            text primary key,               -- 'payments' | 'apparel' | 'beer'
  label         text not null,
  property      text not null,
  official      text not null,
  headline_num  text not null,
  headline_text text not null,
  bars          jsonb not null default '[]'::jsonb,   -- ScoreBar[]
  activation    jsonb not null default '{}'::jsonb,   -- Activation
  sort_order    int  not null default 0,
  created_at    timestamptz not null default now()
);

create table if not exists ambush_signals (
  id            uuid primary key default gen_random_uuid(),
  slug          text unique not null,           -- stable seed key, e.g. 'pay-mc'
  category_id   text not null references ambush_categories(id) on delete cascade,
  ambusher      text not null,
  official      text not null,
  grade         text not null check (grade in ('weak','strong','strongest')),
  confidence    numeric not null check (confidence >= 0 and confidence <= 1),
  usage_type    text not null default '',
  assets        text not null default '',
  geography     text not null default '',
  platform      text not null default '',
  headline      text not null,
  summary       text not null default '',
  reasoning     text not null default '',
  provenance    jsonb not null default '[]'::jsonb,   -- {channel,verified,note}[]
  corroboration text not null default '',
  calibration   text not null default '',
  review_state  text not null default 'pending'
                  check (review_state in ('pending','confirmed','dismissed')),
  reviewed_by_persona_id text,
  reviewed_at   timestamptz,
  sort_order    int  not null default 0,
  created_at    timestamptz not null default now()
);

create index if not exists ambush_signals_category_idx
  on ambush_signals (category_id, sort_order);

-- RLS: service-role only. No anon/authenticated policies means only the
-- service_role key (server-side) reads/writes. Mirrors the other curated tables.
alter table ambush_categories enable row level security;
alter table ambush_signals    enable row level security;

-- ---- Seed (idempotent) -----------------------------------------------------
insert into ambush_categories (
  id, label, property, official, headline_num, headline_text,
  bars, activation, sort_order
)
values
  (
    'payments',
    'PAYMENTS',
    'FIFA World Cup 2026',
    'Visa',
    '12.9%',
    $seed$share of voice captured by a single non-sponsor (SoFi), more than many actual sponsors$seed$,
    $json$[
      {"label":"Visa, official, global exclusive rights","value":"Rights held","widthPct":23,"side":"official"},
      {"label":"SoFi, non-sponsor","value":"12.9% share of voice","widthPct":100,"side":"ambusher"},
      {"label":"PayPal, non-sponsor","value":"#1 engagement of all payment brands","widthPct":84,"side":"ambusher"}
    ]$json$::jsonb,
    $json${
      "headline":"Visa, Bank of America World Cup sweepstakes + cashless stadiums",
      "assets":"Auto-entry on every qualifying BofA Visa purchase (Mar 20–Apr 20, 2026, no minimum, no registration), mail-in path; hospitality-package prizes. Visa-only acceptance in stadiums and fan zones.",
      "landing":"Strong distribution and clean rights, but out-shouted: a non-sponsor took 12.9% of the conversation. Distribution is winning; share of voice is not.",
      "quality":"diluted"
    }$json$::jsonb,
    0
  ),
  (
    'apparel',
    'APPAREL',
    'FIFA World Cup',
    'Adidas',
    '30% vs 14%',
    $seed$Nike, a non-sponsor, took 30.2% of online buzz vs Adidas's 14.4% (Nielsen, 2010)$seed$,
    $json$[
      {"label":"Adidas, official partner since 1970","value":"14.4% online buzz","widthPct":48,"side":"official"},
      {"label":"Nike, non-sponsor","value":"30.2% online buzz","widthPct":100,"side":"ambusher"}
    ]$json$::jsonb,
    $json${
      "headline":"Adidas, match ball, referee kits, national-team outfitting",
      "assets":"Category-exclusive apparel and match-ball rights; roughly $351M for the 2010 and 2014 tournaments.",
      "landing":"Owns the pitch but not the feed. Adidas's assets are on every field, yet a non-sponsor takes double the online buzz. The gap is creative and cultural, not rights.",
      "quality":"at_risk"
    }$json$::jsonb,
    1
  ),
  (
    'beer',
    'BEER',
    'FIFA World Cup',
    'Budweiser',
    '+558%',
    $seed$Bavaria, a non-sponsor, beat official sponsor Budweiser in peak buzz by 558% off one stadium stunt$seed$,
    $json$[
      {"label":"Budweiser, official beer since 1986","value":"Official rights held","widthPct":16,"side":"official"},
      {"label":"Bavaria, non-sponsor","value":"+558% peak buzz · +371% across tournament","widthPct":97,"side":"ambusher"}
    ]$json$::jsonb,
    $json${
      "headline":"Budweiser, official beer category of the men's World Cup",
      "assets":"Category exclusivity held continuously since 1986.",
      "landing":"Longest-held rights in the set, yet the most lopsided loss of voice. A single guerrilla stunt erased decades of category ownership in the conversation. The strongest case for real-time monitoring.",
      "quality":"at_risk"
    }$json$::jsonb,
    2
  )
on conflict (id) do nothing;

insert into ambush_signals (
  slug, category_id, ambusher, official, grade, confidence, usage_type,
  assets, geography, platform, headline, summary, reasoning, provenance,
  corroboration, calibration, review_state, sort_order
)
values
  (
    'pay-mc',
    'payments',
    'Mastercard',
    'Visa',
    'strongest',
    0.91,
    $seed$Decentralized, country-by-country bank spend-race$seed$,
    $seed$Ultra-luxury 'attend the World Cup' travel packages, trophy imagery on partner-bank sites$seed$,
    $seed$MENA, LatAm, Saudi Arabia, deliberately not the US$seed$,
    $seed$Retail-bank co-marketing, digital, email$seed$,
    $seed$Mastercard drives World Cup spend-races through local banks without ever printing 'FIFA'$seed$,
    $seed$Acting as silent infrastructure and luxury-travel supplier behind local banks (Riad Bank in Saudi Arabia, and MENA / LatAm partners), Mastercard runs high-velocity spend-to-win campaigns tied to the World Cup while keeping its own materials IP-free.$seed$,
    $seed$This is the strongest ambush pattern: sustained, coordinated, and legally shielded. The same spend-to-win creative appears across multiple partner banks in multiple markets, all connecting Mastercard to the World Cup in fans' minds, while Mastercard's own materials never use a FIFA mark. The 'Priceless Surprises' fine print even excludes Bank of America Mastercard transactions to avoid conflict with Visa's official partner. Confusion about official-partner status is the intent, and it is achieved without IP infringement.$seed$,
    $json$[
      {"channel":"Riad Bank campaign site (Saudi Arabia)","verified":true,"note":"Partner-bank owned page; spend-to-win race, trophy image shown"},
      {"channel":"Mastercard 'Priceless Surprises' terms","verified":true,"note":"Fine print excludes BofA-Mastercard transactions"},
      {"channel":"Cross-market partner-bank pages (MENA / LatAm)","verified":true,"note":"Same creative pattern, multiple banks"}
    ]$json$::jsonb,
    $seed$Same creative across 4+ partner banks in 3+ markets, sustained over the campaign window. Not a single post.$seed$,
    $seed$Confirmed pattern reinforces the 'decentralized bank spend-race' classifier for future payment-category monitoring.$seed$,
    'confirmed',
    0
  ),
  (
    'pay-sofi',
    'payments',
    'SoFi',
    'Visa',
    'strong',
    0.78,
    $seed$Controversy plus influencer amplification$seed$,
    $seed$Stadium-debranding story, influencer coverage$seed$,
    $seed$US (Los Angeles)$seed$,
    $seed$News, social$seed$,
    $seed$SoFi captures 12.9% share of voice off a stadium-debranding controversy$seed$,
    $seed$A non-sponsor, SoFi captured 12.9% share of voice among non-official brands during the tournament window, off the controversy of its stadium being debranded for the event.$seed$,
    $seed$Graded strong, not strongest: the share-of-voice capture is real and corroborated across news and social, but it is event-driven (a single controversy) rather than a sustained, brand-orchestrated multi-market campaign. The signal is clearly brand-associated and newsworthy, so confidence is high, but the pattern is narrower than Mastercard's.$seed$,
    $json$[
      {"channel":"CARMA share-of-voice report","verified":true,"note":"12.9% SoV among non-official brands"},
      {"channel":"National sports-business press","verified":true,"note":"Debranding widely covered"}
    ]$json$::jsonb,
    $seed$Multiple independent outlets plus measured SoV. Corroborated, but single-event in origin.$seed$,
    $seed$Tuned the classifier to weight measured SoV alongside campaign breadth, so event-driven spikes grade strong not strongest.$seed$,
    'confirmed',
    1
  ),
  (
    'pay-paypal',
    'payments',
    'PayPal',
    'Visa',
    'strong',
    0.72,
    $seed$Platform-led and monetization-led social presence$seed$,
    $seed$Creator donations, payment options, ticket-price chatter$seed$,
    $seed$US-centric social$seed$,
    $seed$Social and influencer$seed$,
    $seed$PayPal posts the highest World Cup 2026 engagement of any payment brand, as a non-sponsor$seed$,
    $seed$PayPal led all payment brands in World Cup 2026 engagement without holding any official rights, through platform-native social presence and creator activity.$seed$,
    $seed$Graded strong: engagement leadership among payment brands is a meaningful mindshare signal, but the activity is organic and platform-native rather than a deceptive claim of official status. It belongs on the landscape as competitive pressure; it is not an accusation of infringement.$seed$,
    $json$[
      {"channel":"Engagement analytics (payment-brand set)","verified":true,"note":"Highest engagement of category"},
      {"channel":"PayPal verified social handles","verified":true,"note":"Brand-owned posts"}
    ]$json$::jsonb,
    $seed$Sustained engagement lead over the window across brand-owned channels.$seed$,
    $seed$Flags the distinction between organic engagement pressure and status-confusion ambush for reviewer tuning.$seed$,
    'pending',
    2
  ),
  (
    'app-nike',
    'apparel',
    'Nike',
    'Adidas',
    'strongest',
    0.88,
    $seed$Athlete-led and culture-led creative, never touching FIFA or World Cup marks$seed$,
    $seed$Blockbuster films and star campaigns ('Write the Future' in 2010; a 2026 celebrity-and-stars ad)$seed$,
    $seed$Global, digital-first$seed$,
    $seed$YouTube, social, broadcast film, athlete channels$seed$,
    $seed$Nike out-buzzes official partner Adidas 2-to-1 with athlete films and no FIFA rights$seed$,
    $seed$Nike holds no World Cup rights and puts its logo nowhere near the pitch, yet wins the conversation: 30.2% vs 14.4% online buzz in 2010, and 70M+ vs ~7M ad views for 2026.$seed$,
    $seed$The archetypal strongest ambush. Nike never uses a FIFA or World Cup mark, so there is zero IP infringement, yet its timing, athlete roster, and cultural creative capture more World Cup mindshare than the brand that paid for official rights. This is the pure form of the pattern Steve wants measured: exclusivity bought, mindshare lost.$seed$,
    $json$[
      {"channel":"Nike verified YouTube / brand channels","verified":true,"note":"'Write the Future', 2026 ad, brand-owned uploads"},
      {"channel":"Nielsen online-buzz study (2010)","verified":true,"note":"30.2% vs 14.4%"},
      {"channel":"2026 ad view counts","verified":true,"note":"70M+ vs ~7M"}
    ]$json$::jsonb,
    $seed$Two independent tournaments, measured by third parties, same directional result. Highly corroborated.$seed$,
    $seed$Anchors the 'athlete/culture creative, no marks' template as the strongest-grade exemplar for apparel.$seed$,
    'confirmed',
    0
  ),
  (
    'app-puma',
    'apparel',
    'Puma',
    'Adidas',
    'weak',
    0.54,
    $seed$National-team and athlete deals$seed$,
    $seed$Kit and boot sponsorships, player-level visibility$seed$,
    $seed$Global, team-dependent$seed$,
    $seed$On-pitch via team deals, athlete social$seed$,
    $seed$Puma rides national-team and athlete deals into World Cup visibility$seed$,
    $seed$A secondary apparel ambusher, Puma gains World Cup-adjacent visibility through national-team outfitting and athlete deals rather than any FIFA relationship.$seed$,
    $seed$Graded weak: the visibility is real but diffuse and largely legitimate (team-level sponsorships teams are free to sign). It belongs on the landscape for completeness and trend-watching, but it is not a status-confusion play and would not warrant a named-ambush flag on its own.$seed$,
    $json$[
      {"channel":"National-team kit deals (public)","verified":true,"note":"Legitimate team sponsorships"},
      {"channel":"Athlete social channels","verified":false,"note":"Player-driven, not brand-orchestrated"}
    ]$json$::jsonb,
    $seed$Diffuse; no single coordinated campaign. Logged as trend, not accusation.$seed$,
    $seed$Keeps a low-grade floor so legitimate team deals are not over-flagged as ambush.$seed$,
    'pending',
    1
  ),
  (
    'beer-bavaria',
    'beer',
    'Bavaria',
    'Budweiser',
    'strongest',
    0.85,
    $seed$Guerrilla, experiential stadium stunts$seed$,
    $seed$The orange 'Dutch Dress' worn by 36 women at the 2010 Holland match; orange lederhosen at 2006$seed$,
    $seed$In-stadium at Netherlands matches, amplified globally online$seed$,
    $seed$Live-event guerrilla plus PR and the blogosphere$seed$,
    $seed$Bavaria's orange-dress stunt beats official sponsor Budweiser by 558% in peak buzz$seed$,
    $seed$Dutch brewery Bavaria, a non-sponsor, out-buzzed official beer sponsor Budweiser by 558% at peak (371% across the tournament) off a single in-stadium stunt, and FIFA filed a civil case in response.$seed$,
    $seed$Strongest-grade, and a useful edge case: the buzz advantage is enormous and clearly brand-orchestrated (the dress ships free with Bavaria packs in Holland), so it is a textbook ambush. It also shows the enforcement dimension the product serves, FIFA's civil case is the downstream action a property takes once the signal is confirmed.$seed$,
    $json$[
      {"channel":"In-stadium event footage (2010 NL match)","verified":true,"note":"36 women in branded orange dresses"},
      {"channel":"Bavaria retail packs (Holland)","verified":true,"note":"Dress ships free with packs, brand-orchestrated"},
      {"channel":"FIFA civil filing","verified":true,"note":"Enforcement response on record"}
    ]$json$::jsonb,
    $seed$Physical stunt + retail tie-in + legal record + global press. Very strongly corroborated.$seed$,
    $seed$Confirms guerrilla-stunt template and links confirmed ambush to a property enforcement action.$seed$,
    'confirmed',
    0
  )
on conflict (slug) do nothing;
