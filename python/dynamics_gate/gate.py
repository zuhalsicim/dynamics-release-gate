# Copyright 2026 Zuhal Karadavut
# SPDX-License-Identifier: Apache-2.0

"""Calibrated three-state capability release gate for dynamical systems."""

from __future__ import annotations

from dataclasses import asdict, dataclass
from typing import Literal

import numpy as np

Verdict = Literal["SHIP", "HOLD", "INSUFFICIENT_POWER"]


@dataclass(frozen=True)
class GatePolicy:
    """Quantitative thresholds for a dynamical-systems release decision."""

    min_auroc: float = 0.70
    max_ci_half_width: float = 0.15
    max_missing_rate: float = 0.05
    max_nan_rate: float = 0.0
    n_bootstrap: int = 1000
    seed: int = 42


@dataclass(frozen=True)
class GateDecision:
    """Structured output of a capability release gate evaluation."""

    verdict: Verdict
    auroc: float
    ci_low: float
    ci_high: float
    n_valid: int
    n_total: int
    missing_rate: float
    reason: str

    def to_dict(self) -> dict:
        return asdict(self)


def _validate_binary_inputs(y_true: np.ndarray, scores: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    y_raw = np.asarray(y_true)
    s = np.asarray(scores, dtype=float)
    if y_raw.ndim != 1 or s.ndim != 1 or y_raw.shape != s.shape:
        raise ValueError(
            f"y_true and scores must be 1D arrays of equal length; got {y_raw.shape} vs {s.shape}."
        )
    if y_raw.dtype == bool:
        y = y_raw.astype(int)
    elif np.issubdtype(y_raw.dtype, np.integer):
        y = y_raw.astype(int)
    else:
        y_float = np.asarray(y_raw, dtype=float)
        if not np.all(np.isfinite(y_float)) or not np.all(np.floor(y_float) == y_float):
            raise ValueError("y_true must contain only binary labels 0 and 1.")
        y = y_float.astype(int)
    if y.size > 0 and not np.all((y == 0) | (y == 1)):
        raise ValueError("y_true must contain only binary labels 0 and 1.")
    return y, s


def binary_auroc(y_true: np.ndarray, scores: np.ndarray) -> float:
    """Compute exact tie-aware binary AUROC on finite scores."""
    y, s = _validate_binary_inputs(y_true, scores)
    valid = np.isfinite(s)
    y = y[valid]
    s = s[valid]
    n_pos = int(np.sum(y == 1))
    n_neg = int(np.sum(y == 0))
    if n_pos == 0 or n_neg == 0:
        return float("nan")
    order = np.argsort(-s, kind="stable")
    y_sorted = y[order]
    s_sorted = s[order]
    endpoints = np.r_[np.flatnonzero(s_sorted[1:] != s_sorted[:-1]), s_sorted.size - 1]
    pos = np.cumsum(y_sorted == 1)[endpoints]
    neg = endpoints + 1 - pos
    tpr = np.r_[0.0, pos / n_pos]
    fpr = np.r_[0.0, neg / n_neg]
    return float(np.dot(np.diff(fpr), tpr[1:] + tpr[:-1]) / 2.0)


def bootstrap_auroc_ci(
    y_true: np.ndarray,
    scores: np.ndarray,
    *,
    n_bootstrap: int = 1000,
    seed: int = 42,
    alpha: float = 0.05,
) -> tuple[float, float, float]:
    """Stratified percentile bootstrap confidence interval for AUROC."""
    if n_bootstrap < 1:
        raise ValueError("n_bootstrap must be at least 1.")
    if not (0.0 < alpha < 1.0):
        raise ValueError("alpha must satisfy 0 < alpha < 1.")
    y, s = _validate_binary_inputs(y_true, scores)
    valid = np.isfinite(s)
    y = y[valid]
    s = s[valid]

    point = binary_auroc(y, s)
    if not np.isfinite(point):
        return float("nan"), float("nan"), float("nan")

    pos_scores = s[y == 1]
    neg_scores = s[y == 0]
    if pos_scores.size < 2 or neg_scores.size < 2:
        return point, float("nan"), float("nan")

    rng = np.random.default_rng(seed)
    boot = np.empty(n_bootstrap, dtype=float)
    y_boot = np.r_[np.ones(pos_scores.size, dtype=int), np.zeros(neg_scores.size, dtype=int)]
    for i in range(n_bootstrap):
        p_draw = rng.choice(pos_scores, size=pos_scores.size, replace=True)
        n_draw = rng.choice(neg_scores, size=neg_scores.size, replace=True)
        boot[i] = binary_auroc(y_boot, np.r_[p_draw, n_draw])

    low = float(np.quantile(boot, alpha / 2.0))
    high = float(np.quantile(boot, 1.0 - alpha / 2.0))
    return point, low, high


def evaluate_capability_gate(
    y_true: np.ndarray,
    scores: np.ndarray,
    policy: GatePolicy = GatePolicy(),
) -> GateDecision:
    """Evaluate a binary tipping or causal-edge detector under calibrated release criteria.

    Decision rules:
    - HOLD if missing/nonfinite score rate exceeds ``max_missing_rate`` or AUROC is undefined.
    - HOLD if the upper 95% confidence bound is below ``min_auroc`` (statistically below bar).
    - SHIP only if the lower 95% confidence bound meets or exceeds ``min_auroc`` and the
      CI half-width is within ``max_ci_half_width``.
    - INSUFFICIENT_POWER when the confidence interval straddles ``min_auroc`` or is too wide
      to distinguish passing from failing cleanly.
    """
    y, s = _validate_binary_inputs(y_true, scores)
    if not (0.0 <= policy.min_auroc <= 1.0) or not np.isfinite(policy.min_auroc):
        raise ValueError("policy.min_auroc must lie in [0, 1].")
    if policy.max_ci_half_width <= 0.0 or not np.isfinite(policy.max_ci_half_width):
        raise ValueError("policy.max_ci_half_width must be finite and positive.")
    if not (0.0 <= policy.max_missing_rate <= 1.0) or not np.isfinite(policy.max_missing_rate):
        raise ValueError("policy.max_missing_rate must lie in [0, 1].")
    n_total = int(y.size)
    valid_mask = np.isfinite(s)
    n_valid = int(np.sum(valid_mask))
    missing_rate = 1.0 - (n_valid / n_total) if n_total > 0 else 1.0

    if missing_rate > policy.max_missing_rate:
        point = binary_auroc(y, s)
        return GateDecision(
            verdict="HOLD",
            auroc=point,
            ci_low=float("nan"),
            ci_high=float("nan"),
            n_valid=n_valid,
            n_total=n_total,
            missing_rate=missing_rate,
            reason=f"Missing/NaN score rate {missing_rate:.1%} exceeds limit {policy.max_missing_rate:.1%}.",
        )

    point, low, high = bootstrap_auroc_ci(
        y, s, n_bootstrap=policy.n_bootstrap, seed=policy.seed
    )
    if not (np.isfinite(point) and np.isfinite(low) and np.isfinite(high)):
        return GateDecision(
            verdict="INSUFFICIENT_POWER",
            auroc=point,
            ci_low=low,
            ci_high=high,
            n_valid=n_valid,
            n_total=n_total,
            missing_rate=missing_rate,
            reason="Too few valid trajectories per class to bound AUROC.",
        )

    half_width = 0.5 * (high - low)
    if high < policy.min_auroc:
        verdict: Verdict = "HOLD"
        reason = (
            f"Upper 95% CI ({high:.3f}) is below release threshold ({policy.min_auroc:.2f})."
        )
    elif low >= policy.min_auroc and half_width <= policy.max_ci_half_width:
        verdict = "SHIP"
        reason = (
            f"Lower 95% CI ({low:.3f}) clears threshold ({policy.min_auroc:.2f}) "
            f"with CI half-width {half_width:.3f}."
        )
    else:
        verdict = "INSUFFICIENT_POWER"
        reason = (
            f"95% CI [{low:.3f}, {high:.3f}] straddles threshold {policy.min_auroc:.2f} "
            f"or exceeds max half-width {policy.max_ci_half_width:.2f}."
        )

    return GateDecision(
        verdict=verdict,
        auroc=point,
        ci_low=low,
        ci_high=high,
        n_valid=n_valid,
        n_total=n_total,
        missing_rate=missing_rate,
        reason=reason,
    )
