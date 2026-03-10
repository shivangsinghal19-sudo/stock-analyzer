import { useState, useEffect, useRef, useCallback } from "react";

// ── Claude API ────────────────────────────────────────────────────────────────
async function claudeSearch(prompt, maxTokens = 3000) {
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model: "claude-sonnet-4-20250514",
      max_tokens: maxTokens,
      tools: [{ type: "web_search_20250305", name: "web_search" }],
      messages: [{ role: "user", content: prompt }],
    }),
  });
  const data = await res.json();
  if (data.error) throw new Error(data.error.message);
  return data.content.filter(b => b.type === "text").map(b => b.text).join("");
}

function parseJSON(text) {
  const clean = text.replace(/```json|```/gi, "").trim();
  const arr = clean.match(/\[[\s\S]*\]/);
  if (arr) { try { return JSON.parse(arr[0]); } catch {} }
  const obj = clean.match(/\{[\s\S]*\}/);
  if (obj) { try { return JSON.parse(obj[0]); } catch {} }
  return null;
}

// ── Fetch news + sentiment + recommendation for a stock ──────────────────────
async function fetchStockIntel(symbol, name) {
  const prompt = `You are a senior equity research analyst. Search the web RIGHT NOW for the latest news about ${name} (ticker: ${symbol}) from the past 2 weeks.

Return a single raw JSON object (no markdown, no backticks) with these fields:

{
  "symbol": "${symbol}",
  "name": "${name}",
  "sector": "string (e.g. Technology, Energy, Pharma)",
  "exchange": "string (NSE/BSE/NASDAQ/NYSE/LSE etc)",
  "overallSentiment": "Bullish" | "Bearish" | "Neutral" | "Strongly Bullish" | "Strongly Bearish",
  "sentimentScore": number (0-100, 100 = most bullish),
  "recommendation": "Strong Buy" | "Buy" | "Hold" | "Sell" | "Strong Sell",
  "confidenceLevel": number (0-100),
  "analystConsensus": "string (1-2 sentence summary of what Wall Street / analysts are saying)",
  "keyThesis": "string (2-3 sentence investment thesis based on recent news)",
  "catalysts": ["string", "string", "string"] (top 3 upcoming catalysts or recent developments),
  "risks": ["string", "string"] (top 2 key risks),
  "timeHorizon": "Short-term (weeks)" | "Medium-term (months)" | "Long-term (1yr+)",
  "news": [
    {
      "headline": "string",
      "source": "string (e.g. Reuters, Bloomberg, ET Markets)",
      "publishedAt": "string (e.g. '2 hours ago', 'Yesterday', '3 days ago')",
      "sentiment": "positive" | "negative" | "neutral",
      "sentimentScore": number (0-100),
      "impact": "High" | "Medium" | "Low",
      "summary": "string (2 sentences explaining why this matters)",
      "tags": ["string"] (e.g. ["Earnings", "Guidance", "Regulatory"])
    }
  ] (exactly 6 news items, most recent first),
  "socialBuzz": {
    "trending": true | false,
    "buzz": "Low" | "Moderate" | "High" | "Very High",
    "narratives": ["string", "string"] (2 dominant narratives on social/financial media)
  },
  "insiderActivity": "Buying" | "Selling" | "Mixed" | "None reported",
  "institutionalTrend": "Increasing" | "Decreasing" | "Stable" | "Unknown"
}

IMPORTANT: Search the web for REAL, current news. Return ONLY the raw JSON object.`;

  const text = await claudeSearch(prompt, 4000);
  return parseJSON(text);
}

// ── Search for a stock ────────────────────────────────────────────────────────
async function searchStockQuery(query) {
  const prompt = `The user is searching for a stock: "${query}".

Find 1-5 matching publicly listed companies. Return a raw JSON array (no markdown):
[
  { "symbol": "TATAMOTORS.NS", "name": "Tata Motors Ltd", "exchange": "NSE", "sector": "Automotive" },
  ...
]

For Indian NSE stocks add .NS suffix, BSE add .BO. US stocks use plain ticker.
Return ONLY raw JSON array.`;
  const text = await claudeSearch(prompt, 1000);
  return parseJSON(text) || [];
}

// ── Fetch trending market overview ────────────────────────────────────────────
async function fetchMarketOverview() {
  const prompt = `Search the web right now for global stock market sentiment and major news today.

Return a raw JSON object:
{
  "globalSentiment": "Risk-On" | "Risk-Off" | "Mixed",
  "summary": "2-3 sentence summary of global markets right now",
  "topStories": [
    { "headline": "string", "market": "string (US/India/Europe/Asia)", "impact": "Bullish" | "Bearish" | "Neutral", "source": "string" }
  ] (5 items),
  "sectorMovers": [
    { "sector": "string", "trend": "Up" | "Down" | "Flat", "reason": "string" }
  ] (4 items),
  "watchOut": "string (1 key thing investors should watch today)"
}

Return ONLY raw JSON.`;
  const text = await claudeSearch(prompt, 2000);
  return parseJSON(text);
}

// ── Popular stocks ────────────────────────────────────────────────────────────
const POPULAR = [
  { symbol: "RELIANCE.NS", name: "Reliance Industries" },
  { symbol: "TCS.NS", name: "TCS" },
  { symbol: "HDFCBANK.NS", name: "HDFC Bank" },
  { symbol: "INFY.NS", name: "Infosys" },
  { symbol: "TATAMOTORS.NS", name: "Tata Motors" },
  { symbol: "ETERNAL.NS", name: "Eternal Ltd (Zomato)" },
  { symbol: "AAPL", name: "Apple" },
  { symbol: "NVDA", name: "NVIDIA" },
  { symbol: "TSLA", name: "Tesla" },
  { symbol: "META", name: "Meta" },
];

// ── Colors ────────────────────────────────────────────────────────────────────
const SENT_COLOR = {
  "Strongly Bullish": "#00ff88",
  "Bullish": "#4ade80",
  "Neutral": "#facc15",
  "Bearish": "#f87171",
  "Strongly Bearish": "#ff1744",
};
const REC_COLOR = {
  "Strong Buy": "#00ff88",
  "Buy": "#4ade80",
  "Hold": "#facc15",
  "Sell": "#f87171",
  "Strong Sell": "#ff1744",
};
const IMP_COLOR = { High: "#ff6b35", Medium: "#facc15", Low: "#94a3b8" };
const SNEWS_COLOR = { positive: "#4ade80", negative: "#f87171", neutral: "#facc15" };

// ── UI helpers ────────────────────────────────────────────────────────────────
function ScoreRing({ score, size = 72, color }) {
  const r = (size - 10) / 2, circ = 2 * Math.PI * r, dash = (score / 100) * circ;
  const c = color || (score >= 70 ? "#00ff88" : score >= 50 ? "#facc15" : "#f87171");
  return (
    <div style={{ position: "relative", width: size, height: size, flexShrink: 0 }}>
      <svg width={size} height={size} style={{ transform: "rotate(-90deg)" }}>
        <circle cx={size/2} cy={size/2} r={r} fill="none" stroke="rgba(255,255,255,0.06)" strokeWidth="5" />
        <circle cx={size/2} cy={size/2} r={r} fill="none" stroke={c} strokeWidth="5"
          strokeDasharray={`${dash} ${circ}`} strokeLinecap="round"
          style={{ filter: `drop-shadow(0 0 6px ${c}88)` }} />
      </svg>
      <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center" }}>
        <span style={{ fontSize: 16, fontWeight: 900, color: c, fontFamily: "monospace" }}>{score}</span>
      </div>
    </div>
  );
}

function Tag({ label, color, bg }) {
  return (
    <span style={{ display: "inline-block", fontSize: 9, fontWeight: 700, letterSpacing: 0.8,
      padding: "3px 8px", borderRadius: 4, background: bg || "rgba(255,255,255,0.06)",
      color: color || "rgba(255,255,255,0.5)", border: `1px solid ${color || "rgba(255,255,255,0.1)"}22`,
      textTransform: "uppercase", marginRight: 4, marginBottom: 4 }}>
      {label}
    </span>
  );
}

function Pulse({ color }) {
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 5, fontSize: 9,
      color, fontWeight: 700, padding: "2px 8px", borderRadius: 20,
      background: color + "14", border: `1px solid ${color}30` }}>
      <span style={{ width: 5, height: 5, borderRadius: "50%", background: color,
        animation: "blink 1.5s infinite", display: "inline-block" }} />
      LIVE
    </span>
  );
}

function Loader({ msg = "Fetching intelligence via Claude AI..." }) {
  return (
    <div style={{ textAlign: "center", padding: "40px 20px" }}>
      <div style={{ width: 36, height: 36, border: "3px solid rgba(100,220,120,0.15)",
        borderTop: "3px solid #4ade80", borderRadius: "50%", margin: "0 auto 16px",
        animation: "spin 0.9s linear infinite" }} />
      <div style={{ fontSize: 13, color: "rgba(255,255,255,0.45)", marginBottom: 4 }}>{msg}</div>
      <div style={{ fontSize: 10, color: "rgba(255,255,255,0.2)" }}>Searching latest news & analyst reports...</div>
    </div>
  );
}

function Skeleton({ w = "100%", h = 14 }) {
  return <div style={{ width: w, height: h, borderRadius: 3, background: "rgba(255,255,255,0.06)", animation: "sh 1.4s infinite" }} />;
}

// ── News Card ─────────────────────────────────────────────────────────────────
function NewsCard({ item }) {
  const [expanded, setExpanded] = useState(false);
  const sc = SNEWS_COLOR[item.sentiment] || "#facc15";
  const ic = IMP_COLOR[item.impact] || "#94a3b8";
  return (
    <div onClick={() => setExpanded(e => !e)}
      style={{ borderLeft: `3px solid ${sc}`, paddingLeft: 14, paddingBottom: 14,
        marginBottom: 14, cursor: "pointer", transition: "opacity 0.15s" }}
      onMouseEnter={e => e.currentTarget.style.opacity = "0.85"}
      onMouseLeave={e => e.currentTarget.style.opacity = "1"}>
      <div style={{ display: "flex", gap: 8, alignItems: "flex-start", marginBottom: 6 }}>
        <div style={{ flex: 1 }}>
          <div style={{ fontSize: 13, fontWeight: 700, lineHeight: 1.45, color: "#f1f5f9", marginBottom: 4 }}>
            {item.headline}
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            <span style={{ fontSize: 10, color: "rgba(255,255,255,0.3)" }}>{item.source}</span>
            <span style={{ fontSize: 10, color: "rgba(255,255,255,0.2)" }}>·</span>
            <span style={{ fontSize: 10, color: "rgba(255,255,255,0.3)" }}>{item.publishedAt}</span>
            <span style={{ fontSize: 9, fontWeight: 700, color: sc }}>{item.sentiment?.toUpperCase()}</span>
            <span style={{ fontSize: 9, fontWeight: 700, color: ic }}>● {item.impact} Impact</span>
          </div>
        </div>
        <span style={{ fontSize: 11, color: "rgba(255,255,255,0.2)", flexShrink: 0 }}>{expanded ? "▲" : "▼"}</span>
      </div>
      {expanded && (
        <div style={{ animation: "fi 0.2s ease" }}>
          <div style={{ fontSize: 12, color: "rgba(255,255,255,0.5)", lineHeight: 1.65, marginBottom: 8 }}>
            {item.summary}
          </div>
          <div>{(item.tags || []).map(t => <Tag key={t} label={t} />)}</div>
        </div>
      )}
    </div>
  );
}

// ── Stock Intel Panel ─────────────────────────────────────────────────────────
function StockIntelPanel({ intel, onClose }) {
  if (!intel) return null;
  const sc = SENT_COLOR[intel.overallSentiment] || "#facc15";
  const rc = REC_COLOR[intel.recommendation] || "#facc15";

  return (
    <div style={{ animation: "fi 0.25s ease" }}>
      {/* Header */}
      <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", marginBottom: 20, gap: 12 }}>
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4 }}>
            <button onClick={onClose} style={{ background: "rgba(255,255,255,0.06)", border: "1px solid rgba(255,255,255,0.1)",
              color: "rgba(255,255,255,0.5)", borderRadius: 6, padding: "4px 10px", cursor: "pointer", fontSize: 11 }}>
              ← Back
            </button>
            <Pulse color="#4ade80" />
          </div>
          <div style={{ fontSize: 22, fontWeight: 900, letterSpacing: -0.5, color: "#f1f5f9" }}>{intel.name}</div>
          <div style={{ fontSize: 11, color: "rgba(255,255,255,0.3)", marginTop: 2 }}>
            {intel.symbol} · {intel.exchange} · {intel.sector}
          </div>
        </div>
        <div style={{ textAlign: "right", flexShrink: 0 }}>
          <div style={{ fontSize: 13, fontWeight: 800, color: rc, background: rc + "15",
            border: `1px solid ${rc}35`, padding: "6px 14px", borderRadius: 8, marginBottom: 6 }}>
            {intel.recommendation}
          </div>
          <div style={{ fontSize: 10, color: "rgba(255,255,255,0.3)" }}>
            {intel.timeHorizon}
          </div>
        </div>
      </div>

      {/* Scores row */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(3,1fr)", gap: 10, marginBottom: 16 }}>
        <div style={{ background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.07)",
          borderRadius: 12, padding: "14px 16px", display: "flex", alignItems: "center", gap: 12 }}>
          <ScoreRing score={intel.sentimentScore} color={sc} />
          <div>
            <div style={{ fontSize: 9, color: "rgba(255,255,255,0.3)", letterSpacing: 1, marginBottom: 4 }}>SENTIMENT</div>
            <div style={{ fontSize: 14, fontWeight: 800, color: sc }}>{intel.overallSentiment}</div>
          </div>
        </div>
        <div style={{ background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.07)",
          borderRadius: 12, padding: "14px 16px", display: "flex", alignItems: "center", gap: 12 }}>
          <ScoreRing score={intel.confidenceLevel} color={rc} />
          <div>
            <div style={{ fontSize: 9, color: "rgba(255,255,255,0.3)", letterSpacing: 1, marginBottom: 4 }}>CONFIDENCE</div>
            <div style={{ fontSize: 14, fontWeight: 800, color: rc }}>{intel.confidenceLevel}%</div>
          </div>
        </div>
        <div style={{ background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.07)",
          borderRadius: 12, padding: "14px 16px" }}>
          <div style={{ fontSize: 9, color: "rgba(255,255,255,0.3)", letterSpacing: 1, marginBottom: 8 }}>MARKET SIGNALS</div>
          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <div style={{ fontSize: 11, color: "rgba(255,255,255,0.5)" }}>
              Insider: <span style={{ color: intel.insiderActivity === "Buying" ? "#4ade80" : intel.insiderActivity === "Selling" ? "#f87171" : "#facc15", fontWeight: 700 }}>{intel.insiderActivity || "—"}</span>
            </div>
            <div style={{ fontSize: 11, color: "rgba(255,255,255,0.5)" }}>
              Institutions: <span style={{ color: intel.institutionalTrend === "Increasing" ? "#4ade80" : intel.institutionalTrend === "Decreasing" ? "#f87171" : "#facc15", fontWeight: 700 }}>{intel.institutionalTrend || "—"}</span>
            </div>
            <div style={{ fontSize: 11, color: "rgba(255,255,255,0.5)" }}>
              Buzz: <span style={{ fontWeight: 700, color: intel.socialBuzz?.buzz === "Very High" || intel.socialBuzz?.buzz === "High" ? "#e879f9" : "rgba(255,255,255,0.6)" }}>{intel.socialBuzz?.buzz || "—"}</span>
            </div>
          </div>
        </div>
      </div>

      {/* Key Thesis */}
      <div style={{ background: "rgba(74,222,128,0.04)", border: "1px solid rgba(74,222,128,0.15)",
        borderRadius: 12, padding: "14px 16px", marginBottom: 12 }}>
        <div style={{ fontSize: 9, color: "#4ade80", letterSpacing: 1, marginBottom: 8, fontWeight: 700 }}>◈ AI INVESTMENT THESIS</div>
        <div style={{ fontSize: 13, color: "rgba(255,255,255,0.75)", lineHeight: 1.7 }}>{intel.keyThesis}</div>
      </div>

      {/* Analyst consensus */}
      <div style={{ background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.07)",
        borderRadius: 12, padding: "14px 16px", marginBottom: 12 }}>
        <div style={{ fontSize: 9, color: "rgba(255,255,255,0.3)", letterSpacing: 1, marginBottom: 8 }}>ANALYST CONSENSUS</div>
        <div style={{ fontSize: 13, color: "rgba(255,255,255,0.65)", lineHeight: 1.65 }}>{intel.analystConsensus}</div>
      </div>

      {/* Catalysts & Risks */}
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginBottom: 16 }}>
        <div style={{ background: "rgba(74,222,128,0.03)", border: "1px solid rgba(74,222,128,0.12)", borderRadius: 12, padding: "14px 16px" }}>
          <div style={{ fontSize: 9, color: "#4ade80", letterSpacing: 1, marginBottom: 10, fontWeight: 700 }}>▲ CATALYSTS</div>
          {(intel.catalysts || []).map((c, i) => (
            <div key={i} style={{ display: "flex", gap: 8, marginBottom: 8, alignItems: "flex-start" }}>
              <span style={{ color: "#4ade80", fontSize: 12, flexShrink: 0, marginTop: 1 }}>→</span>
              <span style={{ fontSize: 12, color: "rgba(255,255,255,0.6)", lineHeight: 1.5 }}>{c}</span>
            </div>
          ))}
        </div>
        <div style={{ background: "rgba(248,113,113,0.03)", border: "1px solid rgba(248,113,113,0.12)", borderRadius: 12, padding: "14px 16px" }}>
          <div style={{ fontSize: 9, color: "#f87171", letterSpacing: 1, marginBottom: 10, fontWeight: 700 }}>▼ RISKS</div>
          {(intel.risks || []).map((r, i) => (
            <div key={i} style={{ display: "flex", gap: 8, marginBottom: 8, alignItems: "flex-start" }}>
              <span style={{ color: "#f87171", fontSize: 12, flexShrink: 0, marginTop: 1 }}>⚠</span>
              <span style={{ fontSize: 12, color: "rgba(255,255,255,0.6)", lineHeight: 1.5 }}>{r}</span>
            </div>
          ))}
        </div>
      </div>

      {/* Social narratives */}
      {intel.socialBuzz?.narratives?.length > 0 && (
        <div style={{ background: "rgba(232,121,249,0.04)", border: "1px solid rgba(232,121,249,0.14)",
          borderRadius: 12, padding: "14px 16px", marginBottom: 16 }}>
          <div style={{ fontSize: 9, color: "#e879f9", letterSpacing: 1, marginBottom: 10, fontWeight: 700 }}>◉ SOCIAL NARRATIVES</div>
          {intel.socialBuzz.narratives.map((n, i) => (
            <div key={i} style={{ display: "flex", gap: 8, marginBottom: 6, alignItems: "flex-start" }}>
              <span style={{ color: "#e879f9", fontSize: 10, flexShrink: 0, marginTop: 2 }}>#{i + 1}</span>
              <span style={{ fontSize: 12, color: "rgba(255,255,255,0.6)", lineHeight: 1.5 }}>{n}</span>
            </div>
          ))}
        </div>
      )}

      {/* News feed */}
      <div style={{ background: "rgba(255,255,255,0.02)", border: "1px solid rgba(255,255,255,0.07)",
        borderRadius: 12, padding: "16px 18px" }}>
        <div style={{ fontSize: 9, color: "rgba(255,255,255,0.3)", letterSpacing: 1, marginBottom: 14, fontWeight: 700 }}>
          NEWS INTELLIGENCE — LIVE WEB SEARCH
        </div>
        {(intel.news || []).map((item, i) => <NewsCard key={i} item={item} />)}
      </div>
    </div>
  );
}

// ── Market Overview ───────────────────────────────────────────────────────────
function MarketOverview({ overview }) {
  if (!overview) return null;
  const gc = overview.globalSentiment === "Risk-On" ? "#4ade80" : overview.globalSentiment === "Risk-Off" ? "#f87171" : "#facc15";
  return (
    <div style={{ background: "rgba(255,255,255,0.02)", border: "1px solid rgba(255,255,255,0.08)",
      borderRadius: 14, padding: "16px 18px", marginBottom: 20, animation: "fi 0.3s ease" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 12 }}>
        <div style={{ fontSize: 9, color: "rgba(255,255,255,0.3)", letterSpacing: 1, fontWeight: 700 }}>GLOBAL MARKET PULSE</div>
        <span style={{ fontSize: 11, fontWeight: 800, color: gc, background: gc + "14",
          padding: "3px 10px", borderRadius: 20, border: `1px solid ${gc}30` }}>
          {overview.globalSentiment}
        </span>
      </div>
      <div style={{ fontSize: 12, color: "rgba(255,255,255,0.55)", lineHeight: 1.65, marginBottom: 14 }}>
        {overview.summary}
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(4,1fr)", gap: 8, marginBottom: 14 }}>
        {(overview.sectorMovers || []).map((s, i) => (
          <div key={i} style={{ background: "rgba(255,255,255,0.03)", borderRadius: 8, padding: "8px 10px" }}>
            <div style={{ fontSize: 10, fontWeight: 700, color: s.trend === "Up" ? "#4ade80" : s.trend === "Down" ? "#f87171" : "#facc15", marginBottom: 3 }}>
              {s.trend === "Up" ? "↑" : s.trend === "Down" ? "↓" : "→"} {s.sector}
            </div>
            <div style={{ fontSize: 10, color: "rgba(255,255,255,0.3)", lineHeight: 1.4 }}>{s.reason}</div>
          </div>
        ))}
      </div>
      {overview.watchOut && (
        <div style={{ display: "flex", gap: 8, alignItems: "flex-start", background: "rgba(250,204,21,0.05)",
          border: "1px solid rgba(250,204,21,0.15)", borderRadius: 8, padding: "9px 12px" }}>
          <span style={{ color: "#facc15", fontSize: 12, flexShrink: 0 }}>👁</span>
          <div style={{ fontSize: 11, color: "rgba(255,255,255,0.55)" }}>
            <span style={{ color: "#facc15", fontWeight: 700 }}>Watch: </span>{overview.watchOut}
          </div>
        </div>
      )}
    </div>
  );
}

// ── Stock Pill ────────────────────────────────────────────────────────────────
function StockPill({ stock, onClick, loading }) {
  return (
    <button onClick={() => onClick(stock)}
      style={{ background: "rgba(255,255,255,0.04)", border: "1px solid rgba(255,255,255,0.08)",
        color: loading ? "#4ade80" : "rgba(255,255,255,0.6)", borderRadius: 8, padding: "6px 13px",
        cursor: "pointer", fontSize: 11, fontWeight: 600, letterSpacing: 0.3, transition: "all 0.15s",
        display: "flex", alignItems: "center", gap: 5 }}
      onMouseEnter={e => { e.currentTarget.style.background = "rgba(74,222,128,0.08)"; e.currentTarget.style.borderColor = "rgba(74,222,128,0.25)"; e.currentTarget.style.color = "#4ade80"; }}
      onMouseLeave={e => { e.currentTarget.style.background = "rgba(255,255,255,0.04)"; e.currentTarget.style.borderColor = "rgba(255,255,255,0.08)"; e.currentTarget.style.color = "rgba(255,255,255,0.6)"; }}>
      {loading && <span style={{ width: 8, height: 8, borderRadius: "50%", border: "1.5px solid rgba(74,222,128,0.3)", borderTop: "1.5px solid #4ade80", animation: "spin 0.8s linear infinite", display: "inline-block" }} />}
      {stock.name}
    </button>
  );
}

// ── MAIN APP ──────────────────────────────────────────────────────────────────
export default function App() {
  const [intel, setIntel] = useState(null);
  const [intelLoading, setIntelLoading] = useState(false);
  const [intelError, setIntelError] = useState(null);
  const [currentStock, setCurrentStock] = useState(null);

  const [query, setQuery] = useState("");
  const [searchResults, setSearchResults] = useState([]);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState(null);

  const [overview, setOverview] = useState(null);
  const [ovLoading, setOvLoading] = useState(true);
  const [loadingPill, setLoadingPill] = useState(null);

  const debRef = useRef(null);
  const inputRef = useRef(null);

  // Load market overview on mount
  useEffect(() => {
    fetchMarketOverview()
      .then(setOverview)
      .catch(() => {})
      .finally(() => setOvLoading(false));
  }, []);

  // Debounced search
  useEffect(() => {
    if (!query.trim() || query.length < 2) { setSearchResults([]); setSearchError(null); return; }
    clearTimeout(debRef.current);
    debRef.current = setTimeout(async () => {
      setSearchLoading(true); setSearchError(null);
      try {
        const r = await searchStockQuery(query);
        setSearchResults(r);
      } catch (e) { setSearchError("Search failed. Try again."); }
      finally { setSearchLoading(false); }
    }, 600);
  }, [query]);

  const loadIntel = useCallback(async (stock) => {
    setCurrentStock(stock);
    setIntel(null);
    setIntelError(null);
    setIntelLoading(true);
    setQuery(""); setSearchResults([]);
    try {
      const data = await fetchStockIntel(stock.symbol, stock.name);
      if (!data) throw new Error("No data returned");
      setIntel(data);
    } catch (e) {
      setIntelError("Failed to fetch intel: " + e.message);
    } finally {
      setIntelLoading(false);
      setLoadingPill(null);
    }
  }, []);

  const handlePillClick = useCallback((stock) => {
    setLoadingPill(stock.symbol);
    loadIntel(stock);
  }, [loadIntel]);

  return (
    <div style={{ minHeight: "100vh", background: "#070a0e", color: "#e2e8f0", fontFamily: "'DM Sans', 'Segoe UI', sans-serif" }}>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=DM+Sans:ital,opsz,wght@0,9..40,300;0,9..40,500;0,9..40,700;0,9..40,900;1,9..40,400&family=DM+Mono:wght@400;500&display=swap');
        * { box-sizing: border-box; margin: 0; padding: 0; }
        ::-webkit-scrollbar { width: 3px; } ::-webkit-scrollbar-thumb { background: rgba(255,255,255,0.08); border-radius: 4px; }
        @keyframes fi { from { opacity: 0; transform: translateY(10px); } to { opacity: 1; transform: none; } }
        @keyframes blink { 0%,100%{opacity:1} 50%{opacity:.2} }
        @keyframes sh { 0%,100%{opacity:.4} 50%{opacity:.8} }
        @keyframes spin { to { transform: rotate(360deg); } }
        input::placeholder { color: rgba(255,255,255,0.2); }
        button { font-family: inherit; }
      `}</style>

      {/* Background texture */}
      <div style={{ position: "fixed", inset: 0, pointerEvents: "none",
        background: "radial-gradient(ellipse 60% 40% at 10% 10%, rgba(74,222,128,0.025), transparent 60%), radial-gradient(ellipse 50% 40% at 90% 90%, rgba(100,130,255,0.03), transparent 60%)",
        zIndex: 0 }} />

      <div style={{ position: "relative", zIndex: 1, maxWidth: 1100, margin: "0 auto", padding: "24px 20px 80px" }}>

        {/* ── Header ── */}
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 28, flexWrap: "wrap", gap: 12 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <div style={{ width: 38, height: 38, borderRadius: 10, background: "linear-gradient(135deg, #4ade80, #22d3ee)",
              display: "flex", alignItems: "center", justifyContent: "center", fontSize: 18, fontWeight: 900, color: "#050a08" }}>
              ⌁
            </div>
            <div>
              <div style={{ fontSize: 18, fontWeight: 900, letterSpacing: -0.5 }}>
                Stock<span style={{ color: "#4ade80" }}>Pulse_Shivang</span>
                <span style={{ fontSize: 11, color: "rgba(255,255,255,0.25)", fontWeight: 400, marginLeft: 8 }}>AI</span>
              </div>
              <div style={{ fontSize: 9, color: "rgba(255,255,255,0.22)", letterSpacing: 1.5, fontFamily: "'DM Mono', monospace" }}>
                GLOBAL NEWS · SENTIMENT · AI RECOMMENDATIONS
              </div>
            </div>
          </div>
          <Pulse color="#4ade80" />
        </div>

        {/* ── Search bar ── */}
        <div style={{ position: "relative", marginBottom: 24 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12,
            background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.1)",
            borderRadius: 14, padding: "13px 18px", transition: "border-color 0.2s" }}
            onClick={() => inputRef.current?.focus()}>
            <span style={{ color: "rgba(255,255,255,0.25)", fontSize: 16, flexShrink: 0 }}>
              {searchLoading
                ? <span style={{ display: "inline-block", width: 16, height: 16, border: "2px solid rgba(74,222,128,0.2)", borderTop: "2px solid #4ade80", borderRadius: "50%", animation: "spin 0.8s linear infinite" }} />
                : "⌕"}
            </span>
            <input ref={inputRef} value={query} onChange={e => setQuery(e.target.value)}
              placeholder="Search any stock worldwide — Zomato, Tesla, HDFC, Infosys, NVDA, Samsung..."
              style={{ flex: 1, background: "none", border: "none", outline: "none", color: "#e2e8f0",
                fontSize: 14, fontFamily: "'DM Sans', sans-serif" }} />
            {query && (
              <button onClick={() => { setQuery(""); setSearchResults([]); }}
                style={{ background: "none", border: "none", color: "rgba(255,255,255,0.2)", cursor: "pointer", fontSize: 16, lineHeight: 1 }}>✕</button>
            )}
          </div>

          {/* Dropdown results */}
          {(searchResults.length > 0 || (query.length >= 2 && !searchLoading && !searchError)) && (
            <div style={{ position: "absolute", top: "calc(100% + 6px)", left: 0, right: 0, zIndex: 300,
              background: "#0e1520", border: "1px solid rgba(255,255,255,0.1)", borderRadius: 12,
              overflow: "hidden", boxShadow: "0 24px 60px rgba(0,0,0,0.8)" }}>
              {searchResults.length > 0 ? <>
                <div style={{ padding: "7px 14px", fontSize: 9, color: "rgba(255,255,255,0.25)",
                  letterSpacing: 1, borderBottom: "1px solid rgba(255,255,255,0.06)", display: "flex", alignItems: "center", gap: 5 }}>
                  <span style={{ color: "#4ade80" }}>●</span> RESULTS VIA CLAUDE AI
                </div>
                {searchResults.map(s => (
                  <div key={s.symbol} onClick={() => loadIntel(s)}
                    style={{ display: "flex", alignItems: "center", justifyContent: "space-between",
                      padding: "12px 16px", cursor: "pointer", borderBottom: "1px solid rgba(255,255,255,0.04)",
                      transition: "background 0.12s" }}
                    onMouseEnter={e => e.currentTarget.style.background = "rgba(74,222,128,0.06)"}
                    onMouseLeave={e => e.currentTarget.style.background = "transparent"}>
                    <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                      <div style={{ width: 32, height: 32, borderRadius: 8, background: "rgba(74,222,128,0.08)",
                        display: "flex", alignItems: "center", justifyContent: "center",
                        fontSize: 10, fontWeight: 800, color: "#4ade80", fontFamily: "'DM Mono', monospace" }}>
                        {(s.name || "??").slice(0, 2).toUpperCase()}
                      </div>
                      <div>
                        <div style={{ fontSize: 13, fontWeight: 700, color: "#f1f5f9" }}>{s.name}</div>
                        <div style={{ fontSize: 10, color: "rgba(255,255,255,0.3)" }}>{s.symbol} · {s.exchange} · {s.sector}</div>
                      </div>
                    </div>
                    <span style={{ fontSize: 11, color: "rgba(74,222,128,0.5)" }}>→ Analyze</span>
                  </div>
                ))}
              </> : (
                <div style={{ padding: "18px", textAlign: "center" }}>
                  <div style={{ fontSize: 13, color: "rgba(255,255,255,0.25)", marginBottom: 4 }}>No results for "{query}"</div>
                  <div style={{ fontSize: 11, color: "rgba(255,255,255,0.15)" }}>Try: Tata Motors · Apple · Reliance · Samsung</div>
                </div>
              )}
            </div>
          )}
          {searchError && <div style={{ marginTop: 6, fontSize: 11, color: "#f87171", padding: "8px 12px",
            background: "rgba(248,113,113,0.07)", border: "1px solid rgba(248,113,113,0.2)", borderRadius: 8 }}>⚠️ {searchError}</div>}
        </div>

        {/* ── Quick picks ── */}
        {!intel && !intelLoading && (
          <div style={{ marginBottom: 24 }}>
            <div style={{ fontSize: 9, color: "rgba(255,255,255,0.25)", letterSpacing: 1, marginBottom: 10, fontWeight: 600 }}>
              POPULAR STOCKS — CLICK TO ANALYZE
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
              {POPULAR.map(s => (
                <StockPill key={s.symbol} stock={s} onClick={handlePillClick} loading={loadingPill === s.symbol} />
              ))}
            </div>
          </div>
        )}

        {/* ── Market overview ── */}
        {!intel && !intelLoading && (
          ovLoading ? (
            <div style={{ background: "rgba(255,255,255,0.02)", border: "1px solid rgba(255,255,255,0.07)", borderRadius: 14, padding: 20, marginBottom: 20 }}>
              <div style={{ fontSize: 9, color: "rgba(255,255,255,0.25)", letterSpacing: 1, marginBottom: 12 }}>GLOBAL MARKET PULSE</div>
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                <Skeleton w="65%" h={12} /> <Skeleton w="80%" h={10} /> <Skeleton w="50%" h={10} />
              </div>
              <div style={{ textAlign: "center", marginTop: 12, fontSize: 10, color: "rgba(255,255,255,0.2)" }}>Fetching global market overview...</div>
            </div>
          ) : overview ? <MarketOverview overview={overview} /> : null
        )}

        {/* ── Intel area ── */}
        {intelLoading && (
          <div style={{ background: "rgba(255,255,255,0.02)", border: "1px solid rgba(74,222,128,0.15)", borderRadius: 14, padding: 24, marginBottom: 20 }}>
            <Loader msg={`Analyzing ${currentStock?.name || "stock"} — searching latest news, analyst reports...`} />
          </div>
        )}

        {intelError && (
          <div style={{ background: "rgba(248,113,113,0.06)", border: "1px solid rgba(248,113,113,0.2)", borderRadius: 12, padding: 20, textAlign: "center" }}>
            <div style={{ fontSize: 13, color: "#f87171", marginBottom: 10 }}>⚠️ {intelError}</div>
            <button onClick={() => currentStock && loadIntel(currentStock)}
              style={{ background: "rgba(248,113,113,0.12)", border: "1px solid rgba(248,113,113,0.25)", color: "#f87171", padding: "6px 16px", borderRadius: 8, cursor: "pointer", fontSize: 12 }}>↻ Retry</button>
          </div>
        )}

        {intel && !intelLoading && (
          <div style={{ background: "rgba(255,255,255,0.02)", border: "1px solid rgba(255,255,255,0.08)",
            borderRadius: 16, padding: "24px 22px" }}>
            <StockIntelPanel intel={intel} onClose={() => { setIntel(null); setCurrentStock(null); setIntelError(null); }} />
          </div>
        )}

        {/* ── Empty state ── */}
        {!intel && !intelLoading && !ovLoading && (
          <div style={{ textAlign: "center", padding: "20px 0 40px", animation: "fi 0.4s ease" }}>
            <div style={{ fontSize: 36, marginBottom: 14, opacity: 0.15 }}>⌁</div>
            <div style={{ fontSize: 15, fontWeight: 700, color: "rgba(255,255,255,0.3)", marginBottom: 6 }}>Select a stock to get AI-powered news & recommendations</div>
            <div style={{ fontSize: 12, color: "rgba(255,255,255,0.18)", lineHeight: 1.7 }}>
              Real-time sentiment analysis · News aggregation · Investment thesis<br />Catalysts & risks · Analyst consensus · Social buzz tracking
            </div>
          </div>
        )}
      </div>

      {/* Footer */}
      <div style={{ maxWidth: 1100, margin: "0 auto", padding: "0 20px 36px", fontSize: 10,
        color: "rgba(255,255,255,0.18)", textAlign: "center", lineHeight: 1.8 }}>
        ⚠️ <strong style={{ color: "rgba(250,204,21,0.4)" }}>Disclaimer:</strong> For informational purposes only — not financial advice.
        News & analysis fetched live via Claude AI web search. Recommendations are AI-generated and not from SEBI-registered advisors.
        Always do your own research before investing.
      </div>
    </div>
  );
}