// Copyright 2026 Zuhal Karadavut
// SPDX-License-Identifier: Apache-2.0

import { useEffect, useMemo, useState } from "react";
import reportData from "./data/gate_report.json";
import { CausalHarnessPanel, type CausalHarnessReport } from "./CausalHarnessPanel";
import {
  GateControls,
  type TipboxSystemReport,
} from "./components/GateControls";
import { Header, type UpstreamPrLink } from "./components/Header";
import { PowerGridSandbox } from "./PowerGridSandbox";
import { evaluatePolicy, type GatePolicy, type Verdict } from "./sim/gateLogic";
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

interface GateReport {
  generated_at: string;
  upstream_prs: UpstreamPrLink[];
  causaldynamics_checks: CausalCheck[];
  causaldynamics_harness?: CausalHarnessReport;
  tipbox_systems: TipboxSystemReport[];
}

const report = reportData as unknown as GateReport;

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

  const selectSystem = (id: string) => {
    setSelectedSystemId(id);
    setFocusedInd(null);
  };

  return (
    <main className="page">
      <Header
        upstreamPrs={report.upstream_prs}
        canInstall={installPrompt !== null}
        onInstall={() => {
          void handleInstallApp();
        }}
      />

      <PowerGridSandbox />

      <GateControls
        systems={report.tipbox_systems}
        activeSystem={activeSystem}
        policy={policy}
        onChangePolicy={setPolicy}
        onSelectSystem={selectSystem}
        focusedInd={focusedInd}
        onToggleFocusedInd={toggleFocusedInd}
        suiteCounts={suiteCounts}
      />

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
              {report.causaldynamics_checks.map((chk) => {
                const prLabel = chk.pr
                  ? `PR #${chk.pr.split("/").pop() ?? "7"}`
                  : null;
                return (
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
                      {chk.pr && prLabel ? (
                        <div style={{ marginTop: "0.3rem" }}>
                          <a href={chk.pr} target="_blank" rel="noreferrer">
                            {prLabel}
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
                );
              })}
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
