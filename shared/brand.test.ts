import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { brand, brandProblems, brandWords, readBrand } from "./brand";

const ids = fs.readdirSync("brands").filter((d) => fs.existsSync(`brands/${d}/brand.json`));

test("sem BRAND vale a Propósito, com as formas certas", { skip: !!process.env.BRAND && process.env.BRAND !== "proposito" }, () => {
  assert.equal(brand.id, "proposito");
  assert.equal(brand.site, "Propósito Hub Financeiro");
  assert.equal(brand.COMPANY, "PROPÓSITO PARTNERS");
  assert.deepEqual([brand.a, brand.da, brand.pela, brand.crase], ["a", "da", "pela", "à"]);
});
test("todas as marcas do repositório estão completas", () => { assert.ok(ids.includes("proposito")); for (const id of ids) assert.deepEqual(brandProblems(readBrand(id), id), [], id); });
test("marca masculina muda os artigos", () => { const b = brandWords(readBrand("exemplo")); assert.deepEqual([b.a, b.da, b.pela, b.Pela, b.crase], ["o", "do", "pelo", "Pelo", "ao"]); });
test("marca inexistente, id estranho ou dado faltando nunca cai em outra marca", () => {
  assert.throws(() => readBrand("nao-existe"), /não encontrada/);
  for (const id of ["../segredo", "A", "a b", ""]) assert.throws(() => readBrand(id), /inválida/);
  const b = readBrand("exemplo");
  assert.ok(brandProblems({ ...b, entities: [] }, "exemplo").length);
  assert.ok(brandProblems({ ...b, theme: { "--x": "red;}</style><script>" } }, "exemplo").length);
  assert.ok(brandProblems({ ...b, company: "<b>x</b>" }, "exemplo").length);
  assert.ok(brandProblems({ ...b, website: "javascript:alert(1)" }, "exemplo").length);
});
test("com outra marca, textos legais, contrato, e-mails e abas não citam a Propósito", () => {
  const code = `Promise.all(["./shared/legal.ts","./shared/contract.ts","./shared/fxgroup.ts","./shared/partnerEmail.ts","./shared/staff.ts","./shared/oauth.ts","./server/_core/integrations/notify.ts","./server/env.ts","./shared/modules.ts"].map((p)=>import(p))).then(([L,C,G,P,S,O,N,E,M])=>{
    const p={legalName:"X",document:"11.222.333/0001-81",address:"R",pixKey:"k",commissionPct:1};
    console.log(JSON.stringify([L.legalDocs(),C.contractPlainText(p),G.groupSubject("1"),G.groupDescription("1"),P,S.inactiveLoginMessage({}),O,N.mailLayout("t","b"),E.env.mailFrom,E.env.masterEmail,M.MODULES]));process.exit(0)})`;
  const { MAIL_FROM, MASTER_EMAIL, ...rest } = process.env;
  const r = spawnSync("npx", ["tsx", "-e", code], { env: { ...rest, BRAND: "exemplo" }, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /Grupo Modelo Câmbio/);
  assert.doesNotMatch(r.stdout, /prop[oó]sito|porto alegre|madke|valente|37\.943/i);
  assert.doesNotMatch(r.stdout, /Partnership/);
});
test("nenhuma tela ou texto volta a ter a marca escrita à mão", () => {
  const bad: string[] = [];
  const walk = (d: string) => { for (const f of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, f.name); if (f.isDirectory()) { if (f.name !== "tests") walk(p); } else if (/\.tsx?$/.test(f.name) && !/\.test\.ts$/.test(f.name) && p !== path.join("shared", "brand.ts")) {
    const src = fs.readFileSync(p, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/.*$/gm, "");
    if (/Prop[óo]sito|PROP[ÓO]SITO|propositohub|Porto Alegre|Cuidamos do que é seu/.test(src)) bad.push(p); } } };
  for (const d of ["client/src", "server", "shared"]) walk(d);
  assert.deepEqual(bad, []);
});
