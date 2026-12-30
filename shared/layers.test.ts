import { test } from "node:test";
import assert from "node:assert/strict";
import { ALL_SERVICES, DOC_GROUPS, LAYERED_SERVICES, SERVICES, SERVICE_BY_KEY, buildChecklist, extraFieldsFor } from "./catalog";
import { FAMILIES, NO_PICK, cleanFxDetails, consorcioCategories, familiesFor, familyOf, fxFields, matchesPick, openFromLink, pipeItems, pipeLayer, pipeOptions, docPerson, layerText, normalizeLayers, peopleByDoc, productsFor, withCategories } from "./layers";
import { legalDocs } from "./legal";

test("catálogo de hoje não muda: os 8 códigos seguem iguais e os novos ficam fora de SERVICES", () => {
  assert.deepEqual(SERVICES.map((s) => s.key), ["credito", "home_equity", "cambio", "consorcio", "seguros", "ma", "derivativos", "fidc"]);
  assert.equal(new Set(ALL_SERVICES.map((s) => s.key)).size, SERVICES.length + LAYERED_SERVICES.length);
  assert.deepEqual(SERVICE_BY_KEY.consorcio.extraFields!.PF![0].options, ["Imóvel", "Veículo", "Máquinas e equipamentos", "Serviço"]);
  assert.ok(!JSON.stringify(legalDocs()).includes("auto equity"), "Termos de Uso não citam produto desligado");
});

test("camadas do pedido do Rodrigo", () => {
  assert.deepEqual(productsFor("PF", "credito"), ["auto_equity", "home_equity", "credito_imobiliario", "credito_pessoal", "credito"]);
  assert.deepEqual(productsFor("PJ", "credito"), ["desconto_duplicatas", "capital_giro", "giro_estoque_imobiliario", "home_equity", "credito"]);
  assert.deepEqual(familiesFor("PF").map((f) => f.key), ["credito", "cambio", "consorcio", "derivativos", "seguros"]);
  assert.deepEqual(familiesFor("PJ").map((f) => f.key), ["credito", "cambio", "consorcio", "derivativos", "seguros", "ma", "fidc"]);
  for (const f of FAMILIES) for (const p of ["PF", "PJ"] as const) for (const k of f.products[p] ?? []) assert.ok(SERVICE_BY_KEY[k].profiles.includes(p), `${k} atende ${p}`);
});

test("nenhum produto de hoje some nas camadas", () => {
  for (const s of SERVICES) for (const p of s.profiles) assert.ok(familiesFor(p).some((f) => f.products[p]!.includes(s.key)), `${s.key} aparece para ${p}`);
  assert.equal(layerText("credito").label, "Outras linhas de crédito"); assert.equal(SERVICE_BY_KEY.credito.label, "Crédito");
});

test("interruptor salvo: só aceita verdadeiro ou falso de fato", () => {
  assert.deepEqual(normalizeLayers(null), {}); assert.deepEqual(normalizeLayers({ on: "1", implementos: 0, x: true }), {});
  assert.deepEqual(normalizeLayers({ on: false, implementos: true }), { on: false, implementos: true });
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
  assert.deepEqual(openFromLink("PJ", "home_equity"), { family: "credito", services: ["home_equity"] });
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

test("pipeline: pessoa só pelo CPF ou CNPJ, nunca pelo nome", () => {
  assert.equal(docPerson("000.000.000-00"), "PF"); assert.equal(docPerson("00000000000"), "PF"); assert.equal(docPerson("00.000.000/0000-00"), "PJ");
  for (const d of [null, undefined, "", "N/A", "123", "0000000000", "0000000000000"]) assert.equal(docPerson(d), null);
  const clients = [{ name: "Ação Exemplo", doc: "00.000.000/0000-00" }, { name: "Ana", doc: "000.000.000-00" }, { name: "Dupla", doc: "00000000000" }, { name: "dupla", doc: "00000000000000" }, { name: "Vazia", doc: "" }];
  assert.deepEqual(peopleByDoc([
    { id: 1, name: "ACAO  EXEMPLO" }, { id: 2, name: "Ana" }, { id: 3, name: "Dupla" }, { id: 4, name: "Vazia" }, { id: 5, name: "Sem Cadastro Comércio Ltda" },
    { id: 6, name: "Ana", doc: "00000000000000" }, { id: 7, name: null },
  ], clients), { 1: "PJ", 2: "PF", 6: "PJ" }, "nome com Ltda não classifica; o documento do pedido vale antes do nome; nome com CPF e CNPJ fica sem classificação");
});

test("pipeline: sem documento vale o que foi marcado no pedido; com documento, o documento manda", () => {
  const clients = [{ name: "Ana", doc: "000.000.000-00" }, { name: "Dupla", doc: "00000000000" }, { name: "Dupla", doc: "00000000000000" }];
  assert.deepEqual(peopleByDoc([
    { id: 1, name: "Nova", marked: "PF" }, { id: 2, name: "Nova", doc: "00000000000000", marked: "PF" }, { id: 3, name: "Ana", marked: "PJ" },
    { id: 4, name: "Dupla", marked: "PJ" }, { id: 5, name: "Nova" }, { id: 6, name: "Nova", marked: "outro" },
  ], clients), { 1: "PF", 2: "PJ", 3: "PF", 4: "PJ" });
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
  const all = [{ name: "A", area: "Corporate", product: "Capital de Giro" }, { name: "B", area: "Home Equity", product: "HE" }, { name: "C", area: "Consórcio", product: "CONSÓRCIO" }].map((d, i) => pipeLayer(d, i === 0 ? "PJ" : null));
  const o = pipeOptions(all, NO_PICK);
  assert.deepEqual(o.people, { all: 3, PF: 0, PJ: 1, sem: 2 }); assert.equal(all.filter((l) => matchesPick(l, NO_PICK)).length, 3);
  assert.deepEqual(pipeOptions(all, { person: "sem", family: "credito", product: "" }).products.map((x) => x.label), ["Home Equity"]);
  assert.equal(all.filter((l) => matchesPick(l, { person: "", family: "credito", product: "CAPITAL DE GIRO" })).length, 1);
});
