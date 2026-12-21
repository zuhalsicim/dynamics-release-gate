// Copyright 2026 Zuhal Karadavut
// SPDX-License-Identifier: Apache-2.0

import { type PointerEvent, useRef } from "react";
import type { SymplecticDiagnosticResult } from "../sim/symplecticDrift";

export interface DriftChartProps {
  diag: SymplecticDiagnosticResult;
  activeOrbit: number;
  onScrubOrbit: (orbit: number) => void;
}

export function DriftChart({
  diag,
  activeOrbit,
  onScrubOrbit,
}: DriftChartProps) {
  const scrubbingRef = useRef<boolean>(false);
  const w = 520;
  const h = 230;
  const pad = 38;
  const logMin = -11;
  const logMax = -0.5;

  const toXY = (orb: number, drift: number): [number, number] => {
    const xFrac = Math.max(0, Math.min(1, orb / Math.max(1, diag.orbits)));
    const logVal = Math.max(
      logMin,
      Math.min(logMax, Math.log10(Math.max(1e-11, drift)))
    );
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
    onScrubOrbit(
      Math.max(1, Math.min(diag.orbits, Math.round(frac * diag.orbits)))
    );
  };

  const stopScrub = () => {
    scrubbingRef.current = false;
  };

  const [cursorX] = toXY(activeOrbit, 1e-5);

  return (
    <div className="card" style={{ background: "var(--surface-tint)" }}>
      <h3 className="chart-title">
        Log10 Relative Energy Drift |dE / H_0| at Orbit Boundaries
      </h3>
      <p className="chart-caption">
        Drag or tap across the chart to inspect per-orbit drift (currently orbit{" "}
        {activeOrbit}: RK4{" "}
        {(
          diag.integrators.rk4.orbitRelEnergyDrift[activeOrbit] ?? 0
        ).toExponential(2)}{" "}
        vs Verlet{" "}
        {(
          diag.integrators.velocity_verlet.orbitRelEnergyDrift[activeOrbit] ?? 0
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
  );
}
