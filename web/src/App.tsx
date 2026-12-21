import { useEffect, useMemo, useState } from "react";
import reportData from "./data/gate_report.json";
import { CausalHarnessPanel, CausalHarnessReport } from "./CausalHarnessPanel";
import { evaluatePolicy, GatePolicy, IndicatorSummary, Verdict } from "./gateLogic";
import { PowerGridSandbox } from "./PowerGridSandbox";
import { SymplecticDriftPanel } from "./SymplecticDriftPanel";

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  readonly userChoice: Promise<{
    readonly outcome: "accepted" | "dismissed";
    readonly platform: string;
  }>;
}

interface CausalCheck {
  id: string;
  title: string;
  module: string;
  pr: string | null;
  verdict_before: Verdict;
  verdict_after: Verdict;
  metric_label: string;
  value_before: string;
  value_after: string;
  summary: string;
}

interface TrajectoryBundle {
  full: [number, number][];
  forcing: [number, number][];
  segment: [number, number][];
}

interface TipboxSystemReport {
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

interface GateReport {
  generated_at: string;
  upstream_prs: { repo: string; number: number; url: string; title: string }[];
  causaldynamics_checks: CausalCheck[];
  causaldynamics_harness?: CausalHarnessReport;
  tipbox_systems: TipboxSystemReport[];
}

const report = reportData as unknown as GateReport;

const IND_COLORS: Record<string, string> = {
  variance: "#1d4ed8",
  ar1: "#0f766e",
  acf: "#b45309",
  skewness: "#7c3aed",
};

function toPolyline(
  pts: [number, number][],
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

function TrajectoryChart({ system }: { system: TipboxSystemReport }) {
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
        <polyline
          fill="none"
          stroke="#1d4ed8"
          strokeWidth="2"
          points={nullLine}
        />
        <polyline
          fill="none"
          stroke="#dc2626"
          strokeWidth="2"
          points={forcedLine}
        />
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

function RocChart({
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

function PolicyIntervalStrip({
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
  const xOf = (v: number) => leftPad + Math.max(0, Math.min(1, v)) * (w - leftPad - rightPad);
  const barX = xOf(policy.minAuroc);
  const verdictColor: Record<Verdict, string> = {
    SHIP: "#059669",
    HOLD: "#dc2626",
    INSUFFICIENT_POWER: "#d97706",
  };

  return (
    <div
      className="card"
      style={{ background: "#fbfcfe", marginBottom: "1.25rem", padding: "0.9rem 1rem" }}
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
              <text
                x={tx - 10}
                y={h - 6}
                fontSize="10"
                fill="#64748b"
              >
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
                <circle cx={ptX} cy={cy} r="4.5" fill={col} stroke="#ffffff" strokeWidth="1.2" />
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

export function App() {
  const [selectedSystemId, setSelectedSystemId] = useState<string>(
    report.tipbox_systems[report.tipbox_systems.length - 1]?.id ?? "r_power_grid"
  );
  const [focusedInd, setFocusedInd] = useState<string | null>(null);
  const [policy, setPolicy] = useState<GatePolicy>({
    minAuroc: 0.7,
    maxCiHalfWidth: 0.15,
    maxMissingRate: 0.05,
  });
  const [installPrompt, setInstallPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);

  useEffect(() => {
    const onBeforeInstall = (event: Event) => {
      if ("prompt" in event && typeof event.prompt === "function") {
        event.preventDefault();
        setInstallPrompt(event as BeforeInstallPromptEvent);
      }
    };
    const onInstalled = () => {
      setInstallPrompt(null);
    };
    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  const handleInstallApp = async () => {
    if (!installPrompt) return;
    try {
      await installPrompt.prompt();
      const choice = await installPrompt.userChoice;
      if (choice.outcome === "accepted") {
        setInstallPrompt(null);
      }
    } catch {
      setInstallPrompt(null);
    }
  };

  const activeSystem = useMemo(
    () =>
      report.tipbox_systems.find((s) => s.id === selectedSystemId) ??
      report.tipbox_systems[0],
    [selectedSystemId]
  );

  const suiteCounts = useMemo(() => {
    const counts: Record<Verdict, number> = {
      SHIP: 0,
      HOLD: 0,
      INSUFFICIENT_POWER: 0,
    };
    const perSystem: Record<string, number> = {};
    for (const sys of report.tipbox_systems) {
      let sysShip = 0;
      for (const ind of Object.values(sys.indicators)) {
        const v = evaluatePolicy(ind, policy).verdict;
        counts[v] += 1;
        if (v === "SHIP") sysShip += 1;
      }
      perSystem[sys.id] = sysShip;
    }
    return { counts, perSystem };
  }, [policy]);

  const toggleFocusedInd = (name: string) =>
    setFocusedInd((prev) => (prev === name ? null : name));

  return (
    <main className="page">
      <header className="hero">
        <h1>dynamics-release-gate</h1>
        <p>
          A calibrated three-state capability release gate (SHIP, HOLD,
          INSUFFICIENT_POWER) for dynamical systems. Evaluates structural and
          numerical invariants in CausalDynamics alongside early-warning
          indicator ROC bounds across bifurcation-induced and rate-induced
          tipping systems in TipBox (including Ritchie et al. 2023 3-bus power
          grid voltage collapse).
        </p>
        <p className="hero-guide">
          Drag the forcing sliders, policy thresholds, or time cursors in any
          section below to test tipping boundaries, ROC release verdicts, and
          symplectic energy conservation live in your browser.
        </p>
        <div className="pr-bar">
          {installPrompt ? (
            <button
              type="button"
              className="pr-pill"
              onClick={() => {
                void handleInstallApp();
              }}
            >
              Install offline app
            </button>
          ) : null}
          {report.upstream_prs.map((pr) => (
            <a
              key={pr.url}
              className="pr-pill"
              href={pr.url}
              target="_blank"
              rel="noreferrer"
            >
              {pr.repo}#{pr.number}
            </a>
          ))}
          <a
            className="pr-pill"
            href="https://github.com/zuhalsicim/dynamics-release-gate"
            target="_blank"
            rel="noreferrer"
          >
            Source &amp; Star on GitHub
          </a>
          <a
            className="pr-pill"
            href="https://zuhalsicimkaradavut.com/"
          >
            Zuhal Karadavut
          </a>
        </div>
      </header>

      <PowerGridSandbox />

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
                  setPolicy((p) => ({
                    ...p,
                    minAuroc: Number(e.target.value),
                  }))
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
                  setPolicy((p) => ({
                    ...p,
                    maxCiHalfWidth: Number(e.target.value),
                  }))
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
                  setPolicy((p) => ({
                    ...p,
                    maxMissingRate: Number(e.target.value),
                  }))
                }
              />
              <div style={{ fontSize: "0.74rem", color: "#64748b", marginTop: "0.2rem" }}>
                0% missing across all 5 TipBox systems; trips HOLD when NaNs
                appear, e.g. <span className="mono">propagate_mlp(standardize=True)</span>.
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
            {report.tipbox_systems.map((sys) => (
              <button
                key={sys.id}
                type="button"
                role="tab"
                aria-selected={sys.id === activeSystem.id}
                className={`tab ${sys.id === activeSystem.id ? "active" : ""}`}
                onClick={() => {
                  setSelectedSystemId(sys.id);
                  setFocusedInd(null);
                }}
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
            onSelectInd={toggleFocusedInd}
          />

          <div className="charts-grid">
            <TrajectoryChart system={activeSystem} />
            <RocChart
              system={activeSystem}
              focusedInd={focusedInd}
              onSelectInd={toggleFocusedInd}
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

      {report.causaldynamics_harness ? (
        <CausalHarnessPanel
          harness={report.causaldynamics_harness}
          policy={policy}
        />
      ) : null}

      <section className="section">
        <div className="section-header">
          <h2>4. CausalDynamics Structural and Numerical Audit</h2>
          <p className="section-sub">
            Reproducible checks executed against kausable/CausalDynamics (Python
            3.10 locked uv environment), including honest null results.
          </p>
        </div>

        <div className="card table-wrap">
          <table>
            <thead>
              <tr>
                <th>Check</th>
                <th>Before</th>
                <th>After / Status</th>
                <th>Measured Signal</th>
                <th>Mechanism</th>
              </tr>
            </thead>
            <tbody>
              {report.causaldynamics_checks.map((chk) => (
                <tr key={chk.id}>
                  <td>
                    <strong>{chk.title}</strong>
                    <div className="mono" style={{ color: "#64748b" }}>
                      {chk.module}
                    </div>
                  </td>
                  <td>
                    <span className={`badge badge-${chk.verdict_before}`}>
                      {chk.verdict_before}
                    </span>
                  </td>
                  <td>
                    <span className={`badge badge-${chk.verdict_after}`}>
                      {chk.verdict_after}
                    </span>
                    {chk.pr ? (
                      <div style={{ marginTop: "0.3rem" }}>
                        <a href={chk.pr} target="_blank" rel="noreferrer">
                          {`PR #${chk.pr.split("/").pop()}`}
                        </a>
                      </div>
                    ) : null}
                  </td>
                  <td>
                    <div>{chk.value_before}</div>
                    <div className="mono" style={{ color: "#4b5563" }}>
                      {chk.value_after}
                    </div>
                  </td>
                  <td>{chk.summary}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <SymplecticDriftPanel />

      <footer>
        Generated {report.generated_at} by{" "}
        <a href="https://zuhalsicimkaradavut.com/">Zuhal Karadavut</a>.
        Reproducible Python runner and TypeScript inspector built on real JAX
        and PyTorch trajectories from CausalDynamics and TipBox.
      </footer>
    </main>
  );
}
