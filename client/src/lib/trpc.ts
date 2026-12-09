import { createTRPCReact } from "@trpc/react-query";
import { httpBatchLink } from "@trpc/client";
import type { inferRouterOutputs } from "@trpc/server";
import type { AppRouter } from "../../../server/_core/router";

export const trpc = createTRPCReact<AppRouter>();
export const trpcClient = trpc.createClient({ links: [httpBatchLink({ url: "/api/trpc", fetch: (u, o) => fetch(u, { ...o, credentials: "include" }) })] });
export const errMsg = (e: unknown) => {
  const m = (e as { message?: string })?.message;
  if (!m) return "Algo deu errado. Tente de novo.";
  if (m.startsWith("[")) { try { const a = JSON.parse(m); if (a[0]?.message) return String(a[0].message); } catch { /* segue */ } }
  return m;
};

export type Out = inferRouterOutputs<AppRouter>;
