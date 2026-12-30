import { brand } from "../../shared/brand";
import crypto from "node:crypto";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { and, desc, eq, gte, inArray, sql, ilike, or } from "drizzle-orm";
import { db, dbDriver } from "../db";
import { env } from "../env";
import { users, authIdentities, staffInvites, passwordResets, emailVerifications, demands, demandDocs, indicators, contractAcceptances, closings, commissions, apiKeys, webhooks, auditLog, mailLog, inboxMessages, sentMessages } from "../schema";
import { router, publicProcedure, authed, authedAny, staffProcedure, masterProcedure, audit } from "./trpc";
import { hashPassword, verifyPassword, signSession, setSession, COOKIE } from "./auth";
import { normalizeUsername, usernameError } from "../../shared/username";
import { INVITE_DAYS, STAFF_ROLES, APPROVAL_ROLES, REJECT_REASON_MAX, PASSWORD_MIN, canChangeRole, canDecide, canReconsider, inactiveLoginMessage, inviteState, ROLE_LABEL, isStaffRole, isImportRole } from "../../shared/staff";
import { hierarchyRouter, linkUserToAdvisor, eligibleAdvisors } from "./hierarchy";
import { googleEnabled, readPending, clearPending, linkIdentity, tooManyTries, resetTries, homeFor } from "./google";
import { ensureChecklistRows, demandReadiness, newProtocol, newIndicatorCode, registerClosing, DuplicateClosingError, stageCounts, reverseClosing, ReverseError, generateMissingCommissions, moveDemandStage } from "./services";
import { getQuotes, getQuote, getPanel, getOnDate, getTicker, getPtaxD2, SYMBOLS } from "./integrations/ptax";
import { sendInboxMail } from "./integrations/inbox";
import { sendMail, mailLayout, emitEvent, whatsappNotify, verifyTurnstile } from "./integrations/notify";
import { triage } from "./integrations/ai";
import { STAGES, SERVICES, ALL_SERVICES, DOC_STATUS, buildChecklist, type Profile, type ServiceKey } from "../../shared/catalog";
import { calcBoleta } from "../../shared/boleta";
import { ensureClosingGroup, groupOnReversal, groupsRouter } from "./hub/groups";
import { connectorsRouter } from "./hub/connectorsAdmin";
import { partnerMailRouter } from "./partnerMail";
import { institutionFeeByName, syncIndicatorRule } from "./hub/commissionRules";
import { partners as hubPartners } from "../schema";
import { CONTRACT_VERSION, contractPlainText } from "../../shared/contract";
import { commissionFor } from "../../shared/commission";
import { crmRouter } from "./crm/router";
import { manualFxGate } from "./hub/bank";
import { isFx } from "../../shared/crmsync";
import { partnershipRouter } from "./partnership";
import { syncDemand, syncClosing } from "./crm/sync";
import { canImportCrm } from "../../shared/staff";
import { calcBaseRouter, canEditCalcBase } from "./hub/calcbase";
import { getLayerSettings, saveLayerSetting, layerPanel, categoryExtras } from "./layers";
import { getModuleSettings, saveModuleSettings, moduleUsage } from "./modules";
import { MODULE_STATES, MAINTENANCE_MESSAGE_MAX, canSetState, moduleByKey } from "../../shared/modules";
import { RESET_MINUTES_SELF, RESET_HOURS_ADMIN, RESET_REASON, RESET_REQUEST_MESSAGE, resetState, maskEmail, canAdminChangeEmail } from "../../shared/passwordreset";
import { emailError, phoneError, normalizePhoneBR, normalizeEmail } from "../../shared/contact";
import { emailDomainExists } from "./contactcheck";
import { documentError, parseDocument } from "../../shared/document";

const serviceKeys = ALL_SERVICES.map((s) => s.key) as [ServiceKey, ...ServiceKey[]];
const stageKeys = STAGES.map((s) => s.key) as [string, ...string[]];
const str = (max = 400) => z.string().trim().max(max);
const rec = z.record(z.string(), z.record(z.string(), z.string().max(4000)));
const flat = z.record(z.string(), z.string().max(4000));

const sha256 = (x: string) => crypto.createHash("sha256").update(x).digest("hex");
const baseUrl = () => env.appUrl.replace(/\/$/, "");
/** Quem pode receber demandas do Master: carteira (assessor, correspondente) e operação (assistente, sócio). */
const ASSIGNABLE_ROLES = ["assessor", "correspondente", "analista", "socio"] as const;
const escHtml = (x: string) => x.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c] as string));
/** Cria um link de nova senha de uso único. Links anteriores ainda não usados da mesma pessoa deixam de valer. */
async function issuePasswordReset(userId: number, ms: number, requestedBy: number | null) {
  await db.delete(passwordResets).where(and(eq(passwordResets.userId, userId), sql`${passwordResets.usedAt} is null`));
  const token = crypto.randomBytes(32).toString("hex");
  await db.insert(passwordResets).values({ userId, tokenHash: sha256(token), expiresAt: new Date(Date.now() + ms), requestedBy });
  return `${baseUrl()}/redefinir-senha/${token}`;
}
const resetMail = (name: string, link: string, validity: string, byTeam: boolean) => mailLayout("Criar uma nova senha", `<p>Olá, ${escHtml(name.split(" ")[0])}. ${byTeam ? `A equipe ${brand.short} gerou um link para você criar uma nova senha no ${brand.hub}.` : `Recebemos um pedido para criar uma nova senha da sua conta no ${brand.hub}.`}</p><p><a href="${link}">Criar nova senha</a></p><p style="color:#5b6b82;font-size:13px">O link vale por ${validity} e só pode ser usado uma vez. Se você não pediu, ignore este e-mail: sua senha atual continua valendo.</p>`);
/** Link de confirmação de e-mail do cadastro próprio, 48 horas, uso único. Links anteriores ainda não usados deixam de valer. */
const VERIFY_HOURS = 48;
async function issueEmailVerification(u: { id: number; name: string; email: string }) {
  await db.delete(emailVerifications).where(and(eq(emailVerifications.userId, u.id), sql`${emailVerifications.usedAt} is null`));
  const token = crypto.randomBytes(32).toString("hex");
  await db.insert(emailVerifications).values({ userId: u.id, tokenHash: sha256(token), expiresAt: new Date(Date.now() + VERIFY_HOURS * 3600_000) });
  const link = `${baseUrl()}/confirmar-email/${token}`;
  await sendMail(u.email, `Confirme seu e-mail no ${brand.hub}`, mailLayout("Confirme seu e-mail", `<p>Olá, ${escHtml(u.name.split(" ")[0])}. Para ativar sua conta no ${brand.hub}, confirme que este e-mail é seu.</p><p><a href="${link}">Confirmar e-mail</a></p><p style="color:#5b6b82;font-size:13px">O link vale por ${VERIFY_HOURS} horas. Se você não pediu esta conta, ignore esta mensagem.</p>`)).catch(() => null);
  return link;
}
/** Mesma resposta exista ou não a conta: não revela quem tem cadastro. */
const SIGNUP_MESSAGE = "Enviamos um link para o seu e-mail. Abra a mensagem e confirme para continuar.";
async function findResetToken(token: string) {
  const [r] = await db.select().from(passwordResets).where(eq(passwordResets.tokenHash, sha256(token))).limit(1);
  return r ?? null;
}

const authRouter = router({
  me: publicProcedure.query(({ ctx }) => ctx.user ? { id: ctx.user.id, name: ctx.user.name, email: ctx.user.email, username: ctx.user.username, role: ctx.user.role, approved: ctx.user.approved, mustChangePassword: ctx.user.mustChangePassword, canImport: canImportCrm(ctx.user), canEditCalcBase: canEditCalcBase(ctx.user), emailVerified: !!ctx.user.emailVerifiedAt } : null),
  /** Entra com e-mail ou nome de usuário. A mesma mensagem para qualquer erro, para não revelar quais contas existem. */
  login: publicProcedure.input(z.object({ identifier: str(160).optional(), email: str(160).optional(), password: z.string().min(1).max(200) })).mutation(async ({ input, ctx }) => {
    const id = (input.identifier ?? input.email ?? "").trim().toLowerCase();
    if (!id) throw new TRPCError({ code: "BAD_REQUEST", message: "Informe o e-mail ou o usuário." });
    const [u] = await db.select().from(users).where(id.includes("@") ? eq(users.email, id) : eq(users.username, id)).limit(1);
    if (!u || !verifyPassword(input.password, u.passwordHash)) throw new TRPCError({ code: "UNAUTHORIZED", message: "E-mail/usuário ou senha incorretos." });
    // Senha conferiu: quem é dono da conta pode saber por que não entra (recusa ou desativação), sem revelar contas a terceiros.
    if (!u.active) throw new TRPCError({ code: "FORBIDDEN", message: inactiveLoginMessage(u) });
    setSession(ctx.res, signSession(u.id, u.role, u.sessionVersion));
    return { role: u.role, name: u.name, approved: u.approved };
  }),
  /** Cadastro próprio: cria a conta e envia o link de confirmação. A sessão só abre ao confirmar o e-mail. */
  register: publicProcedure.input(z.object({ name: str(120).min(2), email: str(160).email(), password: z.string().min(PASSWORD_MIN).max(200), phone: str(40).optional() })).mutation(async ({ input }) => {
    const email = input.email.toLowerCase();
    const [dup] = await db.select().from(users).where(eq(users.email, email)).limit(1);
    if (dup) {
      // avisa o dono do e-mail, sem contar a quem tentou que a conta existe
      if (dup.active && !tooManyTries(`signupdup:${email}`, 2, 60 * 60_000)) await sendMail(email, "Tentativa de cadastro com o seu e-mail", mailLayout("Você já tem conta", `<p>Olá, ${escHtml(dup.name.split(" ")[0])}. Alguém tentou criar uma conta no ${brand.hub} com este e-mail, que já tem cadastro.</p><p>Se foi você, <a href="${baseUrl()}/entrar">entre com a sua senha</a> ou use <a href="${baseUrl()}/esqueci-senha">Esqueci minha senha</a>. Se não foi, ignore esta mensagem.</p>`)).catch(() => null);
      return { checkEmail: true as const, message: SIGNUP_MESSAGE };
    }
    const [u] = await db.insert(users).values({ email, name: input.name, phone: input.phone, passwordHash: hashPassword(input.password), role: "cliente", approved: false }).returning();
    await issueEmailVerification(u);
    await audit(u.email, "user.signup", "user", u.id, { via: "formulario", approved: false });
    return { checkEmail: true as const, message: SIGNUP_MESSAGE };
  }),
  /** Abre o link de confirmação: marca o e-mail como confirmado e já entra na conta. */
  verifyEmail: publicProcedure.input(z.object({ token: z.string().min(20).max(200) })).mutation(async ({ input, ctx }) => {
    const [r] = await db.select().from(emailVerifications).where(eq(emailVerifications.tokenHash, sha256(input.token))).limit(1);
    if (!r) throw new TRPCError({ code: "BAD_REQUEST", message: "Link não encontrado. Entre na sua conta e peça um novo." });
    if (r.usedAt) throw new TRPCError({ code: "BAD_REQUEST", message: "Este link já foi usado. Entre com o seu e-mail e senha." });
    if (new Date(r.expiresAt).getTime() < Date.now()) throw new TRPCError({ code: "BAD_REQUEST", message: "Este link expirou. Entre na sua conta e peça um novo." });
    const [u] = await db.select().from(users).where(eq(users.id, r.userId)).limit(1);
    if (!u || !u.active) throw new TRPCError({ code: "FORBIDDEN", message: u ? inactiveLoginMessage(u) : "Conta não encontrada." });
    const done = await db.update(emailVerifications).set({ usedAt: new Date() }).where(and(eq(emailVerifications.id, r.id), sql`${emailVerifications.usedAt} is null`)).returning({ id: emailVerifications.id });
    if (!done.length) throw new TRPCError({ code: "BAD_REQUEST", message: "Este link já foi usado. Entre com o seu e-mail e senha." });
    await db.update(users).set({ emailVerifiedAt: u.emailVerifiedAt ?? new Date() }).where(eq(users.id, u.id));
    await audit(u.email, "user.email.verified", "user", u.id);
    setSession(ctx.res, signSession(u.id, u.role, u.sessionVersion));
    return { role: u.role, approved: u.approved, home: homeFor(u.role) };
  }),
  /** Reenvia o link de confirmação para quem já entrou e ainda não confirmou. */
  resendVerification: authedAny.mutation(async ({ ctx }) => {
    if (ctx.user.emailVerifiedAt) return { ok: true, already: true };
    if (tooManyTries(`verify:${ctx.user.id}`, 3, 60 * 60_000)) throw new TRPCError({ code: "TOO_MANY_REQUESTS", message: "Você já pediu alguns links. Aguarde um pouco e confira a caixa de spam." });
    await issueEmailVerification(ctx.user);
    return { ok: true, already: false };
  }),
  /** Esqueci minha senha: mesma resposta exista ou não a conta. Conta inativa não recebe link. */
  requestPasswordReset: publicProcedure.input(z.object({ identifier: str(160).min(3) })).mutation(async ({ input }) => {
    const id = input.identifier.trim().toLowerCase();
    if (tooManyTries(`reset:${id}`, 3, 15 * 60_000)) return { ok: true, message: RESET_REQUEST_MESSAGE };
    const [u] = await db.select().from(users).where(id.includes("@") ? eq(users.email, id) : eq(users.username, id)).limit(1);
    if (u && u.active) {
      const link = await issuePasswordReset(u.id, RESET_MINUTES_SELF * 60_000, null);
      await sendMail(u.email, `Criar uma nova senha no ${brand.hub}`, resetMail(u.name, link, `${RESET_MINUTES_SELF} minutos`, false)).catch(() => null);
      await audit(u.email, "password.reset.request", "user", u.id);
    }
    return { ok: true, message: RESET_REQUEST_MESSAGE };
  }),
  resetInfo: publicProcedure.input(z.object({ token: z.string().min(20).max(200) })).query(async ({ input }) => {
    const r = await findResetToken(input.token);
    if (!r) return { valid: false as const, reason: "Link não encontrado. Peça um novo em Esqueci minha senha." };
    const st = resetState(r);
    if (st !== "valido") return { valid: false as const, reason: RESET_REASON[st] };
    const [u] = await db.select().from(users).where(eq(users.id, r.userId)).limit(1);
    if (!u || !u.active) return { valid: false as const, reason: `Esta conta está desativada. Fale com a equipe ${brand.short}.` };
    return { valid: true as const, email: maskEmail(u.email), username: u.username };
  }),
  /** Grava a nova senha, invalida o link e já abre a sessão. */
  resetPassword: publicProcedure.input(z.object({ token: z.string().min(20).max(200), password: z.string().min(PASSWORD_MIN).max(200) })).mutation(async ({ input, ctx }) => {
    const r = await findResetToken(input.token);
    if (!r || resetState(r) !== "valido") throw new TRPCError({ code: "BAD_REQUEST", message: r ? RESET_REASON[resetState(r) as "usado" | "expirado"] : "Link inválido. Peça um novo em Esqueci minha senha." });
    const [u] = await db.select().from(users).where(eq(users.id, r.userId)).limit(1);
    if (!u || !u.active) throw new TRPCError({ code: "FORBIDDEN", message: u ? inactiveLoginMessage(u) : "Conta não encontrada." });
    const done = await db.update(passwordResets).set({ usedAt: new Date() }).where(and(eq(passwordResets.id, r.id), sql`${passwordResets.usedAt} is null`)).returning({ id: passwordResets.id });
    if (!done.length) throw new TRPCError({ code: "BAD_REQUEST", message: RESET_REASON.usado });
    const [nu] = await db.update(users).set({ passwordHash: hashPassword(input.password), passwordSet: true, mustChangePassword: false, emailVerifiedAt: u.emailVerifiedAt ?? new Date(), sessionVersion: sql`${users.sessionVersion} + 1` }).where(eq(users.id, u.id)).returning();
    await db.delete(passwordResets).where(and(eq(passwordResets.userId, u.id), sql`${passwordResets.usedAt} is null`));
    resetTries(`reset:${u.email}`); if (u.username) resetTries(`reset:${u.username}`);
    await audit(u.email, "password.reset", "user", u.id, r.requestedBy ? { via: "link da equipe" } : { via: "esqueci minha senha" });
    await sendMail(u.email, `Sua senha do ${brand.hub} foi alterada`, mailLayout("Senha alterada", `<p>Olá, ${escHtml(u.name.split(" ")[0])}. A senha da sua conta acabou de ser alterada.</p><p style="color:#5b6b82;font-size:13px">Se não foi você, fale com a equipe ${brand.short} imediatamente.</p>`)).catch(() => null);
    setSession(ctx.res, signSession(nu.id, nu.role, nu.sessionVersion)); // as outras sessões abertas caem
    return { role: u.role, approved: u.approved, home: homeFor(u.role) };
  }),
  logout: publicProcedure.mutation(({ ctx }) => { ctx.res.clearCookie(COOKIE, { path: "/" }); return { ok: true }; }),

  inviteInfo: publicProcedure.input(z.object({ token: z.string().min(20).max(200) })).query(async ({ input }) => {
    const [i] = await db.select().from(staffInvites).where(eq(staffInvites.tokenHash, crypto.createHash("sha256").update(input.token).digest("hex"))).limit(1);
    if (!i) return { valid: false as const, reason: "Convite não encontrado." };
    const st = inviteState(i);
    if (st !== "pendente") return { valid: false as const, reason: st === "aceito" ? "Este convite já foi usado." : st === "expirado" ? "Este convite expirou. Peça um novo ao administrador." : "Este convite foi revogado." };
    return { valid: true as const, email: i.email, role: i.role };
  }),
  acceptInvite: publicProcedure.input(z.object({ token: z.string().min(20).max(200), name: str(120).min(2), password: z.string().min(10).max(200) })).mutation(async ({ input, ctx }) => {
    const [i] = await db.select().from(staffInvites).where(eq(staffInvites.tokenHash, crypto.createHash("sha256").update(input.token).digest("hex"))).limit(1);
    if (!i || inviteState(i) !== "pendente") throw new TRPCError({ code: "BAD_REQUEST", message: "Convite inválido, usado ou expirado." });
    const [has] = await db.select({ id: users.id }).from(users).where(eq(users.email, i.email)).limit(1);
    if (has) throw new TRPCError({ code: "CONFLICT", message: "Esse e-mail já tem conta. Entre com a sua senha." });
    const [u] = await db.insert(users).values({ email: i.email, name: input.name, role: i.role, passwordHash: hashPassword(input.password), emailVerifiedAt: new Date() }).returning();
    await db.update(staffInvites).set({ acceptedAt: new Date(), acceptedBy: u.id }).where(eq(staffInvites.id, i.id));
    setSession(ctx.res, signSession(u.id, u.role, u.sessionVersion));
    await audit(u.email, "admin.invite.accept", "invite", i.id, { role: i.role });
    return { role: u.role, home: homeFor(u.role) };
  }),
  /** Convite aceito com Google: o e-mail verificado pelo Google precisa ser o do convite. */
  acceptInviteGoogle: publicProcedure.mutation(async ({ ctx }) => {
    const p = readPending(ctx.req);
    if (!p || p.typ !== "signup" || !p.inv) throw new TRPCError({ code: "BAD_REQUEST", message: "O login com Google expirou. Comece de novo." });
    const [i] = await db.select().from(staffInvites).where(eq(staffInvites.id, p.inv)).limit(1);
    if (!i || inviteState(i) !== "pendente" || i.email !== p.email) throw new TRPCError({ code: "BAD_REQUEST", message: "Convite inválido, usado ou expirado." });
    const [has] = await db.select({ id: users.id }).from(users).where(eq(users.email, i.email)).limit(1);
    if (has) throw new TRPCError({ code: "CONFLICT", message: "Esse e-mail já tem conta." });
    const [u] = await db.insert(users).values({ email: i.email, name: p.name, role: i.role, passwordSet: false, emailVerifiedAt: new Date(), passwordHash: hashPassword(crypto.randomBytes(24).toString("hex")) }).returning();
    await linkIdentity(u.id, p);
    await db.update(staffInvites).set({ acceptedAt: new Date(), acceptedBy: u.id }).where(eq(staffInvites.id, i.id));
    clearPending(ctx.res); setSession(ctx.res, signSession(u.id, u.role, u.sessionVersion));
    await audit(u.email, "admin.invite.accept", "invite", i.id, { role: i.role, via: "google" });
    return { role: u.role, home: homeFor(u.role) };
  }),
  /** Estado do login com Google: botão ativo e vínculo/cadastro pendente (cookie assinado, 15 min). */
  google: publicProcedure.query(async ({ ctx }) => { const p = readPending(ctx.req); let inviteRole: string | null = null; if (p?.inv) { const [i] = await db.select().from(staffInvites).where(eq(staffInvites.id, p.inv)).limit(1); if (i && inviteState(i) === "pendente") inviteRole = i.role; } return { enabled: googleEnabled(), pending: p ? { kind: p.typ, email: p.email, name: p.name, inviteRole } : null }; }),
  /** Mesmo e-mail já cadastrado: o vínculo só vale depois de provar acesso com a senha da conta existente. */
  confirmGoogleLink: publicProcedure.input(z.object({ password: z.string().min(1).max(200) })).mutation(async ({ input, ctx }) => {
    const p = readPending(ctx.req);
    if (!p || p.typ !== "link" || !p.uid) throw new TRPCError({ code: "BAD_REQUEST", message: "O login com Google expirou. Comece de novo." });
    if (tooManyTries(`link:${p.uid}`)) throw new TRPCError({ code: "TOO_MANY_REQUESTS", message: "Muitas tentativas. Aguarde alguns minutos." });
    const [u] = await db.select().from(users).where(eq(users.id, p.uid)).limit(1);
    if (!u || !u.active || !verifyPassword(input.password, u.passwordHash)) throw new TRPCError({ code: "UNAUTHORIZED", message: "Senha incorreta." });
    const [taken] = await db.select({ id: authIdentities.id }).from(authIdentities).where(and(eq(authIdentities.provider, "google"), eq(authIdentities.subject, p.sub))).limit(1);
    if (taken) throw new TRPCError({ code: "CONFLICT", message: "Este Google já está vinculado a uma conta." });
    const [has] = await db.select({ id: authIdentities.id }).from(authIdentities).where(and(eq(authIdentities.userId, u.id), eq(authIdentities.provider, "google"))).limit(1);
    if (has) throw new TRPCError({ code: "CONFLICT", message: "Esta conta já tem um Google vinculado. Entre com ele ou desvincule em Minha conta." });
    await linkIdentity(u.id, p); resetTries(`link:${p.uid}`); clearPending(ctx.res);
    setSession(ctx.res, signSession(u.id, u.role, u.sessionVersion));
    await audit(u.email, "google.link", "user", u.id, { googleEmail: p.email, via: "senha" });
    return { role: u.role, home: homeFor(u.role) };
  }),
  /** Primeiro acesso como cliente. Outros papéis seguem convite da equipe ou o cadastro de indicador (com aprovação). */
  completeGoogleSignup: publicProcedure.input(z.object({ phone: str(40).optional() })).mutation(async ({ input, ctx }) => {
    const p = readPending(ctx.req);
    if (!p || p.typ !== "signup") throw new TRPCError({ code: "BAD_REQUEST", message: "O login com Google expirou. Comece de novo." });
    const [dup] = await db.select({ id: users.id }).from(users).where(eq(users.email, p.email)).limit(1);
    if (dup) throw new TRPCError({ code: "CONFLICT", message: "Este e-mail já tem cadastro. Entre com Google de novo para vincular." });
    const [u] = await db.insert(users).values({ email: p.email, name: p.name, phone: input.phone, role: "cliente", approved: false, passwordSet: false, emailVerifiedAt: new Date(), passwordHash: hashPassword(crypto.randomBytes(24).toString("hex")) }).returning();
    await linkIdentity(u.id, p); clearPending(ctx.res);
    setSession(ctx.res, signSession(u.id, u.role, u.sessionVersion));
    await audit(u.email, "google.signup", "user", u.id, { approved: false });
    return { role: u.role, home: homeFor(u.role) };
  }),
  identities: authedAny.query(async ({ ctx }) => {
    const [g] = await db.select().from(authIdentities).where(and(eq(authIdentities.userId, ctx.user.id), eq(authIdentities.provider, "google"))).limit(1);
    return { google: g ? { email: g.email, since: g.createdAt.toISOString() } : null, passwordSet: ctx.user.passwordSet, enabled: googleEnabled() };
  }),
  unlinkGoogle: authedAny.input(z.object({ password: z.string().min(1).max(200) })).mutation(async ({ input, ctx }) => {
    if (!ctx.user.passwordSet) throw new TRPCError({ code: "BAD_REQUEST", message: "Crie uma senha antes de desvincular o Google, senão você perde o acesso." });
    if (tooManyTries(`unlink:${ctx.user.id}`)) throw new TRPCError({ code: "TOO_MANY_REQUESTS", message: "Muitas tentativas. Aguarde alguns minutos." });
    if (!verifyPassword(input.password, ctx.user.passwordHash)) throw new TRPCError({ code: "UNAUTHORIZED", message: "Senha incorreta." });
    await db.delete(authIdentities).where(and(eq(authIdentities.userId, ctx.user.id), eq(authIdentities.provider, "google")));
    resetTries(`unlink:${ctx.user.id}`);
    await audit(ctx.user.email, "google.unlink", "user", ctx.user.id);
    return { ok: true };
  }),
  /** Conta criada pelo Google ainda sem senha: define uma para poder entrar também por e-mail. */
  /** Troca de e-mail de login da equipe. Exige a senha atual. Clientes ficam de fora: as demandas deles são ligadas ao e-mail de contato. */
  changeEmail: authedAny.input(z.object({ password: z.string().min(1).max(200), email: str(160).email() })).mutation(async ({ input, ctx }) => {
    if (!isStaffRole(ctx.user.role)) throw new TRPCError({ code: "FORBIDDEN", message: "A troca de e-mail é só para a equipe." });
    if (!ctx.user.passwordSet) throw new TRPCError({ code: "BAD_REQUEST", message: "Crie uma senha antes de trocar o e-mail." });
    if (tooManyTries(`email:${ctx.user.id}`)) throw new TRPCError({ code: "TOO_MANY_REQUESTS", message: "Muitas tentativas. Aguarde alguns minutos." });
    if (!verifyPassword(input.password, ctx.user.passwordHash)) throw new TRPCError({ code: "UNAUTHORIZED", message: "Senha incorreta." });
    const email = input.email.toLowerCase();
    if (email === ctx.user.email) throw new TRPCError({ code: "BAD_REQUEST", message: "Esse já é o seu e-mail de login." });
    const [dup] = await db.select({ id: users.id }).from(users).where(eq(users.email, email)).limit(1);
    if (dup) throw new TRPCError({ code: "CONFLICT", message: "Esse e-mail já está em uso por outra conta." });
    await db.update(users).set({ email }).where(eq(users.id, ctx.user.id));
    resetTries(`email:${ctx.user.id}`);
    await audit(email, "user.email.change", "user", ctx.user.id, { from: ctx.user.email, to: email });
    return { email };
  }),
  setUsername: authedAny.input(z.object({ username: str(40) })).mutation(async ({ input, ctx }) => {
    const bad = usernameError(input.username);
    if (bad) throw new TRPCError({ code: "BAD_REQUEST", message: bad });
    const username = normalizeUsername(input.username);
    const [dup] = await db.select({ id: users.id }).from(users).where(eq(users.username, username)).limit(1);
    if (dup && dup.id !== ctx.user.id) throw new TRPCError({ code: "CONFLICT", message: "Esse usuário já está em uso." });
    await db.update(users).set({ username }).where(eq(users.id, ctx.user.id));
    await audit(ctx.user.email, "user.username.set", "user", ctx.user.id, { username });
    return { username };
  }),
  changePassword: authedAny.input(z.object({ current: z.string().min(1).max(200), password: z.string().min(10).max(200) })).mutation(async ({ input, ctx }) => {
    if (!ctx.user.passwordSet) throw new TRPCError({ code: "BAD_REQUEST", message: "Use Criar senha." });
    if (tooManyTries(`pw:${ctx.user.id}`)) throw new TRPCError({ code: "TOO_MANY_REQUESTS", message: "Muitas tentativas. Aguarde alguns minutos." });
    if (!verifyPassword(input.current, ctx.user.passwordHash)) throw new TRPCError({ code: "UNAUTHORIZED", message: "Senha atual incorreta." });
    if (input.password === input.current) throw new TRPCError({ code: "BAD_REQUEST", message: "A nova senha precisa ser diferente da atual." });
    const [nu] = await db.update(users).set({ passwordHash: hashPassword(input.password), mustChangePassword: false, sessionVersion: sql`${users.sessionVersion} + 1` }).where(eq(users.id, ctx.user.id)).returning();
    setSession(ctx.res, signSession(nu.id, nu.role, nu.sessionVersion)); // esta sessão continua; as outras caem
    resetTries(`pw:${ctx.user.id}`);
    await audit(ctx.user.email, "password.change", "user", ctx.user.id);
    return { ok: true };
  }),
  setPassword: authedAny.input(z.object({ password: z.string().min(PASSWORD_MIN).max(200) })).mutation(async ({ input, ctx }) => {
    if (ctx.user.passwordSet) throw new TRPCError({ code: "BAD_REQUEST", message: "Esta conta já tem senha." });
    const [nu] = await db.update(users).set({ passwordHash: hashPassword(input.password), passwordSet: true, sessionVersion: sql`${users.sessionVersion} + 1` }).where(eq(users.id, ctx.user.id)).returning();
    setSession(ctx.res, signSession(nu.id, nu.role, nu.sessionVersion));
    await audit(ctx.user.email, "password.set", "user", ctx.user.id);
    return { ok: true };
  }),
});

const publicRouter = router({
  /** Estado das abas para montar menus e telas (o que está oculto ou desligado). */
  modules: publicProcedure.query(() => getModuleSettings()),
  quotes: publicProcedure.query(() => getQuotes()),
  ticker: publicProcedure.query(() => getTicker()),
  ptaxPanel: publicProcedure.input(z.object({ symbol: z.enum(SYMBOLS), days: z.number().int().min(2).max(400) })).query(({ input }) => getPanel(input.symbol, input.days)),
  ptaxOn: publicProcedure.input(z.object({ symbol: z.enum(SYMBOLS), date: z.string().length(10) })).query(({ input }) => getOnDate(input.symbol, input.date)),
  config: publicProcedure.query(async () => { const layers = await getLayerSettings(); return ({ google: googleEnabled(), turnstile: !!env.turnstileSecret, ga4: env.ga4 || null, services: SERVICES.length, privacyEmail: env.privacyEmail || null, privacyOfficer: env.privacyOfficer || null, camadas: layers.on, consorcioExtras: categoryExtras(layers) }); }),
  indicatorByCode: publicProcedure.input(z.object({ code: str(20) })).query(async ({ input }) => {
    const [i] = await db.select({ code: indicators.code, status: indicators.status }).from(indicators).where(eq(indicators.code, input.code.toUpperCase())).limit(1);
    return i && i.status === "ativo" ? { code: i.code } : null;
  }),
  /** Abre uma demanda. Funciona sem login; com login, vincula à conta. */
  createDemand: publicProcedure.input(z.object({
    profile: z.enum(["PF", "PJ"]),
    services: z.array(z.enum(serviceKeys)).min(1).max(serviceKeys.length),
    details: rec.optional(), kyc: flat.optional(), fidc: flat.optional(),
    notes: str(4000).optional(),
    contactName: str(120).min(2), contactRole: str(120).optional(),
    contactEmail: str(160).email({ error: "Informe um e-mail válido, como nome@empresa.com.br." }), contactPhone: str(40).optional(),
    companyOrPerson: str(160).optional(), document: str(20).optional(),
    ref: str(20).optional(), turnstile: str(2000).optional(),
  })).mutation(async ({ input, ctx }) => {
    if (!(await verifyTurnstile(input.turnstile, ctx.req.ip))) throw new TRPCError({ code: "FORBIDDEN", message: "Não foi possível validar o envio. Tente novamente." });
    const ce = emailError(input.contactEmail);
    if (ce) throw new TRPCError({ code: "BAD_REQUEST", message: ce });
    const pe = phoneError(input.contactPhone);
    if (pe) throw new TRPCError({ code: "BAD_REQUEST", message: pe });
    if (!(await emailDomainExists(input.contactEmail))) throw new TRPCError({ code: "BAD_REQUEST", message: "Não encontramos esse domínio de e-mail. Confira se digitou certo." });
    input.contactEmail = normalizeEmail(input.contactEmail);
    if (input.contactPhone) input.contactPhone = normalizePhoneBR(input.contactPhone) ?? input.contactPhone;
    const services = [...new Set(input.services)];
    // produtos das camadas só entram com o interruptor ligado
    const layered = (await getLayerSettings()).on;
    const open = layered ? ALL_SERVICES : SERVICES;
    const unsupported = services.filter((s) => !open.find((x) => x.key === s)?.profiles.includes(input.profile));
    if (unsupported.length) throw new TRPCError({ code: "BAD_REQUEST", message: `Serviço indisponível para ${input.profile}: ${unsupported.join(", ")}.` });
    // com as camadas ligadas o pedido começa pelo CPF ou CNPJ, e a pessoa sai dele
    const doc = layered ? parseDocument(input.document) : null;
    if (layered && !doc) throw new TRPCError({ code: "BAD_REQUEST", message: documentError(input.document)! });
    if (doc && doc.person !== input.profile) throw new TRPCError({ code: "BAD_REQUEST", message: doc.person === "PF" ? "O número informado é um CPF. Abra o pedido como pessoa física." : "O número informado é um CNPJ. Abra o pedido como pessoa jurídica." });
    let indicatorId: number | null = null;
    if (input.ref) {
      // indicador pendente também fica registrado na demanda; a comissão só sai quando ele estiver ativo
      const [i] = await db.select().from(indicators).where(and(eq(indicators.code, input.ref.toUpperCase()), inArray(indicators.status, ["ativo", "pendente"]))).limit(1);
      indicatorId = i?.id ?? null;
    }
    const amountRaw = Object.values(input.details ?? {}).map((d) => d.valor).find(Boolean);
    const amount = amountRaw ? Number(amountRaw.replace(/\./g, "").replace(",", ".")) : NaN;
    const protocol = newProtocol();
    const [d] = await db.insert(demands).values({
      protocol, userId: ctx.user?.id ?? null, indicatorId, profile: input.profile, services,
      payload: { details: input.details ?? {}, kyc: doc?.person === "PJ" && input.kyc ? { ...input.kyc, cnpj: doc.formatted } : input.kyc ?? {}, fidc: input.fidc ?? {}, notes: input.notes ?? "", ...(doc ? { document: doc.formatted } : {}) },
      contactName: input.contactName, contactRole: input.contactRole, contactEmail: input.contactEmail.toLowerCase(),
      contactPhone: input.contactPhone, companyOrPerson: input.companyOrPerson, amount: Number.isFinite(amount) ? String(amount) : null,
    }).returning();
    await ensureChecklistRows(d.id, input.profile, services);
    const link = `${env.appUrl}/acompanhar?protocolo=${protocol}`;
    sendMail(d.contactEmail, `Recebemos sua demanda ${protocol}`, mailLayout("Demanda recebida", `<p>Olá, ${d.contactName}. Sua demanda foi registrada com o protocolo <b>${protocol}</b>.</p><p>Acompanhe e envie os documentos pelo link: <a href="${link}">${link}</a></p>`));
    if (env.notifyEmail) sendMail(env.notifyEmail, `Nova demanda ${protocol}`, mailLayout("Nova demanda", `<p>${d.contactName} (${input.profile}) pediu: ${services.join(", ")}.</p>`));
    whatsappNotify(`Nova demanda ${protocol}: ${d.contactName} (${input.profile}) · ${services.join(", ")}`);
    emitEvent("demand.created", { protocol, profile: input.profile, services, indicatorId });
    void syncDemand(d.id);
    return { protocol, id: d.id };
  }),
  /** Acompanhamento sem login: protocolo + e-mail de contato. */
  track: publicProcedure.input(z.object({ protocol: str(40), email: str(160).email() })).mutation(async ({ input }) => {
    const [d] = await db.select().from(demands).where(and(eq(demands.protocol, input.protocol.toUpperCase()), eq(demands.contactEmail, input.email.toLowerCase()))).limit(1);
    if (!d) throw new TRPCError({ code: "NOT_FOUND", message: "Não encontramos uma demanda com esses dados." });
    return clientView(d.id);
  }),
});

async function clientView(demandId: number) {
  const r = await demandReadiness(demandId);
  if (!r) throw new TRPCError({ code: "NOT_FOUND" });
  const items = buildChecklist(r.demand.profile as Profile, r.demand.services as ServiceKey[]);
  const docs = items.map((i) => {
    const rows = r.docs.filter((d) => d.itemId === i.id && (d.fileName || d.status !== "pendente"));
    const status = rows.sort((a, b) => DOC_STATUS.indexOf(b.status as any) - DOC_STATUS.indexOf(a.status as any))[0]?.status ?? "pendente";
    return { ...i, status, files: rows.filter((x) => x.fileName).map((x) => ({ name: x.fileName!, url: x.fileUrl })), note: rows.find((x) => x.note)?.note ?? null };
  });
  const d = r.demand;
  return { protocol: d.protocol, stage: d.stage, profile: d.profile, services: d.services, contactName: d.contactName, createdAt: d.createdAt, readiness: r.readiness, docs };
}

/** Demandas da pessoa: as abertas logada e, com e-mail confirmado, as abertas sem login com o mesmo e-mail. */
const mineDemand = (u: typeof users.$inferSelect) => u.emailVerifiedAt ? or(eq(demands.userId, u.id), eq(demands.contactEmail, u.email)) : eq(demands.userId, u.id);
const portalRouter = router({
  myDemands: authed.query(async ({ ctx }) => db.select({ id: demands.id, protocol: demands.protocol, stage: demands.stage, services: demands.services, profile: demands.profile, createdAt: demands.createdAt }).from(demands).where(mineDemand(ctx.user)).orderBy(desc(demands.createdAt))),
  demand: authed.input(z.object({ protocol: str(40) })).query(async ({ input, ctx }) => {
    const [d] = await db.select().from(demands).where(and(eq(demands.protocol, input.protocol), mineDemand(ctx.user))).limit(1);
    if (!d) throw new TRPCError({ code: "NOT_FOUND" });
    return clientView(d.id);
  }),
});

const indicatorRouter = router({
  contractPreview: publicProcedure.input(z.object({ legalName: str(160), document: str(30), address: str(240).optional(), pixKey: str(120).optional(), commissionPct: z.number().min(0).max(100).default(0) })).query(({ input }) =>
    ({ version: CONTRACT_VERSION, text: contractPlainText({ legalName: input.legalName || "(nome)", document: input.document || "(documento)", address: input.address ?? "", pixKey: input.pixKey ?? "", commissionPct: input.commissionPct }) })),
  submitApplication: publicProcedure.input(z.object({
    name: str(120).min(2), email: str(160).email(), password: z.string().min(PASSWORD_MIN).max(200).optional(), viaGoogle: z.boolean().optional(), phone: str(40).optional(),
    legalName: str(160).min(2), document: str(30).min(11), address: str(240).optional(), pixKey: str(120).min(3),
    accept: z.literal(true), signerName: str(160).min(2), turnstile: str(2000).optional(),
  })).mutation(async ({ input, ctx }) => {
    if (!brand.legalReviewed) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "O contrato de indicador ainda está em revisão. O cadastro abre quando o texto for aprovado." });
    if (!(await verifyTurnstile(input.turnstile, ctx.req.ip))) throw new TRPCError({ code: "FORBIDDEN", message: "Não foi possível validar o envio." });
    const gp = input.viaGoogle ? readPending(ctx.req) : null;
    if (input.viaGoogle && (!gp || gp.typ !== "signup")) throw new TRPCError({ code: "BAD_REQUEST", message: "O login com Google expirou. Comece de novo." });
    if (!gp && !input.password) throw new TRPCError({ code: "BAD_REQUEST", message: "Informe uma senha de pelo menos 10 caracteres." });
    const email = (gp ? gp.email : input.email).toLowerCase();
    const [dup] = await db.select({ id: users.id }).from(users).where(eq(users.email, email)).limit(1);
    if (dup) throw new TRPCError({ code: "CONFLICT", message: "Esse e-mail já tem cadastro." });
    const [u] = await db.insert(users).values({ email, name: input.name, phone: input.phone, role: "indicador", passwordSet: !gp, emailVerifiedAt: gp ? new Date() : null, passwordHash: hashPassword(gp ? crypto.randomBytes(24).toString("hex") : input.password!) }).returning();
    if (gp) { await linkIdentity(u.id, gp); clearPending(ctx.res); } else await issueEmailVerification(u);
    const [ind] = await db.insert(indicators).values({ userId: u.id, legalName: input.legalName, document: input.document, address: input.address, pixKey: input.pixKey, code: newIndicatorCode(), commissionPct: "0", status: "pendente" }).returning();
    const text = contractPlainText({ legalName: input.legalName, document: input.document, address: input.address ?? "", pixKey: input.pixKey, commissionPct: 0 });
    await db.insert(contractAcceptances).values({ indicatorId: ind.id, version: CONTRACT_VERSION, textHash: crypto.createHash("sha256").update(text).digest("hex"), signerName: input.signerName, signerDocument: input.document, ip: ctx.req.ip, userAgent: String(ctx.req.headers["user-agent"] ?? "").slice(0, 200) });
    setSession(ctx.res, signSession(u.id, u.role, u.sessionVersion));
    if (env.notifyEmail) sendMail(env.notifyEmail, "Novo indicador aguardando aprovação", mailLayout("Novo indicador", `<p>${input.legalName} aceitou o contrato digital e aguarda contraparte e percentual.</p>`));
    emitEvent("indicator.applied", { id: ind.id, code: ind.code });
    await audit(email, "indicator.apply", "indicator", ind.id);
    return { code: ind.code };
  }),
  mine: authed.query(async ({ ctx }) => {
    const [ind] = await db.select().from(indicators).where(eq(indicators.userId, ctx.user.id)).limit(1);
    if (!ind) return null;
    const referred = await db.select({ id: demands.id, protocol: demands.protocol, stage: demands.stage, services: demands.services, createdAt: demands.createdAt, contactName: demands.contactName }).from(demands).where(eq(demands.indicatorId, ind.id)).orderBy(desc(demands.createdAt));
    const comms = await db.select().from(commissions).where(eq(commissions.indicatorId, ind.id)).orderBy(desc(commissions.createdAt));
    const [acc] = await db.select().from(contractAcceptances).where(eq(contractAcceptances.indicatorId, ind.id)).orderBy(desc(contractAcceptances.id)).limit(1);
    return { indicator: ind, referred, commissions: comms, acceptance: acc ?? null, link: `${env.appUrl}/demanda?ref=${ind.code}` };
  }),
});

const adminRouter = router({
  dashboard: staffProcedure.query(async () => {
    const counts = await stageCounts();
    const [tot] = await db.select({ n: sql<number>`count(*)::int`, amount: sql<string>`coalesce(sum(${demands.amount}),0)` }).from(demands);
    const [cl] = await db.select({ n: sql<number>`count(*)::int`, gross: sql<string>`coalesce(sum(${closings.gross}),0)`, net: sql<string>`coalesce(sum(${closings.gross}-${closings.taxes}-${closings.expenses}),0)` }).from(closings).where(sql`${closings.reversedAt} is null`);
    const [pend] = await db.select({ n: sql<number>`count(*)::int`, v: sql<string>`coalesce(sum(${commissions.amount}),0)` }).from(commissions).where(eq(commissions.status, "a_pagar"));
    const [ind] = await db.select({ n: sql<number>`count(*) filter (where status='pendente')::int`, a: sql<number>`count(*) filter (where status='ativo')::int` }).from(indicators);
    const byService = await db.execute(sql`select s as service, count(*)::int as n from demands, jsonb_array_elements_text(services) s group by s order by n desc`);
    const monthly = await db.execute(sql`select to_char(date_trunc('month', closed_at),'YYYY-MM') as month, sum(gross-taxes-expenses)::float as net from closings where reversed_at is null group by 1 order by 1 desc limit 12`);
    const [cm] = await db.select({ v: sql<string>`coalesce(sum(${commissions.amount}),0)` }).from(commissions).where(sql`${commissions.status} <> 'cancelado'`);
    const resultAfterCommissions = Math.round((Number(cl.net) - Number(cm.v)) * 100) / 100;
    return { counts, demands: tot.n, pipelineAmount: Number(tot.amount), closings: cl.n, gross: Number(cl.gross), net: Number(cl.net), resultAfterCommissions, commissionsDue: { n: pend.n, value: Number(pend.v) }, indicators: ind, byService: (byService as any).rows ?? byService, monthly: ((monthly as any).rows ?? monthly).reverse() };
  }),
  pipeline: staffProcedure.query(async () => db.select({ id: demands.id, protocol: demands.protocol, stage: demands.stage, services: demands.services, profile: demands.profile, name: demands.companyOrPerson, contact: demands.contactName, amount: demands.amount, assignee: demands.assignee, createdAt: demands.createdAt, indicatorId: demands.indicatorId, assessorId: demands.assessorId, assessorName: users.name }).from(demands).leftJoin(users, eq(users.id, demands.assessorId)).orderBy(desc(demands.updatedAt)).limit(500)),
  /** Pessoas que podem receber demandas. */
  assignableStaff: masterProcedure.query(() => db.select({ id: users.id, name: users.name, email: users.email, role: users.role }).from(users).where(and(inArray(users.role, [...ASSIGNABLE_ROLES]), eq(users.active, true), eq(users.approved, true))).orderBy(users.name)),
  /** O Master define quem atende a demanda. A pessoa é avisada por e-mail. */
  assignDemand: masterProcedure.input(z.object({ id: z.number(), assessorId: z.number().nullable() })).mutation(async ({ input, ctx }) => {
    const [d] = await db.select().from(demands).where(eq(demands.id, input.id)).limit(1);
    if (!d) throw new TRPCError({ code: "NOT_FOUND", message: "Demanda não encontrada." });
    let target: { id: number; name: string; email: string; role: string } | null = null;
    if (input.assessorId != null) {
      const [u] = await db.select({ id: users.id, name: users.name, email: users.email, role: users.role, active: users.active, approved: users.approved }).from(users).where(eq(users.id, input.assessorId)).limit(1);
      if (!u || !u.active || !u.approved || !(ASSIGNABLE_ROLES as readonly string[]).includes(u.role)) throw new TRPCError({ code: "BAD_REQUEST", message: "Escolha uma pessoa ativa da equipe (assessor, correspondente, assistente ou sócio)." });
      target = u;
    }
    if ((d.assessorId ?? null) === (input.assessorId ?? null)) return { ok: true, changed: false };
    await db.update(demands).set({ assessorId: input.assessorId, assignedAt: input.assessorId == null ? null : new Date(), assignedBy: input.assessorId == null ? null : ctx.user.email, updatedAt: new Date() }).where(eq(demands.id, input.id));
    await audit(ctx.user.email, input.assessorId == null ? "demand.unassign" : "demand.assign", "demand", d.protocol, { assessorId: input.assessorId, anterior: d.assessorId });
    if (target) {
      const link = `${baseUrl()}/hub/atendimento/${d.id}`;
      void sendMail(target.email, `Demanda ${d.protocol} atribuída a você`, mailLayout("Nova demanda para atender", `<p>Olá, ${escHtml(target.name.split(" ")[0])}. A demanda <b>${escHtml(d.protocol)}</b> (${escHtml(d.companyOrPerson || d.contactName)}) foi atribuída a você pelo Master.</p><p><a href="${link}">Abrir a demanda</a></p>`));
    }
    return { ok: true, changed: true };
  }),
  /** Demandas sob a responsabilidade de quem está logado (assessor, analista ou master). Dados de contato e escopo, sem KYC nem documentos. */
  myDemands: authed.query(async ({ ctx }) => {
    if (!isStaffRole(ctx.user.role)) throw new TRPCError({ code: "FORBIDDEN", message: "Acesso restrito à equipe." });
    return db.select({ id: demands.id, protocol: demands.protocol, stage: demands.stage, services: demands.services, name: demands.companyOrPerson, contact: demands.contactName, amount: demands.amount, assignedAt: demands.assignedAt, createdAt: demands.createdAt }).from(demands).where(eq(demands.assessorId, ctx.user.id)).orderBy(desc(demands.assignedAt)).limit(200);
  }),
  myDemand: authed.input(z.object({ id: z.number() })).query(async ({ input, ctx }) => {
    if (!isStaffRole(ctx.user.role)) throw new TRPCError({ code: "FORBIDDEN", message: "Acesso restrito à equipe." });
    const [d] = await db.select().from(demands).where(and(eq(demands.id, input.id), eq(demands.assessorId, ctx.user.id))).limit(1);
    if (!d) throw new TRPCError({ code: "NOT_FOUND", message: "Demanda não encontrada para você." });
    const note = (d.payload as any)?.notes;
    return { id: d.id, protocol: d.protocol, stage: d.stage, services: d.services, profile: d.profile, contactName: d.contactName, contactRole: d.contactRole, contactEmail: d.contactEmail, contactPhone: d.contactPhone, name: d.companyOrPerson, amount: d.amount, assignedAt: d.assignedAt, assignedBy: d.assignedBy, createdAt: d.createdAt, clientNote: typeof note === "string" ? note : null };
  }),
  moveStage: staffProcedure.input(z.object({ id: z.number(), stage: z.enum(stageKeys) })).mutation(async ({ input, ctx }) => {
    // etapa "Fechado" só vira faturamento quando há fechamento lançado para a demanda
    const r = await moveDemandStage({ id: input.id }, input.stage, ctx.user.email);
    if (!r) throw new TRPCError({ code: "NOT_FOUND" });
    return { ok: true, needsClosing: r.needsClosing };
  }),
  demand: staffProcedure.input(z.object({ id: z.number() })).query(async ({ input }) => {
    const r = await demandReadiness(input.id);
    if (!r) throw new TRPCError({ code: "NOT_FOUND" });
    const view = await clientView(input.id);
    const [ind] = r.demand.indicatorId ? await db.select({ code: indicators.code, legalName: indicators.legalName }).from(indicators).where(eq(indicators.id, r.demand.indicatorId)).limit(1) : [null];
    const [as] = r.demand.assessorId ? await db.select({ name: users.name }).from(users).where(eq(users.id, r.demand.assessorId)).limit(1) : [null];
    return { demand: r.demand, view, indicator: ind, assessorName: as?.name ?? null };
  }),
  setDoc: staffProcedure.input(z.object({ demandId: z.number(), itemId: str(80), status: z.enum(DOC_STATUS), note: str(400).optional() })).mutation(async ({ input, ctx }) => {
    // dispensa só com motivo e evidência do banco (manual operacional de câmbio, item 3.4)
    if (input.status === "dispensado" && (input.note ?? "").trim().length < 5) throw new TRPCError({ code: "BAD_REQUEST", message: "Para dispensar o documento, registre o motivo e a evidência da dispensa pelo banco." });
    const rows = await db.select().from(demandDocs).where(and(eq(demandDocs.demandId, input.demandId), eq(demandDocs.itemId, input.itemId)));
    if (rows.length) await db.update(demandDocs).set({ status: input.status, note: input.note ?? null, checkedBy: ctx.user.name, updatedAt: new Date() }).where(and(eq(demandDocs.demandId, input.demandId), eq(demandDocs.itemId, input.itemId)));
    else await db.insert(demandDocs).values({ demandId: input.demandId, itemId: input.itemId, status: input.status, note: input.note, checkedBy: ctx.user.name });
    await audit(ctx.user.email, "doc.status", "demand", input.demandId, { item: input.itemId, status: input.status });
    return { ok: true };
  }),
  saveNotes: staffProcedure.input(z.object({ id: z.number(), notes: str(8000), assignee: str(120).optional() })).mutation(async ({ input }) => {
    await db.update(demands).set({ internalNotes: input.notes, assignee: input.assignee, updatedAt: new Date() }).where(eq(demands.id, input.id));
    void syncDemand(input.id);
    return { ok: true };
  }),
  triage: staffProcedure.input(z.object({ id: z.number() })).mutation(async ({ input }) => {
    const r = await demandReadiness(input.id);
    if (!r) throw new TRPCError({ code: "NOT_FOUND" });
    const d = r.demand;
    const out = await triage({ protocol: d.protocol, profile: d.profile, services: d.services as string[], who: d.companyOrPerson || d.contactName, amount: d.amount, ...r.readiness });
    await db.update(demands).set({ aiSummary: out.text }).where(eq(demands.id, d.id));
    return out;
  }),
  /** Faturamento dos fechamentos do site por mês: receita, margem, comissões e resultado. Alimenta a aba Financeiro. */
  revenueMonthly: staffProcedure.query(async () => {
    const r: any = await db.execute(sql`select to_char(date_trunc('month', c.closed_at),'YYYY-MM') as month, count(*)::int as n,
      coalesce(sum(coalesce(c.revenue, c.gross)),0)::float as revenue,
      coalesce(sum(c.gross - c.taxes - c.expenses),0)::float as margin,
      coalesce(sum((select coalesce(sum(m.amount),0) from commissions m where m.closing_id = c.id and m.status <> 'cancelado')),0)::float as commissions
      from closings c where c.reversed_at is null group by 1 order by 1 desc limit 36`);
    return ((r.rows ?? r) as any[]).map((x) => ({ ...x, result: Math.round((x.margin - x.commissions) * 100) / 100 }));
  }),
  closings: staffProcedure.query(async () => db.select().from(closings).orderBy(desc(closings.closedAt)).limit(500)),
  /** Estorno de fechamento (Master): mantém o registro, tira do faturamento e cancela comissões não pagas. */
  reverseClosing: masterProcedure.input(z.object({ id: z.number(), reason: str(300).min(5, { error: "Explique o motivo do estorno (mínimo de 5 caracteres)." }) })).mutation(async ({ input, ctx }) => {
    let r;
    try { r = await reverseClosing(input.id, input.reason, ctx.user.email); }
    catch (e) { if (e instanceof ReverseError) throw new TRPCError({ code: "BAD_REQUEST", message: e.message }); throw e; }
    await audit(ctx.user.email, "closing.reverse", "closing", input.id, { motivo: input.reason, comissoesCanceladas: r.cancelled, comissoesPagas: r.paid.length });
    await syncClosing(input.id);
    await groupOnReversal(input.id);
    const note = r.paid.length ? `Há ${r.paid.length} comissão já paga (${r.paid.map((p) => p.amount.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })).join(", ")}). Ela não foi alterada: combine o acerto com o indicador.` : null;
    return { ok: true, cancelled: r.cancelled, paidNote: note };
  }),
  addClosing: staffProcedure.input(z.object({
    demandId: z.number().optional(), product: str(40).min(2), bank: str(60).optional(), originator: str(80).optional(), clientName: str(160).min(2),
    currency: str(6).optional(), quantity: z.number().optional(), closingRate: z.number().optional(), coverRate: z.number().optional(), totalBrl: z.number().optional(),
    gross: z.number(), taxes: z.number().default(0), expenses: z.number().default(0), allowDuplicate: z.boolean().optional(), reason: str(300).optional(),
  })).mutation(async ({ input, ctx }) => {
    if (isFx(input.product)) { const block = await manualFxGate(ctx.user.role, input.reason); if (block) throw new TRPCError({ code: ctx.user.role === "master" ? "BAD_REQUEST" : "FORBIDDEN", message: block }); }
    const v = (n?: number) => (n == null ? undefined : String(n));
    const res = await registerClosing({ demandId: input.demandId, product: input.product, bank: input.bank, originator: input.originator, clientName: input.clientName, currency: input.currency, quantity: v(input.quantity), closingRate: v(input.closingRate), coverRate: v(input.coverRate), totalBrl: v(input.totalBrl), gross: String(input.gross), taxes: String(input.taxes), expenses: String(input.expenses) }, ctx.user.email, { allowDuplicate: input.allowDuplicate }).catch((e) => { if (e instanceof DuplicateClosingError) throw new TRPCError({ code: "CONFLICT", message: e.message }); throw e; });
    await audit(ctx.user.email, "closing.add", "closing", res.closing.id, { gross: input.gross, taxes: input.taxes, expenses: input.expenses, commission: res.commission?.amount ?? null, allowDuplicate: !!input.allowDuplicate, motivo: input.reason || null });
    emitEvent("closing.created", { id: res.closing.id, product: input.product, commission: res.commission?.amount ?? null });
    if (input.demandId) {
      // o fechamento lançado leva a demanda para "Fechado", para o funil e o Pipeline da Base CRM acompanharem o faturamento
      const [cur] = await db.select({ stage: demands.stage }).from(demands).where(eq(demands.id, input.demandId)).limit(1);
      if (cur && cur.stage !== "fechado") {
        await db.update(demands).set({ stage: "fechado", updatedAt: new Date() }).where(eq(demands.id, input.demandId));
        await audit(ctx.user.email, "demand.stage", "demand", input.demandId, { stage: "fechado", motivo: "fechamento lançado", closingId: res.closing.id });
        emitEvent("demand.stage_changed", { id: input.demandId, stage: "fechado" });
      }
    }
    await syncClosing(res.closing.id);
    await ensureClosingGroup(res.closing.id, ctx.user.email);
    if (input.demandId) await syncDemand(input.demandId);
    let commissionNote: string | null = null;
    if (!res.commission && input.demandId) {
      const [dm] = await db.select({ indicatorId: demands.indicatorId }).from(demands).where(eq(demands.id, input.demandId)).limit(1);
      if (dm?.indicatorId) {
        const [ind] = await db.select({ status: indicators.status, name: indicators.legalName }).from(indicators).where(eq(indicators.id, dm.indicatorId)).limit(1);
        if (ind && ind.status !== "ativo") commissionNote = ind.status === "pendente" ? `O indicador ${ind.name} ainda está pendente: a comissão será gerada automaticamente quando ele for aprovado.` : `O indicador ${ind.name} está ${ind.status}: nenhuma comissão foi gerada.`;
      }
    }
    return { ...res, commissionNote };
  }),
  indicators: staffProcedure.query(async () => db.execute(sql`select i.*, u.email, u.name as user_name, (select count(*)::int from demands d where d.indicator_id=i.id) as referrals, (select coalesce(sum(amount),0)::float from commissions c where c.indicator_id=i.id and c.status='a_pagar') as due, (select accepted_at from contract_acceptances a where a.indicator_id=i.id order by id desc limit 1) as accepted_at, (select countersigned_at from contract_acceptances a where a.indicator_id=i.id order by id desc limit 1) as countersigned_at from indicators i join users u on u.id=i.user_id order by i.created_at desc`).then((r: any) => r.rows ?? r)),
  approveIndicator: masterProcedure.input(z.object({ id: z.number(), pct: z.number().min(0).max(100), status: z.enum(["ativo", "suspenso", "pendente"]) })).mutation(async ({ input, ctx }) => {
    await db.update(indicators).set({ commissionPct: String(input.pct), status: input.status }).where(eq(indicators.id, input.id));
    if (input.status === "ativo") {
      const [acc] = await db.select().from(contractAcceptances).where(eq(contractAcceptances.indicatorId, input.id)).orderBy(desc(contractAcceptances.id)).limit(1);
      if (acc && !acc.countersignedAt) await db.update(contractAcceptances).set({ countersignedBy: ctx.user.name, countersignedAt: new Date() }).where(eq(contractAcceptances.id, acc.id));
      const [row] = await db.select({ email: users.email, name: users.name, code: indicators.code }).from(indicators).innerJoin(users, eq(users.id, indicators.userId)).where(eq(indicators.id, input.id));
      if (row) sendMail(row.email, "Seu cadastro de indicador foi aprovado", mailLayout("Cadastro aprovado", `<p>Olá, ${row.name}. Seu link de indicação já está ativo: <a href="${env.appUrl}/demanda?ref=${row.code}">${env.appUrl}/demanda?ref=${row.code}</a></p>`));
    }
    await syncIndicatorRule(input.id, input.pct, ctx.user.email);
    // aprovado depois de fechamentos já lançados: gera as comissões que ficaram pendentes
    const gen = input.status === "ativo" ? await generateMissingCommissions(input.id, ctx.user.email) : { created: 0 };
    await audit(ctx.user.email, "indicator.approve", "indicator", input.id, { pct: input.pct, status: input.status, comissoesGeradas: gen.created });
    return { ok: true, commissionsCreated: gen.created };
  }),
  commissions: staffProcedure.query(async () => db.execute(sql`select c.*, coalesce(i.legal_name, p.name) as legal_name, i.pix_key, cl.client_name, cl.product from commissions c left join indicators i on i.id=c.indicator_id left join partners p on p.id=c.partner_id join closings cl on cl.id=c.closing_id order by c.created_at desc limit 300`).then((r: any) => r.rows ?? r)),
  payCommission: masterProcedure.input(z.object({ id: z.number(), status: z.enum(["pago", "a_pagar", "cancelado"]) })).mutation(async ({ input, ctx }) => {
    await db.update(commissions).set({ status: input.status, paidAt: input.status === "pago" ? new Date() : null }).where(eq(commissions.id, input.id));
    await audit(ctx.user.email, "commission.status", "commission", input.id, { status: input.status });
    return { ok: true };
  }),
  users: masterProcedure.query(async () => db.select({ id: users.id, name: users.name, email: users.email, role: users.role, active: users.active, approved: users.approved, emailVerifiedAt: users.emailVerifiedAt, canImport: users.canImport, rejectedAt: users.rejectedAt, rejectReason: users.rejectReason, createdAt: users.createdAt }).from(users).orderBy(desc(users.createdAt)).limit(300)),
  createStaff: masterProcedure.input(z.object({ name: str(120).min(2), email: str(160).email(), password: z.string().min(10).max(200), role: z.enum(STAFF_ROLES), mustChange: z.boolean().default(true) })).mutation(async ({ input, ctx }) => {
    const [dupe] = await db.select({ id: users.id }).from(users).where(eq(users.email, input.email.toLowerCase())).limit(1);
    if (dupe) throw new TRPCError({ code: "CONFLICT", message: "Esse e-mail já tem conta. Em Equipe e acessos, mude o perfil dela." });
    await db.insert(users).values({ name: input.name, email: input.email.toLowerCase(), role: input.role, passwordHash: hashPassword(input.password), mustChangePassword: input.mustChange });
    await audit(ctx.user.email, "user.create", "user", input.email, { role: input.role, mustChange: input.mustChange });
    return { ok: true };
  }),
  mailLog: masterProcedure.input(z.object({ status: z.enum(["enviado", "falhou", "simulado"]).optional(), q: z.string().max(120).optional(), limit: z.number().int().min(1).max(200).default(100) })).query(async ({ input }) => {
    const conds = [input.status ? eq(mailLog.status, input.status) : undefined, input.q?.trim() ? or(ilike(mailLog.toEmail, `%${input.q.trim()}%`), ilike(mailLog.subject, `%${input.q.trim()}%`)) : undefined].filter(Boolean) as any[];
    const rows = await db.select().from(mailLog).where(conds.length ? and(...conds) : undefined).orderBy(desc(mailLog.id)).limit(input.limit);
    const since = new Date(Date.now() - 7 * 864e5);
    const tally = await db.select({ status: mailLog.status, n: sql<number>`count(*)::int` }).from(mailLog).where(gte(mailLog.createdAt, since)).groupBy(mailLog.status);
    return { rows, last7: Object.fromEntries(tally.map((t) => [t.status, t.n])) as Record<string, number>, provider: !!env.resendKey, from: env.mailFrom };
  }),
  // ── Caixa de entrada (e-mails recebidos pelo Resend). Só Master: tem dados pessoais de clientes. ──
  emailsList: masterProcedure.input(z.object({ folder: z.enum(["inbox", "archived", "trash"]).default("inbox") })).query(async ({ input }) => {
    const where = input.folder === "trash" ? eq(inboxMessages.isDeleted, true)
      : input.folder === "archived" ? and(eq(inboxMessages.isArchived, true), eq(inboxMessages.isDeleted, false))
      : and(eq(inboxMessages.isArchived, false), eq(inboxMessages.isDeleted, false));
    return db.select().from(inboxMessages).where(where).orderBy(desc(inboxMessages.createdAt)).limit(200);
  }),
  emailsListSent: masterProcedure.query(() => db.select().from(sentMessages).orderBy(desc(sentMessages.createdAt)).limit(200)),
  emailsCountUnread: masterProcedure.query(async () => {
    const [r] = await db.select({ n: sql<number>`count(*)::int` }).from(inboxMessages).where(and(eq(inboxMessages.isRead, false), eq(inboxMessages.isArchived, false), eq(inboxMessages.isDeleted, false)));
    return r?.n ?? 0;
  }),
  emailsFlag: masterProcedure.input(z.object({ id: z.number(), flag: z.enum(["isRead", "isArchived", "isDeleted"]), value: z.boolean() })).mutation(async ({ input }) => {
    await db.update(inboxMessages).set({ [input.flag]: input.value }).where(eq(inboxMessages.id, input.id));
    return { ok: true };
  }),
  emailsDeletePermanent: masterProcedure.input(z.object({ id: z.number() })).mutation(async ({ input, ctx }) => {
    const [m] = await db.select({ id: inboxMessages.id, isDeleted: inboxMessages.isDeleted }).from(inboxMessages).where(eq(inboxMessages.id, input.id)).limit(1);
    if (!m) throw new TRPCError({ code: "NOT_FOUND", message: "Mensagem não encontrada." });
    if (!m.isDeleted) throw new TRPCError({ code: "BAD_REQUEST", message: "Mande para a lixeira antes de excluir de vez." });
    await db.delete(inboxMessages).where(eq(inboxMessages.id, input.id));
    await audit(ctx.user.email, "email.delete_permanent", "inbox_message", input.id);
    return { ok: true };
  }),
  emailsAttachmentLink: masterProcedure.input(z.object({ messageId: z.number(), attachmentId: z.string().min(1).max(200) })).query(async ({ input }) => {
    const [m] = await db.select().from(inboxMessages).where(eq(inboxMessages.id, input.messageId)).limit(1);
    if (!m || !(m.attachments ?? []).some((a) => a.id === input.attachmentId)) throw new TRPCError({ code: "NOT_FOUND", message: "Anexo não encontrado." });
    if (!env.resendKey) throw new TRPCError({ code: "BAD_GATEWAY", message: "Resend não configurado no servidor." });
    const r = await fetch(`https://api.resend.com/emails/receiving/${encodeURIComponent(m.resendEmailId)}/attachments/${encodeURIComponent(input.attachmentId)}`, { headers: { Authorization: `Bearer ${env.resendKey}` }, signal: AbortSignal.timeout(8000) });
    const j: any = await r.json().catch(() => ({}));
    if (!r.ok || !j.download_url) throw new TRPCError({ code: "BAD_GATEWAY", message: "Não foi possível gerar o link do anexo agora." });
    return { url: String(j.download_url) };
  }),
  emailsReply: masterProcedure.input(z.object({ id: z.number(), body: z.string().min(1).max(20000) })).mutation(async ({ input, ctx }) => {
    const [m] = await db.select().from(inboxMessages).where(eq(inboxMessages.id, input.id)).limit(1);
    if (!m) throw new TRPCError({ code: "NOT_FOUND", message: "Mensagem não encontrada." });
    const to = (m.fromAddress.match(/<([^>]+)>/)?.[1] ?? m.fromAddress).trim();
    const orig = (m.subject ?? "").replace(/[\r\n]+/g, " ").trim();
    const subject = /^re:/i.test(orig) ? orig : `Re: ${orig || "sua mensagem"}`;
    await sendInboxMail(ctx.user.email, to, subject, input.body, m.bodyText ? { from: m.fromAddress, date: m.createdAt, body: m.bodyText } : undefined, m.id);
    await db.update(inboxMessages).set({ isReplied: true, isRead: true }).where(eq(inboxMessages.id, m.id));
    return { ok: true };
  }),
  emailsSendNew: masterProcedure.input(z.object({ to: str(200).email(), subject: str(200).min(1), body: z.string().min(1).max(20000) })).mutation(async ({ input, ctx }) => {
    await sendInboxMail(ctx.user.email, input.to, input.subject.replace(/[\r\n]+/g, " "), input.body);
    return { ok: true };
  }),
  setUserActive: masterProcedure.input(z.object({ id: z.number(), active: z.boolean() })).mutation(async ({ input, ctx }) => {
    if (input.id === ctx.user.id) throw new TRPCError({ code: "BAD_REQUEST", message: "Você não pode desativar a si mesmo." });
    await db.update(users).set({ active: input.active, ...(input.active ? { rejectedAt: null, rejectReason: null } : {}), sessionVersion: sql`${users.sessionVersion} + 1` }).where(eq(users.id, input.id));
    await audit(ctx.user.email, input.active ? "user.reactivate" : "user.deactivate", "user", input.id);
    return { ok: true };
  }),
  /** Master troca o e-mail de login de alguém da equipe ou de um indicador (inclusive o próprio). Pede a senha do Master. */
  changeUserEmail: masterProcedure.input(z.object({ id: z.number(), email: str(160).email(), password: z.string().min(1).max(200) })).mutation(async ({ input, ctx }) => {
    if (!ctx.user.passwordSet) throw new TRPCError({ code: "BAD_REQUEST", message: "Crie uma senha em Minha conta antes de trocar e-mails." });
    if (tooManyTries(`adminemail:${ctx.user.id}`)) throw new TRPCError({ code: "TOO_MANY_REQUESTS", message: "Muitas tentativas. Aguarde alguns minutos." });
    if (!verifyPassword(input.password, ctx.user.passwordHash)) throw new TRPCError({ code: "UNAUTHORIZED", message: "Sua senha está incorreta." });
    const [t] = await db.select().from(users).where(eq(users.id, input.id)).limit(1);
    if (!t) throw new TRPCError({ code: "NOT_FOUND", message: "Conta não encontrada." });
    const email = input.email.trim().toLowerCase();
    const why = canAdminChangeEmail(t, email); if (why) throw new TRPCError({ code: "BAD_REQUEST", message: why });
    const [dup] = await db.select({ id: users.id }).from(users).where(eq(users.email, email)).limit(1);
    if (dup) throw new TRPCError({ code: "CONFLICT", message: "Esse e-mail já está em uso por outra conta." });
    await db.update(users).set({ email }).where(eq(users.id, t.id));
    await db.delete(passwordResets).where(and(eq(passwordResets.userId, t.id), sql`${passwordResets.usedAt} is null`)); // links enviados ao e-mail antigo deixam de valer
    resetTries(`adminemail:${ctx.user.id}`);
    await audit(ctx.user.email, "admin.user.email", "user", t.id, { from: t.email, to: email });
    const note = (to: string) => sendMail(to, `E-mail de login alterado no ${brand.hub}`, mailLayout("E-mail de login alterado", `<p>Olá, ${escHtml(t.name.split(" ")[0])}. O e-mail de login da sua conta passou a ser <b>${escHtml(email)}</b>. A senha não mudou.</p><p style="color:#5b6b82;font-size:13px">Se você não esperava essa mudança, fale com a equipe ${brand.short}.</p>`)).catch(() => null);
    await note(t.email); await note(email);
    return { ok: true, email };
  }),
  /** Link de nova senha gerado pelo Master para qualquer conta ativa. Aparece uma vez e também vai por e-mail, se o envio estiver ativo. */
  passwordResetLink: masterProcedure.input(z.object({ id: z.number() })).mutation(async ({ input, ctx }) => {
    const [t] = await db.select().from(users).where(eq(users.id, input.id)).limit(1);
    if (!t) throw new TRPCError({ code: "NOT_FOUND", message: "Conta não encontrada." });
    if (!t.active) throw new TRPCError({ code: "BAD_REQUEST", message: "Reative a conta antes de gerar um link de nova senha." });
    const link = await issuePasswordReset(t.id, RESET_HOURS_ADMIN * 3600_000, ctx.user.id);
    const mail = await sendMail(t.email, `Criar uma nova senha no ${brand.hub}`, resetMail(t.name, link, `${RESET_HOURS_ADMIN} horas`, true)).catch(() => null) as any;
    await audit(ctx.user.email, "admin.password.reset", "user", t.id, { email: t.email });
    return { link, email: t.email, emailed: !!mail && mail.ok === true && !mail.dev, hours: RESET_HOURS_ADMIN };
  }),
  /** Painel de manutenção: estado de cada aba e quanto ela tem de uso. */
  modules: masterProcedure.query(async () => ({ settings: await getModuleSettings(), usage: await moduleUsage() })),
  setModule: masterProcedure.input(z.object({ key: z.string().max(40), state: z.enum(MODULE_STATES) })).mutation(async ({ input, ctx }) => {
    const why = canSetState(input.key, input.state); if (why) throw new TRPCError({ code: "BAD_REQUEST", message: why });
    const cur = await getModuleSettings();
    const from = cur.states[input.key] ?? "ligado";
    const settings = await saveModuleSettings({ ...cur, states: { ...cur.states, [input.key]: input.state } }, ctx.user.email);
    await audit(ctx.user.email, "admin.module.set", "module", input.key, { aba: moduleByKey(input.key)?.label, de: from, para: input.state });
    return settings;
  }),
  setMaintenance: masterProcedure.input(z.object({ on: z.boolean(), message: z.string().trim().max(MAINTENANCE_MESSAGE_MAX).default("") })).mutation(async ({ input, ctx }) => {
    const cur = await getModuleSettings();
    const settings = await saveModuleSettings({ ...cur, maintenance: { on: input.on, message: input.message } }, ctx.user.email);
    await audit(ctx.user.email, input.on ? "admin.maintenance.on" : "admin.maintenance.off", "module", "site", input.message ? { mensagem: input.message } : undefined);
    return settings;
  }),
  /** Interruptores das camadas: só o Master vê e muda. Cada mudança fica na auditoria. */
  layers: masterProcedure.query(() => layerPanel()),
  setLayers: masterProcedure.input(z.object({ field: z.enum(["on", "implementos"]), value: z.boolean() })).mutation(({ input, ctx }) => saveLayerSetting(input.field, input.value, ctx.user.email)),
  /** O Master libera ou retira a importação da Base CRM para um analista. */
  setCanImport: masterProcedure.input(z.object({ id: z.number(), allow: z.boolean() })).mutation(async ({ input, ctx }) => {
    const [t] = await db.select().from(users).where(eq(users.id, input.id)).limit(1);
    if (!t || !isImportRole(t.role)) throw new TRPCError({ code: "BAD_REQUEST", message: "A permissão vale só para Assistente e Sócio. O Master já pode importar." });
    await db.update(users).set({ canImport: input.allow }).where(eq(users.id, t.id));
    await audit(ctx.user.email, input.allow ? "user.import.grant" : "user.import.revoke", "user", t.id);
    return { ok: true };
  }),
  /**
   * Aprova um cadastro próprio. O Master escolhe o perfil que a pessoa recebe: cliente (padrão), assessor, correspondente,
   * assistente ou sócio (os dois últimos com ou sem importação da Base CRM). Cliente aprovado sai vinculado a um assessor
   * escolhido pelo Master, sempre que houver assessor ativo.
   */
  approveUser: masterProcedure.input(z.object({ id: z.number(), role: z.enum(APPROVAL_ROLES).default("cliente"), canImport: z.boolean().default(false), advisorId: z.number().int().positive().nullable().optional() })).mutation(async ({ input, ctx }) => {
    const [t] = await db.select().from(users).where(eq(users.id, input.id)).limit(1);
    if (!t) throw new TRPCError({ code: "NOT_FOUND", message: "Cadastro não encontrado." });
    const why = canDecide(t); if (why) throw new TRPCError({ code: "BAD_REQUEST", message: why });
    if (input.role === "cliente" && input.advisorId == null && (await eligibleAdvisors()).length > 0) throw new TRPCError({ code: "BAD_REQUEST", message: "Escolha o assessor que vai atender este cliente." });
    // vincula antes de aprovar: se o assessor não servir, nada muda no cadastro
    if (input.role === "cliente" && input.advisorId != null) await linkUserToAdvisor(t.id, input.advisorId, ctx.user.email);
    await db.update(users).set({ approved: true, approvedAt: new Date(), role: input.role, canImport: isImportRole(input.role) && input.canImport }).where(eq(users.id, t.id));
    await audit(ctx.user.email, "admin.approve", "user", t.id, { role: input.role, ...(isImportRole(input.role) ? { canImport: input.canImport } : {}), ...(input.role === "cliente" && input.advisorId ? { assessor: input.advisorId } : {}) });
    const first = t.name.split(" ")[0];
    const body = input.role === "cliente" ? "A equipe aprovou o seu cadastro. Já é possível consultar câmbio, acompanhar suas demandas e criar alertas." : `A equipe aprovou o seu cadastro com o perfil <b>${ROLE_LABEL[input.role]}</b>.`;
    await sendMail(t.email, `Seu acesso ao ${brand.hub} foi liberado`, mailLayout("Acesso liberado", `<p>Olá, ${first}. ${body}</p><p><a href="${env.appUrl.replace(/\/$/, "")}/entrar">Entrar no ${brand.hub}</a></p>`)).catch(() => null);
    return { ok: true };
  }),
  /** Recusa com motivo opcional. A pessoa recebe e-mail e, ao tentar entrar, vê o motivo em vez de um erro genérico. O Master pode reconsiderar. */
  rejectUser: masterProcedure.input(z.object({ id: z.number(), reason: str(REJECT_REASON_MAX).optional() })).mutation(async ({ input, ctx }) => {
    const [t] = await db.select().from(users).where(eq(users.id, input.id)).limit(1);
    if (!t) throw new TRPCError({ code: "NOT_FOUND", message: "Cadastro não encontrado." });
    const why = canDecide(t); if (why) throw new TRPCError({ code: "BAD_REQUEST", message: why });
    const reason = input.reason?.trim() || null;
    await db.update(users).set({ active: false, rejectedAt: new Date(), rejectReason: reason, sessionVersion: sql`${users.sessionVersion} + 1` }).where(eq(users.id, t.id));
    await audit(ctx.user.email, "admin.reject", "user", t.id, reason ? { reason } : undefined);
    const esc = (x: string) => x.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c] as string));
    await sendMail(t.email, `Seu cadastro no ${brand.hub}`, mailLayout("Cadastro não aprovado", `<p>Olá, ${esc(t.name.split(" ")[0])}. A equipe não conseguiu aprovar o seu cadastro agora.${reason ? ` Motivo informado: ${esc(reason)}.` : ""}</p><p>Se acha que houve engano, responda a este e-mail ou abra uma demanda pelo site que a equipe reavalia.</p>`)).catch(() => null);
    return { ok: true };
  }),
  /** Volta um cadastro recusado para a fila de aprovação (a pessoa passa a conseguir entrar e vê a tela de espera). */
  reconsiderUser: masterProcedure.input(z.object({ id: z.number() })).mutation(async ({ input, ctx }) => {
    const [t] = await db.select().from(users).where(eq(users.id, input.id)).limit(1);
    if (!t) throw new TRPCError({ code: "NOT_FOUND", message: "Cadastro não encontrado." });
    const why = canReconsider(t); if (why) throw new TRPCError({ code: "BAD_REQUEST", message: why });
    await db.update(users).set({ active: true, rejectedAt: null, rejectReason: null }).where(eq(users.id, t.id));
    await audit(ctx.user.email, "admin.reconsider", "user", t.id);
    return { ok: true };
  }),
  /** Convite por link de uso único (7 dias). O token só aparece aqui; no banco fica o hash. */
  inviteStaff: masterProcedure.input(z.object({ email: str(160).email(), role: z.enum(STAFF_ROLES) })).mutation(async ({ input, ctx }) => {
    const email = input.email.toLowerCase();
    const [has] = await db.select({ id: users.id }).from(users).where(eq(users.email, email)).limit(1);
    if (has) throw new TRPCError({ code: "CONFLICT", message: "Esse e-mail já tem conta. Em Equipe e acessos, mude o perfil dela (lista da equipe ou de clientes e indicadores)." });
    const open = (await db.select().from(staffInvites).where(eq(staffInvites.email, email))).find((i) => inviteState(i) === "pendente");
    if (open) throw new TRPCError({ code: "CONFLICT", message: "Já existe um convite ativo para esse e-mail. Revogue o anterior para criar outro." });
    const token = crypto.randomBytes(32).toString("hex");
    const [inv] = await db.insert(staffInvites).values({ email, role: input.role, tokenHash: crypto.createHash("sha256").update(token).digest("hex"), expiresAt: new Date(Date.now() + INVITE_DAYS * 86400_000), invitedBy: ctx.user.id }).returning();
    const link = `${env.appUrl.replace(/\/$/, "")}/convite/${token}`;
    const mail = await sendMail(email, `Convite para a equipe do ${brand.hub}`, mailLayout("Você foi convidado", `<p>${ctx.user.name} convidou você para o ${brand.site} como <b>${ROLE_LABEL[input.role]}</b>.</p><p><a href="${link}">Aceitar convite</a></p><p style="color:#5b6b82;font-size:13px">O link vale por ${INVITE_DAYS} dias e só pode ser usado uma vez. Você pode aceitar com e-mail e senha ou com a conta Google deste e-mail.</p>`)).catch(() => null) as any;
    await audit(ctx.user.email, "admin.invite", "invite", inv.id, { email, role: input.role });
    return { id: inv.id, link, emailed: !!mail && mail.ok === true && !mail.dev };
  }),
  invites: masterProcedure.query(async () => (await db.select().from(staffInvites).orderBy(desc(staffInvites.createdAt)).limit(100)).map((i) => ({ id: i.id, email: i.email, role: i.role, state: inviteState(i), expiresAt: i.expiresAt.toISOString(), createdAt: i.createdAt.toISOString() }))),
  revokeInvite: masterProcedure.input(z.object({ id: z.number() })).mutation(async ({ input, ctx }) => {
    const [i] = await db.select().from(staffInvites).where(eq(staffInvites.id, input.id)).limit(1);
    if (!i || inviteState(i) !== "pendente") throw new TRPCError({ code: "BAD_REQUEST", message: "Só convites pendentes podem ser revogados." });
    await db.update(staffInvites).set({ revokedAt: new Date() }).where(eq(staffInvites.id, i.id));
    await audit(ctx.user.email, "admin.invite.revoke", "invite", i.id);
    return { ok: true };
  }),
  changeRole: masterProcedure.input(z.object({ id: z.number(), role: z.enum(STAFF_ROLES) })).mutation(async ({ input, ctx }) => {
    const [t] = await db.select().from(users).where(eq(users.id, input.id)).limit(1);
    if (!t) throw new TRPCError({ code: "NOT_FOUND" });
    const why = canChangeRole(ctx.user.id, t, input.role);
    if (why) throw new TRPCError({ code: "BAD_REQUEST", message: why });
    await db.update(users).set({ role: input.role, sessionVersion: sql`${users.sessionVersion} + 1`, ...(isImportRole(input.role) ? {} : { canImport: false }), ...(t.role === "cliente" && !t.approved ? { approved: true, approvedAt: new Date() } : {}) }).where(eq(users.id, t.id));
    await audit(ctx.user.email, "admin.role", "user", t.id, { from: t.role, to: input.role });
    return { ok: true };
  }),
  auditTrail: masterProcedure.query(async () => (await db.select().from(auditLog).where(sql`${auditLog.action} like 'admin.%' or ${auditLog.action} like 'user.%' or ${auditLog.action} like 'google.%' or ${auditLog.action} like 'password.%'`).orderBy(desc(auditLog.id)).limit(60)).map((a) => ({ id: a.id, actor: a.actor, action: a.action, entityId: a.entityId, meta: a.meta, createdAt: a.createdAt.toISOString() }))),
  // Integrações
  integrations: masterProcedure.query(async () => ({
    status: { database: dbDriver, resend: !!env.resendKey, groq: !!env.groqKey, gemini: !!env.geminiKey, whatsapp: !!(env.whatsappToken && env.whatsappPhoneId), turnstile: !!env.turnstileSecret, ga4: !!env.ga4, ptax: true },
    keys: await db.select({ id: apiKeys.id, name: apiKeys.name, prefix: apiKeys.prefix, scopes: apiKeys.scopes, lastUsedAt: apiKeys.lastUsedAt, revokedAt: apiKeys.revokedAt }).from(apiKeys).orderBy(desc(apiKeys.id)),
    hooks: await db.select().from(webhooks).orderBy(desc(webhooks.id)),
    mcpUrl: `${env.appUrl}/mcp`,
  })),
  createKey: masterProcedure.input(z.object({ name: str(80).min(2), scopes: z.array(z.enum(["read", "write"])).min(1) })).mutation(async ({ input, ctx }) => {
    const raw = "phk_" + crypto.randomBytes(24).toString("base64url");
    await db.insert(apiKeys).values({ name: input.name, prefix: raw.slice(0, 10), hash: crypto.createHash("sha256").update(raw).digest("hex"), scopes: input.scopes });
    await audit(ctx.user.email, "apikey.create", "apikey", input.name);
    return { key: raw }; // exibida uma única vez
  }),
  revokeKey: masterProcedure.input(z.object({ id: z.number() })).mutation(async ({ input }) => { await db.update(apiKeys).set({ revokedAt: new Date() }).where(eq(apiKeys.id, input.id)); return { ok: true }; }),
  createHook: masterProcedure.input(z.object({ url: z.string().url().max(300), events: z.array(z.string()).min(1) })).mutation(async ({ input }) => {
    if (!/^https:\/\//.test(input.url) && env.isProd) throw new TRPCError({ code: "BAD_REQUEST", message: "Use uma URL https." });
    const secret = "whsec_" + crypto.randomBytes(20).toString("base64url");
    await db.insert(webhooks).values({ url: input.url, events: input.events, secret });
    return { secret };
  }),
  deleteHook: masterProcedure.input(z.object({ id: z.number() })).mutation(async ({ input }) => { await db.delete(webhooks).where(eq(webhooks.id, input.id)); return { ok: true }; }),
  audit: masterProcedure.query(async () => db.select().from(auditLog).orderBy(desc(auditLog.id)).limit(100)),
});

const toolsRouter = router({
  quote: publicProcedure.input(z.object({ symbol: z.enum(SYMBOLS) })).query(({ input }) => getQuote(input.symbol)),
  boleta: staffProcedure.input(z.object({
    type: z.enum(["Entrada", "Saída"]), currency: str(6), amount: z.number(), priceMode: z.enum(["spread", "client"]),
    rate: z.number().optional(), spread: z.number().optional(), clientRate: z.number().optional(), bank: str(40),
    fixedIof: z.number(), quoteIof: z.number(), ir: z.enum(["0", "15", "25"]),
    tariffMode: z.enum(["Isenta", "Manual em BRL", "Tarifa cadastrada", "Regra da planilha"]).optional(), tariff: z.number().optional(), ptax: z.number().optional(),
  })).mutation(async ({ input }) => { try { return calcBoleta({ ...input, irPtaxD2: input.ir === "0" || input.type === "Entrada" ? null : (await getPtaxD2(input.currency.toUpperCase()))?.sell }, await institutionFeeByName(input.bank)); } catch (e: any) { throw new TRPCError({ code: "BAD_REQUEST", message: e.message }); } }),
  /** Instituições para o Boletador, do cadastro único, com a tarifa cadastrada. */
  boletaBanks: staffProcedure.query(async () => (await db.select().from(hubPartners).orderBy(hubPartners.name)).filter((p) => p.config?.house !== true && (p.roles ?? []).includes("instituicao")).map((p) => ({ id: p.id, name: p.name, active: p.active, fee: { feeBrl: Number((p.config as any)?.cambio?.feeBrl ?? 0), feeForeign: Number((p.config as any)?.cambio?.feeForeign ?? 0) } }))),
  commission: staffProcedure.input(z.object({ gross: z.number(), taxes: z.number(), expenses: z.number(), pct: z.number() })).query(({ input }) => commissionFor(input, input.pct)),
});

import { hubRouter } from "./hub/router";
export const appRouter = router({ calcBase: calcBaseRouter, hierarchy: hierarchyRouter, partnership: partnershipRouter, partnerMail: partnerMailRouter, connectors: connectorsRouter, groups: groupsRouter, hub: hubRouter, auth: authRouter, public: publicRouter, portal: portalRouter, indicator: indicatorRouter, admin: adminRouter, tools: toolsRouter, crm: crmRouter });
export type AppRouter = typeof appRouter;
void ilike;
