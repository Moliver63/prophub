import test from "node:test";
import assert from "node:assert/strict";
import { parseNews } from "../server/_core/crm/news";

const xml = `<rss><channel>
<item><title><![CDATA[Dólar fecha em queda &amp; bolsa sobe]]></title><link>https://agenciabrasil.ebc.com.br/economia/noticia/2026-12/dolar-fecha?x=1</link><pubDate>Tue, 08 Dec 2026 20:00:00 -0300</pubDate></item>
<item><title>Link de outro site</title><link>https://exemplo.com/noticia/x</link><pubDate>Tue, 08 Dec 2026 10:00:00 -0300</pubDate></item>
<item><title>Sem data</title><link>https://agenciabrasil.ebc.com.br/economia/noticia/2026-12/b</link><pubDate>quando der</pubDate></item>
<item><title>Mais antiga</title><link>https://agenciabrasil.ebc.com.br/economia/noticia/2026-11/a</link><pubDate>Mon, 30 Nov 2026 12:00:00 -0300</pubDate></item>
</channel></rss>`;

test("parseNews: aceita só links da Agência Brasil, limpa o link e ordena por data", () => {
  const r = parseNews(xml);
  assert.equal(r.length, 2);
  assert.equal(r[0].title, "Dólar fecha em queda & bolsa sobe");
  assert.equal(r[0].url, "https://agenciabrasil.ebc.com.br/economia/noticia/2026-12/dolar-fecha");
  assert.equal(r[0].date, "2026-12-08");
  assert.equal(r[1].title, "Mais antiga");
});
