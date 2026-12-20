# dynamics-release-gate

A calibrated three-state capability release gate (`SHIP`, `HOLD`, `INSUFFICIENT_POWER`) and interactive diagnostics inspector for dynamical systems benchmarks, built on `kausable/CausalDynamics` and `juannat7/tipbox`.

Live inspector: https://zuhalsicimkaradavut.com/dynamics-release-gate/ · Mirror: https://huggingface.co/spaces/ZuhalSicim/dynamics-release-gate

## What it includes

1. **Live in-browser Ritchie et al. (2023) 3-bus power grid simulator:**
   Pure TypeScript RK4 solver mirroring `tipbox/rate/power_grid.py` ([juannat7/tipbox#26](https://github.com/juannat7/tipbox/pull/26)) bit-for-bit. Drag reactive demand surge `Q_shift` (static fold at `5.34 p.u.`), ramp rate `r`, and noise live in the browser to cross the rate-induced blackout boundary while watching linearly detrended rolling AR1 and variance traces update in real time.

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
   * Clean deterministic ODE (`noise=0.0`): `0.508-0.584` (`HOLD`) across budgets due to deterministic attractor collinearity.
   * Noisy SDE (`noise=0.25`): stochastic excitation lifts dense discovery to `0.829 [0.780, 0.878]` (`SHIP`) at `T=50` and `0.795 [0.743, 0.846]` (`SHIP`) at `T=100`, while hierarchical screening cuts deep fits by `37.5%` (`0.727` at `T=50`, `0.712` at `T=250-500`).
   * Confounder-drop axis impact (12 confounded 8-node SCMs, `T=500`): dropping the true common cause (`out-degree >= 2`) gives observable-subgraph AUROC `0.548 [0.480, 0.622]` (`HOLD`), whereas dropping the sink/collider (`in-degree >= 2`, as `process_confounders` currently does on coupled SCMs) inflates AUROC by `+0.153` to `0.701 [0.646, 0.758]` with non-overlapping 95% confidence intervals.

4. **CausalDynamics structural and numerical audit:**
   * `solve_random_systems` alignment (`src/causaldynamics/systems.py`): before [kausable/CausalDynamics#7](https://github.com/kausable/CausalDynamics/pull/7), selected attractors were skipped in favor of fallback systems, mismatching the ground-truth Jacobian adjacency matrix on 93.0% of 200 random 3D draws (mean SHD 3.03/9). Fixed in PR #7 (0% mismatch, 17/17 tests passing).
   * `propagate_mlp(standardize=True)` zero-variance `NaN`: dividing by `sqrt(res_var)` without a variance floor produces `0/0` NaNs in 1.5% of mixed-activation 5-node SCMs (5.0% under ReLU-only) and 100% of non-root nodes in `initialize_x(..., standardize=True)`.
   * `process_confounders` axis convention (`src/causaldynamics/utils.py`): summing over `in_dim` counts children on simple Jacobian systems (`j -> i`) but counts parents on coupled SCMs (`i -> j`), dropping the sink/collider node (`node 0`) instead of the confounder on canonical 3-node and 4-node confounded graphs.
   * `float32` trajectory truncation (`src/causaldynamics/systems.py`): benign null result across 5 chaotic attractors (relative L2 error 2.2e-8 to 2.6e-8, max lag-1 cross-correlation shift <= 1.1e-8).

5. **Symplectic vs RK4 Energy-Drift Diagnostic (`python/symplectic_drift.py`):**
   Pure Python stdlib diagnostic comparing classical 4th-order Runge-Kutta (RK4, non-symplectic) against two 2nd-order symplectic integrators (Velocity Verlet and Gauss-Legendre Implicit Midpoint solved to `1e-13` tolerance) on an eccentric Kepler 2-body orbit (`e = 0.6`, exact period `2 * pi`, `H = -0.5`) and a nonlinear pendulum (`q0 = 2.0`, `p0 = 0.0`, exact period via Gauss AGM).
   * On a single orbit, 4th-order RK4 gives lower local return error than both 2nd-order symplectic integrators.
   * Over 50 to 100 orbits, RK4 loses energy and angular momentum monotonically (secular drift slope `-5.495e-05` per unit time and `max |dL| = 6.332e-03` at `dt = 0.08` over 100 Kepler orbits), whereas Velocity Verlet and Implicit Midpoint keep energy error bounded around a constant amplitude and conserve angular momentum to machine precision (`< 1e-14`).

## Run locally

```bash
# Python gate, harness, and symplectic drift tests
pip install -e "./python[dev]" && pytest python/tests -v

# Symplectic vs RK4 energy-drift CLI gate (pure Python stdlib)
python python/symplectic_drift.py --benchmark all --dt 0.04 --orbits 50 --max-symplectic-energy-drift 0.02 --json

# TypeScript inspector tests and build
cd web && npm ci && npm test && npm run build
```

## Related Verification & Scientific Computing Suites

- **Formal Verification (Lean 4 & Safe Rust):** [prob-consistency-guard](https://github.com/zuhalsicim/prob-consistency-guard) · [sql-rewrite-scorecard](https://github.com/zuhalsicim/sql-rewrite-scorecard) ([Interactive SQL 3VL Lab](https://zuhalsicimkaradavut.com/sql-null/)) · [clawvm-lean4-audit](https://github.com/zuhalsicim/clawvm-lean4-audit) · [when-tests-pass](https://github.com/zuhalsicim/when-tests-pass) ([Interactive WASM Mysteries](https://zuhalsicimkaradavut.com/when-tests-pass/)) · [Scientia Finita](https://scientia-finita.github.io)
- **Numerical Reliability & Physics Simulation:** [tunnel-taught](https://github.com/zuhalsicim/tunnel-taught) ([WebGPU Wind Tunnel](https://zuhalsicimkaradavut.com/tunnel-taught/)) · [sciml-precision-audit](https://github.com/zuhalsicim/sciml-precision-audit) · [mixed-precision-stencils](https://github.com/zuhalsicim/mixed-precision-stencils) ([Float32 Microscope](https://zuhalsicimkaradavut.com/float32/)) · [cooling-surrogate](https://github.com/zuhalsicim/cooling-surrogate) · [dynamics-release-gate](https://github.com/zuhalsicim/dynamics-release-gate)
- **Inverse Problems, CompBio & Scientific Imaging:** [differentiable-optics](https://github.com/zuhalsicim/differentiable-optics) · [sparse-tomography-lab](https://github.com/zuhalsicim/sparse-tomography-lab) · [inverse-uq-bench](https://github.com/zuhalsicim/inverse-uq-bench) · [geo-med-vision](https://github.com/zuhalsicim/geo-med-vision) · [esm2-precision-audit](https://github.com/zuhalsicim/esm2-precision-audit)
- **Database Security & Production Verification Gates:** [tenant-guard](https://github.com/zuhalsicim/tenant-guard) · [sim-tools-mcp](https://github.com/zuhalsicim/sim-tools-mcp) · [release-gate](https://github.com/zuhalsicim/release-gate) · [resumable-eval](https://github.com/zuhalsicim/resumable-eval) · [how-many-questions](https://github.com/zuhalsicim/how-many-questions)
