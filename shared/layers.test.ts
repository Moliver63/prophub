import { test } from "node:test";
import assert from "node:assert/strict";
import { ALL_SERVICES, DOC_GROUPS, LAYERED_SERVICES, SERVICES, SERVICE_BY_KEY, buildChecklist, extraFieldsFor } from "./catalog";
import { FAMILIES, NO_PICK, cleanFxDetails, consorcioCategories, familiesFor, familyOf, fxFields, matchesPick, openFromLink, pipeItems, pipeLayer, pipeOptions, pipePerson, productsFor, withCategories } from "./layers";
import { legalDocs } from "./legal";

test("catálogo de hoje não muda: os 8 códigos seguem iguais e os novos ficam fora de SERVICES", () => {
  assert.deepEqual(SERVICES.map((s) => s.key), ["credito", "home_equity", "cambio", "consorcio", "seguros", "ma", "derivativos", "fidc"]);
  assert.equal(new Set(ALL_SERVICES.map((s) => s.key)).size, SERVICES.length + LAYERED_SERVICES.length);
  assert.deepEqual(SERVICE_BY_KEY.consorcio.extraFields!.PF![0].options, ["Imóvel", "Veículo", "Máquinas e equipamentos", "Serviço"]);
  assert.ok(!JSON.stringify(legalDocs()).includes("auto equity"), "Termos de Uso não citam produto desligado");
});

test("camadas do pedido do Rodrigo", () => {
  assert.deepEqual(productsFor("PF", "credito"), ["auto_equity", "home_equity", "credito_imobiliario", "credito_pessoal"]);
  assert.deepEqual(productsFor("PJ", "credito"), ["desconto_duplicatas", "capital_giro", "giro_estoque_imobiliario"]);
  assert.deepEqual(familiesFor("PF").map((f) => f.key), ["credito", "cambio", "consorcio", "derivativos", "seguros"]);
  assert.deepEqual(familiesFor("PJ").map((f) => f.key), ["credito", "cambio", "consorcio", "derivativos", "seguros", "ma", "fidc"]);
  for (const f of FAMILIES) for (const p of ["PF", "PJ"] as const) for (const k of f.products[p] ?? []) assert.ok(SERVICE_BY_KEY[k].profiles.includes(p), `${k} atende ${p}`);
});

test("todo produto de hoje tem família, e nenhum campo novo é obrigatório", () => {
  for (const s of ALL_SERVICES) assert.ok(familyOf(s.key));
  for (const s of LAYERED_SERVICES) for (const p of s.profiles) {
    assert.ok(extraFieldsFor(p, [s.key])[0].fields.some((f) => f.key === "valor"), `${s.key} tem valor`);
    assert.ok(extraFieldsFor(p, [s.key])[0].fields.every((f) => !f.required));
    assert.ok(buildChecklist(p, [s.key]).length > 0);
    for (const g of s.docGroups[p]!) assert.ok(DOC_GROUPS[g], g);
  }
  for (const g of ["veiculo", "imovel_compra", "duplicatas", "estoque_imobiliario"]) assert.ok(DOC_GROUPS[g].docs.every((d) => !d.required));
});

test("link antigo abre a camada certa", () => {
  assert.deepEqual(openFromLink("PF", "home_equity"), { family: "credito", services: ["home_equity"] });
  assert.deepEqual(openFromLink("PJ", "home_equity"), { family: "credito", services: [] });
  assert.deepEqual(openFromLink("PF", "credito"), { family: "credito", services: [] });
  assert.deepEqual(openFromLink("PF", "ma"), { family: null, services: [] });
});

test("consórcio: implementos entra por configuração e nada some", () => {
  assert.deepEqual(consorcioCategories(["Implementos"]), ["Imóvel", "Veículo", "Máquinas e equipamentos", "Implementos", "Serviço"]);
  assert.deepEqual(consorcioCategories([]), ["Imóvel", "Veículo", "Máquinas e equipamentos", "Serviço"]);
  assert.equal(consorcioCategories(["implementos", "Implementos", "serviço"]).length, 5);
  const f = SERVICE_BY_KEY.consorcio.extraFields!.PJ!;
  assert.equal(withCategories(f, ["X"])[0].options![0], "X"); assert.equal(f[0].options!.length, 4, "o catálogo não é alterado");
});

test("câmbio: campos da demanda por pessoa, sem conta bancária e sem obrigatório", () => {
  assert.ok(fxFields("PF").some((f) => f.key === "residencia_fiscal") && !fxFields("PF").some((f) => f.key === "volume_mensal"));
  assert.ok(fxFields("PJ").some((f) => f.key === "volume_mensal") && !fxFields("PJ").some((f) => f.key === "conjuge"));
  for (const p of ["PF", "PJ"] as const) assert.ok(fxFields(p).every((f) => !f.required && f.key !== "banco"));
  assert.deepEqual(cleanFxDetails("PJ", { volume_mensal: " 100 ", conjuge: "x", banco: "001", lixo: "y", pep: "" }), { volume_mensal: "100" });
});

test("pipeline: pessoa só quando o dado existe", () => {
  assert.equal(pipePerson({ name: "Ana", details: "Demanda PP-1 (PF) aberta pelo site." }), "PF");
  assert.equal(pipePerson({ name: "Ana", details: "Consulta CB-1 (PJ) aberta no hub de câmbio." }), "PJ");
  assert.equal(pipePerson({ name: "Exemplo Comércio Ltda." }), "PJ"); assert.equal(pipePerson({ name: "Exemplo S/A" }), "PJ");
  assert.equal(pipePerson({ name: "Maria Sá" }), null); assert.equal(pipePerson({ name: "Grupo Exemplo", details: "conversa (PF)" }), null);
});

test("pipeline: família e produto a partir do texto da planilha e do site", () => {
  const one = (area: string, product?: string) => pipeItems({ area, product }).map((i) => `${i.family}:${i.product}`);
  assert.deepEqual(one("Home Equity", "Home Equity, Câmbio"), ["credito:Home Equity", "cambio:Câmbio"]);
  assert.deepEqual([...one("Home Equity", "HE"), ...one("Home Equity", "AE"), ...one("Home Equity", "FI")], ["credito:Home Equity", "credito:Auto Equity", "credito:Crédito Imobiliário"]);
  assert.deepEqual(one("Corporate", "Capital Giro / CPR"), ["credito:Capital de giro"]);
  assert.deepEqual(one("Corporate", "Consórcio / Capital de Giro"), ["credito:Capital de giro", "consorcio:Consórcio"]);
  assert.deepEqual(one("Corporate", "Desconto Duplicatas"), ["credito:Desconto de duplicatas"]);
  assert.deepEqual(one("Seguros", "AUTO"), ["seguros:AUTO"]);
  assert.deepEqual([...one("Câmbio", "saída"), ...one("Câmbio", "Câmbio recebimento USD")], ["cambio:Enviar ao exterior", "cambio:Receber do exterior"]);
  assert.deepEqual(one("Trading", "Milho"), ["outros:Trading"]);
});

test("pipeline: filtro por camada soma certo e nenhum cartão se perde", () => {
  const all = [{ name: "A Ltda", area: "Corporate", product: "Capital de Giro" }, { name: "B", area: "Home Equity", product: "HE" }, { name: "C", area: "Consórcio", product: "CONSÓRCIO" }].map(pipeLayer);
  const o = pipeOptions(all, NO_PICK);
  assert.deepEqual(o.people, { all: 3, PF: 0, PJ: 1, sem: 2 }); assert.equal(all.filter((l) => matchesPick(l, NO_PICK)).length, 3);
  assert.deepEqual(pipeOptions(all, { person: "sem", family: "credito", product: "" }).products.map((x) => x.label), ["Home Equity"]);
  assert.equal(all.filter((l) => matchesPick(l, { person: "", family: "credito", product: "CAPITAL DE GIRO" })).length, 1);
});
