// Copyright 2026 Zuhal Karadavut
// SPDX-License-Identifier: Apache-2.0

import {
  evaluatePolicy,
  type GatePolicy,
  type Verdict,
} from "../sim/gateLogic";
import {
  PolicyIntervalStrip,
  RocChart,
  type TipboxSystemReport,
  type TrajectoryBundle,
  TrajectoryChart,
} from "./TipboxCharts";

export type { TipboxSystemReport, TrajectoryBundle };

export interface GateControlsProps {
  systems: readonly TipboxSystemReport[];
  activeSystem: TipboxSystemReport;
  policy: GatePolicy;
  onChangePolicy: (next: GatePolicy) => void;
  onSelectSystem: (id: string) => void;
  focusedInd: string | null;
  onToggleFocusedInd: (name: string) => void;
  suiteCounts: {
    counts: Record<Verdict, number>;
    perSystem: Record<string, number>;
  };
}

export function GateControls({
  systems,
  activeSystem,
  policy,
  onChangePolicy,
  onSelectSystem,
  focusedInd,
  onToggleFocusedInd,
  suiteCounts,
}: GateControlsProps) {
  return (
    <section className="section">
      <div className="section-header">
        <h2>2. TipBox Early-Warning Capability Gate</h2>
        <p className="section-sub">
          Adjust release thresholds to see where each classical early-warning
          indicator clears statistical criteria (SHIP), fails below bar (HOLD,
          such as variance and ACF on 3-bus power grid rate-induced collapse),
          or lacks sample power (INSUFFICIENT_POWER).
        </p>
      </div>

      <div className="card" style={{ marginBottom: "1.25rem" }}>
        <div className="controls">
          <div className="control">
            <label htmlFor="min-auroc">
              <span>Minimum AUROC bar</span>
              <span className="mono">{policy.minAuroc.toFixed(2)}</span>
            </label>
            <input
              id="min-auroc"
              type="range"
              min={0.5}
              max={0.95}
              step={0.01}
              value={policy.minAuroc}
              onChange={(e) =>
                onChangePolicy({
                  ...policy,
                  minAuroc: Number(e.target.value),
                })
              }
            />
          </div>

          <div className="control">
            <label htmlFor="max-hw">
              <span>Max 95% CI half-width</span>
              <span className="mono">{policy.maxCiHalfWidth.toFixed(2)}</span>
            </label>
            <input
              id="max-hw"
              type="range"
              min={0.05}
              max={0.3}
              step={0.01}
              value={policy.maxCiHalfWidth}
              onChange={(e) =>
                onChangePolicy({
                  ...policy,
                  maxCiHalfWidth: Number(e.target.value),
                })
              }
            />
          </div>

          <div className="control">
            <label htmlFor="max-missing">
              <span>Max missing/NaN score rate</span>
              <span className="mono">
                {(policy.maxMissingRate * 100).toFixed(0)}%
              </span>
            </label>
            <input
              id="max-missing"
              type="range"
              min={0}
              max={0.25}
              step={0.01}
              value={policy.maxMissingRate}
              onChange={(e) =>
                onChangePolicy({
                  ...policy,
                  maxMissingRate: Number(e.target.value),
                })
              }
            />
            <div
              style={{
                fontSize: "0.74rem",
                color: "#64748b",
                marginTop: "0.2rem",
              }}
            >
              0% missing across all 5 TipBox systems; trips HOLD when NaNs
              appear, e.g.{" "}
              <span className="mono">propagate_mlp(standardize=True)</span>.
            </div>
          </div>
        </div>

        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            gap: "0.6rem",
            marginBottom: "1rem",
            fontSize: "0.84rem",
            color: "#4b5563",
          }}
        >
          <strong>Suite summary (5 systems x 4 indicators):</strong>
          <span className="badge badge-SHIP">{suiteCounts.counts.SHIP} SHIP</span>
          <span className="badge badge-HOLD">{suiteCounts.counts.HOLD} HOLD</span>
          <span className="badge badge-INSUFFICIENT_POWER">
            {suiteCounts.counts.INSUFFICIENT_POWER} INSUFFICIENT_POWER
          </span>
        </div>

        <div className="tabs" role="tablist" aria-label="TipBox systems">
          {systems.map((sys) => (
            <button
              key={sys.id}
              type="button"
              role="tab"
              aria-selected={sys.id === activeSystem.id}
              className={`tab ${sys.id === activeSystem.id ? "active" : ""}`}
              onClick={() => onSelectSystem(sys.id)}
            >
              {sys.label}{" "}
              <span className="mono" style={{ opacity: 0.75, fontSize: "0.78rem" }}>
                ({suiteCounts.perSystem[sys.id] ?? 0}/4)
              </span>
            </button>
          ))}
        </div>

        <PolicyIntervalStrip
          system={activeSystem}
          policy={policy}
          focusedInd={focusedInd}
          onSelectInd={onToggleFocusedInd}
        />

        <div className="charts-grid">
          <TrajectoryChart system={activeSystem} />
          <RocChart
            system={activeSystem}
            focusedInd={focusedInd}
            onSelectInd={onToggleFocusedInd}
          />
        </div>

        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Indicator</th>
                <th>AUROC</th>
                <th>95% Bootstrap CI</th>
                <th>Coverage</th>
                <th>Gate Verdict</th>
                <th>Decision Basis</th>
              </tr>
            </thead>
            <tbody>
              {Object.entries(activeSystem.indicators).map(([name, ind]) => {
                const decision = evaluatePolicy(ind, policy);
                return (
                  <tr key={name}>
                    <td className="mono">{name}</td>
                    <td className="mono">
                      {ind.auroc !== null ? ind.auroc.toFixed(3) : "NaN"}
                    </td>
                    <td className="mono">
                      {ind.ci_low !== null && ind.ci_high !== null
                        ? `[${ind.ci_low.toFixed(3)}, ${ind.ci_high.toFixed(3)}]`
                        : "undefined"}
                    </td>
                    <td className="mono">
                      {ind.n_valid}/{ind.n_total}
                    </td>
                    <td>
                      <span className={`badge badge-${decision.verdict}`}>
                        {decision.verdict}
                      </span>
                    </td>
                    <td>{decision.reason}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
