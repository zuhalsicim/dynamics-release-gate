import numpy as np

from dynamics_gate.gate import (
    GatePolicy,
    binary_auroc,
    bootstrap_auroc_ci,
    evaluate_capability_gate,
)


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
