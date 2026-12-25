# dynamics-release-gate

<p>
  <a href="https://github.com/zuhalsicim/dynamics-release-gate/releases/latest"><img src="https://img.shields.io/github/v/release/zuhalsicim/dynamics-release-gate" alt="Latest Release"></a>
  <a href="https://github.com/zuhalsicim/dynamics-release-gate/actions/workflows/ci.yml"><img src="https://github.com/zuhalsicim/dynamics-release-gate/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="https://zuhalsicimkaradavut.com/dynamics-release-gate/"><img src="https://img.shields.io/badge/Live%20Inspector-dynamics--release--gate-1d4ed8" alt="Live Inspector"></a>
  <a href="https://huggingface.co/spaces/ZuhalSicim/dynamics-release-gate"><img src="https://img.shields.io/badge/Hugging_Face-Space_Mirror-yellow" alt="Hugging Face Space"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-Apache_2.0-1B6B73.svg" alt="License: Apache-2.0"></a>
  <a href="https://zuhalsicimkaradavut.com"><img src="https://img.shields.io/badge/Author-zuhalsicimkaradavut.com-2C3E50.svg" alt="Author"></a>
</p>

Short-horizon trajectory MSE and point-estimate AUROC routinely promote dynamical-systems detectors and ODE integrators that fail under rate-induced tipping, underpowered sample sizes, or multi-orbit Hamiltonian drift. `dynamics-release-gate` enforces a calibrated three-state capability release verdict (`SHIP`, `HOLD`, `INSUFFICIENT_POWER`) via stratified bootstrap confidence intervals alongside a pure-stdlib symplectic versus RK4 energy-drift gate and an interactive browser lab.

**Install:** `pip install -e "./python[dev]"` · **Live browser inspector & 3-bus RK4 game:** [zuhalsicimkaradavut.com/dynamics-release-gate](https://zuhalsicimkaradavut.com/dynamics-release-gate/) · **Mirror:** [Hugging Face Space](https://huggingface.co/spaces/ZuhalSicim/dynamics-release-gate) · **Visual trace lab:** [PhysDeck (`v1.2.0`)](https://zuhalsicimkaradavut.com/physdeck/)

## What it is for

- **Orbital mechanics, robotics, and molecular integrator CI:** Block non-symplectic updates or stiff step sizes that win 1-orbit local error checks while accumulating secular energy and angular-momentum drift over 50 to 100 periods.
- **Power-grid and climate early-warning detector validation:** Separate detectors that genuinely warn before rate-induced collapse (`rolling_ar1` AUROC `0.942`, `SHIP` on the Ritchie et al. 2023 3-bus grid) from variance alarms that stay blind (`0.000`, `HOLD`) or evaluations that lack sample power (`INSUFFICIENT_POWER`).
- **Causal discovery benchmark gating on coupled ODEs and SDEs:** Catch structural adjacency mismatches, zero-variance `NaN` propagation, and collider-drop AUROC inflation (`+0.153`) before publishing causal-discovery leaderboards.
- **Zero-install browser triage:** Scrub forcing ramps, bootstrap threshold bars, energy-drift curves, and phase portraits offline in the PWA inspector without spinning up a Python server.

## How it compares to existing tools

| Approach | Separates `HOLD` from underpowered evaluations | Catches multi-orbit secular RK4 energy & `L` drift | Flags NaN / missing-score rate regressions | Interactive offline browser simulator |
| :--- | :--- | :--- | :--- | :--- |
| Fixed-horizon 1-orbit trajectory MSE | No | No (4th-order RK4 beats 2nd-order Verlet on 1 orbit while drifting long-term) | No | No |
| Point-estimate AUROC threshold (`>= 0.70`) | No (ships noisy small-sample wins by chance) | Not applicable | Usually drops `NaN` rows silently | No |
| Standard `pytest.approx` state assertions | Binary pass/fail only | Requires hand-tuned drift tolerances per horizon | Fails only on uncaught exceptions | No |
| **`dynamics-release-gate`** | **Yes (`SHIP`, `HOLD`, `INSUFFICIENT_POWER` via 95% stratified bootstrap CI)** | **Yes (OLS secular energy slope + angular-momentum bound)** | **Yes (`max_missing_rate` fail-closed `HOLD`)** | **Yes (3-bus RK4 sandbox + symplectic phase portrait PWA)** |

## Drop into your codebase in 3 lines

```python
from dynamics_gate import GatePolicy, evaluate_capability_gate

decision = evaluate_capability_gate(y_true, detector_scores, GatePolicy(min_auroc=0.75, max_ci_half_width=0.15))
print(decision.verdict, f"[{decision.ci_low:.3f}, {decision.ci_high:.3f}]", decision.reason)
```

For multi-domain numerical, PDE conservation, geometry, optics, quantum, and paired statistical gates in a single wheel, use [`invaria`](https://github.com/zuhalsicim/invaria) (`physics.symplectic_energy` and `stats.paired_release_gate`) and inspect exported traces visually in [`physdeck`](https://github.com/zuhalsicim/physdeck) (`v1.2.0`).

## What it includes

1. **Live in-browser Ritchie et al. (2023) 3-bus power grid simulator and Grid Operator game:**
   Pure TypeScript RK4 solver mirroring `tipbox/rate/power_grid.py` ([juannat7/tipbox#26](https://github.com/juannat7/tipbox/pull/26)) bit-for-bit. Drag reactive demand surge `Q_shift` (static fold at `5.34 p.u.`, total cliff `10.34 p.u.`), ramp rate `r`, and stochastic wind gusts live in the browser to cross the rate-induced blackout boundary while watching linearly detrended rolling AR1 and variance traces update in real time.

2. **TipBox early-warning capability gate (250 JAX trajectories across 5 systems):**
   Evaluates `rolling_variance`, `rolling_ar1`, `rolling_acf`, and `rolling_skewness` (linear detrending, Kendall tau-b trend score) across `b_harvesting`, `b_amoc`, `r_saddle_node`, `r_amoc`, and `r_power_grid`. Uses stratified 1,000-draw percentile bootstrap confidence intervals so the gate outputs `SHIP` only when the lower 95% bound clears the bar, `HOLD` when the upper bound stays below the bar or missing/NaN rates exceed budget, and `INSUFFICIENT_POWER` when sample size cannot separate the two.

   | System | Regime | variance | ar1 | acf | skewness |
   | :--- | :--- | :--- | :--- | :--- | :--- |
   | `b_harvesting` | bifurcation | 1.000 (`SHIP`) | 0.867 (`SHIP`) | 1.000 (`SHIP`) | 0.174 (`HOLD`) |
   | `b_amoc` | bifurcation | 0.994 (`SHIP`) | 0.798 (`INSUFFICIENT_POWER`) | 0.805 (`INSUFFICIENT_POWER`) | 0.146 (`HOLD`) |
   | `r_saddle_node` | rate | 0.822 (`INSUFFICIENT_POWER`) | 0.901 (`SHIP`) | 0.797 (`INSUFFICIENT_POWER`) | 0.950 (`SHIP`) |
   | `r_amoc` | rate | 1.000 (`SHIP`) | 1.000 (`SHIP`) | 1.000 (`SHIP`) | 0.000 (`HOLD`) |
   | `r_power_grid` | rate | 0.000 (`HOLD`) | 0.942 (`SHIP`) | 0.088 (`HOLD`) | 0.016 (`HOLD`) |

3. **CausalDynamics context-budget and hierarchical-screening harness (8-node coupled Lorenz SCMs):**
   Sweeps context length `T in {50, 100, 250, 500, 1000}` across clean ODE, noisy SDE (`noise=0.25`), and confounded SCMs (12 graphs per regime), comparing dense all-pairs first-differenced conditional ridge ablation against two-stage hierarchical screening (`-37.5%` deep fits):
   - Clean deterministic ODE (`noise=0.0`): `0.508-0.584` (`HOLD`) across budgets due to deterministic attractor collinearity.
   - Noisy SDE (`noise=0.25`): stochastic excitation lifts dense discovery to `0.829 [0.780, 0.878]` (`SHIP`) at `T=50` and `0.795 [0.743, 0.846]` (`SHIP`) at `T=100`, while hierarchical screening cuts deep fits by `37.5%` (`0.727` at `T=50`, `0.712` at `T=250-500`).
   - Confounder-drop axis impact (12 confounded 8-node SCMs, `T=500`): dropping the true common cause (`out-degree >= 2`) gives observable-subgraph AUROC `0.548 [0.480, 0.622]` (`HOLD`), whereas dropping the sink/collider (`in-degree >= 2`, as `process_confounders` did before upstream fix) inflates AUROC by `+0.153` to `0.701 [0.646, 0.758]` with non-overlapping 95% confidence intervals.

4. **CausalDynamics structural and numerical audit:**
   - `solve_random_systems` alignment (`src/causaldynamics/systems.py`): before [kausable/CausalDynamics#7](https://github.com/kausable/CausalDynamics/pull/7), selected attractors were skipped in favor of fallback systems, mismatching the ground-truth Jacobian adjacency matrix on `93.0%` of `200` random 3D draws (mean SHD `3.03/9`). Fixed in PR #7 (`0%` mismatch, `17/17` tests passing).
   - `propagate_mlp(standardize=True)` zero-variance `NaN` ([kausable/CausalDynamics#10](https://github.com/kausable/CausalDynamics/pull/10)): dividing by `sqrt(res_var)` without a variance floor produced `0/0` NaNs in `1.5%` of mixed-activation 5-node SCMs (`5.0%` under ReLU-only) and `100%` of non-root nodes in `initialize_x(..., standardize=True)`.
   - `process_confounders` axis convention (`src/causaldynamics/utils.py`, [kausable/CausalDynamics#11](https://github.com/kausable/CausalDynamics/pull/11)): summing over `in_dim` counted children on simple Jacobian systems (`j -> i`) but counted parents on coupled SCMs (`i -> j`), dropping the sink/collider node (`node 0`) instead of the confounder on canonical 3-node and 4-node confounded graphs.
   - `float32` trajectory truncation (`src/causaldynamics/systems.py`): benign null result across 5 chaotic attractors (relative L2 error `2.2e-8` to `2.6e-8`, max lag-1 cross-correlation shift `<= 1.1e-8`).

5. **Symplectic vs RK4 Energy-Drift Diagnostic (`python/symplectic_drift.py` & `dynamics_gate/{integrators,audit,cli}.py`):**
   Pure Python stdlib diagnostic comparing classical 4th-order Runge-Kutta (RK4, non-symplectic) against two 2nd-order symplectic integrators (Velocity Verlet and Gauss-Legendre Implicit Midpoint solved to `1e-13` tolerance) on an eccentric Kepler 2-body orbit (`e = 0.6`, exact period `2 * pi`, `H = -0.5`) and a nonlinear pendulum (`q0 = 2.0`, `p0 = 0.0`, exact period via Gauss AGM).
   - On a single orbit, 4th-order RK4 gives lower local return error than both 2nd-order symplectic integrators.
   - Over 50 to 100 orbits, RK4 loses energy and angular momentum monotonically (secular drift slope `-5.495e-05` per unit time and `max |dL| = 6.332e-03` at `dt = 0.08` over 100 Kepler orbits), whereas Velocity Verlet and Implicit Midpoint keep energy error bounded around a constant amplitude and conserve angular momentum to machine precision (`< 1e-14`).

## Architecture, Reproduce, and Scope/Limits

- **Architecture:** Modular Python package (`python/dynamics_gate/{gate,harness,integrators,audit,cli}.py` plus backwards-compatible `python/symplectic_drift.py`) paired with modular React 19 + TypeScript components (`web/src/components/` and `web/src/sim/`). See [ARCHITECTURE.md](ARCHITECTURE.md) for the Mermaid dataflow diagram and extension guide.
- **Reproduce locally:**
  ```bash
  # Python gate, harness, symplectic drift tests, SPDX check, and runnable examples
  pip install -e "./python[dev]"
  python scripts/check_spdx.py
  pytest python/tests -v
  python python/symplectic_drift.py --benchmark all --dt 0.04 --orbits 50 --max-symplectic-energy-drift 0.02 --json
  python examples/01_quickstart.py
  python examples/02_custom_array_audit.py

  # TypeScript inspector tests and production PWA build
  cd web
  npm ci
  npm test
  npm run build
  ```
- **Scope and limits:**
  - `evaluate_capability_gate` uses stratified percentile bootstrap resampling on binary labels (`0`/`1`); continuous regression calibration or survival-time tipping horizons require converting predictions to event-detection scores first.
  - `python/symplectic_drift.py` benchmarks separable Hamiltonian systems `H(q, p) = T(p) + V(q)` (`dq/dt = p`, `dp/dt = f(q)`); non-separable Hamiltonians require full implicit midpoint over `(q, p)` jointly rather than kick-drift-kick Velocity Verlet.
  - The browser 3-bus power grid RK4 solver uses fixed substeps (`dt = 0.0005`) tuned to the Ritchie et al. (2023) parameterization; stiff multi-machine AC transmission networks require implicit DAE solvers.

## Citation & License

Citation metadata is provided in [CITATION.cff](CITATION.cff) (ORCID: `0009-0008-0228-3282`).
Licensed under the Apache License, Version 2.0. See [LICENSE](LICENSE) and [NOTICE](NOTICE).

## Related Verification & Scientific Computing Suites

- **Unified Gates & Visual Debugging:** [invaria](https://github.com/zuhalsicim/invaria) ([Interactive WASM Lab](https://zuhalsicimkaradavut.com/invaria/)) · [physdeck](https://github.com/zuhalsicim/physdeck) ([Live Browser Lab `v1.2.0`](https://zuhalsicimkaradavut.com/physdeck/))
- **Formal Verification (Lean 4 & Safe Rust):** [prob-consistency-guard](https://github.com/zuhalsicim/prob-consistency-guard) · [sql-rewrite-scorecard](https://github.com/zuhalsicim/sql-rewrite-scorecard) ([Interactive SQL 3VL Lab](https://zuhalsicimkaradavut.com/sql-null/)) · [clawvm-lean4-audit](https://github.com/zuhalsicim/clawvm-lean4-audit) · [when-tests-pass](https://github.com/zuhalsicim/when-tests-pass) ([Interactive WASM Mysteries](https://zuhalsicimkaradavut.com/when-tests-pass/)) · [Scientia Finita](https://scientia-finita.github.io)
- **Numerical Reliability & Physics Simulation:** [tunnel-taught](https://github.com/zuhalsicim/tunnel-taught) ([WebGPU Wind Tunnel](https://zuhalsicimkaradavut.com/tunnel-taught/)) · [sciml-precision-audit](https://github.com/zuhalsicim/sciml-precision-audit) · [mixed-precision-stencils](https://github.com/zuhalsicim/mixed-precision-stencils) ([Float32 Microscope](https://zuhalsicimkaradavut.com/float32/)) · [cooling-surrogate](https://github.com/zuhalsicim/cooling-surrogate) · [dynamics-release-gate](https://github.com/zuhalsicim/dynamics-release-gate)
- **Inverse Problems, CompBio & Scientific Imaging:** [differentiable-optics](https://github.com/zuhalsicim/differentiable-optics) · [sparse-tomography-lab](https://github.com/zuhalsicim/sparse-tomography-lab) · [inverse-uq-bench](https://github.com/zuhalsicim/inverse-uq-bench) · [geo-med-vision](https://github.com/zuhalsicim/geo-med-vision) · [esm2-precision-audit](https://github.com/zuhalsicim/esm2-precision-audit)
- **Database Security & Production Verification Gates:** [tenant-guard](https://github.com/zuhalsicim/tenant-guard) · [sim-tools-mcp](https://github.com/zuhalsicim/sim-tools-mcp) · [release-gate](https://github.com/zuhalsicim/release-gate) · [resumable-eval](https://github.com/zuhalsicim/resumable-eval) · [how-many-questions](https://github.com/zuhalsicim/how-many-questions)
