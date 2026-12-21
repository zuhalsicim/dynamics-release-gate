// Copyright 2026 Zuhal Karadavut
// SPDX-License-Identifier: Apache-2.0

export interface UpstreamPrLink {
  repo: string;
  number: number;
  url: string;
  title: string;
}

export interface HeaderProps {
  upstreamPrs: readonly UpstreamPrLink[];
  canInstall: boolean;
  onInstall: () => void;
}

export function Header({ upstreamPrs, canInstall, onInstall }: HeaderProps) {
  return (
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
        {canInstall ? (
          <button
            type="button"
            className="pr-pill"
            onClick={onInstall}
          >
            Install offline app
          </button>
        ) : null}
        {upstreamPrs.map((pr) => (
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
  );
}
