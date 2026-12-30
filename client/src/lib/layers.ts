import { trpc } from "./trpc";
import { consorcioCategories } from "@shared/layers";

/** Chave das camadas, vinda do servidor (FEATURE_CAMADAS). Sem resposta ou desligada: telas como antes. */
export function useLayers() {
  const c = trpc.public.config.useQuery().data;
  const on = c?.camadas === true;
  return { on, categories: on ? consorcioCategories(c?.consorcioExtras ?? []) : [] };
}
