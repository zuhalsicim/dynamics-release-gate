// Copyright 2026 Zuhal Karadavut
// SPDX-License-Identifier: Apache-2.0

import { useMemo, useState } from "react";
import { evaluatePolicy, GatePolicy, IndicatorSummary } from "./gateLogic";

export interface HarnessEntry extends Omit<IndicatorSummary, "roc"> {
  deep_calls: number;
  call_savings_pct?: number;
}

export interface HarnessBudgetRow {
  budget_T: number;
  dense: HarnessEntry;
  hierarchical: HarnessEntry;
}

export interface ConfounderComparison {
  n_graphs: number;
  true_confounder_dropped: Omit<IndicatorSummary, "roc">;
  current_sink_dropped: Omit<IndicatorSummary, "roc">;
}

export interface HarnessRegime {
  id: string;
  label: string;
  noise: number;
  confounders: boolean;
  n_systems: number;
  budgets: HarnessBudgetRow[];
  confounder_comparison: ConfounderComparison | null;
}

export interface CausalHarnessReport {
  num_nodes: number;
  n_systems_per_regime: number;
  budgets: number[];
  regimes: HarnessRegime[];
}

export function CausalHarnessPanel({
  harness,
  policy,
}: {
  harness: CausalHarnessReport;
  policy: GatePolicy;
}) {
  const [regimeId, setRegimeId] = useState(
    harness.regimes.find((r) => r.id === "noisy_sde")?.id ??
      harness.regimes[0]?.id ??
      "clean"
  );
  const active = useMemo(
    () =>
      harness.regimes.find((r) => r.id === regimeId) ?? harness.regimes[0],
    [harness.regimes, regimeId]
  );

  const w = 520;
  const h = 230;
  const pad = 38;
  const xMin = Math.log10(Math.min(...harness.budgets));
  const xMax = Math.log10(Math.max(...harness.budgets));
  const yMin = 0.4;
  const yMax = 1.02;

  const toXY = (budgetT: number, val: number): [number, number] => {
    const clamped = Math.max(yMin, Math.min(yMax, val));
    const px =
      pad + ((Math.log10(budgetT) - xMin) / (xMax - xMin || 1)) * (w - 2 * pad);
    const py = h - pad - ((clamped - yMin) / (yMax - yMin)) * (h - 2 * pad);
    return [px, py];
  };

  const densePts = active.budgets
    .filter((b) => b.dense.auroc !== null)
    .map((b) => toXY(b.budget_T, b.dense.auroc!))
    .map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`)
    .join(" ");

  const hierPts = active.budgets
    .filter((b) => b.hierarchical.auroc !== null)
    .map((b) => toXY(b.budget_T, b.hierarchical.auroc!))
    .map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`)
    .join(" ");

  const [, barY] = toXY(harness.budgets[0], policy.minAuroc);

  return (
    <section className="section">
      <div className="section-header">
        <h2>3. CausalDynamics Context-Budget and Hierarchical Harness</h2>
        <p className="section-sub">
          Directed causal-edge recovery on {harness.n_systems_per_regime}{" "}
          coupled {harness.num_nodes}-node Lorenz SCMs per regime, comparing
          dense all-pairs conditional ablation against two-stage hierarchical
          screening (37.5% fewer ridge fits) under the active release policy.
        </p>
      </div>

      <div className="card">
        <div className="tabs" role="tablist" aria-label="CausalDynamics regimes">
          {harness.regimes.map((r) => (
            <button
              key={r.id}
              type="button"
              role="tab"
              aria-selected={r.id === active.id}
              className={`tab ${r.id === active.id ? "active" : ""}`}
              onClick={() => setRegimeId(r.id)}
            >
              {r.label}
            </button>
          ))}
        </div>

        <div className="charts-grid">
          <div className="card" style={{ background: "#fbfcfe" }}>
            <h3 className="chart-title">
              AUROC vs Context Budget T ({active.label})
            </h3>
            <p className="chart-caption">
              Dashed line marks active policy bar (AUROC {policy.minAuroc.toFixed(2)}
              ). Hierarchical screening prunes low-correlation pairs before deep
              conditional fits.
            </p>
            <svg
              viewBox={`0 0 ${w} ${h}`}
              width="100%"
              role="img"
              aria-label="Context budget AUROC scaling chart"
            >
              <rect
                x={pad}
                y={pad}
                width={w - 2 * pad}
                height={h - 2 * pad}
                fill="#ffffff"
                stroke="#e2e8f0"
              />
              <line
                x1={pad}
                y1={barY}
                x2={w - pad}
                y2={barY}
                stroke="#dc2626"
                strokeDasharray="4 4"
              />
              <polyline
                fill="none"
                stroke="#1d4ed8"
                strokeWidth="2.4"
                points={densePts}
              />
              <polyline
                fill="none"
                stroke="#0f766e"
                strokeWidth="2.4"
                strokeDasharray="6 3"
                points={hierPts}
              />
              {active.budgets.map((b) => {
                const [dx, dy] = toXY(b.budget_T, b.dense.auroc ?? 0.5);
                const [hx, hy] = toXY(b.budget_T, b.hierarchical.auroc ?? 0.5);
                return (
                  <g key={b.budget_T}>
                    <circle cx={dx} cy={dy} r="3.5" fill="#1d4ed8" />
                    <circle cx={hx} cy={hy} r="3.5" fill="#0f766e" />
                    <text
                      x={dx - 10}
                      y={h - 10}
                      fontSize="10"
                      fill="#64748b"
                    >
                      {b.budget_T}
                    </text>
                  </g>
                );
              })}
              <text x={4} y={pad + 8} fontSize="10" fill="#64748b">
                1.0
              </text>
              <text x={4} y={h - pad} fontSize="10" fill="#64748b">
                0.4
              </text>
            </svg>
            <div className="legend">
              <span className="legend-item">
                <span className="swatch" style={{ background: "#1d4ed8" }} />
                Dense all-pairs
              </span>
              <span className="legend-item">
                <span className="swatch" style={{ background: "#0f766e" }} />
                Hierarchical (-37.5% deep calls)
              </span>
              <span className="legend-item">
                <span className="swatch" style={{ background: "#dc2626" }} />
                Policy min AUROC ({policy.minAuroc.toFixed(2)})
              </span>
            </div>
          </div>

          <div className="card" style={{ background: "#fbfcfe" }}>
            <h3 className="chart-title">Budget Sweep and Compute Cost</h3>
            <p className="chart-caption">
              Verdicts recompute live against the policy sliders above.
            </p>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>T</th>
                    <th>Dense AUROC</th>
                    <th>Hier. AUROC</th>
                    <th>Saved</th>
                    <th>Hier. Gate</th>
                  </tr>
                </thead>
                <tbody>
                  {active.budgets.map((row) => {
                    const hDec = evaluatePolicy(row.hierarchical, policy);
                    return (
                      <tr key={row.budget_T}>
                        <td className="mono">{row.budget_T}</td>
                        <td className="mono">
                          {row.dense.auroc !== null
                            ? row.dense.auroc.toFixed(3)
                            : "NaN"}
                        </td>
                        <td className="mono">
                          {row.hierarchical.auroc !== null
                            ? row.hierarchical.auroc.toFixed(3)
                            : "NaN"}
                        </td>
                        <td className="mono">
                          -{row.hierarchical.call_savings_pct ?? 50}%
                        </td>
                        <td>
                          <span className={`badge badge-${hDec.verdict}`}>
                            {hDec.verdict}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {active.confounder_comparison ? (
          <div
            className="card"
            style={{ background: "#fffbeb", borderColor: "#fde68a" }}
          >
            <h3 className="chart-title">
              Confounder-Drop Axis Audit ({active.confounder_comparison.n_graphs}{" "}
              confounded graphs, T=500)
            </h3>
            <p className="chart-caption" style={{ marginBottom: "0.5rem" }}>
              Dropping the true common cause (out-degree &gt;= 2) vs the current{" "}
              <span className="mono">process_confounders</span> sink drop
              (in-degree &gt;= 2) changes observable-subgraph AUROC directly:
            </p>
            <div style={{ display: "flex", flexWrap: "wrap", gap: "1.5rem" }}>
              <div>
                <strong>True confounder dropped (out-degree &gt;= 2): </strong>
                <span className="mono">
                  AUROC{" "}
                  {active.confounder_comparison.true_confounder_dropped.auroc?.toFixed(
                    3
                  )}{" "}
                  [
                  {active.confounder_comparison.true_confounder_dropped.ci_low?.toFixed(
                    3
                  )}
                  ,{" "}
                  {active.confounder_comparison.true_confounder_dropped.ci_high?.toFixed(
                    3
                  )}
                  ]
                </span>
              </div>
              <div>
                <strong>Current sink dropped (in-degree &gt;= 2): </strong>
                <span className="mono">
                  AUROC{" "}
                  {active.confounder_comparison.current_sink_dropped.auroc?.toFixed(
                    3
                  )}{" "}
                  [
                  {active.confounder_comparison.current_sink_dropped.ci_low?.toFixed(
                    3
                  )}
                  ,{" "}
                  {active.confounder_comparison.current_sink_dropped.ci_high?.toFixed(
                    3
                  )}
                  ]
                </span>
              </div>
            </div>
          </div>
        ) : null}
      </div>
    </section>
  );
}
