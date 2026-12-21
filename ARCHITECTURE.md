# Architecture

`dynamics-release-gate` pairs a Python statistical and Hamiltonian verification package (`python/dynamics_gate/`) with a pure-TypeScript interactive browser inspector and offline PWA (`web/src/`) so dynamical-systems benchmarks can be gated deterministically in CI and inspected live in the browser without a backend server.

## Dataflow

```mermaid
flowchart LR
  Bench["CausalDynamics & TipBox Trajectories"] --> PyGate["python/dynamics_gate/gate.py & harness.py (Bootstrap AUROC & Ridge Ablation)"]
  Ham["Separable Hamiltonian Systems (Kepler & Pendulum)"] --> PySymp["python/dynamics_gate/{integrators,audit,cli}.py & symplectic_drift.py"]
  PyGate --> Report["web/src/data/gate_report.json"]
  Report --> WebUI["web/src/components/{Header,GateControls,DriftChart,PhasePortraitCanvas,GridTelemetryCanvas}.tsx"]
  WebSim["web/src/sim/{powerGridRk4,symplecticDrift,gateLogic,gridGamePhysics}.ts"] --> WebUI
  WebUI --> Verdict["SHIP | HOLD | INSUFFICIENT_POWER"]
```

## Module Responsibilities

| Path | Dependencies | Responsibility |
| :--- | :--- | :--- |
| `python/dynamics_gate/gate.py` | `numpy` | Exact tie-aware `binary_auroc`, stratified `bootstrap_auroc_ci`, and three-state `evaluate_capability_gate` (`SHIP`, `HOLD`, `INSUFFICIENT_POWER`). |
| `python/dynamics_gate/harness.py` | `numpy` | First-differenced cross-correlation screening and conditional leave-one-out ridge ablation (`score_causal_edges`). |
| `python/dynamics_gate/integrators.py` | Python stdlib | Classical 4th-order `step_rk4`, symplectic `step_velocity_verlet`, Newton/fixed-point `step_implicit_midpoint`, Gauss AGM `pendulum_exact_period`, `make_kepler_system`, and `make_pendulum_system`. |
| `python/dynamics_gate/audit.py` & `cli.py` | Python stdlib | Multi-orbit secular energy-slope and angular-momentum drift runner (`evaluate_benchmark`, `run_suite`) and CLI (`python/symplectic_drift.py`). |
| `web/src/sim/` | TypeScript | Bit-exact browser mirrors of the 3-bus power grid RK4 solver (`powerGridRk4.ts`), Grid Operator game physics (`gridGamePhysics.ts`), Hamiltonian integrators (`symplecticDrift.ts`), and policy evaluator (`gateLogic.ts`). |
| `web/src/components/` | React 19 | Modular SVG views: `Header.tsx`, `GateControls.tsx`, `DriftChart.tsx`, `PhasePortraitCanvas.tsx`, and `GridTelemetryCanvas.tsx`. |

## Extension Guide

1. **Adding a New Hamiltonian Benchmark:** Define a `HamiltonianSystem` factory in `python/dynamics_gate/integrators.py` with `exact_period`, `force`, optional `force_jacobian`, and `hamiltonian`, register its name in `evaluate_benchmark` (`audit.py`) and `cli.py`, and add a matching unit test in `python/tests/test_integrators.py`.
2. **Adding a New TipBox Early-Warning System:** Export trajectory samples and stratified bootstrap indicator summaries in `python/dynamics_gate/run_benchmarks.py` into `web/src/data/gate_report.json`; `GateControls.tsx` renders new system tabs, confidence-interval strips, and ROC curves automatically.
3. **Customizing Release Thresholds:** Instantiate `GatePolicy(min_auroc=..., max_ci_half_width=..., max_missing_rate=...)` in Python or drag the policy sliders in `GateControls.tsx`.
