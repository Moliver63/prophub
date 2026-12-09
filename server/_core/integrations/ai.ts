import { env } from "../../env";

/**
 * Triagem assistida por IA. Cadeia de provedores: Groq, depois Gemini, depois resumo determinístico.
 * Regra de ouro (anti-alucinação): só resume o que está nos dados enviados. Nunca inventa valores, taxas ou aprovações.
 */
const SYSTEM = "Você é analista de operações financeiras de uma correspondente bancária brasileira. Resuma a demanda em até 6 linhas em português, usando SOMENTE os dados fornecidos. Liste o que falta e o próximo passo. Não invente valores, taxas, prazos nem decisões de crédito. Se um dado não existe, escreva 'não informado'.";

async function groq(prompt: string) {
  const r = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST", headers: { Authorization: `Bearer ${env.groqKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({ model: "llama-3.3-70b-versatile", temperature: 0.1, messages: [{ role: "system", content: SYSTEM }, { role: "user", content: prompt }] }),
    signal: AbortSignal.timeout(20000),
  });
  if (!r.ok) throw new Error("groq " + r.status);
  return ((await r.json()) as any).choices?.[0]?.message?.content as string;
}
async function gemini(prompt: string) {
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${env.geminiKey}`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ systemInstruction: { parts: [{ text: SYSTEM }] }, contents: [{ parts: [{ text: prompt }] }], generationConfig: { temperature: 0.1 } }),
    signal: AbortSignal.timeout(20000),
  });
  if (!r.ok) throw new Error("gemini " + r.status);
  return ((await r.json()) as any).candidates?.[0]?.content?.parts?.[0]?.text as string;
}

export async function triage(facts: { protocol: string; profile: string; services: string[]; who: string; amount?: string | null; missingDocs: string[]; missingFields: string[]; score: number }) {
  const prompt = `Protocolo ${facts.protocol}\nPerfil: ${facts.profile}\nServiços: ${facts.services.join(", ")}\nCliente: ${facts.who}\nValor: ${facts.amount ?? "não informado"}\nProntidão: ${facts.score}%\nDocumentos faltantes: ${facts.missingDocs.join("; ") || "nenhum"}\nCampos faltantes: ${facts.missingFields.join("; ") || "nenhum"}`;
  const fallback = `${facts.who} (${facts.profile}) pede ${facts.services.join(", ")}. Prontidão ${facts.score}%. ${facts.missingDocs.length ? `Faltam ${facts.missingDocs.length} documento(s): ${facts.missingDocs.slice(0, 4).join("; ")}${facts.missingDocs.length > 4 ? "…" : ""}.` : "Documentação completa."} Próximo passo: ${facts.score >= 100 ? "enviar para análise" : "cobrar pendências do cliente"}.`;
  for (const [key, fn, name] of [[env.groqKey, groq, "groq"], [env.geminiKey, gemini, "gemini"]] as const) {
    if (!key) continue;
    try { const t = await fn(prompt); if (t?.trim()) return { text: t.trim(), provider: name }; } catch { /* próximo provedor */ }
  }
  return { text: fallback, provider: "regras" };
}
