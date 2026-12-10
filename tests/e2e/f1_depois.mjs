// Etapa B: branch fase1-seguranca-infra sobre a mesma base, depois da migração 0009.
import fs from "node:fs";
import { client, check, expectErr, failures, demandInput, BASE } from "./lib.mjs";
const MAIL = process.env.MAIL_LOG_FILE;
const lastLink = (to, path) => {
  const lines = fs.readFileSync(MAIL, "utf8").trim().split("\n").map((l) => JSON.parse(l)).filter((m) => m.to === to);
  const m = [...lines].reverse().find((x) => x.html.includes(path));
  return m ? new URL(m.html.match(new RegExp(`https?://[^"<\\s]+${path}\\?token=[A-Za-z0-9_-]+`))[0]).searchParams.get("token") : null;
};
const adm = client(), atk = client();
await adm.m("auth.login", { identifier: "master@hml.local", password: "hml-master-123456" });

// 1. Contas existentes revisadas pela migração
const users = await adm.q("admin.users");
const st = (e) => !!users.find((u) => u.email === e)?.emailVerifiedAt;
check("migração: Master e equipe ficam confirmados", st("master@hml.local") && st("assessor@demo.local"));
check("migração: conta do formulário fica sem confirmação", !st("vitima@hml.local"));

// 2. A falha não se repete
await atk.m("auth.login", { identifier: "vitima@hml.local", password: "senha-atacante-123" });
check("conta com e-mail não confirmado não vê demanda aberta com o mesmo e-mail", (await atk.q("portal.myDemands")).length === 0);
check("conta aparece como não confirmada", (await atk.q("auth.me")).emailVerified === false);

// 3. Cadastro novo: link de confirmação, vínculo só depois
const anon = client(), nova = client();
const d2 = await anon.m("public.createDemand", demandInput("nova@hml.local", "Nova Cliente"));
check("demanda: tela não afirma envio de e-mail sem provedor configurado", d2.mail === "nao_configurado", d2.mail);
const reg = await nova.m("auth.register", { name: "Nova Cliente", email: "nova@hml.local", password: "senha-nova-12345" });
check("cadastro informa o status do e-mail de confirmação", reg.verifyMail === "nao_configurado");
const nid = (await adm.q("admin.users")).find((u) => u.email === "nova@hml.local").id;
await adm.m("admin.approveUser", { id: nid, role: "cliente", canImport: false });
check("antes de confirmar: 0 demandas", (await nova.q("portal.myDemands")).length === 0);
const tk = lastLink("nova@hml.local", "/confirmar-email");
check("link de confirmação chegou", !!tk);
check("reenvio imediato é barrado (1 por minuto)", !!(await expectErr(() => nova.m("auth.resendVerification"))));
const v = await anon.m("auth.verifyEmail", { token: tk });
check("link confirma o e-mail", v.ok && (await nova.q("auth.me")).emailVerified === true);
check("depois de confirmar: a demanda aparece", (await nova.q("portal.myDemands")).some((x) => x.protocol === d2.protocol));
check("link é de uso único", /já foi usado/.test(await expectErr(() => anon.m("auth.verifyEmail", { token: tk })) ?? ""));
check("token inventado é recusado", /inválido/.test(await expectErr(() => anon.m("auth.verifyEmail", { token: "x".repeat(43) })) ?? ""));

// 4. Esqueci a senha
const other = client(); await other.m("auth.login", { identifier: "nova@hml.local", password: "senha-nova-12345" });
const r1 = await anon.m("auth.requestPasswordReset", { email: "nova@hml.local" });
const r2 = await anon.m("auth.requestPasswordReset", { email: "naoexiste@hml.local" });
check("pedido de redefinição responde igual para e-mail com e sem conta", JSON.stringify(r1) === JSON.stringify(r2));
const rt = lastLink("nova@hml.local", "/redefinir-senha");
check("senha curta é recusada", !!(await expectErr(() => anon.m("auth.resetPassword", { token: rt, password: "curta" }))));
await anon.m("auth.resetPassword", { token: rt, password: "senha-nova-trocada-1" });
check("redefinição derruba sessões abertas", (await other.q("auth.me")) === null && (await nova.q("auth.me")) === null);
check("senha antiga deixa de valer", !!(await expectErr(() => nova.m("auth.login", { identifier: "nova@hml.local", password: "senha-nova-12345" }))));
await nova.m("auth.login", { identifier: "nova@hml.local", password: "senha-nova-trocada-1" });
check("senha nova entra", (await nova.q("auth.me"))?.email === "nova@hml.local");
check("link de redefinição é de uso único", !!(await expectErr(() => anon.m("auth.resetPassword", { token: rt, password: "outra-senha-12345" }))));

// 5. Troca de senha logado: mantém esta sessão, derruba as outras
const s2 = client(); await s2.m("auth.login", { identifier: "nova@hml.local", password: "senha-nova-trocada-1" });
await nova.m("auth.changePassword", { current: "senha-nova-trocada-1", password: "senha-final-123456" });
check("troca de senha mantém a sessão atual", (await nova.q("auth.me"))?.email === "nova@hml.local");
check("troca de senha derruba a outra sessão", (await s2.q("auth.me")) === null);

// 6. Documentos no armazenamento persistente (S3 local no lugar do R2)
const health = await (await fetch(BASE + "/api/health")).json();
check("armazenamento ativo é o R2", health.storage === "r2", health.storage);
const pdf = Buffer.concat([Buffer.from("%PDF-1.4\n"), Buffer.alloc(200, 32), Buffer.from("\n%%EOF")]);
const item = (await anon.q("public.track", { protocol: d2.protocol, email: "nova@hml.local" })).docs.find((x) => x.required).id;
const fd = new FormData(); fd.set("protocol", d2.protocol); fd.set("email", "nova@hml.local"); fd.set("itemId", item); fd.set("file", new Blob([pdf], { type: "application/pdf" }), "rg teste.pdf");
const up = await fetch(BASE + "/api/upload", { method: "POST", body: fd });
check("upload grava no bucket", up.ok, String(up.status));
const det = await adm.q("admin.demand", { id: d2.id }).catch(() => null);
const url = det ? JSON.stringify(det).match(/\/uploads\/[^"]+/)?.[0] : null;
check("documento ligado à demanda", !!url, url ?? "");
if (url) {
  const r = await adm.raw(url);
  const loc = r.headers.get("location") ?? "";
  check("equipe recebe URL assinada e temporária", r.status === 302 && /X-Amz-Expires=120/.test(loc) && /X-Amz-Signature=/.test(loc));
  const got = Buffer.from(await (await fetch(loc)).arrayBuffer());
  check("arquivo baixado é o mesmo enviado", got.equals(pdf));
  check("cliente não abre o arquivo da equipe", (await nova.raw(url)).status === 403);
  check("sem login não abre", (await fetch(BASE + url, { redirect: "manual" })).status === 403);
  const open = (await fetch(loc.split("?")[0])).ok;
  console.log(`${open ? "AVISO " : "PASSOU"}  URL do bucket sem assinatura ${open ? "abriu no simulador local (ele não exige assinatura); conferir no R2 real, que nasce privado" : "é recusada"}`);
}
// arquivo antigo, gravado em disco antes do R2
const legacy = await adm.raw("/uploads/legado-teste.pdf");
check("arquivo antigo do disco continua abrindo", legacy.status === 200);
const mig = await (await adm.raw("/api/admin/storage-migrate", { method: "POST" })).json();
check("cópia do disco para o R2 sem apagar", mig.ok && mig.copied >= 1 && fs.existsSync(process.env.UPLOAD_DIR + "/legado-teste.pdf"), JSON.stringify(mig));
check("cliente não dispara a cópia", (await nova.raw("/api/admin/storage-migrate", { method: "POST" })).status === 403);

console.log(`\n${failures() ? failures() + " falha(s)" : "todos os testes passaram"}`);
process.exit(failures() ? 1 : 0);
