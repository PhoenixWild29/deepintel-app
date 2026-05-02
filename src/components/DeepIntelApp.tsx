"use client";

import { useEffect, useState } from "react";

const PERSONAS = [
  { id: "steve",  name: "Steve Feuerstein",  role: "Founder / CEO",                   initials: "SF", color: "bg-indigo-700" },
  { id: "dave",   name: "Dave Whorton",      role: "CMO / Founding Partner",          initials: "DW", color: "bg-emerald-700" },
  { id: "sarah",  name: "Sarah Chen",        role: "Account Manager — Wells Fargo",   initials: "SC", color: "bg-amber-600" },
  { id: "jason",  name: "Jason Sroka",       role: "Chief AI Officer",                initials: "JS", color: "bg-rose-600" },
];

const SOURCES: Record<string, { label: string; color: string; chip: string }> = {
  capital:    { label: "Capital / M&A",       color: "bg-slate-700",   chip: "bg-slate-100 text-slate-800 border-slate-300" },
  client:     { label: "Client News",         color: "bg-indigo-700",  chip: "bg-indigo-50 text-indigo-800 border-indigo-200" },
  deals:      { label: "Sponsorship Deals",   color: "bg-amber-600",   chip: "bg-amber-50 text-amber-900 border-amber-200" },
  competitor: { label: "Competitor Intel",    color: "bg-rose-700",    chip: "bg-rose-50 text-rose-800 border-rose-200" },
  property:   { label: "Property / League",   color: "bg-teal-700",    chip: "bg-teal-50 text-teal-800 border-teal-200" },
  athlete:    { label: "NIL / Athletes",      color: "bg-purple-700",  chip: "bg-purple-50 text-purple-800 border-purple-200" },
  regulatory: { label: "Regulatory",          color: "bg-orange-700",  chip: "bg-orange-50 text-orange-900 border-orange-200" },
  safety:     { label: "Brand Safety",        color: "bg-red-700",     chip: "bg-red-50 text-red-800 border-red-200" },
  internal:   { label: "Internal Signal",     color: "bg-emerald-700", chip: "bg-emerald-50 text-emerald-800 border-emerald-200" },
  news:       { label: "Sports News",         color: "bg-sky-700",     chip: "bg-sky-50 text-sky-800 border-sky-200" },
};

const SEVERITY: Record<string, { label: string; dot: string; ring: string }> = {
  critical: { label: "Critical", dot: "bg-red-500",     ring: "ring-red-300" },
  high:     { label: "High",     dot: "bg-orange-500",  ring: "ring-orange-300" },
  medium:   { label: "Medium",   dot: "bg-amber-500",   ring: "ring-amber-300" },
  low:      { label: "Low",      dot: "bg-emerald-500", ring: "ring-emerald-300" },
};

interface Item {
  id: string;
  source: string;
  source_category: string;
  source_name: string;
  url: string;
  headline: string;
  ai_summary: string;
  ai_actions: Record<string, string>;
  severity: string;
  persona_relevance: string[];
  tags: string[];
  published_at: string;
}

interface BriefingResponse {
  user: { id: string; name: string; role: string };
  generated_at: string;
  top_three: Item[];
  sections: Record<string, Item[]>;
  total_items: number;
}

function timeAgo(iso: string): string {
  const ms = Date.now() - new Date(iso).getTime();
  const m = Math.floor(ms / 60000);
  if (m < 60) return `${m} min ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} hr ago`;
  const d = Math.floor(h / 24);
  return `${d}d ago`;
}

function SourceBadge({ source }: { source: string }) {
  const s = SOURCES[source] || SOURCES.news;
  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium border ${s.chip}`}>
      <span className={`w-1.5 h-1.5 rounded-full ${s.color} mr-1.5`}></span>
      {s.label}
    </span>
  );
}

function SeverityDot({ sev }: { sev: string }) {
  const s = SEVERITY[sev] || SEVERITY.low;
  return (
    <span className="inline-flex items-center text-xs font-medium text-slate-600">
      <span className={`w-2 h-2 rounded-full ${s.dot} mr-1.5 ring-2 ${s.ring}`}></span>
      {s.label}
    </span>
  );
}

function ItemCard({ item, compact = false, onFeedback, viewerPersona }: { item: Item; compact?: boolean; onFeedback?: (action: string) => void; viewerPersona?: string }) {
  const [expanded, setExpanded] = useState(false);
  // Pick which persona's action to display:
  //  - if a viewerPersona is set (My Briefing), prefer their action
  //  - else fall back to the primary persona's action (first in persona_relevance)
  //  - else fall back to any action present
  // When the displayed action is for someone OTHER than the viewer, show a
  // "Recommended action for <name>" label so the attribution is clear.
  const actions = item.ai_actions || {};
  const primaryPersonaId = item.persona_relevance?.[0];
  const fallbackPersonaId = primaryPersonaId && actions[primaryPersonaId] ? primaryPersonaId : Object.keys(actions)[0];
  const displayPersonaId = viewerPersona && actions[viewerPersona] ? viewerPersona : fallbackPersonaId;
  const displayAction = displayPersonaId ? actions[displayPersonaId] : "";
  const showAttributionLabel = displayPersonaId && (!viewerPersona || displayPersonaId !== viewerPersona);
  const attributionName = displayPersonaId ? PERSONAS.find((p) => p.id === displayPersonaId)?.name.split(" ")[0] : null;
  return (
    <div className={`bg-white border border-slate-200 rounded-xl p-4 hover:shadow-md transition-shadow ${item.severity === "critical" ? "ring-1 ring-red-200" : ""}`}>
      <div className="flex items-center gap-2 flex-wrap mb-2">
        <SourceBadge source={item.source_category} />
        <SeverityDot sev={item.severity} />
        <span className="text-xs text-slate-400">·</span>
        <span className="text-xs text-slate-500">{timeAgo(item.published_at)}</span>
        <span className="text-xs text-slate-400">·</span>
        <span className="text-xs text-slate-500">{item.source_name}</span>
      </div>
      <h3 className="font-semibold text-slate-900 leading-snug mb-1.5">
        {item.url ? (
          <a href={item.url} target="_blank" rel="noopener noreferrer" className="hover:underline">{item.headline}</a>
        ) : item.headline}
      </h3>
      <p className="text-sm text-slate-600 leading-relaxed mb-2">{item.ai_summary}</p>
      {(expanded || !compact) && displayAction && (
        <div className="mt-3 bg-slate-50 border border-slate-200 rounded-lg p-3">
          <div className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-1">
            {showAttributionLabel && attributionName ? `Recommended action for ${attributionName}` : "Recommended action"}
          </div>
          <div className="text-sm text-slate-800">{displayAction}</div>
        </div>
      )}
      <div className="flex items-center gap-2 mt-3 flex-wrap">
        {(item.tags || []).slice(0, 5).map((t) => (
          <span key={t} className="text-xs text-slate-500 bg-slate-100 px-2 py-0.5 rounded">#{t}</span>
        ))}
      </div>
      <div className="flex items-center justify-between mt-3 pt-3 border-t border-slate-100">
        <div className="text-xs text-slate-500">
          For: {(item.persona_relevance || []).map((p) => PERSONAS.find((x) => x.id === p)?.name.split(" ")[0]).filter(Boolean).join(", ") || "team"}
        </div>
        <div className="flex items-center gap-1">
          {compact && (
            <button onClick={() => setExpanded(!expanded)} className="text-xs px-2 py-1 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded">
              {expanded ? "Hide action" : "Show action"}
            </button>
          )}
          <button onClick={() => onFeedback?.("thumbs_up")} className="text-xs px-2 py-1 text-slate-500 hover:text-emerald-700 hover:bg-emerald-50 rounded">👍</button>
          <button onClick={() => onFeedback?.("thumbs_down")} className="text-xs px-2 py-1 text-slate-500 hover:text-red-700 hover:bg-red-50 rounded">👎</button>
          <button onClick={() => onFeedback?.("save")} className="text-xs px-2 py-1 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded">Save</button>
        </div>
      </div>
    </div>
  );
}

function PersonaSwitcher({ personaId, setPersonaId }: { personaId: string; setPersonaId: (s: string) => void }) {
  return (
    <div className="flex items-center gap-2 flex-wrap">
      <span className="text-xs uppercase tracking-wider text-slate-400 mr-1">Viewing as</span>
      {PERSONAS.map((p) => (
        <button key={p.id} onClick={() => setPersonaId(p.id)}
          className={`flex items-center space-x-2 px-3 py-1.5 rounded-lg transition-all ${personaId === p.id ? "bg-white text-slate-900 shadow-sm ring-1 ring-slate-200" : "text-slate-300 hover:text-white hover:bg-slate-800"}`}>
          <span className={`w-7 h-7 rounded-full ${p.color} text-white text-xs font-bold flex items-center justify-center`}>{p.initials}</span>
          <div className="text-left">
            <div className="text-xs font-semibold leading-tight">{p.name.split(" ")[0]}</div>
            <div className={`text-[10px] leading-tight ${personaId === p.id ? "text-slate-500" : "text-slate-400"}`}>{p.role.split(" / ")[0].split(" — ")[0]}</div>
          </div>
        </button>
      ))}
    </div>
  );
}

function MyBriefing({ personaId }: { personaId: string }) {
  const [data, setData] = useState<BriefingResponse | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    fetch(`/api/briefing/${personaId}`)
      .then((r) => r.json())
      .then((j) => { setData(j); setLoading(false); })
      .catch(() => setLoading(false));
  }, [personaId]);

  const sendFeedback = (item_id: string, action: string) => {
    fetch("/api/feedback", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ user_id: personaId, item_id, action }),
    }).catch(() => {});
  };

  if (loading) return <div className="text-center py-12 text-slate-500">Loading briefing…</div>;
  if (!data || !data.user) return <div className="text-center py-12 text-slate-500">No briefing yet. Run the cron to fetch sources.</div>;

  const sectionKeys = Object.keys(data.sections || {}).sort(
    (a, b) => Object.keys(SOURCES).indexOf(a) - Object.keys(SOURCES).indexOf(b)
  );

  return (
    <div className="space-y-8">
      <div className="bg-gradient-to-br from-indigo-700 to-indigo-900 text-white rounded-2xl p-6 shadow-lg">
        <div className="text-sm font-medium text-indigo-200 mb-1">{new Date().toLocaleString("en-US", { weekday: "long", month: "long", day: "numeric" })}</div>
        <h1 className="text-2xl font-bold mb-1">Good morning, {data.user.name.split(" ")[0]}.</h1>
        <p className="text-indigo-200 leading-relaxed">
          {data.total_items > 0
            ? `Your DeepIntel briefing is ready. ${data.top_three?.length || 0} top items today, drawn from ${sectionKeys.length + 1} source streams.`
            : "No new items above your threshold. We'll keep watching."}
        </p>
      </div>

      {(data.top_three || []).length > 0 && (
        <div>
          <h2 className="text-sm font-bold uppercase tracking-wider text-slate-500 mb-3">Top to act on today</h2>
          <div className="space-y-3">
            {data.top_three.map((it: Item) => (
              <ItemCard key={it.id} item={it} compact={false} viewerPersona={personaId} onFeedback={(a) => sendFeedback(it.id, a)} />
            ))}
          </div>
        </div>
      )}

      {sectionKeys.map((k) => (
        <div key={k}>
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-bold uppercase tracking-wider text-slate-500">{SOURCES[k]?.label || k}</h2>
            <span className="text-xs text-slate-400">{data.sections[k].length} items</span>
          </div>
          <div className="space-y-3">
            {data.sections[k].map((it: Item) => (
              <ItemCard key={it.id} item={it} compact={true} viewerPersona={personaId} onFeedback={(a) => sendFeedback(it.id, a)} />
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

function TeamFeed() {
  const [items, setItems] = useState<Item[]>([]);
  const [filter, setFilter] = useState("all");
  const [sort, setSort] = useState("severity");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    const params = new URLSearchParams({ source: filter, sort });
    fetch(`/api/feed?${params}`)
      .then((r) => r.json())
      .then((j) => { setItems(j.items || []); setLoading(false); })
      .catch(() => setLoading(false));
  }, [filter, sort]);

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
        <div className="flex items-start justify-between mb-3">
          <div>
            <h1 className="text-2xl font-bold text-slate-900 mb-1">Team Intel Feed</h1>
            <p className="text-sm text-slate-600">Every signal across SportsBiz, in one place. {items.length} items in the last 72 hours.</p>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-xs text-slate-500">Sort:</span>
            <select value={sort} onChange={(e) => setSort(e.target.value)} className="text-xs border border-slate-300 rounded px-2 py-1 bg-white">
              <option value="severity">Highest severity</option>
              <option value="recent">Most recent</option>
            </select>
          </div>
        </div>
        <div className="flex items-center gap-2 flex-wrap pt-2 border-t border-slate-100">
          <button onClick={() => setFilter("all")}
            className={`text-xs px-3 py-1.5 rounded-full border transition-all ${filter === "all" ? "bg-slate-900 text-white border-slate-900" : "bg-white text-slate-600 border-slate-300 hover:border-slate-400"}`}>
            All sources
          </button>
          {Object.entries(SOURCES).map(([k, v]) => (
            <button key={k} onClick={() => setFilter(k)}
              className={`inline-flex items-center text-xs px-3 py-1.5 rounded-full border transition-all ${filter === k ? "bg-slate-900 text-white border-slate-900" : "bg-white text-slate-600 border-slate-300 hover:border-slate-400"}`}>
              <span className={`w-1.5 h-1.5 rounded-full ${v.color} mr-1.5`}></span>
              {v.label}
            </button>
          ))}
        </div>
      </div>
      {loading ? <div className="text-center py-12 text-slate-500">Loading feed…</div>
        : items.length === 0 ? <div className="text-center py-12 text-slate-500">No items match. Try a different filter, or run the cron to fetch sources.</div>
        : <div className="space-y-3">{items.map((it) => <ItemCard key={it.id} item={it} compact={true} />)}</div>}
    </div>
  );
}

function Search() {
  const [q, setQ] = useState("");
  const [results, setResults] = useState<Item[]>([]);
  const [loading, setLoading] = useState(false);

  const run = async (query: string) => {
    setQ(query);
    if (!query.trim()) { setResults([]); return; }
    setLoading(true);
    try {
      const res = await fetch("/api/search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query }),
      });
      const j = await res.json();
      setResults(j.items || []);
    } finally { setLoading(false); }
  };

  const suggestions = [
    "Wells Fargo",
    "PGA",
    "NIL",
    "FTC",
    "competitor",
    "earnings",
  ];

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm">
        <h1 className="text-2xl font-bold text-slate-900 mb-1">Ask DeepIntel</h1>
        <p className="text-sm text-slate-600 mb-4">Search across every source agent. v0.1: keyword-based. Semantic search coming in v0.2.</p>
        <div className="relative">
          <input type="text" value={q} onChange={(e) => run(e.target.value)}
            placeholder="Ask anything about your accounts, the market, or your watchlist…"
            className="w-full px-4 py-3 text-base border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500" />
        </div>
        {!q && (
          <div className="mt-4">
            <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-2">Try</div>
            <div className="flex flex-wrap gap-2">
              {suggestions.map((s) => (
                <button key={s} onClick={() => run(s)}
                  className="text-xs px-3 py-1.5 rounded-full border border-slate-300 bg-slate-50 text-slate-700 hover:bg-slate-100">
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
      {q && (loading
        ? <div className="text-center py-12 text-slate-500">Searching…</div>
        : <div className="space-y-3">
            <div className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-1">{results.length} {results.length === 1 ? "result" : "results"}</div>
            {results.map((it) => <ItemCard key={it.id} item={it} compact={true} />)}
            {results.length === 0 && <div className="text-center py-12 text-slate-500">No matches.</div>}
          </div>)}
    </div>
  );
}

export default function DeepIntelApp() {
  const [personaId, setPersonaId] = useState("steve");
  const [view, setView] = useState("briefing");

  const VIEWS = [
    { id: "briefing", label: "My Briefing" },
    { id: "feed",     label: "Team Feed" },
    { id: "search",   label: "Ask" },
  ];

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="bg-slate-900 text-white sticky top-0 z-10 shadow-lg">
        <div className="max-w-7xl mx-auto px-6 py-3 flex items-center justify-between flex-wrap gap-3">
          <div className="flex items-center gap-8">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-lg bg-gradient-to-br from-indigo-500 to-indigo-700 flex items-center justify-center font-bold text-sm">DI</div>
              <div>
                <div className="font-bold text-lg leading-tight">DeepIntel</div>
                <div className="text-[10px] text-slate-400 leading-tight">SportsBiz · v0.1</div>
              </div>
            </div>
            <nav className="flex items-center gap-1">
              {VIEWS.map((v) => (
                <button key={v.id} onClick={() => setView(v.id)}
                  className={`px-3 py-1.5 rounded-lg text-sm font-medium transition-colors ${view === v.id ? "bg-white text-slate-900" : "text-slate-300 hover:bg-slate-800"}`}>
                  {v.label}
                </button>
              ))}
            </nav>
          </div>
          <PersonaSwitcher personaId={personaId} setPersonaId={setPersonaId} />
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-6 py-6">
        {view === "briefing" && <MyBriefing personaId={personaId} />}
        {view === "feed"     && <TeamFeed />}
        {view === "search"   && <Search />}
      </main>

      <footer className="max-w-7xl mx-auto px-6 py-8 text-center text-xs text-slate-400">
        DeepIntel v0.1 · Free public data sources · Reasoning by Claude · Built on the Block Goose + MCP architecture
      </footer>
    </div>
  );
}
