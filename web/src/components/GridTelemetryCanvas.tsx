// Copyright 2026 Zuhal Karadavut
// SPDX-License-Identifier: Apache-2.0

import {
  type GameLevel,
  Q_STATIC_FOLD,
} from "../sim/gridGamePhysics";
import type { GridGameState } from "../gridGameEngine";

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

export interface GridTelemetryCanvasProps {
  game: GridGameState;
  level: GameLevel;
  voltage: number;
  timeLeft: number;
  holdPct: number;
  vColor: string;
  ar1Pct: number;
  varPct: number;
}

export function GridTelemetryCanvas({
  game,
  level,
  voltage,
  timeLeft,
  holdPct,
  vColor,
  ar1Pct,
  varPct,
}: GridTelemetryCanvasProps) {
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
  const rotorDeg = ((game.rotorAngleRad * 180) / Math.PI).toFixed(1);
  const pulseDashOffset = -((game.rotorAngleRad * 18) % 28);

  return (
    <div className="game-visual-grid">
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
          <line x1="16" y1="188" x2="456" y2="188" stroke="#334155" strokeWidth="2" />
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

          <g transform="translate(36, 44)">
            <rect x="0" y="0" width="68" height="52" rx="8" fill="#1e293b" stroke="#475569" />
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
            <circle cx="34" cy="27" r="17" fill="#0f172a" stroke="#64748b" strokeWidth="1.5" />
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
          <line
            x1={oscPadX}
            y1={targetY}
            x2={oscW - oscPadX}
            y2={targetY}
            stroke="#22c55e"
            strokeWidth="1.3"
            strokeDasharray="4 3"
          />
          {game.trace.length > 1 ? (
            <polyline
              fill="none"
              stroke="#94a3b8"
              strokeWidth="1.8"
              strokeDasharray="4 2"
              points={qPoints}
            />
          ) : null}
          {game.trace.length > 1 ? (
            <polyline fill="none" stroke={vColor} strokeWidth="2.6" points={vPoints} />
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
                    ar1Pct > 70 ? "#ef4444" : ar1Pct > 42 ? "#f59e0b" : "#10b981",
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
  );
}
