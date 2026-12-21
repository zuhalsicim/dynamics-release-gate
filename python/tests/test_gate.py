# Copyright 2026 Zuhal Karadavut
# SPDX-License-Identifier: Apache-2.0

import numpy as np
import pytest

from dynamics_gate.gate import (
    GatePolicy,
    binary_auroc,
    bootstrap_auroc_ci,
    evaluate_capability_gate,
)
from dynamics_gate.harness import evaluate_edge_scores, score_causal_edges


def test_binary_auroc_exact_and_ties():
    y = np.array([1, 1, 0, 0])
    assert binary_auroc(y, np.array([0.9, 0.8, 0.2, 0.1])) == 1.0
    assert binary_auroc(y, np.array([0.5, 0.5, 0.5, 0.5])) == 0.5
    assert binary_auroc(y, np.array([0.1, 0.2, 0.8, 0.9])) == 0.0


def test_gate_ship_on_clear_separation():
    rng = np.random.default_rng(0)
    y = np.r_[np.ones(40, dtype=int), np.zeros(40, dtype=int)]
    s = np.r_[rng.normal(2.0, 0.5, 40), rng.normal(0.0, 0.5, 40)]
    dec = evaluate_capability_gate(y, s, GatePolicy(min_auroc=0.75, max_ci_half_width=0.15))
    assert dec.verdict == "SHIP"
    assert dec.ci_low >= 0.75


def test_gate_hold_on_random_classifier():
    rng = np.random.default_rng(1)
    y = np.r_[np.ones(60, dtype=int), np.zeros(60, dtype=int)]
    s = rng.normal(0.0, 1.0, 120)
    dec = evaluate_capability_gate(y, s, GatePolicy(min_auroc=0.75, max_ci_half_width=0.15))
    assert dec.verdict == "HOLD"
    assert dec.ci_high < 0.75


def test_gate_insufficient_power_on_tiny_sample():
    y = np.array([1, 1, 1, 1, 0, 0, 0, 0])
    s = np.array([0.9, 0.6, 0.4, 0.8, 0.5, 0.2, 0.7, 0.1])
    dec = evaluate_capability_gate(y, s, GatePolicy(min_auroc=0.70, max_ci_half_width=0.10))
    assert dec.verdict == "INSUFFICIENT_POWER"


def test_gate_hold_on_excessive_missing_scores():
    y = np.array([1, 1, 1, 1, 0, 0, 0, 0])
    s = np.array([0.9, np.nan, np.nan, 0.8, 0.1, 0.2, 0.1, 0.2])
    dec = evaluate_capability_gate(y, s, GatePolicy(max_missing_rate=0.05))
    assert dec.verdict == "HOLD"
    assert dec.missing_rate == 0.25


def test_bootstrap_ci_ordered():
    rng = np.random.default_rng(2)
    y = np.r_[np.ones(30, dtype=int), np.zeros(30, dtype=int)]
    s = np.r_[rng.normal(1.0, 1.0, 30), rng.normal(0.0, 1.0, 30)]
    pt, lo, hi = bootstrap_auroc_ci(y, s, n_bootstrap=500, seed=7)
    assert 0.0 <= lo <= pt <= hi <= 1.0


def test_harness_recovers_directed_scm_and_reduces_calls():
    rng = np.random.default_rng(42)
    T = 300
    # 6-node coupled SCM: roots 2, 3, 4, 5; node 1 <- 2 + 3; node 0 <- 1 + 4
    x2 = np.cumsum(rng.normal(0.0, 1.0, (T, 2)), axis=0)
    x3 = np.cumsum(rng.normal(0.0, 1.0, (T, 2)), axis=0)
    x4 = np.cumsum(rng.normal(0.0, 1.0, (T, 2)), axis=0)
    x5 = np.cumsum(rng.normal(0.0, 1.0, (T, 2)), axis=0)
    x1 = 0.8 * x2 - 0.6 * x3 + 0.35 * np.cumsum(rng.normal(0.0, 1.0, (T, 2)), axis=0)
    x0 = 0.7 * x1 + 0.9 * x4 + 0.35 * np.cumsum(rng.normal(0.0, 1.0, (T, 2)), axis=0)
    series = np.stack([x0, x1, x2, x3, x4, x5], axis=1)
    A_true = np.array(
        [
            [0, 0, 0, 0, 0, 0],
            [1, 0, 0, 0, 0, 0],
            [0, 1, 0, 0, 0, 0],
            [0, 1, 0, 0, 0, 0],
            [1, 0, 0, 0, 0, 0],
            [0, 0, 0, 0, 0, 0],
        ]
    )

    sc_dense, c_dense = score_causal_edges(series, hierarchical=False)
    sc_hier, c_hier = score_causal_edges(series, hierarchical=True, screen_fraction=0.5)

    assert evaluate_edge_scores(A_true, sc_dense) >= 0.85
    assert evaluate_edge_scores(A_true, sc_hier) >= 0.85
    assert c_hier < c_dense


def test_binary_auroc_and_gate_reject_invalid_labels_or_shapes():
    with pytest.raises(ValueError, match="binary labels"):
        binary_auroc(np.array([0, 1, 2]), np.array([0.1, 0.5, 0.9]))

    with pytest.raises(ValueError, match="binary labels"):
        binary_auroc(np.array([-1, 1]), np.array([0.2, 0.8]))

    with pytest.raises(ValueError, match="1D arrays of equal length"):
        evaluate_capability_gate(np.array([1, 0, 1]), np.array([0.9, 0.1]))

    empty_dec = evaluate_capability_gate(np.array([], dtype=int), np.array([], dtype=float))
    assert empty_dec.verdict == "HOLD"
    assert empty_dec.missing_rate == 1.0


