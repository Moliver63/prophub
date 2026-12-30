import React from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { trpc, trpcClient } from "./lib/trpc";
import App from "./App";
import "./styles.css";
import { brand, demo } from "@shared/brand";

if (demo) {
  document.title = brand.site;
  for (const [k, v] of Object.entries(brand.theme)) document.documentElement.style.setProperty(k, v);
}

const qc = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } } });
createRoot(document.getElementById("root")!).render(
  <trpc.Provider client={trpcClient} queryClient={qc}>
    <QueryClientProvider client={qc}><App /></QueryClientProvider>
  </trpc.Provider>
);
