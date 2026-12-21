// Copyright 2026 Zuhal Karadavut
// SPDX-License-Identifier: Apache-2.0

import type { HamiltonianBenchmarkId } from "../sim/symplecticDrift";

export function toPolyline(
  pts: readonly [number, number][],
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
  return pts
    .map(([x, y]) => {
      const cx = Math.max(xMin, Math.min(xMax, x));
      const cy = Math.max(yMin, Math.min(yMax, y));
      const px = pad + ((cx - xMin) / xSpan) * (w - 2 * pad);
      const py = h - pad - ((cy - yMin) / ySpan) * (h - 2 * pad);
      return `${px.toFixed(1)},${py.toFixed(1)}`;
    })
    .join(" ");
}

export interface PhasePortraitCanvasProps {
  benchmark: HamiltonianBenchmarkId;
  orbits: number;
  referenceTrace: readonly [number, number][];
  rk4FinalTrace: readonly [number, number][];
  verletFinalTrace: readonly [number, number][];
}

export function PhasePortraitCanvas({
  benchmark,
  orbits,
  referenceTrace,
  rk4FinalTrace,
  verletFinalTrace,
}: PhasePortraitCanvasProps) {
  const w = 460;
  const h = 230;
  const pad = 34;

  const allPts = [...referenceTrace, ...rk4FinalTrace, ...verletFinalTrace];
  const xs = allPts.length > 0 ? allPts.map((p) => p[0]) : [-1, 1];
  const ys = allPts.length > 0 ? allPts.map((p) => p[1]) : [-1, 1];
  const rawXMin = Math.min(...xs);
  const rawXMax = Math.max(...xs);
  const rawYMin = Math.min(...ys);
  const rawYMax = Math.max(...ys);
  const xMargin = 0.08 * (rawXMax - rawXMin || 1);
  const yMargin = 0.08 * (rawYMax - rawYMin || 1);
  const xMin = rawXMin - xMargin;
  const xMax = rawXMax + xMargin;
  const yMin = rawYMin - yMargin;
  const yMax = rawYMax + yMargin;

  const refPoly = toPolyline(referenceTrace, xMin, xMax, yMin, yMax, w, h, pad);
  const rk4Poly = toPolyline(rk4FinalTrace, xMin, xMax, yMin, yMax, w, h, pad);
  const verletPoly = toPolyline(verletFinalTrace, xMin, xMax, yMin, yMax, w, h, pad);

  const axisLabel =
    benchmark === "kepler"
      ? "Orbital plane (q_x, q_y)"
      : "Phase plane (q, p)";

  return (
    <div className="card" style={{ background: "var(--surface-tint)" }}>
      <h3 className="chart-title">
        Final-Orbit Phase Portrait (Orbit {orbits})
      </h3>
      <p className="chart-caption">
        {axisLabel}: dashed contour shows initial energy surface; RK4 contracts
        inward under secular damping while symplectic Verlet stays on the manifold.
      </p>
      <svg
        viewBox={`0 0 ${w} ${h}`}
        width="100%"
        role="img"
        aria-label={`Phase portrait for ${benchmark} at orbit ${orbits}`}
      >
        <rect
          x={pad}
          y={pad}
          width={w - 2 * pad}
          height={h - 2 * pad}
          fill="#ffffff"
          stroke="#dfd9ce"
        />
        <polyline
          fill="none"
          stroke="#94a3b8"
          strokeWidth="1.6"
          strokeDasharray="4 3"
          points={refPoly}
        />
        <polyline
          fill="none"
          stroke="#1d4ed8"
          strokeWidth="2.1"
          points={verletPoly}
        />
        <polyline
          fill="none"
          stroke="#b91c1c"
          strokeWidth="2.1"
          points={rk4Poly}
        />
      </svg>
      <div className="legend">
        <span className="legend-item">
          <span className="swatch" style={{ background: "#94a3b8" }} />
          Initial manifold
        </span>
        <span className="legend-item">
          <span className="swatch" style={{ background: "#1d4ed8" }} />
          Verlet orbit {orbits}
        </span>
        <span className="legend-item">
          <span className="swatch" style={{ background: "#b91c1c" }} />
          RK4 orbit {orbits}
        </span>
      </div>
    </div>
  );
}
