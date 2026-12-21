// Copyright 2026 Zuhal Karadavut
// SPDX-License-Identifier: Apache-2.0

export type Verdict = "SHIP" | "HOLD" | "INSUFFICIENT_POWER";

export interface GatePolicy {
  minAuroc: number;
  maxCiHalfWidth: number;
  maxMissingRate: number;
}

export interface IndicatorSummary {
  verdict: Verdict;
  auroc: number | null;
  ci_low: number | null;
  ci_high: number | null;
  n_valid: number;
  n_total: number;
  missing_rate: number;
  reason: string;
  roc: [number, number][];
}

export interface RecomputedDecision {
  verdict: Verdict;
  reason: string;
}

/**
 * Pure TypeScript mirror of python/dynamics_gate/gate.py::evaluate_capability_gate.
 * Allows interactive policy sensitivity analysis directly in the browser.
 */
export function evaluatePolicy(
  ind: Pick<
    IndicatorSummary,
    "auroc" | "ci_low" | "ci_high" | "missing_rate" | "n_valid" | "n_total"
  >,
  policy: GatePolicy
): RecomputedDecision {
  const minAuroc = Number.isFinite(policy.minAuroc)
    ? Math.max(0, Math.min(1, policy.minAuroc))
    : 0.7;
  const maxCiHalfWidth = Number.isFinite(policy.maxCiHalfWidth)
    ? Math.max(0.001, Math.min(1, policy.maxCiHalfWidth))
    : 0.15;
  const maxMissingRate = Number.isFinite(policy.maxMissingRate)
    ? Math.max(0, Math.min(1, policy.maxMissingRate))
    : 0.05;

  if (
    !Number.isFinite(ind.missing_rate) ||
    ind.missing_rate < 0 ||
    ind.missing_rate > maxMissingRate
  ) {
    const shownRate = Number.isFinite(ind.missing_rate)
      ? `${(ind.missing_rate * 100).toFixed(1)}%`
      : "non-finite";
    return {
      verdict: "HOLD",
      reason: `Missing/NaN score rate ${shownRate} exceeds limit ${(maxMissingRate * 100).toFixed(1)}%.`,
    };
  }

  if (
    ind.auroc === null ||
    ind.ci_low === null ||
    ind.ci_high === null ||
    !Number.isFinite(ind.auroc) ||
    !Number.isFinite(ind.ci_low) ||
    !Number.isFinite(ind.ci_high) ||
    ind.ci_low > ind.ci_high
  ) {
    return {
      verdict: "INSUFFICIENT_POWER",
      reason: "Too few finite trajectories per class to bound AUROC.",
    };
  }

  const halfWidth = 0.5 * (ind.ci_high - ind.ci_low);
  if (ind.ci_high < minAuroc) {
    return {
      verdict: "HOLD",
      reason: `Upper 95% CI (${ind.ci_high.toFixed(3)}) is below threshold (${minAuroc.toFixed(2)}).`,
    };
  }

  if (ind.ci_low >= minAuroc && halfWidth <= maxCiHalfWidth) {
    return {
      verdict: "SHIP",
      reason: `Lower 95% CI (${ind.ci_low.toFixed(3)}) clears threshold (${minAuroc.toFixed(2)}) with half-width ${halfWidth.toFixed(3)}.`,
    };
  }

  return {
    verdict: "INSUFFICIENT_POWER",
    reason: `95% CI [${ind.ci_low.toFixed(3)}, ${ind.ci_high.toFixed(3)}] straddles ${minAuroc.toFixed(2)} or exceeds max half-width ${maxCiHalfWidth.toFixed(2)}.`,
  };
}
