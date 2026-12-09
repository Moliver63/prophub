/** Notícias de economia da Agência Brasil (feed RSS público). Cache de 10 minutos. */
const FEED = "https://agenciabrasil.ebc.com.br/rss/economia/feed.xml";
const ORIGIN = "https://agenciabrasil.ebc.com.br";
const TTL = 10 * 60_000;

export type NewsItem = { date: string; title: string; url: string };
let cache: { at: number; items: NewsItem[] } | null = null;

const decode = (s: string) =>
  s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&nbsp;/g, " ").trim();
const tag = (xml: string, name: string) => decode(xml.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`, "i"))?.[1] ?? "");

/** Extrai as manchetes do XML. Só aceita links da própria Agência Brasil. */
export function parseNews(xml: string): NewsItem[] {
  const out = new Map<string, NewsItem>();
  for (const m of xml.matchAll(/<item[\s>][\s\S]*?<\/item>/gi)) {
    const title = tag(m[0], "title").slice(0, 240), link = tag(m[0], "link"), pub = tag(m[0], "pubDate");
    const t = Date.parse(pub);
    if (!title || !link || Number.isNaN(t)) continue;
    try {
      const u = new URL(link);
      if (u.origin !== ORIGIN || u.username || u.password || !u.pathname.includes("/noticia/")) continue;
      u.hash = ""; u.search = "";
      out.set(u.href, { date: new Date(t).toISOString().slice(0, 10), title, url: u.href });
    } catch { /* link inválido */ }
  }
  return [...out.values()].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 12);
}

export async function marketNews(): Promise<{ items: NewsItem[]; state: "ready" | "unavailable"; checkedAt: number }> {
  if (cache && Date.now() - cache.at < TTL) return { items: cache.items, state: "ready", checkedAt: cache.at };
  try {
    const res = await fetch(FEED, { signal: AbortSignal.timeout(8000), headers: { accept: "application/rss+xml, application/xml, text/xml" } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const items = parseNews((await res.text()).slice(0, 2_000_000));
    if (!items.length) throw new Error("feed vazio");
    cache = { at: Date.now(), items };
    return { items, state: "ready", checkedAt: cache.at };
  } catch {
    return cache ? { items: cache.items, state: "ready", checkedAt: cache.at } : { items: [], state: "unavailable", checkedAt: Date.now() };
  }
}
