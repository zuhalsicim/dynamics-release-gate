// Copyright 2026 Zuhal Karadavut
// SPDX-License-Identifier: Apache-2.0

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import gameUiSource from "./GridDispatchGame.tsx?raw";
import engineSource from "./gridGameEngine.ts?raw";
import { GridDispatchGame } from "./GridDispatchGame";
import {
  createInitialGameState,
  GAME_LEVELS,
  Q_BASE,
  Q_STATIC_FOLD,
  stepGridGame,
} from "./gridGameEngine";
import { PowerGridSandbox } from "./PowerGridSandbox";

describe("gridGameEngine (real-time Ritchie 2023 Grid Operator game)", () => {
  it("stays in ready idle state until player moves demand lever above 5.03 p.u.", () => {
    let st = createInitialGameState("heatwave");
    for (let i = 0; i < 30; i++) {
      st = stepGridGame(st, Q_BASE, 1 / 60);
    }
    expect(st.status).toBe("ready");
    expect(st.elapsedSec).toBe(0);
    expect(st.odeState[3]).toBeCloseTo(1.515, 3);
  });

  it("triggers rate-induced blackout when fast-crash autopilot slams demand below static fold", () => {
    for (const lvl of GAME_LEVELS) {
      let st = createInitialGameState(lvl.id, "fast-crash");
      for (let frame = 0; frame < 600 && st.status === "playing"; frame++) {
        st = stepGridGame(st, st.commandedQ, 1 / 60);
      }
      expect(st.status).toBe("blackout");
      expect(st.maxCommandedQ).toBeLessThan(Q_STATIC_FOLD);
      expect(st.minVoltage).toBe(0);
      expect(st.outcomeReason).toContain("Rate-induced blackout");
    }
  });

  it("stabilizes and wins all 3 levels cleanly under smart-safe strain-aware autopilot", () => {
    for (const lvl of GAME_LEVELS) {
      let st = createInitialGameState(lvl.id, "smart-safe");
      for (let frame = 0; frame < 1200 && st.status === "playing"; frame++) {
        st = stepGridGame(st, st.commandedQ, 1 / 60);
      }
      expect(st.status).toBe("won");
      expect(st.stars).toBeGreaterThanOrEqual(2);
      expect(st.minVoltage).toBeGreaterThan(0.85);
      expect(st.trace.every((pt) => Number.isFinite(pt.voltage))).toBe(true);
    }
  });

  it("distinguishes crossing the 10.34 p.u. static fold from pure rate-induced tipping", () => {
    let st = createInitialGameState("heatwave");
    for (let frame = 0; frame < 400 && st.status !== "blackout"; frame++) {
      st = stepGridGame(st, 10.55, 1 / 60);
    }
    expect(st.status).toBe("blackout");
    expect(st.maxCommandedQ).toBeGreaterThan(Q_STATIC_FOLD);
    expect(st.outcomeReason).toContain("Static fold crossed");
  });

  it("handles NaN/negative frame deltas and triggers timeout cleanly if player stalls", () => {
    let st = createInitialGameState("heatwave");
    st = stepGridGame(st, 5.5, Number.NaN);
    expect(st.status).toBe("ready");

    for (let step = 0; step < 400 && st.status !== "timeout"; step++) {
      st = stepGridGame(st, 5.4, 0.05);
    }
    expect(st.status).toBe("timeout");
  });

  it("renders GridDispatchGame and PowerGridSandbox cleanly with zero em-dashes", () => {
    const gameHtml = renderToStaticMarkup(createElement(GridDispatchGame));
    expect(gameHtml).toContain("Afternoon Heatwave");
    expect(gameHtml).toContain("City Power Demand Lever");
    expect(gameHtml).toContain("Classic Variance Alarm");

    const sandboxHtml = renderToStaticMarkup(createElement(PowerGridSandbox));
    expect(sandboxHtml).toContain("Grid Operator Game");
    expect(sandboxHtml).toContain("RK4 Parameter Inspector");

    expect(gameUiSource.includes("\u2014")).toBe(false);
    expect(engineSource.includes("\u2014")).toBe(false);
  });
});
