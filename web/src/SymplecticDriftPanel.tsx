import { type PointerEvent, useMemo, useRef, useState } from "react";
import {
  type HamiltonianBenchmarkId,
  runSymplecticDiagnostic,
} from "./symplecticDrift";

export function SymplecticDriftPanel() {
  const [benchmark, setBenchmark] = useState<HamiltonianBenchmarkId>("kepler");
  const [dt, setDt] = useState<number>(0.08);
  const [orbits, setOrbits] = useState<number>(100);
  const [eccentricity, setEccentricity] = useState<number>(0.6);
  const [scrubOrbit, setScrubOrbit] = useState<number | null>(null);
  const scrubbingRef = useRef<boolean>(false);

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

  const w = 520;
  const h = 230;
  const pad = 38;
  const logMin = -11;
  const logMax = -0.5;

  const toXY = (orb: number, drift: number): [number, number] => {
    const xFrac = Math.max(0, Math.min(1, orb / Math.max(1, diag.orbits)));
    const logVal = Math.max(logMin, Math.min(logMax, Math.log10(Math.max(1e-11, drift))));
    const yFrac = (logVal - logMin) / (logMax - logMin);
    const px = pad + xFrac * (w - 2 * pad);
    const py = h - pad - yFrac * (h - 2 * pad);
    return [px, py];
  };

  const buildPoly = (nums: number[], vals: number[]): string =>
    nums
      .slice(1)
      .map((orb, idx) => {
        const [px, py] = toXY(orb, vals[idx + 1] ?? 1e-11);
        return `${px.toFixed(1)},${py.toFixed(1)}`;
      })
      .join(" ");

  const rk4Poly = buildPoly(
    diag.integrators.rk4.orbitNumbers,
    diag.integrators.rk4.orbitRelEnergyDrift
  );
  const verletPoly = buildPoly(
    diag.integrators.velocity_verlet.orbitNumbers,
    diag.integrators.velocity_verlet.orbitRelEnergyDrift
  );
  const midPoly = buildPoly(
    diag.integrators.implicit_midpoint.orbitNumbers,
    diag.integrators.implicit_midpoint.orbitRelEnergyDrift
  );

  const updateScrubFromPointer = (e: PointerEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = (e.clientX - rect.left) / Math.max(1, rect.width);
    const svgX = relX * w;
    const frac = Math.max(0, Math.min(1, (svgX - pad) / (w - 2 * pad)));
    setScrubOrbit(Math.max(1, Math.min(diag.orbits, Math.round(frac * diag.orbits))));
  };

  const stopScrub = () => {
    scrubbingRef.current = false;
  };

  const activeOrbit =
    scrubOrbit !== null && scrubOrbit <= diag.orbits ? scrubOrbit : diag.orbits;
  const [cursorX] = toXY(activeOrbit, 1e-5);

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

        <div className="charts-grid" style={{ marginBottom: 0 }}>
          <div className="card" style={{ background: "var(--surface-tint)" }}>
            <h3 className="chart-title">
              Log10 Relative Energy Drift |dE / H_0| at Orbit Boundaries
            </h3>
            <p className="chart-caption">
              Drag or tap across the chart to inspect per-orbit drift (currently
              orbit {activeOrbit}: RK4{" "}
              {(
                diag.integrators.rk4.orbitRelEnergyDrift[activeOrbit] ?? 0
              ).toExponential(2)}{" "}
              vs Verlet{" "}
              {(
                diag.integrators.velocity_verlet.orbitRelEnergyDrift[
                  activeOrbit
                ] ?? 0
              ).toExponential(2)}
              ).
            </p>
            <svg
              viewBox={`0 0 ${w} ${h}`}
              width="100%"
              role="img"
              aria-label="Multi-orbit relative energy drift comparison"
              style={{ touchAction: "none", cursor: "crosshair" }}
              onPointerDown={(e) => {
                scrubbingRef.current = true;
                updateScrubFromPointer(e);
              }}
              onPointerMove={(e) => {
                if (scrubbingRef.current) {
                  updateScrubFromPointer(e);
                }
              }}
              onPointerUp={stopScrub}
              onPointerLeave={stopScrub}
              onPointerCancel={stopScrub}
              onLostPointerCapture={stopScrub}
            >
              <rect
                x={pad}
                y={pad}
                width={w - 2 * pad}
                height={h - 2 * pad}
                fill="#ffffff"
                stroke="#dfd9ce"
              />
              <line
                x1={cursorX}
                y1={pad}
                x2={cursorX}
                y2={h - pad}
                stroke="#94a3b8"
                strokeDasharray="3 3"
              />
              <polyline
                fill="none"
                stroke="#b91c1c"
                strokeWidth="2.4"
                points={rk4Poly}
              />
              <polyline
                fill="none"
                stroke="#1d4ed8"
                strokeWidth="2.1"
                points={verletPoly}
              />
              <polyline
                fill="none"
                stroke="#0f766e"
                strokeWidth="2.0"
                strokeDasharray="5 3"
                points={midPoly}
              />
              <text x={pad} y={h - 10} fontSize="10" fill="#5c5952">
                Orbit 1
              </text>
              <text x={w - pad - 48} y={h - 10} fontSize="10" fill="#5c5952">
                Orbit {diag.orbits}
              </text>
              <text x={3} y={pad + 8} fontSize="9.5" fill="#5c5952">
                10^-1
              </text>
              <text x={3} y={h - pad} fontSize="9.5" fill="#5c5952">
                10^-11
              </text>
            </svg>
            <div className="legend">
              <span className="legend-item">
                <span className="swatch" style={{ background: "#b91c1c" }} />
                RK4 (secular drift)
              </span>
              <span className="legend-item">
                <span className="swatch" style={{ background: "#1d4ed8" }} />
                Velocity Verlet (symplectic)
              </span>
              <span className="legend-item">
                <span className="swatch" style={{ background: "#0f766e" }} />
                Implicit Midpoint (symplectic)
              </span>
            </div>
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
      </div>
    </section>
  );
}
