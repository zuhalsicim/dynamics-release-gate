// Copyright 2026 Zuhal Karadavut
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { evaluatePolicy } from "./gateLogic";

describe("evaluatePolicy", () => {
  const basePolicy = {
    minAuroc: 0.7,
    maxCiHalfWidth: 0.15,
    maxMissingRate: 0.05,
  };

  it("returns SHIP when lower 95% CI clears threshold and half-width is tight", () => {
    const res = evaluatePolicy(
      {
        auroc: 0.91,
        ci_low: 0.82,
        ci_high: 0.98,
        missing_rate: 0.0,
        n_valid: 50,
        n_total: 50,
      },
      basePolicy
    );
    expect(res.verdict).toBe("SHIP");
  });

  it("returns HOLD when upper 95% CI stays below threshold", () => {
    const res = evaluatePolicy(
      {
        auroc: 0.51,
        ci_low: 0.36,
        ci_high: 0.66,
        missing_rate: 0.0,
        n_valid: 50,
        n_total: 50,
      },
      basePolicy
    );
    expect(res.verdict).toBe("HOLD");
  });

  it("returns INSUFFICIENT_POWER when CI straddles threshold", () => {
    const res = evaluatePolicy(
      {
        auroc: 0.72,
        ci_low: 0.58,
        ci_high: 0.85,
        missing_rate: 0.0,
        n_valid: 50,
        n_total: 50,
      },
      basePolicy
    );
    expect(res.verdict).toBe("INSUFFICIENT_POWER");
  });

  it("returns HOLD when missing/NaN score rate exceeds budget", () => {
    const res = evaluatePolicy(
      {
        auroc: 0.95,
        ci_low: 0.9,
        ci_high: 1.0,
        missing_rate: 0.12,
        n_valid: 44,
        n_total: 50,
      },
      basePolicy
    );
    expect(res.verdict).toBe("HOLD");
  });

  it("fails closed on NaN missing_rate or inverted confidence bounds", () => {
    const nanMissing = evaluatePolicy(
      {
        auroc: 0.95,
        ci_low: 0.9,
        ci_high: 0.99,
        missing_rate: Number.NaN,
        n_valid: 50,
        n_total: 50,
      },
      basePolicy
    );
    expect(nanMissing.verdict).toBe("HOLD");

    const invertedCi = evaluatePolicy(
      {
        auroc: 0.85,
        ci_low: 0.9,
        ci_high: 0.8,
        missing_rate: 0.0,
        n_valid: 50,
        n_total: 50,
      },
      basePolicy
    );
    expect(invertedCi.verdict).toBe("INSUFFICIENT_POWER");
  });
});
