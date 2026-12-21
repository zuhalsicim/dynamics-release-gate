import { useCallback, useEffect, useRef, useState } from "react";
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

const CITY_BUILDINGS: readonly {
  x: number;
  y: number;
  w: number;
  h: number;
  cols: number;
  rows: number;
}[] = [
  { x: 298, y: 122, w: 26, h: 66, cols: 2, rows: 4 },
  { x: 328, y: 96, w: 32, h: 92, cols: 3, rows: 6 },
  { x: 364, y: 112, w: 28, h: 76, cols: 2, rows: 5 },
  { x: 396, y: 86, w: 34, h: 102, cols: 3, rows: 6 },
  { x: 433, y: 130, w: 22, h: 58, cols: 2, rows: 3 },
];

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

  // Persist stars when a level is won
  useEffect(() => {
    if (game.status === "won" && game.stars > 0) {
      setBestStars((prev) => {
        if ((prev[game.levelId] ?? 0) >= game.stars) return prev;
        return saveLevelStars(game.levelId, game.stars);
      });
    }
  }, [game.levelId, game.stars, game.status]);

  // Keyboard controls: Space / ArrowUp / W to ramp, ArrowDown / S to ease, R to reset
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

  // Real-time 60 FPS RK4 animation loop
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
          // Brisk ramp speed so holding continuously without feathering risks tipping on harder levels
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
  const nextLevelIdx =
    GAME_LEVELS.findIndex((l) => l.id === level.id) + 1;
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

  // Build oscilloscope SVG polylines
  const oscW = 460;
  const oscH = 164;
  const oscPadX = 36;
  const oscPadY = 18;
  const maxT = Math.max(6, level.timeLimitSec);
  const xForT = (t: number) =>
    oscPadX + (Math.min(maxT, t) / maxT) * (oscW - 2 * oscPadX);
  const yForV = (v: number) =>
    oscH - oscPadY - (Math.max(0, Math.min(1.75, v)) / 1.75) * (oscH - 2 * oscPadY);
  const yForQ = (q: number) =>
    oscH -
    oscPadY -
    ((Math.max(4.5, Math.min(11.0, q)) - 4.5) / 6.5) * (oscH - 2 * oscPadY);

  const vPoints = game.trace
    .map((pt) => `${xForT(pt.tSec).toFixed(1)},${yForV(pt.voltage).toFixed(1)}`)
    .join(" ");
  const qPoints = game.trace
    .map((pt) => `${xForT(pt.tSec).toFixed(1)},${yForQ(pt.demandQ).toFixed(1)}`)
    .join(" ");

  const targetY = yForQ(level.targetQ);
  const foldY = yForQ(Q_STATIC_FOLD);

  const targetSliderPct =
    ((level.targetQ - Q_BASE) / (level.maxSliderQ - Q_BASE)) * 100;
  const foldSliderPct =
    ((Q_STATIC_FOLD - Q_BASE) / (level.maxSliderQ - Q_BASE)) * 100;

  let liveCoachText = level.briefing;
  if (game.status === "playing") {
    if (game.commandedQ >= level.targetQ - 0.02) {
      liveCoachText = `Target ${level.targetQ.toFixed(2)} p.u. reached! Keep holding steady (${holdPct}%) while voltage settles.`;
    } else if (game.strainPct > 60) {
      liveCoachText =
        "Warning: Voltage is lagging behind your ramp! Pause or ease off for 1 second so the grid catches up.";
    } else {
      liveCoachText = `Ramping smoothly... bring demand to ${level.targetQ.toFixed(2)} p.u. before the ${timeLeft.toFixed(1)}s timer runs out.`;
    }
  }

  const rotorDeg = ((game.rotorAngleRad * 180) / Math.PI).toFixed(1);
  const pulseDashOffset = -((game.rotorAngleRad * 18) % 28);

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
                {game.status === "blackout" ? "BLACKOUT!" : "TIME EXPIRED"}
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

      <div className="game-visual-grid">
        {/* Left: Animated 3-Bus Power Grid & City Skyline */}
        <div className="game-console-card">
          <div className="game-hud-strip">
            <div className="game-hud-item">
              <span className="game-hud-label">CITY VOLTAGE</span>
              <span className="game-hud-val" style={{ color: vColor }}>
                {voltage.toFixed(2)} p.u.
              </span>
            </div>
            <div className="game-hud-item">
              <span className="game-hud-label">DEMAND / TARGET</span>
              <span className="game-hud-val">
                {game.commandedQ.toFixed(2)} / {level.targetQ.toFixed(2)}
              </span>
            </div>
            <div className="game-hud-item">
              <span className="game-hud-label">TIME LEFT</span>
              <span
                className="game-hud-val"
                style={{ color: timeLeft < 3.5 ? "#f59e0b" : "#e2e8f0" }}
              >
                {timeLeft.toFixed(1)}s
              </span>
            </div>
            <div className="game-hud-item">
              <span className="game-hud-label">STABILITY LOCK</span>
              <span
                className="game-hud-val"
                style={{ color: holdPct > 0 ? "#22c55e" : "#94a3b8" }}
              >
                {holdPct}%
              </span>
            </div>
          </div>

          <svg
            viewBox="0 0 470 210"
            width="100%"
            role="img"
            aria-label="Animated 3-bus electrical grid and city skyline"
          >
            {/* Subtle grid lines */}
            <line x1="16" y1="188" x2="456" y2="188" stroke="#334155" strokeWidth="2" />

            {/* Power transmission cables to City Bus 3 */}
            <path
              d="M 102 72 Q 195 72 288 124"
              fill="none"
              stroke="#1e293b"
              strokeWidth="5"
            />
            <path
              d="M 102 148 Q 195 148 288 140"
              fill="none"
              stroke="#1e293b"
              strokeWidth="5"
            />
            {game.status !== "blackout" ? (
              <>
                <path
                  d="M 102 72 Q 195 72 288 124"
                  fill="none"
                  stroke="#38bdf8"
                  strokeWidth="2.4"
                  strokeDasharray="8 6"
                  strokeDashoffset={pulseDashOffset}
                />
                <path
                  d="M 102 148 Q 195 148 288 140"
                  fill="none"
                  stroke={vColor}
                  strokeWidth="2.8"
                  strokeDasharray="8 6"
                  strokeDashoffset={pulseDashOffset}
                />
              </>
            ) : null}

            {/* Bus 2: Infinite Main Grid Reference (Top Left) */}
            <g transform="translate(36, 44)">
              <rect
                x="0"
                y="0"
                width="68"
                height="52"
                rx="8"
                fill="#1e293b"
                stroke="#475569"
              />
              <path
                d="M 24 38 L 34 12 L 44 38 M 20 24 L 48 24 M 23 31 L 45 31"
                fill="none"
                stroke="#38bdf8"
                strokeWidth="2"
              />
              <text x="34" y="66" textAnchor="middle" fontSize="10" fill="#94a3b8">
                Bus 2: Main Grid
              </text>
            </g>

            {/* Bus 1: Local Generator Turbine (Bottom Left) */}
            <g transform="translate(36, 120)">
              <rect
                x="0"
                y="0"
                width="68"
                height="54"
                rx="8"
                fill="#1e293b"
                stroke={vColor}
                strokeWidth="1.5"
              />
              <circle
                cx="34"
                cy="27"
                r="17"
                fill="#0f172a"
                stroke="#64748b"
                strokeWidth="1.5"
              />
              <g transform={`translate(34, 27) rotate(${rotorDeg})`}>
                <line x1="-13" y1="0" x2="13" y2="0" stroke={vColor} strokeWidth="2.5" />
                <line x1="0" y1="-13" x2="0" y2="13" stroke={vColor} strokeWidth="2.5" />
                <line x1="-9" y1="-9" x2="9" y2="9" stroke={vColor} strokeWidth="2" />
                <circle cx="0" cy="0" r="4" fill="#e2e8f0" />
              </g>
              <text x="34" y="68" textAnchor="middle" fontSize="10" fill="#94a3b8">
                Bus 1: Generator
              </text>
            </g>

            {/* Bus 3: City Skyline (Right) */}
            {CITY_BUILDINGS.map((b, bIdx) => {
              const winW = 4.5;
              const winH = 5.5;
              const gapX = (b.w - b.cols * winW) / (b.cols + 1);
              const gapY = (b.h - 10 - b.rows * winH) / (b.rows + 1);
              const litRatio =
                game.status === "blackout"
                  ? 0
                  : Math.max(0.15, Math.min(1, (voltage - 0.45) / 0.85));

              return (
                <g key={bIdx}>
                  <rect
                    x={b.x}
                    y={b.y}
                    width={b.w}
                    height={b.h}
                    rx="2"
                    fill="#1e293b"
                    stroke="#334155"
                  />
                  {Array.from({ length: b.rows }).map((_, r) =>
                    Array.from({ length: b.cols }).map((__, c) => {
                      const idx = r * b.cols + c;
                      const total = b.rows * b.cols;
                      const isLit = idx / total < litRatio;
                      const winColor = !isLit
                        ? "#0f172a"
                        : voltage < 0.95
                          ? "#f59e0b"
                          : "#fde047";
                      return (
                        <rect
                          key={`${r}-${c}`}
                          x={b.x + gapX + c * (winW + gapX)}
                          y={b.y + 6 + gapY + r * (winH + gapY)}
                          width={winW}
                          height={winH}
                          rx="1"
                          fill={winColor}
                          opacity={isLit ? 0.92 : 0.45}
                        />
                      );
                    })
                  )}
                </g>
              );
            })}
            <text x="376" y="203" textAnchor="middle" fontSize="10" fill="#94a3b8">
              Bus 3: Dynamic City Load ({game.status === "blackout" ? "LIGHTS OUT" : "POWERED"})
            </text>
          </svg>
        </div>

        {/* Right: Live Oscilloscope + AR1 vs Variance Alarm Comparison */}
        <div className="game-console-card">
          <div className="game-osc-head">
            <span className="game-osc-title">Live Grid Telemetry</span>
            <span className="game-osc-legend">
              <span style={{ color: vColor }}>● Voltage V(t)</span>{" "}
              <span style={{ color: "#94a3b8" }}>-- Demand Q(t)</span>{" "}
              <span style={{ color: "#22c55e" }}>-- Target</span>
            </span>
          </div>

          <svg
            viewBox={`0 0 ${oscW} ${oscH}`}
            width="100%"
            role="img"
            aria-label="Real-time voltage and demand oscilloscope"
          >
            <rect
              x={oscPadX}
              y={oscPadY}
              width={oscW - 2 * oscPadX}
              height={oscH - 2 * oscPadY}
              fill="#0b1120"
              stroke="#1e293b"
              rx="4"
            />
            {/* Static fold cliff line (10.34 p.u.) */}
            <line
              x1={oscPadX}
              y1={foldY}
              x2={oscW - oscPadX}
              y2={foldY}
              stroke="#ef4444"
              strokeWidth="1.2"
              strokeDasharray="2 3"
            />
            <text x={oscW - oscPadX - 78} y={foldY - 3} fontSize="9" fill="#fca5a5">
              10.34 cliff
            </text>

            {/* Target demand line */}
            <line
              x1={oscPadX}
              y1={targetY}
              x2={oscW - oscPadX}
              y2={targetY}
              stroke="#22c55e"
              strokeWidth="1.3"
              strokeDasharray="4 3"
            />

            {/* Demand trajectory */}
            {game.trace.length > 1 ? (
              <polyline
                fill="none"
                stroke="#94a3b8"
                strokeWidth="1.8"
                strokeDasharray="4 2"
                points={qPoints}
              />
            ) : null}

            {/* Voltage trajectory */}
            {game.trace.length > 1 ? (
              <polyline
                fill="none"
                stroke={vColor}
                strokeWidth="2.6"
                points={vPoints}
              />
            ) : null}

            <text x={4} y={oscPadY + 8} fontSize="9" fill="#94a3b8">
              1.7V
            </text>
            <text x={4} y={oscH - oscPadY} fontSize="9" fill="#94a3b8">
              0.0V
            </text>
          </svg>

          <div className="game-alarms">
            <div className="game-alarm-row">
              <div className="game-alarm-labels">
                <span>AR1 &amp; Phase-Lag Radar (Catches Speed Crashes)</span>
                <span className="mono">{ar1Pct}%</span>
              </div>
              <div className="game-meter-track">
                <div
                  className="game-meter-fill"
                  style={{
                    width: `${ar1Pct}%`,
                    background:
                      ar1Pct > 70
                        ? "#ef4444"
                        : ar1Pct > 42
                          ? "#f59e0b"
                          : "#10b981",
                  }}
                />
              </div>
            </div>

            <div className="game-alarm-row">
              <div className="game-alarm-labels">
                <span>Classic Variance Alarm (Blind to Rate-Induced Tipping)</span>
                <span className="mono">{varPct}%</span>
              </div>
              <div className="game-meter-track">
                <div
                  className="game-meter-fill"
                  style={{
                    width: `${Math.max(2, varPct)}%`,
                    background: "#3b82f6",
                  }}
                />
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Tactile Throttle Deck */}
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
