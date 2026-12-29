import { test } from "node:test";
import assert from "node:assert/strict";
import { buildPending, missingPurposes, reminderDue, stuckRequests, type PendingFacts } from "./pending";
import { FX_PURPOSES } from "./products";

const all = FX_PURPOSES.map((purpose) => ({ purpose, direction: "saida" }));
const ok: PendingFacts = { taxRequired: true, rates: all, requests: [], activeInstitutions: 1, approvalRequired: true, clientsWithoutApproval: 0, instructionsToConfirm: 0, provisionalReferences: 0, customsOverdue: 0, closingsWithoutCommissionRule: 0 };
const keys = (o: Partial<PendingFacts>) => buildPending({ ...ok, ...o }).map((i) => i.key);

test("tudo preenchido: nada a fazer", () => assert.deepEqual(keys({}), []));
test("alíquotas: lista o que falta, conta pedido parado e respeita a trava desligada", () => {
  assert.deepEqual(keys({ rates: [] }), ["aliquotas"]);
  assert.deepEqual(keys({ rates: [], taxRequired: false }), []);
  assert.equal(missingPurposes([]).length, FX_PURPOSES.length);
  assert.deepEqual(missingPurposes([...all.slice(1), { purpose: ` ${FX_PURPOSES[0].toUpperCase()} `, direction: "entrada" }]), []);
  const requests = [{ protocol: "A", purpose: FX_PURPOSES[0], direction: "entrada" }];
  assert.equal(stuckRequests({ rates: all, requests }).length, 1, "regra de envio não serve para recebimento");
  assert.deepEqual(keys({ requests }), ["aliquotas"]);
});
test("cada fato gera o seu item", () => {
  assert.deepEqual(keys({ activeInstitutions: 0, clientsWithoutApproval: 1, instructionsToConfirm: 1, provisionalReferences: 1, customsOverdue: 1, closingsWithoutCommissionRule: 1 }), ["instituicoes", "cadastro_banco", "instrucoes", "referencia_banco", "aduaneiro", "comissao"]);
  assert.deepEqual(keys({ approvalRequired: false, clientsWithoutApproval: 3 }), []);
});
test("e-mail: na hora, item novo após um dia, e semanal", () => {
  const t = new Date("2026-12-28T12:00:00Z"); const ago = (h: number) => new Date(t.getTime() - h * 3600_000).toISOString();
  assert.equal(reminderDue([], {}, t), false);
  assert.equal(reminderDue(["a"], {}, t), true);
  assert.equal(reminderDue(["a"], { lastSentAt: ago(48), keys: ["a"] }, t), false);
  assert.equal(reminderDue(["a", "b"], { lastSentAt: ago(2), keys: ["a"] }, t), false);
  assert.equal(reminderDue(["a", "b"], { lastSentAt: ago(25), keys: ["a"] }, t), true);
  assert.equal(reminderDue(["a"], { lastSentAt: ago(24 * 7), keys: ["a"] }, t), true);
});
