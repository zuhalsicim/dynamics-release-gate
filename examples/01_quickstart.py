# Copyright 2026 Zuhal Karadavut
# SPDX-License-Identifier: Apache-2.0

"""Quickstart example: calibrated three-state capability release gate on tipping indicators."""

from __future__ import annotations

import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT / "python") not in sys.path:
    sys.path.insert(0, str(ROOT / "python"))

from dynamics_gate import GatePolicy, evaluate_capability_gate  # noqa: E402
from dynamics_gate.harness import score_causal_edges  # noqa: E402


def main() -> None:
    rng = np.random.default_rng(42)
    y_true = np.r_[np.ones(40, dtype=int), np.zeros(40, dtype=int)]

    ar1_scores = np.r_[rng.normal(0.82, 0.10, 40), rng.normal(0.32, 0.12, 40)]
    variance_blind_scores = np.r_[rng.normal(0.50, 0.15, 40), rng.normal(0.52, 0.15, 40)]

    policy = GatePolicy(min_auroc=0.75, max_ci_half_width=0.15, max_missing_rate=0.05, seed=42)
    ship_dec = evaluate_capability_gate(y_true, ar1_scores, policy=policy)
    hold_dec = evaluate_capability_gate(y_true, variance_blind_scores, policy=policy)
    underpowered_dec = evaluate_capability_gate(y_true[:10], ar1_scores[:10], policy=policy)

    assert ship_dec.verdict == "SHIP"
    assert hold_dec.verdict == "HOLD"
    assert underpowered_dec.verdict == "INSUFFICIENT_POWER"

    series = rng.normal(0.0, 0.3, size=(60, 4, 2))
    for t in range(1, 60):
        series[t, 1] += 0.7 * series[t, 0]
    scores, deep_calls = score_causal_edges(series, hierarchical=True)
    assert scores.shape == (4, 4) and deep_calls > 0

    print(
        f"AR1 gate: {ship_dec.verdict} (AUROC={ship_dec.auroc:.3f}, "
        f"CI=[{ship_dec.ci_low:.3f}, {ship_dec.ci_high:.3f}]) | "
        f"Variance gate: {hold_dec.verdict} | Small-sample gate: {underpowered_dec.verdict}"
    )


if __name__ == "__main__":
    main()
