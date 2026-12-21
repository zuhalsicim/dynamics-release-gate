// Copyright 2026 Zuhal Karadavut
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { computeRollingIndicators, simulatePowerGrid } from "./powerGridRk4";

describe("simulatePowerGrid (Ritchie 2023 3-bus RK4)", () => {
  it("tracks the upper voltage equilibrium under slow forcing (r=10, Q_shift=4.5)", () => {
    const res = simulatePowerGrid({ qShift: 4.5, rate: 10, noise: 0 });
    expect(res.tipped).toBe(false);
    expect(res.minVoltage).toBeGreaterThan(1.1);
    expect(res.voltage[res.voltage.length - 1]).toBeCloseTo(1.1638, 2);
  });

  it("undergoes rate-induced voltage collapse under fast forcing (r=130, Q_shift=4.5)", () => {
    const res = simulatePowerGrid({ qShift: 4.5, rate: 130, noise: 0 });
    expect(res.tipped).toBe(true);
    expect(res.minVoltage).toBe(0);
    expect(res.collapseTime).not.toBeNull();
    expect(res.voltage.every((v) => Number.isFinite(v))).toBe(true);
  });

  it("computes finite rolling AR1 and variance traces under stochastic forcing", () => {
    const res = simulatePowerGrid({ qShift: 4.5, rate: 130, noise: 0.01, seed: 7 });
    const finiteAr1 = res.ar1.filter((v) => v !== null && Number.isFinite(v));
    const finiteVar = res.variance.filter((v) => v !== null && Number.isFinite(v));
    expect(finiteAr1.length).toBeGreaterThan(100);
    expect(finiteVar.length).toBeGreaterThan(100);
  });

  it("clamps NaN, Infinity, negative parameters, and fractional rolling windows safely", () => {
    const res = simulatePowerGrid({
      qShift: Number.NaN,
      rate: Number.POSITIVE_INFINITY,
      noise: -0.5,
      seed: Number.NaN,
    });
    expect(res.voltage.every((v) => Number.isFinite(v))).toBe(true);
    expect(res.forcing.every((q) => Number.isFinite(q))).toBe(true);

    const fracWin = computeRollingIndicators([1, 2, 3, 4, 5, 6], 4.7);
    expect(fracWin.variance.length).toBe(6);
    const nanWin = computeRollingIndicators([1, 2, 3, 4, 5, 6], Number.NaN);
    expect(nanWin.variance.every((v) => v === null)).toBe(true);
  });
});
