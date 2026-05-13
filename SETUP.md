# DeepIntel — Step-by-Step Setup

This is the verbose version of the README quickstart. ~30 minutes end-to-end including Supabase setup and first deploy.

## Prerequisites

- Node.js 20+ (`node -v` to check)
- A free Supabase account (supabase.com)
- A free Vercel account (vercel.com) for deployment
- An Anthropic API key (console.anthropic.com — pay-as-you-go, ~$0.003 per item processed)

## Step 1 — Install local dependencies

```bash
cd deepintel-app
npm install
```

## Step 2 — Create Supabase project

1. Go to supabase.com → New Project.
2. Pick a name (`deepintel`), region, and database password. Save the password.
3. Wait ~2 minutes for the project to provision.
4. In the project dashboard, go to **SQL Editor → New Query**.
5. Run every migration in `supabase/migrations/` in order, from `0001_init.sql` through `0016_approve_strategy_version.sql`. Open each file, copy the contents into a new SQL query, and run. The migrations layer the base schema (items, profiles, briefings, feedback, audit_log) then add the per-persona action map, pgvector, morning brief, sales/deal-ops schema, RLS hardening, owner-override loop, Comms History, Oversight Flags, Regenerated Artifacts archive, and the versioned Strategy.md table + approval RPC. The app will not function with only `0001` — every layer above the briefing feed depends on later migrations.
6. Go to **Settings → API**. Copy:
   - Project URL (looks like `https://xxx.supabase.co`)
   - `anon` public key
   - `service_role` secret key (under "Service role key — secret")

## Step 3 — Get an Anthropic API key

1. console.anthropic.com → sign in.
2. **API Keys → Create Key**. Copy it once — you won't see it again.
3. Add a small spend cap initially ($25/mo is plenty for the prototype).

## Step 4 — Configure environment

```bash
cp .env.example .env.local
```

Open `.env.local` and fill in:

```env
NEXT_PUBLIC_SUPABASE_URL=https://xxx.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=eyJhbGc...
SUPABASE_SERVICE_ROLE_KEY=eyJhbGc...
ANTHROPIC_API_KEY=sk-ant-...
CRON_SECRET=any_random_string_you_choose
```

The `CRON_SECRET` is for Vercel Cron auth — pick something random and save it.

## Step 5 — Run locally

```bash
npm run dev
```

Open http://localhost:3000.

You'll see the empty DeepIntel UI with the four-persona switcher.

## Step 6 — Seed first batch

```bash
curl http://localhost:3000/api/cron/refresh-sources \
  -H "Authorization: Bearer YOUR_CRON_SECRET"
```

This:
- Pulls Google News RSS for ~20 SportsBiz-relevant queries (Wells Fargo + sponsorship, etc.)
- Pulls SEC EDGAR for the 6 anchor sponsors' recent filings
- Pulls Federal Register for FTC/sports-betting/NIL regulatory news
- Pulls Reddit, PR Newswire, HackerNews, and the Sports Tech Investments tracker
- Sends each item to Claude for scoring
- Writes everything to Supabase

Takes 1–3 minutes for first run. Subsequent runs only process *new* items.

Refresh the browser. Items appear in My Briefing and Team Feed.

## Step 7 — Deploy to Vercel

### Option A: Vercel CLI

```bash
npm install -g vercel
vercel
# Follow prompts. When asked about env vars, paste the same ones from .env.local
```

### Option B: GitHub + Vercel auto-deploy (recommended)

```bash
git init
git add .
git commit -m "Initial DeepIntel prototype"
# Create a new private repo on github.com
git remote add origin https://github.com/YOUR_USER/deepintel-app.git
git push -u origin main
```

Then in Vercel:
1. **Add New Project → Import** your GitHub repo.
2. **Environment Variables**: paste in everything from `.env.local`.
3. Deploy.

The two crons in `vercel.json` activate automatically once deployed: source refresh every 4 hours (`0 */4 * * *`), deal-maintenance daily at 09:00 UTC (`0 9 * * *`).

## Step 8 — Custom domain (optional)

In Vercel project → **Domains** → Add → enter `deepintel.yourdomain.com` (or whatever subdomain you have access to). Vercel will tell you the CNAME record to add at your DNS provider.

## Step 9 — Verify cron

After deploy, in Vercel project → **Crons** tab. You should see two entries: `/api/cron/refresh-sources` scheduled every 4 hours and `/api/cron/deals-maintenance` scheduled daily at 09:00 UTC. Manually trigger the refresh once to seed prod:

```bash
curl https://deepintel.yourdomain.com/api/cron/refresh-sources \
  -H "Authorization: Bearer YOUR_CRON_SECRET"
```

## Troubleshooting

**"Invalid API key" from Anthropic**
Double-check no whitespace in `ANTHROPIC_API_KEY`.

**Empty briefing after first cron run**
Check Vercel function logs for the cron route — most likely a feed parse error. Logs are at Vercel → project → Logs → Functions.

**Supabase "permission denied"**
You're probably using the anon key where you need the service_role key. The cron route uses service_role; the frontend uses anon.

**Claude API rate-limited**
Spread the cron over more time. Edit `vercel.json` to run at minute 0, 15, 30, 45 if needed. Or batch source-agent calls in `src/app/api/cron/refresh-sources/route.ts`.

## Next steps

Once you've got it running, see the **What's coming in v0.2** section in `README.md`. The Strategic Revenue Engine (Orders 1–3) is already live in v0.1 — the v0.2 priorities are real email send via Gmail API, response / outcome tracking, HubSpot CRM integration, investor-side replication, real-time alerts, and Goose orchestration.
