// Copyright 2026 Zuhal Karadavut
// SPDX-License-Identifier: Apache-2.0

import {
  evaluatePolicy,
  type GatePolicy,
  type IndicatorSummary,
  type Verdict,
} from "../sim/gateLogic";
import { toPolyline } from "./PhasePortraitCanvas";

export interface TrajectoryBundle {
  full: [number, number][];
  forcing: [number, number][];
  segment: [number, number][];
}

export interface TipboxSystemReport {
  id: string;
  label: string;
  regime: "bifurcation" | "rate";
  observable: string;
  source: string;
  n_per_class: number;
  indicators: Record<string, IndicatorSummary>;
  sample_forced: TrajectoryBundle;
  sample_null: TrajectoryBundle;
}

const IND_COLORS: Record<string, string> = {
  variance: "#1d4ed8",
  ar1: "#0f766e",
  acf: "#b45309",
  skewness: "#7c3aed",
};

export function TrajectoryChart({ system }: { system: TipboxSystemReport }) {
  const w = 460;
  const h = 230;
  const pad = 34;

  const allPts = [...system.sample_forced.full, ...system.sample_null.full];
  const xs = allPts.map((p) => p[0]);
  const ys = allPts.map((p) => p[1]);
  const xMin = Math.min(...xs);
  const xMax = Math.max(...xs);
  const yMin = Math.min(...ys);
  const yMax = Math.max(...ys);

  const forcedLine = toPolyline(
    system.sample_forced.full,
    xMin,
    xMax,
    yMin,
    yMax,
    w,
    h,
    pad
  );
  const nullLine = toPolyline(
    system.sample_null.full,
    xMin,
    xMax,
    yMin,
    yMax,
    w,
    h,
    pad
  );

  return (
    <div className="card">
      <h3 className="chart-title">
        {system.label}: {system.observable}
      </h3>
      <p className="chart-caption">
        Real JAX trajectories ({system.source}). Red: forced tipping trajectory.
        Blue: null non-tipping trajectory.
      </p>
      <svg
        viewBox={`0 0 ${w} ${h}`}
        width="100%"
        role="img"
        aria-label={`${system.label} trajectory plot`}
      >
        <rect
          x={pad}
          y={pad}
          width={w - 2 * pad}
          height={h - 2 * pad}
          fill="#f8fafc"
          stroke="#e2e8f0"
        />
        <polyline fill="none" stroke="#1d4ed8" strokeWidth="2" points={nullLine} />
        <polyline fill="none" stroke="#dc2626" strokeWidth="2" points={forcedLine} />
        <text x={pad} y={h - 10} fontSize="10" fill="#64748b">
          t = {xMin.toFixed(2)}
        </text>
        <text x={w - pad - 48} y={h - 10} fontSize="10" fill="#64748b">
          t = {xMax.toFixed(2)}
        </text>
        <text x={4} y={pad + 8} fontSize="10" fill="#64748b">
          {yMax.toFixed(2)}
        </text>
        <text x={4} y={h - pad} fontSize="10" fill="#64748b">
          {yMin.toFixed(2)}
        </text>
      </svg>
      <div className="legend">
        <span className="legend-item">
          <span className="swatch" style={{ background: "#dc2626" }} />
          Forced tipping
        </span>
        <span className="legend-item">
          <span className="swatch" style={{ background: "#1d4ed8" }} />
          Null tracking
        </span>
      </div>
    </div>
  );
}

export function RocChart({
  system,
  focusedInd,
  onSelectInd,
}: {
  system: TipboxSystemReport;
  focusedInd: string | null;
  onSelectInd: (name: string) => void;
}) {
  const w = 460;
  const h = 230;
  const pad = 34;

  return (
    <div className="card">
      <h3 className="chart-title">Early-Warning Indicator ROC Curves</h3>
      <p className="chart-caption">
        Pre-transition segments ({system.n_per_class} forced +{" "}
        {system.n_per_class} null trajectories), linear detrending, Kendall
        tau-b trend score. Click any curve or legend item to isolate it.
      </p>
      <svg
        viewBox={`0 0 ${w} ${h}`}
        width="100%"
        role="img"
        aria-label={`${system.label} ROC plot`}
      >
        <rect
          x={pad}
          y={pad}
          width={w - 2 * pad}
          height={h - 2 * pad}
          fill="#f8fafc"
          stroke="#e2e8f0"
        />
        <line
          x1={pad}
          y1={h - pad}
          x2={w - pad}
          y2={pad}
          stroke="#94a3b8"
          strokeDasharray="4 4"
        />
        {Object.entries(system.indicators).map(([name, ind]) => {
          if (ind.roc.length === 0) return null;
          const isFocused = focusedInd === null || focusedInd === name;
          return (
            <polyline
              key={name}
              fill="none"
              stroke={IND_COLORS[name] ?? "#111827"}
              strokeWidth={focusedInd === name ? "3.4" : "2.2"}
              strokeOpacity={isFocused ? 1 : 0.2}
              style={{ cursor: "pointer" }}
              onClick={() => onSelectInd(name)}
              points={toPolyline(ind.roc, 0, 1, 0, 1, w, h, pad)}
            />
          );
        })}
        <text x={pad} y={h - 10} fontSize="10" fill="#64748b">
          FPR 0.0
        </text>
        <text x={w - pad - 38} y={h - 10} fontSize="10" fill="#64748b">
          FPR 1.0
        </text>
        <text x={4} y={pad + 8} fontSize="10" fill="#64748b">
          TPR 1
        </text>
        <text x={4} y={h - pad} fontSize="10" fill="#64748b">
          TPR 0
        </text>
      </svg>
      <div className="legend">
        {Object.entries(system.indicators).map(([name, ind]) => (
          <button
            key={name}
            type="button"
            className="legend-item"
            onClick={() => onSelectInd(name)}
            style={{
              background: "transparent",
              border: "none",
              padding: "0.1rem 0.25rem",
              cursor: "pointer",
              color: "inherit",
              font: "inherit",
              opacity: focusedInd === null || focusedInd === name ? 1 : 0.4,
              fontWeight: focusedInd === name ? 700 : 400,
            }}
          >
            <span
              className="swatch"
              style={{ background: IND_COLORS[name] ?? "#111827" }}
            />
            {name} ({ind.auroc !== null ? ind.auroc.toFixed(2) : "NaN"})
          </button>
        ))}
      </div>
    </div>
  );
}

export function PolicyIntervalStrip({
  system,
  policy,
  focusedInd,
  onSelectInd,
}: {
  system: TipboxSystemReport;
  policy: GatePolicy;
  focusedInd: string | null;
  onSelectInd: (name: string) => void;
}) {
  const entries = Object.entries(system.indicators);
  const w = 880;
  const rowH = 28;
  const topPad = 18;
  const bottomPad = 24;
  const leftPad = 88;
  const rightPad = 135;
  const h = topPad + entries.length * rowH + bottomPad;
  const xOf = (v: number) =>
    leftPad + Math.max(0, Math.min(1, v)) * (w - leftPad - rightPad);
  const barX = xOf(policy.minAuroc);
  const verdictColor: Record<Verdict, string> = {
    SHIP: "#059669",
    HOLD: "#dc2626",
    INSUFFICIENT_POWER: "#d97706",
  };

  return (
    <div
      className="card"
      style={{
        background: "#fbfcfe",
        marginBottom: "1.25rem",
        padding: "0.9rem 1rem",
      }}
    >
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          justifyContent: "space-between",
          alignItems: "baseline",
          gap: "0.5rem",
          marginBottom: "0.35rem",
        }}
      >
        <h3 className="chart-title" style={{ margin: 0 }}>
          95% Bootstrap CI vs Active Policy Threshold ({system.label})
        </h3>
        <span className="mono" style={{ color: "#64748b", fontSize: "0.78rem" }}>
          Dashed red line = min AUROC ({policy.minAuroc.toFixed(2)})
        </span>
      </div>
      <svg
        viewBox={`0 0 ${w} ${h}`}
        width="100%"
        role="img"
        aria-label="95 percent bootstrap confidence intervals against active AUROC threshold"
      >
        {[0, 0.25, 0.5, 0.75, 1.0].map((tick) => {
          const tx = xOf(tick);
          return (
            <g key={tick}>
              <line
                x1={tx}
                y1={topPad - 4}
                x2={tx}
                y2={h - bottomPad}
                stroke="#e2e8f0"
              />
              <text x={tx - 10} y={h - 6} fontSize="10" fill="#64748b">
                {tick.toFixed(2)}
              </text>
            </g>
          );
        })}
        <line
          x1={barX}
          y1={topPad - 6}
          x2={barX}
          y2={h - bottomPad + 2}
          stroke="#dc2626"
          strokeWidth="2"
          strokeDasharray="4 3"
        />
        {entries.map(([name, ind], idx) => {
          const cy = topPad + idx * rowH + rowH / 2;
          const dec = evaluatePolicy(ind, policy);
          const col = verdictColor[dec.verdict];
          const isFocused = focusedInd === null || focusedInd === name;
          const loX = ind.ci_low !== null ? xOf(ind.ci_low) : null;
          const hiX = ind.ci_high !== null ? xOf(ind.ci_high) : null;
          const ptX = ind.auroc !== null ? xOf(ind.auroc) : null;
          return (
            <g
              key={name}
              style={{ cursor: "pointer", opacity: isFocused ? 1 : 0.35 }}
              onClick={() => onSelectInd(name)}
            >
              <text
                x={6}
                y={cy + 4}
                fontSize="11.5"
                fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                fill="#111827"
                fontWeight={focusedInd === name ? 700 : 500}
              >
                {name}
              </text>
              {loX !== null && hiX !== null ? (
                <>
                  <line
                    x1={loX}
                    y1={cy}
                    x2={hiX}
                    y2={cy}
                    stroke={col}
                    strokeWidth="3.5"
                    strokeLinecap="round"
                  />
                  <line x1={loX} y1={cy - 5} x2={loX} y2={cy + 5} stroke={col} strokeWidth="2" />
                  <line x1={hiX} y1={cy - 5} x2={hiX} y2={cy + 5} stroke={col} strokeWidth="2" />
                </>
              ) : null}
              {ptX !== null ? (
                <circle
                  cx={ptX}
                  cy={cy}
                  r="4.5"
                  fill={col}
                  stroke="#ffffff"
                  strokeWidth="1.2"
                />
              ) : null}
              <text
                x={w - rightPad + 10}
                y={cy + 4}
                fontSize="10.5"
                fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                fill={col}
                fontWeight={700}
              >
                {dec.verdict}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
