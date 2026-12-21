// Copyright 2026 Zuhal Karadavut
// SPDX-License-Identifier: Apache-2.0

import { useCallback, useEffect, useRef, useState } from "react";
import { GridTelemetryCanvas } from "./components/GridTelemetryCanvas";
import {
  type AutopilotMode,
  createInitialGameState,
  GAME_LEVELS,
  getLevelById,
  type GridGameState,
  Q_BASE,
  Q_STATIC_FOLD,
  stepGridGame,
} from "./gridGameEngine";

const STARS_STORAGE_KEY = "drg-grid-operator-stars-v1";

function loadSavedStars(): Record<string, number> {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(STARS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === "number" && v >= 1 && v <= 3) out[k] = v;
    }
    return out;
  } catch {
    return {};
  }
}

function saveLevelStars(levelId: string, stars: number): Record<string, number> {
  const cur = loadSavedStars();
  const best = Math.max(cur[levelId] ?? 0, stars);
  const next = { ...cur, [levelId]: best };
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(STARS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore storage quota errors
    }
  }
  return next;
}

function renderStars(count: number): string {
  return `${"★".repeat(count)}${"☆".repeat(Math.max(0, 3 - count))}`;
}

export function GridDispatchGame() {
  const [game, setGame] = useState<GridGameState>(() =>
    createInitialGameState(GAME_LEVELS[0].id)
  );
  const [bestStars, setBestStars] = useState<Record<string, number>>(() =>
    loadSavedStars()
  );

  const manualQRef = useRef<number>(Q_BASE);
  const holdDirRef = useRef<-1 | 0 | 1>(0);
  const lastTimeRef = useRef<number | null>(null);

  const level = getLevelById(game.levelId);

  const selectLevel = useCallback(
    (levelId: string, autopilot: AutopilotMode = "off") => {
      manualQRef.current = Q_BASE;
      holdDirRef.current = 0;
      lastTimeRef.current = null;
      setGame(createInitialGameState(levelId, autopilot));
    },
    []
  );

  const resetCurrent = useCallback(
    (autopilot: AutopilotMode = "off") => {
      selectLevel(game.levelId, autopilot);
    },
    [game.levelId, selectLevel]
  );

  useEffect(() => {
    if (game.status === "won" && game.stars > 0) {
      setBestStars((prev) => {
        if ((prev[game.levelId] ?? 0) >= game.stars) return prev;
        return saveLevelStars(game.levelId, game.stars);
      });
    }
  }, [game.levelId, game.stars, game.status]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") {
        if (e.key === "r" || e.key === "R") {
          resetCurrent("off");
        }
        return;
      }
      if (e.key === "ArrowUp" || e.key === "w" || e.key === "W" || e.key === " ") {
        e.preventDefault();
        holdDirRef.current = 1;
      } else if (e.key === "ArrowDown" || e.key === "s" || e.key === "S") {
        e.preventDefault();
        holdDirRef.current = -1;
      } else if (e.key === "r" || e.key === "R") {
        e.preventDefault();
        resetCurrent("off");
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (
        e.key === "ArrowUp" ||
        e.key === "w" ||
        e.key === "W" ||
        e.key === " " ||
        e.key === "ArrowDown" ||
        e.key === "s" ||
        e.key === "S"
      ) {
        holdDirRef.current = 0;
      }
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, [resetCurrent]);

  useEffect(() => {
    if (
      game.status === "won" ||
      game.status === "blackout" ||
      game.status === "timeout"
    ) {
      return;
    }

    let rafId = 0;
    const tick = (now: number) => {
      const prevTime = lastTimeRef.current ?? now;
      lastTimeRef.current = now;
      const dtSec = Math.min(0.06, Math.max(0.001, (now - prevTime) / 1000));

      setGame((prev) => {
        const lvl = getLevelById(prev.levelId);
        let nextInputQ = manualQRef.current;
        if (prev.autopilot === "off" && holdDirRef.current !== 0) {
          const rampRatePerSec = holdDirRef.current > 0 ? 1.85 : -1.6;
          nextInputQ = Math.max(
            Q_BASE,
            Math.min(lvl.maxSliderQ, prev.commandedQ + rampRatePerSec * dtSec)
          );
          manualQRef.current = nextInputQ;
        } else if (prev.autopilot !== "off") {
          manualQRef.current = prev.commandedQ;
        }
        return stepGridGame(prev, nextInputQ, dtSec);
      });

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [game.status]);

  const voltage = game.odeState[3];
  const timeLeft = Math.max(0, level.timeLimitSec - game.elapsedSec);
  const holdPct = Math.min(
    100,
    Math.round((game.holdProgressSec / level.holdRequiredSec) * 100)
  );
  const nextLevelIdx = GAME_LEVELS.findIndex((l) => l.id === level.id) + 1;
  const nextLevel =
    nextLevelIdx < GAME_LEVELS.length ? GAME_LEVELS[nextLevelIdx] : null;

  const vColor =
    game.status === "blackout" || voltage < 0.75
      ? "#ef4444"
      : voltage < 1.05
        ? "#f59e0b"
        : "#22c55e";

  const ar1Pct =
    game.liveAr1 === null
      ? Math.round(game.strainPct * 0.75)
      : Math.round(
          Math.max(
            game.strainPct * 0.85,
            Math.min(100, Math.max(0, ((game.liveAr1 + 0.1) / 1.05) * 100))
          )
        );
  const varPct = Math.round(Math.min(100, game.liveNormVar * 100));

  const targetSliderPct =
    ((level.targetQ - Q_BASE) / (level.maxSliderQ - Q_BASE)) * 100;
  const foldSliderPct =
    ((Q_STATIC_FOLD - Q_BASE) / (level.maxSliderQ - Q_BASE)) * 100;

  let liveCoachText = level.briefing;
  if (game.status === "playing") {
    if (game.commandedQ >= level.targetQ - 0.02) {
      liveCoachText = `Target ${level.targetQ.toFixed(2)} p.u. reached. Keep holding steady (${holdPct}%) while voltage settles.`;
    } else if (game.strainPct > 60) {
      liveCoachText =
        "Warning: Voltage is lagging behind your ramp. Pause or ease off for 1 second so the grid catches up.";
    } else {
      liveCoachText = `Ramping smoothly... bring demand to ${level.targetQ.toFixed(2)} p.u. before the ${timeLeft.toFixed(1)}s timer runs out.`;
    }
  }

  return (
    <div className="game-shell">
      <div className="game-topbar">
        <div className="game-levels" role="tablist" aria-label="Game levels">
          {GAME_LEVELS.map((lvl) => {
            const active = lvl.id === level.id;
            const earned = bestStars[lvl.id] ?? 0;
            return (
              <button
                key={lvl.id}
                type="button"
                role="tab"
                aria-selected={active}
                className={`game-level-btn ${active ? "active" : ""}`}
                onClick={() => selectLevel(lvl.id, "off")}
              >
                <span className="game-level-title">
                  Lvl {lvl.number}: {lvl.name}
                </span>
                <span className="game-level-meta">
                  {lvl.badge} · {renderStars(earned)}
                </span>
              </button>
            );
          })}
        </div>

        <div className="game-demo-btns">
          <button
            type="button"
            className="game-mini-btn game-mini-danger"
            onClick={() => resetCurrent("fast-crash")}
            title="Watch an automated fast ramp trigger a rate-induced blackout"
          >
            Watch Fast Crash
          </button>
          <button
            type="button"
            className="game-mini-btn game-mini-safe"
            onClick={() => resetCurrent("smart-safe")}
            title="Watch a strain-aware controller ramp safely to target"
          >
            Watch Safe Ramp
          </button>
          <button
            type="button"
            className="game-mini-btn"
            onClick={() => resetCurrent("off")}
          >
            Reset (R)
          </button>
        </div>
      </div>

      <div
        className={`game-banner game-banner-${game.status}`}
        role="status"
        aria-live="polite"
      >
        {game.status === "won" ? (
          <div className="game-outcome-row">
            <div>
              <strong>
                Level {level.number} Cleared {renderStars(game.stars)}
              </strong>{" "}
              <span>{game.outcomeReason}</span>
            </div>
            <div className="game-outcome-actions">
              <button
                type="button"
                className="game-cta-btn"
                onClick={() => resetCurrent("off")}
              >
                Replay
              </button>
              {nextLevel ? (
                <button
                  type="button"
                  className="game-cta-btn game-cta-primary"
                  onClick={() => selectLevel(nextLevel.id, "off")}
                >
                  Next: {nextLevel.name} →
                </button>
              ) : null}
            </div>
          </div>
        ) : game.status === "blackout" || game.status === "timeout" ? (
          <div className="game-outcome-row">
            <div>
              <strong>
                {game.status === "blackout" ? "BLACKOUT" : "TIME EXPIRED"}
              </strong>{" "}
              <span>{game.outcomeReason}</span>
            </div>
            <div className="game-outcome-actions">
              <button
                type="button"
                className="game-cta-btn game-cta-primary"
                onClick={() => resetCurrent("off")}
              >
                Try Again (R)
              </button>
            </div>
          </div>
        ) : (
          <div>
            <strong>
              {game.status === "ready" ? "Ready to Dispatch:" : "Live Grid:"}
            </strong>{" "}
            <span>{liveCoachText}</span>
          </div>
        )}
      </div>

      <GridTelemetryCanvas
        game={game}
        level={level}
        voltage={voltage}
        timeLeft={timeLeft}
        holdPct={holdPct}
        vColor={vColor}
        ar1Pct={ar1Pct}
        varPct={varPct}
      />

      <div className="game-throttle-deck">
        <div className="game-slider-col">
          <div className="game-slider-header">
            <label htmlFor="grid-dispatch-lever">
              City Power Demand Lever <code>Q_1(t)</code>
            </label>
            <span className="mono game-lever-readout">
              {game.commandedQ.toFixed(2)} p.u.{" "}
              <span className="game-lever-sub">
                (Target {level.targetQ.toFixed(2)} · Static Cliff {Q_STATIC_FOLD})
              </span>
            </span>
          </div>

          <div className="game-slider-wrap">
            <input
              id="grid-dispatch-lever"
              type="range"
              min={Q_BASE}
              max={level.maxSliderQ}
              step={0.02}
              value={game.commandedQ}
              disabled={
                game.status === "won" ||
                game.status === "blackout" ||
                game.status === "timeout"
              }
              onChange={(e) => {
                const val = Number(e.target.value);
                manualQRef.current = val;
                setGame((prev) =>
                  prev.autopilot !== "off"
                    ? { ...prev, autopilot: "off", commandedQ: val }
                    : { ...prev, commandedQ: val }
                );
              }}
            />
            <div className="game-slider-markers" aria-hidden="true">
              <span
                className="game-marker-tick game-marker-tick-target"
                style={{ left: `${targetSliderPct}%` }}
              />
              <span
                className="game-marker-tick game-marker-tick-fold"
                style={{ left: `${foldSliderPct}%` }}
              />
              <span
                className="game-marker game-marker-target"
                style={{ left: `${targetSliderPct}%` }}
              >
                Target {level.targetQ.toFixed(2)} ▲
              </span>
              <span
                className="game-marker game-marker-fold"
                style={{ left: `${foldSliderPct}%` }}
              >
                Cliff 10.34 ▲
              </span>
            </div>
          </div>
        </div>

        <div className="game-hold-btns">
          <button
            type="button"
            className="game-hold-btn"
            disabled={
              game.status === "won" ||
              game.status === "blackout" ||
              game.status === "timeout"
            }
            onPointerDown={() => {
              holdDirRef.current = -1;
            }}
            onPointerUp={() => {
              holdDirRef.current = 0;
            }}
            onPointerLeave={() => {
              holdDirRef.current = 0;
            }}
            onPointerCancel={() => {
              holdDirRef.current = 0;
            }}
          >
            − Ease Off
          </button>
          <button
            type="button"
            className="game-hold-btn game-hold-ramp"
            disabled={
              game.status === "won" ||
              game.status === "blackout" ||
              game.status === "timeout"
            }
            onPointerDown={() => {
              holdDirRef.current = 1;
            }}
            onPointerUp={() => {
              holdDirRef.current = 0;
            }}
            onPointerLeave={() => {
              holdDirRef.current = 0;
            }}
            onPointerCancel={() => {
              holdDirRef.current = 0;
            }}
          >
            + Hold to Ramp (Space)
          </button>
        </div>
      </div>
    </div>
  );
}
