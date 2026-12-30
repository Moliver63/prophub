import { createTRPCReact } from "@trpc/react-query";
import { httpBatchLink, TRPCClientError, type TRPCLink } from "@trpc/client";
import { observable } from "@trpc/server/observable";
import { demo } from "@shared/brand";
import { demoAnswer } from "@shared/branddemo";
import type { inferRouterOutputs } from "@trpc/server";
import type { AppRouter } from "../../../server/_core/router";

export const trpc = createTRPCReact<AppRouter>();
/** Na demonstração de white label, nada é gravado e nenhum dado de cliente é lido: só passam as consultas públicas do site. */
const demoLink: TRPCLink<AppRouter> = () => ({ next, op }) => {
  const a = demoAnswer(op.type, op.path);
  if (a === "passa") return next(op);
  return observable((o) => {
    if (a === "vazio") { o.next({ result: { type: "data", data: null } }); o.complete(); }
    else o.error(TRPCClientError.from(new Error("Isto é uma demonstração: nada é enviado nem gravado.")));
  });
};
export const trpcClient = trpc.createClient({ links: [...(demo ? [demoLink] : []), httpBatchLink({ url: "/api/trpc", fetch: (u, o) => fetch(u, { ...o, credentials: "include" }) })] });
export const errMsg = (e: unknown) => {
  const m = (e as { message?: string })?.message;
  if (!m) return "Algo deu errado. Tente de novo.";
  if (m.startsWith("[")) { try { const a = JSON.parse(m); if (a[0]?.message) return String(a[0].message); } catch { /* segue */ } }
  return m;
};

export type Out = inferRouterOutputs<AppRouter>;
