// Copyright 2026 Zuhal Karadavut
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { pendulumExactPeriod, runSymplecticDiagnostic } from "./symplecticDrift";

describe("runSymplecticDiagnostic (Kepler & Pendulum Hamiltonian Gate)", () => {
  it("shows 4th-order RK4 winning 1-orbit local error while symplectic solvers bound long-horizon energy drift and conserve angular momentum", () => {
    const res = runSymplecticDiagnostic({
      benchmark: "kepler",
      dt: 0.08,
      orbits: 100,
      eccentricity: 0.6,
      maxSymplecticDrift: 0.06,
    });
    expect(res.passed).toBe(true);
    expect(res.integrators.rk4.oneOrbitStateError).toBeLessThan(
      res.integrators.velocity_verlet.oneOrbitStateError
    );
    expect(res.integrators.rk4.finalRelEnergyDrift).toBeGreaterThan(
      res.integrators.velocity_verlet.finalRelEnergyDrift
    );
    expect(Math.abs(res.integrators.rk4.secularSlope)).toBeGreaterThan(
      100 * Math.abs(res.integrators.velocity_verlet.secularSlope)
    );
    expect(res.integrators.velocity_verlet.maxAngMomDrift).toBeLessThan(1e-11);
    expect(res.integrators.implicit_midpoint.maxAngMomDrift).toBeLessThan(1e-11);
  });

  it("clamps NaN, Infinity, and unstable periastron step sizes cleanly without diverging", () => {
    const safe = runSymplecticDiagnostic({
      benchmark: "kepler",
      dt: Number.POSITIVE_INFINITY,
      orbits: Number.NaN,
      eccentricity: 0.99,
      maxSymplecticDrift: Number.NaN,
    });
    expect(Number.isFinite(safe.integrators.rk4.maxRelEnergyDrift)).toBe(true);
    expect(Number.isFinite(safe.integrators.velocity_verlet.maxRelEnergyDrift)).toBe(true);
    expect(Number.isFinite(safe.integrators.implicit_midpoint.maxRelEnergyDrift)).toBe(true);

    expect(pendulumExactPeriod(0.5 * Math.PI)).toBeCloseTo(7.4162987, 5);
  });
});
