import { test } from "node:test";
import assert from "node:assert/strict";
import { canonicalOrigin, canonicalRedirect } from "./canonical";

const APP = "https://propositohub.com.br";

test("APP_URL local ou do onrender não força domínio", () => {
  assert.equal(canonicalOrigin("http://localhost:3000"), "");
  assert.equal(canonicalOrigin("https://prophub-5xby.onrender.com"), "");
  assert.equal(canonicalOrigin("não é url"), "");
  assert.equal(canonicalOrigin("https://propositohub.com.br/"), APP);
  assert.equal(canonicalRedirect("https://prophub-5xby.onrender.com", "prophub-5xby.onrender.com", "GET", "/entrar"), null);
});

test("endereço do onrender vai para o domínio com caminho e parâmetros", () => {
  assert.deepEqual(canonicalRedirect(APP, "prophub-5xby.onrender.com", "GET", "/demanda?ref=ABC"), { status: 301, location: `${APP}/demanda?ref=ABC` });
  assert.deepEqual(canonicalRedirect(APP, "PROPHUB-5XBY.ONRENDER.COM", "HEAD", "/"), { status: 301, location: `${APP}/` });
});

test("www vai para o domínio principal", () => {
  assert.deepEqual(canonicalRedirect(APP, "www.propositohub.com.br", "GET", "/redefinir-senha/tok"), { status: 301, location: `${APP}/redefinir-senha/tok` });
});

test("retorno do Google no endereço antigo segue para o domínio com o código", () => {
  assert.deepEqual(canonicalRedirect(APP, "prophub-5xby.onrender.com", "GET", "/api/auth/google/callback?state=s&code=c"), { status: 301, location: `${APP}/api/auth/google/callback?state=s&code=c` });
});

test("POST usa 308 para manter método e corpo", () => {
  assert.equal(canonicalRedirect(APP, "prophub-5xby.onrender.com", "POST", "/api/trpc/auth.login")?.status, 308);
});

test("domínio certo, local, saúde, webhook e MCP não redirecionam", () => {
  assert.equal(canonicalRedirect(APP, "propositohub.com.br", "GET", "/"), null);
  assert.equal(canonicalRedirect(APP, "propositohub.com.br.", "GET", "/"), null);
  assert.equal(canonicalRedirect(APP, "localhost:3000", "GET", "/"), null);
  assert.equal(canonicalRedirect(APP, undefined, "GET", "/"), null);
  assert.equal(canonicalRedirect(APP, "prophub-5xby.onrender.com", "GET", "/api/health"), null);
  assert.equal(canonicalRedirect(APP, "prophub-5xby.onrender.com", "POST", "/api/webhook/resend"), null);
  assert.equal(canonicalRedirect(APP, "prophub-5xby.onrender.com", "POST", "/mcp"), null);
});
