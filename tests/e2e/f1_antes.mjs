// Etapa A: código atual de produção. Monta a situação que a migração precisa corrigir.
import { client, check, demandInput } from "./lib.mjs";
const anon = client(), atk = client(), adm = client();
const d = await anon.m("public.createDemand", demandInput("vitima@hml.local", "Vítima Teste"));
await atk.m("auth.register", { name: "Atacante Teste", email: "vitima@hml.local", password: "senha-atacante-123" });
await adm.m("auth.login", { identifier: "master@hml.local", password: "hml-master-123456" });
const users = await adm.q("admin.users");
const u = users.find((x) => x.email === "vitima@hml.local");
await adm.m("admin.approveUser", { id: u.id, role: "cliente", canImport: false });
await atk.m("auth.login", { identifier: "vitima@hml.local", password: "senha-atacante-123" });
const mine = await atk.q("portal.myDemands");
check("[antes] falha reproduzida: conta com e-mail alheio vê a demanda da vítima", mine.some((x) => x.protocol === d.protocol), `${mine.length} demanda(s)`);
