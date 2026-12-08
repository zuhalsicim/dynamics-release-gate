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
  if (ind.missing_rate > policy.maxMissingRate) {
    return {
      verdict: "HOLD",
      reason: `Missing/NaN score rate ${(ind.missing_rate * 100).toFixed(1)}% exceeds limit ${(policy.maxMissingRate * 100).toFixed(1)}%.`,
    };
  }

  if (
    ind.auroc === null ||
    ind.ci_low === null ||
    ind.ci_high === null ||
    !Number.isFinite(ind.auroc) ||
    !Number.isFinite(ind.ci_low) ||
    !Number.isFinite(ind.ci_high)
  ) {
    return {
      verdict: "INSUFFICIENT_POWER",
      reason: "Too few finite trajectories per class to bound AUROC.",
    };
  }

  const halfWidth = 0.5 * (ind.ci_high - ind.ci_low);
  if (ind.ci_high < policy.minAuroc) {
    return {
      verdict: "HOLD",
      reason: `Upper 95% CI (${ind.ci_high.toFixed(3)}) is below threshold (${policy.minAuroc.toFixed(2)}).`,
    };
  }

  if (ind.ci_low >= policy.minAuroc && halfWidth <= policy.maxCiHalfWidth) {
    return {
      verdict: "SHIP",
      reason: `Lower 95% CI (${ind.ci_low.toFixed(3)}) clears threshold (${policy.minAuroc.toFixed(2)}) with half-width ${halfWidth.toFixed(3)}.`,
    };
  }

  return {
    verdict: "INSUFFICIENT_POWER",
    reason: `95% CI [${ind.ci_low.toFixed(3)}, ${ind.ci_high.toFixed(3)}] straddles ${policy.minAuroc.toFixed(2)} or exceeds max half-width ${policy.maxCiHalfWidth.toFixed(2)}.`,
  };
}
