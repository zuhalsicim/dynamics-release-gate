# dynamics-release-gate

A calibrated three-state capability release gate (`SHIP`, `HOLD`, `INSUFFICIENT_POWER`) for dynamical systems benchmarks, built on `kausable/CausalDynamics` and `juannat7/tipbox`.

Live inspector: https://zuhalsicimkaradavut.com/dynamics-release-gate/

## What it checks

1. **TipBox early-warning capability gate (250 JAX trajectories across 5 systems):**
   Evaluates `rolling_variance`, `rolling_ar1`, `rolling_acf`, and `rolling_skewness` (linear detrending, Kendall tau-b trend score) across `b_harvesting`, `b_amoc`, `r_saddle_node`, `r_amoc`, and `r_power_grid` (Ritchie et al. 2023 3-bus power grid voltage collapse, implemented in [juannat7/tipbox#26](https://github.com/juannat7/tipbox/pull/26)). Uses stratified 1,000-draw percentile bootstrap confidence intervals so the gate outputs `SHIP` only when the lower 95% bound clears the bar, `HOLD` when the upper bound stays below the bar or missing/NaN rates exceed budget, and `INSUFFICIENT_POWER` when sample size cannot separate the two.

   | System | Regime | variance | ar1 | acf | skewness |
   | :--- | :--- | :--- | :--- | :--- | :--- |
   | `b_harvesting` | bifurcation | 1.000 (`SHIP`) | 0.867 (`SHIP`) | 1.000 (`SHIP`) | 0.174 (`HOLD`) |
   | `b_amoc` | bifurcation | 0.994 (`SHIP`) | 0.798 (`INSUFFICIENT_POWER`) | 0.805 (`INSUFFICIENT_POWER`) | 0.146 (`HOLD`) |
   | `r_saddle_node` | rate | 0.822 (`INSUFFICIENT_POWER`) | 0.901 (`SHIP`) | 0.797 (`INSUFFICIENT_POWER`) | 0.950 (`SHIP`) |
   | `r_amoc` | rate | 1.000 (`SHIP`) | 1.000 (`SHIP`) | 1.000 (`SHIP`) | 0.000 (`HOLD`) |
   | `r_power_grid` | rate | 0.000 (`HOLD`) | 0.942 (`SHIP`) | 0.088 (`HOLD`) | 0.016 (`HOLD`) |

2. **CausalDynamics structural and numerical audit:**
   * `solve_random_systems` alignment (`src/causaldynamics/systems.py`): before [kausable/CausalDynamics#7](https://github.com/kausable/CausalDynamics/pull/7), selected attractors were skipped in favor of fallback systems, mismatching the ground-truth Jacobian adjacency matrix on 93.0% of 200 random 3D draws (mean SHD 3.03/9). Fixed in PR #7 (0% mismatch, 17/17 tests passing).
   * `propagate_mlp(standardize=True)` zero-variance `NaN`: dividing by `sqrt(res_var)` without a variance floor produces `0/0` NaNs in 1.5% of mixed-activation 5-node SCMs (5.0% under ReLU-only) and 100% of non-root nodes in `initialize_x(..., standardize=True)`.
   * `process_confounders` axis convention (`src/causaldynamics/utils.py`): summing over `in_dim` counts children on simple Jacobian systems (`j -> i`) but counts parents on coupled SCMs (`i -> j`), dropping the sink/collider node (`node 0`) instead of the confounder on canonical 3-node and 4-node confounded graphs.
   * `float32` trajectory truncation (`src/causaldynamics/systems.py`): benign null result across 5 chaotic attractors (relative L2 error 2.2e-8 to 2.6e-8, max lag-1 cross-correlation shift <= 1.1e-8).

## Run locally

```bash
# Python gate tests
cd python && pip install -e ".[dev]" && pytest

# TypeScript inspector tests and build
cd web && npm ci && npm test && npm run build
```
