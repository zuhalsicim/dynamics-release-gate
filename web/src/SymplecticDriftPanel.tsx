// Copyright 2026 Zuhal Karadavut
// SPDX-License-Identifier: Apache-2.0

import { useMemo, useState } from "react";
import { DriftChart } from "./components/DriftChart";
import { PhasePortraitCanvas } from "./components/PhasePortraitCanvas";
import {
  type HamiltonianBenchmarkId,
  runSymplecticDiagnostic,
} from "./sim/symplecticDrift";

export function SymplecticDriftPanel() {
  const [benchmark, setBenchmark] = useState<HamiltonianBenchmarkId>("kepler");
  const [dt, setDt] = useState<number>(0.08);
  const [orbits, setOrbits] = useState<number>(100);
  const [eccentricity, setEccentricity] = useState<number>(0.6);
  const [scrubOrbit, setScrubOrbit] = useState<number | null>(null);

  const diag = useMemo(
    () =>
      runSymplecticDiagnostic({
        benchmark,
        dt,
        orbits,
        eccentricity,
        maxSymplecticDrift: 0.06,
      }),
    [benchmark, dt, orbits, eccentricity]
  );

  const activeOrbit =
    scrubOrbit !== null && scrubOrbit <= diag.orbits ? scrubOrbit : diag.orbits;

  return (
    <section className="section">
      <div className="section-header">
        <h2>5. Symplectic vs RK4 Hamiltonian Energy-Drift Gate</h2>
        <p className="section-sub">
          Compares 4th-order explicit RK4 against 2nd-order symplectic Velocity
          Verlet and Gauss-Legendre Implicit Midpoint on separable Hamiltonian
          orbits. Short-horizon checks favor RK4; multi-orbit rollouts expose
          secular RK4 energy and angular-momentum drift.
        </p>
      </div>

      <div className="card">
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            justifyContent: "space-between",
            alignItems: "center",
            gap: "0.75rem",
            marginBottom: "1rem",
          }}
        >
          <div className="tabs" style={{ marginBottom: 0 }}>
            <button
              type="button"
              className={`tab ${benchmark === "kepler" ? "active" : ""}`}
              onClick={() => setBenchmark("kepler")}
            >
              Eccentric Kepler 2-Body (H = -0.5)
            </button>
            <button
              type="button"
              className={`tab ${benchmark === "pendulum" ? "active" : ""}`}
              onClick={() => setBenchmark("pendulum")}
            >
              Nonlinear Pendulum (Gauss AGM Period)
            </button>
          </div>
          <span className={`badge badge-${diag.passed ? "SHIP" : "HOLD"}`}>
            {diag.passed
              ? `SYMPLECTIC GATE PASS (dt = ${diag.stepDt.toFixed(4)})`
              : `DRIFT BOUND EXCEEDED (dt = ${diag.stepDt.toFixed(4)})`}
          </span>
        </div>

        <div className="controls">
          <div className="control">
            <label htmlFor="symp-dt">
              <span>Target time step dt (stability-clamped)</span>
              <span className="mono">{diag.stepDt.toFixed(4)}</span>
            </label>
            <input
              id="symp-dt"
              type="range"
              min={0.01}
              max={0.1}
              step={0.005}
              value={dt}
              onChange={(e) => setDt(Number(e.target.value))}
            />
          </div>

          <div className="control">
            <label htmlFor="symp-orbits">
              <span>Exact periods integrated</span>
              <span className="mono">{orbits} orbits</span>
            </label>
            <input
              id="symp-orbits"
              type="range"
              min={10}
              max={100}
              step={5}
              value={orbits}
              onChange={(e) => setOrbits(Number(e.target.value))}
            />
          </div>

          {benchmark === "kepler" ? (
            <div className="control">
              <label htmlFor="symp-ecc">
                <span>Orbital eccentricity e</span>
                <span className="mono">{eccentricity.toFixed(2)}</span>
              </label>
              <input
                id="symp-ecc"
                type="range"
                min={0.1}
                max={0.75}
                step={0.05}
                value={eccentricity}
                onChange={(e) => setEccentricity(Number(e.target.value))}
              />
            </div>
          ) : null}
        </div>

        <div className="charts-grid">
          <DriftChart
            diag={diag}
            activeOrbit={activeOrbit}
            onScrubOrbit={setScrubOrbit}
          />
          <PhasePortraitCanvas
            benchmark={benchmark}
            orbits={diag.orbits}
            referenceTrace={diag.referenceTrace}
            rk4FinalTrace={diag.integrators.rk4.finalPhaseTrace}
            verletFinalTrace={diag.integrators.velocity_verlet.finalPhaseTrace}
          />
        </div>

        <div className="card" style={{ background: "var(--surface-tint)" }}>
          <h3 className="chart-title">
            Short-Horizon Return Error vs Long-Horizon Conservation
          </h3>
          <p className="chart-caption">
            Exact period T = {diag.exactPeriod.toFixed(4)} ({diag.stepsPerOrbit}{" "}
            steps/orbit).
          </p>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Integrator</th>
                  <th>1-Orbit Err</th>
                  <th>Final |dE/H|</th>
                  <th>dE Slope</th>
                  <th>Max |dL|</th>
                </tr>
              </thead>
              <tbody>
                {Object.values(diag.integrators).map((m) => (
                  <tr key={m.integrator}>
                    <td>
                      <strong>{m.label}</strong>
                    </td>
                    <td className="mono">
                      {m.oneOrbitStateError.toExponential(2)}
                    </td>
                    <td className="mono">
                      {m.finalRelEnergyDrift.toExponential(2)}
                    </td>
                    <td className="mono">
                      {m.secularSlope.toExponential(2)}
                    </td>
                    <td className="mono">
                      {m.maxAngMomDrift !== null
                        ? m.maxAngMomDrift.toExponential(2)
                        : "n/a"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </section>
  );
}
