// Copyright 2026 Zuhal Karadavut
// SPDX-License-Identifier: Apache-2.0

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DriftChart } from "./DriftChart";
import { GateControls, type TipboxSystemReport } from "./GateControls";
import { Header } from "./Header";
import { PhasePortraitCanvas } from "./PhasePortraitCanvas";
import { runSymplecticDiagnostic } from "../sim/symplecticDrift";

describe("Modular UI components", () => {
  it("renders Header with upstream PR links and optional PWA install button", () => {
    const html = renderToStaticMarkup(
      createElement(Header, {
        upstreamPrs: [
          {
            repo: "juannat7/tipbox",
            number: 26,
            url: "https://github.com/juannat7/tipbox/pull/26",
            title: "Add 3-bus power grid",
          },
        ],
        canInstall: true,
        onInstall: () => {},
      })
    );
    expect(html).toContain("dynamics-release-gate");
    expect(html).toContain("Install offline app");
    expect(html).toContain("juannat7/tipbox#26");
  });

  it("renders DriftChart and PhasePortraitCanvas from symplectic diagnostics", () => {
    const diag = runSymplecticDiagnostic({
      benchmark: "kepler",
      dt: 0.08,
      orbits: 20,
      eccentricity: 0.5,
    });
    const driftHtml = renderToStaticMarkup(
      createElement(DriftChart, {
        diag,
        activeOrbit: 10,
        onScrubOrbit: () => {},
      })
    );
    expect(driftHtml).toContain("Log10 Relative Energy Drift");
    expect(driftHtml).toContain("Orbit 20");

    const phaseHtml = renderToStaticMarkup(
      createElement(PhasePortraitCanvas, {
        benchmark: "kepler",
        orbits: diag.orbits,
        referenceTrace: diag.referenceTrace,
        rk4FinalTrace: diag.integrators.rk4.finalPhaseTrace,
        verletFinalTrace: diag.integrators.velocity_verlet.finalPhaseTrace,
      })
    );
    expect(phaseHtml).toContain("Final-Orbit Phase Portrait");
    expect(phaseHtml).toContain("Orbital plane (q_x, q_y)");
  });

  it("renders GateControls with active system interval strip and indicator verdicts", () => {
    const system: TipboxSystemReport = {
      id: "r_power_grid",
      label: "3-Bus Power Grid",
      regime: "rate",
      observable: "Voltage V",
      source: "tipbox",
      n_per_class: 25,
      indicators: {
        ar1: {
          verdict: "SHIP",
          auroc: 0.942,
          ci_low: 0.88,
          ci_high: 0.99,
          n_valid: 50,
          n_total: 50,
          missing_rate: 0,
          reason: "Clears threshold",
          roc: [
            [0, 0],
            [0.1, 0.9],
            [1, 1],
          ],
        },
      },
      sample_forced: {
        full: [
          [0, 1.5],
          [1, 0.2],
        ],
        forcing: [],
        segment: [],
      },
      sample_null: {
        full: [
          [0, 1.5],
          [1, 1.4],
        ],
        forcing: [],
        segment: [],
      },
    };
    const html = renderToStaticMarkup(
      createElement(GateControls, {
        systems: [system],
        activeSystem: system,
        policy: { minAuroc: 0.7, maxCiHalfWidth: 0.15, maxMissingRate: 0.05 },
        onChangePolicy: () => {},
        onSelectSystem: () => {},
        focusedInd: null,
        onToggleFocusedInd: () => {},
        suiteCounts: {
          counts: { SHIP: 1, HOLD: 0, INSUFFICIENT_POWER: 0 },
          perSystem: { r_power_grid: 1 },
        },
      })
    );
    expect(html).toContain("TipBox Early-Warning Capability Gate");
    expect(html).toContain("3-Bus Power Grid");
    expect(html).toContain("SHIP");
  });
});
