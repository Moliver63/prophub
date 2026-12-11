import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { fx, parseAmount, parseNum } from "../../shared/format";

describe("formato por moeda", () => {
  it("dólar usa 1,234.56 e real usa 1.234,56", () => {
    assert.equal(fx(10000, "USD"), "10,000.00");
    assert.equal(fx(1234567.5, "EUR"), "1,234,567.50");
    assert.equal(fx(10000, "BRL").replace(/ /g, " "), "10.000,00");
  });
  it("parseNum aceita os dois estilos", () => {
    assert.equal(parseNum("5,7407"), 5.7407);
    assert.equal(parseNum("5.7407"), 5.7407);
    assert.equal(parseNum("1.234,56"), 1234.56);
    assert.equal(parseNum("1,234.56"), 1234.56);
    assert.equal(parseNum("0,35"), 0.35);
    assert.ok(Number.isNaN(parseNum("abc")));
  });
  it("parseAmount trata 3 dígitos após o separador como milhar", () => {
    assert.equal(parseAmount("10.000"), 10000);
    assert.equal(parseAmount("10,000"), 10000);
    assert.equal(parseAmount("10.000,00"), 10000);
    assert.equal(parseAmount("10,000.00"), 10000);
    assert.equal(parseAmount("1.234.567,89"), 1234567.89);
    assert.equal(parseAmount("10000.5"), 10000.5);
    assert.equal(parseAmount("250,5"), 250.5);
  });
});
