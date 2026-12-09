import test from "node:test";
import assert from "node:assert/strict";
import { delta, periodStats, pickOnOrBefore, isIsoDate } from "./ptaxstats";

const S = [{ date: "2026-12-01", buy: 5.1, sell: 5.2 }, { date: "2026-12-02", buy: 5.3, sell: 5.4 }, { date: "2026-12-03", buy: 5.0, sell: 5.1 }, { date: "2026-12-04", buy: 5.2, sell: 5.3 }];

test("delta alta, queda e estável", () => {
  assert.equal(delta(5, 5.5)?.dir, "up");
  assert.equal(delta(5, 4.5)?.dir, "down");
  assert.equal(delta(5, 5.0001)?.dir, "flat");
  assert.ok(Math.abs(delta(5, 5.5)!.pct - 10) < 1e-9);
  assert.equal(delta(null, 5), null);
  assert.equal(delta(0, 5), null);
});
test("estatísticas do período", () => {
  const s = periodStats(S)!;
  assert.equal(s.high.v, 5.4); assert.equal(s.high.date, "2026-12-02");
  assert.equal(s.low.v, 5.1); assert.equal(s.low.date, "2026-12-03");
  assert.ok(Math.abs(s.avg - 5.25) < 1e-9); assert.equal(s.n, 4);
  assert.equal(periodStats([]), null);
});
test("data exata, fim de semana e antes do histórico", () => {
  assert.equal(pickOnOrBefore(S, "2026-12-03")?.exact, true);
  const w = pickOnOrBefore(S, "2026-12-06")!; assert.equal(w.row.date, "2026-12-04"); assert.equal(w.exact, false); assert.equal(w.prev?.date, "2026-12-03");
  assert.equal(pickOnOrBefore(S, "2026-11-01"), null);
  assert.equal(pickOnOrBefore(S, "2026-12-01")?.prev, null);
});
test("valida data ISO", () => { assert.ok(isIsoDate("2026-12-09")); assert.ok(!isIsoDate("09/12/2026")); assert.ok(!isIsoDate("2026-13-40")); });
