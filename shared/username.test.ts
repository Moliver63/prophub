import test from "node:test";
import assert from "node:assert/strict";
import { normalizeUsername, usernameError } from "./username";

test("normaliza", () => assert.equal(normalizeUsername("  Admin "), "admin"));
test("aceita válidos", () => { for (const u of ["admin", "ana.silva", "m-leal_2", "Admin"]) assert.equal(usernameError(u), null, u); });
test("recusa inválidos", () => { for (const u of ["ab", "a@b.com", ".admin", "com espaço", "x".repeat(33), "açúcar"]) assert.ok(usernameError(u), u); });
