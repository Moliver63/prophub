import test from "node:test";
import assert from "node:assert/strict";
import { demandToPipe, demandToLead, demandPipeStage, closingToRecord, closingToClient, inquiryToPipe, inquiryDealToCambio, applyEdit, isProtected, mergeField, lockedKeys, siteLink, refDemand } from "./crmsync";
import { planMerge } from "./crmsheet";
import { pipeWorkflowStage } from "./crmview";

const demand = { id: 7, protocol: "PH-ABC", profile: "PJ", services: ["credito", "cambio"], stage: "analise", contactName: "Ana Souza", contactEmail: "ANA@X.COM", contactPhone: "51999", companyOrPerson: "Acme Ltda", amount: "150000", assignee: "Bia", createdAt: "2026-12-01T10:00:00Z", payload: { kyc: { cnpj: "12.345.678/0001-90" } } };

test("demanda vira card do Pipeline com etapa ligada ao funil da planilha", () => {
  const p = demandToPipe(demand, "Carlos");
  assert.equal(p.name, "Acme Ltda"); assert.equal(p.date, "2026-12-01"); assert.equal(p.value, 150000);
  assert.equal(p.finder, "Carlos"); assert.equal(p.origin, "Site"); assert.equal(p.owner, "Bia");
  assert.equal(p.workflowStage, "Em análise"); assert.equal(pipeWorkflowStage(p), "Em análise");
  assert.ok(p.area && p.product.includes(","));
});
test("todas as etapas da demanda caem numa etapa da planilha", () => {
  assert.equal(demandPipeStage("novo"), "Pré-cadastro"); assert.equal(demandPipeStage("negociacao"), "Formalização");
  assert.equal(demandPipeStage("fechado"), "Finalizado"); assert.equal(demandPipeStage("perdido"), "Encerrado / declinado");
});
test("demanda vira lead com e-mail minúsculo e sem campos vazios", () => {
  const l = demandToLead({ ...demand, contactPhone: null, companyOrPerson: "" });
  assert.equal(l.email, "ana@x.com"); assert.equal(l.company, "Ana Souza"); assert.ok(!("phone" in l));
});
test("fechamento de câmbio vai para Câmbios; outro produto para Demais operações; líquido desconta impostos e despesas", () => {
  const fx = closingToRecord({ id: 1, product: "Câmbio", closedAt: "2026-12-05", clientName: "Acme", currency: "USD", quantity: "1000", closingRate: "5.4", gross: "500", taxes: "50", expenses: "25" });
  assert.equal(fx.kind, "cambio"); assert.equal(fx.data.net, 425); assert.equal(fx.data.quantity, 1000); assert.equal(fx.data.date, "2026-12-05");
  const ot = closingToRecord({ id: 2, product: "Seguro", closedAt: "2026-12-05", clientName: "Acme", gross: "100" });
  assert.equal(ot.kind, "other"); assert.equal(ot.data.product, "Seguro"); assert.equal(ot.data.net, 100);
});
test("cliente do fechamento leva CNPJ e contato da demanda", () => {
  const c = closingToClient({ id: 1, product: "Crédito", closedAt: "2026-12-05", clientName: "Outro" }, demand);
  assert.equal(c.name, "Acme Ltda"); assert.equal(c.doc, "12.345.678/0001-90"); assert.equal(c.email, "ana@x.com"); assert.equal(c.status, "Ativo");
});
test("consulta de câmbio acompanha a operação e vira câmbio fechado quando a instituição confirma o fechamento", () => {
  const i = { id: 3, protocol: "FX-1", createdAt: "2026-12-02", params: { direction: "saida", currency: "USD", amountForeign: 2000 }, clientName: "Beto" };
  assert.equal(inquiryToPipe(i).workflowStage, "Pré-cadastro");
  assert.equal(inquiryToPipe(i, { status: "contratada" }).workflowStage, "Formalização");
  // pedido manual de cotação: situação exibida no card segue o pedido
  const m = inquiryToPipe({ ...i, manual: true, stageLabel: "Aguardando cotação" });
  assert.equal(m.stage, "Aguardando cotação");
  assert.match(m.details, /enviado à equipe/);
  assert.equal(inquiryDealToCambio(i, { status: "confirmada_cliente" }), null);
  assert.ok(inquiryDealToCambio(i, { status: "contratada", partnerName: "Banco Y", quote: { rate: 5 }, updatedAt: "2026-12-04" }), "fechamento confirmado pela instituição já é câmbio fechado");
  const c = inquiryDealToCambio(i, { status: "liquidada", partnerName: "Banco Y", quote: { rate: 5 }, updatedAt: "2026-12-04" })!;
  assert.equal(c.total, 10000); assert.equal(c.side, "Importação"); assert.equal(c.bank, "Banco Y");
});
test("edição da equipe marca os campos digitados e não mexe nos que seguem o site", () => {
  const r = applyEdit("pipe", refDemand(7), { area: "Crédito", name: "Acme", stage: "Novo" }, [], { stage: "Ganhou", details: "  ligou hoje ", value: "1.500,50" });
  assert.equal(r.data.stage, "Novo"); assert.equal(r.data.details, "ligou hoje"); assert.equal(r.data.value, undefined);
  assert.deepEqual(r.changed, ["details"]);
  const p = applyEdit("pipe", "m:x", { area: "Crédito", name: "Acme" }, ["area"], { value: "1.500,50", stage: "Aprovado" });
  assert.equal(p.data.value, 1500.5); assert.deepEqual(p.manualKeys.sort(), ["area", "stage", "value"]);
});
test("edição recusa obrigatório vazio e data fora do formato", () => {
  assert.throws(() => applyEdit("client", "m:1", { name: "Acme" }, [], { name: " " }));
  assert.throws(() => applyEdit("cambio", "m:1", { name: "Acme" }, [], { date: "05/12/2026" }));
  assert.throws(() => applyEdit("position", "m:1", {}, [], {}));
});
test("proteção na reimportação", () => {
  assert.equal(isProtected({ source: "planilha", manualKeys: [] }), false);
  assert.equal(isProtected({ source: "planilha", manualKeys: ["phone"] }), true);
  assert.equal(isProtected({ source: "site", manualKeys: [] }), true);
  assert.equal(isProtected({ source: "equipe" }), true);
});
test("sistema prevalece: planilha não troca campo digitado, mas preenche se estiver vazio", () => {
  assert.equal(mergeField("A", "B", true), "A");
  assert.equal(mergeField("", "B", true), "B");
  assert.equal(mergeField("A", "B", false), "B");
  assert.equal(mergeField("A", null, false), "A");
  const plan = planMerge("client", [{ id: 1, ref: "r", data: { name: "Acme", phone: "111", email: "" }, manualKeys: ["phone", "email"] }], [{ name: "Acme", phone: "222", email: "a@x.com", status: "Ativo" }]);
  assert.deepEqual(plan.update[0].data, { name: "Acme", phone: "111", email: "a@x.com", status: "Ativo" });
});
test("campos travados e links só para cards do site", () => {
  assert.deepEqual(lockedKeys("pipe", "site:demand:1"), ["stage", "workflowStage", "value", "owner"]);
  assert.deepEqual(lockedKeys("pipe", "site:closing:1"), []);
  assert.deepEqual(lockedKeys("pipe", "m:1"), []);
  assert.equal(siteLink("site:demand:12"), "/admin/demanda/12");
  assert.equal(siteLink("site:inquiry:3"), "/admin/cambio");
  assert.equal(siteLink("m:abc"), null);
});
