// Copyright 2026 Zuhal Karadavut
// SPDX-License-Identifier: Apache-2.0

import { type PointerEvent, useMemo, useRef, useState } from "react";
import { GridDispatchGame } from "./GridDispatchGame";
import { simulatePowerGrid } from "./powerGridRk4";

function linePath(
  xs: number[],
  ys: (number | null)[],
  xMin: number,
  xMax: number,
  yMin: number,
  yMax: number,
  w: number,
  h: number,
  pad: number
): string {
  const xSpan = xMax - xMin || 1;
  const ySpan = yMax - yMin || 1;
  const segments: string[] = [];
  let drawing = false;
  for (let i = 0; i < xs.length; i++) {
    const y = ys[i];
    if (y === null || !Number.isFinite(y)) {
      drawing = false;
      continue;
    }
    const clampedY = Math.max(yMin, Math.min(yMax, y));
    const px = pad + ((xs[i] - xMin) / xSpan) * (w - 2 * pad);
    const py = h - pad - ((clampedY - yMin) / ySpan) * (h - 2 * pad);
    segments.push(`${drawing ? "L" : "M"}${px.toFixed(1)},${py.toFixed(1)}`);
    drawing = true;
  }
  return segments.join(" ");
}

export function PowerGridSandbox() {
  const [mode, setMode] = useState<"game" | "inspector">("game");
  const [qShift, setQShift] = useState(4.5);
  const [rate, setRate] = useState(130);
  const [noise, setNoise] = useState(0.01);
  const [scrubIdx, setScrubIdx] = useState<number | null>(null);
  const scrubbingRef = useRef<boolean>(false);

  const sim = useMemo(
    () => simulatePowerGrid({ qShift, rate, noise, seed: 7 }),
    [qShift, rate, noise]
  );

  const w = 460;
  const h = 230;
  const pad = 36;
  const xMin = sim.time[0];
  const xMax = sim.time[sim.time.length - 1];
  const tZeroX = pad + ((0 - xMin) / (xMax - xMin)) * (w - 2 * pad);

  const vPath = linePath(sim.time, sim.voltage, xMin, xMax, 0, 1.8, w, h, pad);
  const qMin = 4.5;
  const qMax = 11.5;
  const qPath = linePath(sim.time, sim.forcing, xMin, xMax, qMin, qMax, w, h, pad);

  // Normalize variance strictly on the pre-collapse trajectory so post-blackout cliff jumps do not mask pre-transition signals
  const preCollapseVars = sim.variance.filter(
    (v, idx): v is number =>
      v !== null &&
      Number.isFinite(v) &&
      (sim.collapseTime === null || sim.time[idx] < sim.collapseTime)
  );
  const maxVar = Math.max(...preCollapseVars, 1e-12);
  const normVar = sim.variance.map((v, idx) =>
    v === null ||
    !Number.isFinite(v) ||
    (sim.collapseTime !== null && sim.time[idx] >= sim.collapseTime)
      ? null
      : Math.min(1, v / maxVar)
  );
  const clampedAr1 = sim.ar1.map((v, idx) =>
    v === null ||
    !Number.isFinite(v) ||
    (sim.collapseTime !== null && sim.time[idx] >= sim.collapseTime)
      ? null
      : Math.max(-0.5, Math.min(1.2, v))
  );

  const ar1Path = linePath(sim.time, clampedAr1, xMin, xMax, -0.5, 1.2, w, h, pad);
  const varPath = linePath(sim.time, normVar, xMin, xMax, -0.5, 1.2, w, h, pad);
  const belowFold = qShift < 5.34;

  const updateScrub = (e: PointerEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = (e.clientX - rect.left) / Math.max(1, rect.width);
    const svgX = relX * w;
    const frac = Math.max(0, Math.min(1, (svgX - pad) / (w - 2 * pad)));
    const idx = Math.round(frac * (sim.time.length - 1));
    setScrubIdx(Math.max(0, Math.min(sim.time.length - 1, idx)));
  };

  const endScrub = () => {
    scrubbingRef.current = false;
  };

  const activeIdx =
    scrubIdx !== null && scrubIdx < sim.time.length ? scrubIdx : null;
  const cursorX =
    activeIdx !== null
      ? pad + ((sim.time[activeIdx] - xMin) / (xMax - xMin)) * (w - 2 * pad)
      : null;

  return (
    <section className="section">
      <div className="section-header">
        <div>
          <h2>1. Ritchie et al. (2023) 3-Bus Power Grid: Interactive Game &amp; RK4 Simulator</h2>
          <p className="section-sub">
            Pure TypeScript RK4 physics running live in your browser (matching
            TipBox PR #26 bit-for-bit). Play as grid operator to feel rate-induced
            blackouts below the 10.34 p.u. static fold, or switch to the parameter
            inspector.
          </p>
        </div>

        <div className="mode-switch" role="tablist" aria-label="Power grid view mode">
          <button
            type="button"
            role="tab"
            aria-selected={mode === "game"}
            className={`mode-switch-btn ${mode === "game" ? "active" : ""}`}
            onClick={() => setMode("game")}
          >
            Grid Operator Game
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === "inspector"}
            className={`mode-switch-btn ${mode === "inspector" ? "active" : ""}`}
            onClick={() => setMode("inspector")}
          >
            RK4 Parameter Inspector
          </button>
        </div>
      </div>

      <div className="card">
        {mode === "game" ? (
          <GridDispatchGame />
        ) : (
          <>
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
              className={`tab ${qShift === 4.5 && rate === 10 ? "active" : ""}`}
              onClick={() => {
                setQShift(4.5);
                setRate(10);
              }}
            >
              Safe tracking (Q=4.5, r=10)
            </button>
            <button
              type="button"
              className={`tab ${qShift === 4.5 && rate === 130 ? "active" : ""}`}
              onClick={() => {
                setQShift(4.5);
                setRate(130);
              }}
            >
              Rate-induced blackout (Q=4.5, r=130)
            </button>
            <button
              type="button"
              className={`tab ${qShift === 4.5 && rate === 400 ? "active" : ""}`}
              onClick={() => {
                setQShift(4.5);
                setRate(400);
              }}
            >
              Extreme ramp (Q=4.5, r=400)
            </button>
          </div>

          <div>
            <span className={`badge badge-${sim.tipped ? "HOLD" : "SHIP"}`}>
              {sim.tipped
                ? `BLACKOUT (V -> 0 at t=${sim.collapseTime?.toFixed(3)})`
                : `SAFE TRACKING (min V = ${sim.minVoltage.toFixed(3)} p.u.)`}
            </span>
          </div>
        </div>

        <div className="controls">
          <div className="control">
            <label htmlFor="pg-qshift">
              <span>Reactive demand surge Q_shift (fold at 5.34)</span>
              <span className="mono">{qShift.toFixed(2)} p.u.</span>
            </label>
            <input
              id="pg-qshift"
              type="range"
              min={2.0}
              max={6.0}
              step={0.05}
              value={qShift}
              onChange={(e) => setQShift(Number(e.target.value))}
            />
          </div>

          <div className="control">
            <label htmlFor="pg-rate">
              <span>Forcing ramp rate r</span>
              <span className="mono">{rate.toFixed(0)}</span>
            </label>
            <input
              id="pg-rate"
              type="range"
              min={5}
              max={400}
              step={5}
              value={rate}
              onChange={(e) => setRate(Number(e.target.value))}
            />
          </div>

          <div className="control">
            <label htmlFor="pg-noise">
              <span>Stochastic noise multiplier</span>
              <span className="mono">{noise.toFixed(3)}</span>
            </label>
            <input
              id="pg-noise"
              type="range"
              min={0}
              max={0.04}
              step={0.002}
              value={noise}
              onChange={(e) => setNoise(Number(e.target.value))}
            />
          </div>
        </div>

        <p className="chart-caption" style={{ marginBottom: "1rem" }}>
          {belowFold
            ? `Final demand Q_1 = ${(5 + qShift).toFixed(2)} p.u. stays strictly below the static fold bifurcation (10.34 p.u.). Any collapse here is pure rate-induced tipping.`
            : `Final demand Q_1 = ${(5 + qShift).toFixed(2)} p.u. exceeds the static fold bifurcation (10.34 p.u.), so the upper equilibrium ceases to exist even at slow rates.`}
        </p>

        <div className="charts-grid" style={{ marginBottom: 0 }}>
          <div className="card" style={{ background: "var(--surface-tint)" }}>
            <h3 className="chart-title">Load Voltage V(t) and Demand Q_1(t)</h3>
            <p className="chart-caption">
              {activeIdx !== null
                ? `Cursor t = ${sim.time[activeIdx].toFixed(3)}: V = ${sim.voltage[activeIdx].toFixed(3)} p.u., Q_1 = ${sim.forcing[activeIdx].toFixed(2)} p.u.`
                : "Solid line: bus voltage V(t) in [0, 1.8] p.u. Dashed gray: reactive demand ramp peaking at t = 0. Drag across plot to inspect."}
            </p>
            <svg
              viewBox={`0 0 ${w} ${h}`}
              width="100%"
              role="img"
              aria-label="Live power grid voltage and forcing trajectory"
              style={{ touchAction: "none", cursor: "crosshair" }}
              onPointerDown={(e) => {
                scrubbingRef.current = true;
                updateScrub(e);
              }}
              onPointerMove={(e) => {
                if (scrubbingRef.current) updateScrub(e);
              }}
              onPointerUp={endScrub}
              onPointerLeave={endScrub}
              onPointerCancel={endScrub}
              onLostPointerCapture={endScrub}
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
                x1={tZeroX}
                y1={pad}
                x2={tZeroX}
                y2={h - pad}
                stroke="#cbd5e1"
                strokeDasharray="3 3"
              />
              {cursorX !== null ? (
                <line
                  x1={cursorX}
                  y1={pad}
                  x2={cursorX}
                  y2={h - pad}
                  stroke="#b45309"
                  strokeDasharray="2 2"
                />
              ) : null}
              <path
                d={qPath}
                fill="none"
                stroke="#94a3b8"
                strokeWidth="1.6"
                strokeDasharray="4 3"
              />
              <path
                d={vPath}
                fill="none"
                stroke={sim.tipped ? "#dc2626" : "#1d4ed8"}
                strokeWidth="2.4"
              />
              <text x={pad} y={h - 10} fontSize="10" fill="#64748b">
                t = -1.0
              </text>
              <text x={tZeroX - 10} y={h - 10} fontSize="10" fill="#64748b">
                t = 0
              </text>
              <text x={w - pad - 32} y={h - 10} fontSize="10" fill="#64748b">
                t = 0.5
              </text>
              <text x={4} y={pad + 8} fontSize="10" fill="#64748b">
                1.8
              </text>
              <text x={4} y={h - pad} fontSize="10" fill="#64748b">
                0.0
              </text>
            </svg>
            <div className="legend">
              <span className="legend-item">
                <span
                  className="swatch"
                  style={{ background: sim.tipped ? "#dc2626" : "#1d4ed8" }}
                />
                Load voltage V(t)
              </span>
              <span className="legend-item">
                <span className="swatch" style={{ background: "#94a3b8" }} />
                Reactive demand Q_1(t)
              </span>
            </div>
          </div>

          <div className="card" style={{ background: "var(--surface-tint)" }}>
            <h3 className="chart-title">
              Live Rolling Indicators (AR1 vs Pre-Collapse Variance)
            </h3>
            <p className="chart-caption">
              {activeIdx !== null
                ? `Cursor t = ${sim.time[activeIdx].toFixed(3)}: AR1 = ${clampedAr1[activeIdx] !== null ? clampedAr1[activeIdx]!.toFixed(3) : "n/a"}, norm Var = ${normVar[activeIdx] !== null ? normVar[activeIdx]!.toFixed(3) : "n/a"}`
                : "Trailing 40-sample linearly detrended pre-collapse window. Lag-1 OLS slope (AR1) climbs cleanly before voltage collapse."}
            </p>
            <svg
              viewBox={`0 0 ${w} ${h}`}
              width="100%"
              role="img"
              aria-label="Live rolling AR1 and variance traces"
              style={{ touchAction: "none", cursor: "crosshair" }}
              onPointerDown={(e) => {
                scrubbingRef.current = true;
                updateScrub(e);
              }}
              onPointerMove={(e) => {
                if (scrubbingRef.current) updateScrub(e);
              }}
              onPointerUp={endScrub}
              onPointerLeave={endScrub}
              onPointerCancel={endScrub}
              onLostPointerCapture={endScrub}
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
                x1={tZeroX}
                y1={pad}
                x2={tZeroX}
                y2={h - pad}
                stroke="#cbd5e1"
                strokeDasharray="3 3"
              />
              {cursorX !== null ? (
                <line
                  x1={cursorX}
                  y1={pad}
                  x2={cursorX}
                  y2={h - pad}
                  stroke="#b45309"
                  strokeDasharray="2 2"
                />
              ) : null}
              <path
                d={varPath}
                fill="none"
                stroke="#1d4ed8"
                strokeWidth="1.9"
              />
              <path
                d={ar1Path}
                fill="none"
                stroke="#0f766e"
                strokeWidth="2.2"
              />
              <text x={pad} y={h - 10} fontSize="10" fill="#64748b">
                t = -1.0
              </text>
              <text x={tZeroX - 10} y={h - 10} fontSize="10" fill="#64748b">
                t = 0
              </text>
              <text x={w - pad - 32} y={h - 10} fontSize="10" fill="#64748b">
                t = 0.5
              </text>
              <text x={4} y={pad + 8} fontSize="10" fill="#64748b">
                1.2
              </text>
              <text x={4} y={h - pad} fontSize="10" fill="#64748b">
                -0.5
              </text>
            </svg>
            <div className="legend">
              <span className="legend-item">
                <span className="swatch" style={{ background: "#0f766e" }} />
                Rolling AR1 slope
              </span>
              <span className="legend-item">
                <span className="swatch" style={{ background: "#1d4ed8" }} />
                Normalized rolling variance
              </span>
            </div>
          </div>
        </div>
          </>
        )}
      </div>
    </section>
  );
}
