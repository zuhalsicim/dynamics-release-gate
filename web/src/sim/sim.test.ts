// Copyright 2026 Zuhal Karadavut
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { evaluatePolicy } from "./gateLogic";
import { computeWindowStats, estimateSteadyVoltage, getLevelById } from "./gridGamePhysics";
import { powerGridOdeDrift, simulatePowerGrid } from "./powerGridRk4";
import { runSymplecticDiagnostic } from "./symplecticDrift";

describe("web/src/sim modular simulation engines", () => {
  it("computes final-orbit phase portrait traces for Kepler and pendulum", () => {
    const kep = runSymplecticDiagnostic({ benchmark: "kepler", dt: 0.06, orbits: 15 });
    expect(kep.referenceTrace.length).toBeGreaterThan(32);
    expect(kep.integrators.velocity_verlet.finalPhaseTrace.length).toBe(kep.stepsPerOrbit + 1);

    const pend = runSymplecticDiagnostic({ benchmark: "pendulum", dt: 0.06, orbits: 10 });
    expect(pend.integrators.rk4.finalPhaseTrace.length).toBe(pend.stepsPerOrbit + 1);
  });

  it("shares 3-bus power grid ODE equilibrium across sandbox and game physics", () => {
    const eqDrift = powerGridOdeDrift([0.0695047955, 0.0, -0.0923121198, 1.51506595], 5.0);
    expect(Math.hypot(...eqDrift)).toBeLessThan(1e-5);
    expect(getLevelById("unknown").id).toBe("heatwave");
    expect(estimateSteadyVoltage(5.0)).toBeCloseTo(1.515, 2);
    expect(computeWindowStats([1.5, 1.49, 1.48]).ar1).toBeNull();

    const sim = simulatePowerGrid({ qShift: 2.0, rate: 10, noise: 0 });
    expect(sim.tipped).toBe(false);
  });

  it("evaluates gate policy verdicts deterministically", () => {
    const dec = evaluatePolicy(
      { auroc: 0.91, ci_low: 0.85, ci_high: 0.96, missing_rate: 0, n_valid: 50, n_total: 50 },
      { minAuroc: 0.75, maxCiHalfWidth: 0.15, maxMissingRate: 0.05 }
    );
    expect(dec.verdict).toBe("SHIP");
  });
});
