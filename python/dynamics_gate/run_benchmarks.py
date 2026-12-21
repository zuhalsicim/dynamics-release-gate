# Copyright 2026 Zuhal Karadavut
# SPDX-License-Identifier: Apache-2.0

"""Generate real benchmark data for dynamics-release-gate from TipBox and CausalDynamics."""

from __future__ import annotations

import json
import sys
from pathlib import Path

import jax
import numpy as np

from dynamics_gate.gate import GatePolicy, evaluate_capability_gate
from dynamics_gate.harness import run_causaldynamics_harness

# Optional local paths for TipBox (with r_power_grid PR #26)
TIPBOX_ROOT = Path(r"C:\Users\nuba\.gemini\antigravity\scratch\tipbox_audit")
if TIPBOX_ROOT.exists() and str(TIPBOX_ROOT) not in sys.path:
    sys.path.insert(0, str(TIPBOX_ROOT))

import tipbox  # noqa: E402
from tipbox import indicators, metrics  # noqa: E402

SYSTEM_SPECS = [
    {
        "id": "b_harvesting",
        "label": "May Harvesting (Fold)",
        "regime": "bifurcation",
        "observable": "biomass",
        "source": "May (1977)",
        "context_samples": 300,
        "buffer_samples": 300,
        "sigma_tilde": 0.02,
    },
    {
        "id": "b_amoc",
        "label": "AMOC 2-Box (Fold)",
        "regime": "bifurcation",
        "observable": "amoc_strength (Sv)",
        "source": "Alkhayuon et al. (2019)",
        "context_samples": 200,
        "buffer_samples": 200,
        "sigma_tilde": 0.05,
    },
    {
        "id": "r_saddle_node",
        "label": "Saddle-Node (Rate)",
        "regime": "rate",
        "observable": "state x",
        "source": "Ashwin et al. (2012)",
        "context_samples": 300,
        "buffer_samples": 300,
        "sigma_tilde": 0.01,
    },
    {
        "id": "r_amoc",
        "label": "AMOC 2-Box (Rate)",
        "regime": "rate",
        "observable": "amoc_strength (Sv)",
        "source": "Ritchie et al. (2023)",
        "context_samples": 250,
        "buffer_samples": 250,
        "sigma_tilde": 0.05,
    },
    {
        "id": "r_power_grid",
        "label": "3-Bus Power Grid (Rate)",
        "regime": "rate",
        "observable": "load_voltage (p.u.)",
        "source": "Ritchie et al. (2023), TipBox PR #26",
        "context_samples": 300,
        "buffer_samples": 300,
        "sigma_tilde": 0.01,
    },
]


def _extract_scalar(traj: np.ndarray) -> np.ndarray:
    arr = np.asarray(traj, dtype=float)
    if arr.ndim == 2:
        return arr[:, 0]
    return arr


def _downsample_xy(t: np.ndarray, y: np.ndarray, max_points: int = 120) -> list[list[float]]:
    t_arr = np.asarray(t, dtype=float)
    y_arr = _extract_scalar(y)
    if t_arr.size <= max_points:
        idx = np.arange(t_arr.size)
    else:
        idx = np.linspace(0, t_arr.size - 1, max_points).astype(int)
    return [[round(float(t_arr[i]), 5), round(float(y_arr[i]), 5)] for i in idx]


def _downsample_roc(fpr: np.ndarray, tpr: np.ndarray, max_points: int = 40) -> list[list[float]]:
    if fpr.size == 0:
        return []
    if fpr.size <= max_points:
        idx = np.arange(fpr.size)
    else:
        idx = np.linspace(0, fpr.size - 1, max_points).astype(int)
    return [[round(float(fpr[i]), 4), round(float(tpr[i]), 4)] for i in idx]


def run_tipbox_suite(n_per_class: int = 25) -> list[dict]:
    policy = GatePolicy(min_auroc=0.70, max_ci_half_width=0.15, n_bootstrap=1000, seed=42)
    out = []

    for sys_idx, spec in enumerate(SYSTEM_SPECS):
        sys_id = spec["id"]
        y_true = []
        ind_series: dict[str, list[np.ndarray]] = {
            "variance": [],
            "ar1": [],
            "acf": [],
            "skewness": [],
        }
        sample_forced = None
        sample_null = None

        base_key = jax.random.PRNGKey(1000 + sys_idx * 100)
        for label_val, is_null in [(1, False), (0, True)]:
            for k in range(n_per_class):
                key = jax.random.fold_in(base_key, label_val * 1000 + k)
                full, seg, _info = tipbox.generate.generate(
                    key,
                    tipping_type=sys_id,
                    null_simulation=is_null,
                    context_samples=spec["context_samples"],
                    excluded_samples=1,
                    buffer_samples=spec["buffer_samples"],
                    sigma_tilde=spec["sigma_tilde"],
                    max_attempts=40,
                )
                scalar_seg = _extract_scalar(seg.trajectory)
                y_true.append(label_val)
                ind_series["variance"].append(
                    indicators.rolling_variance(scalar_seg, window=0.5, detrend="linear")
                )
                ind_series["ar1"].append(
                    indicators.rolling_ar1(scalar_seg, window=0.5, detrend="linear")
                )
                ind_series["acf"].append(
                    indicators.rolling_acf(scalar_seg, window=0.5, detrend="linear")
                )
                ind_series["skewness"].append(
                    indicators.rolling_skewness(scalar_seg, window=0.5, detrend="linear")
                )

                if k == 0 and not is_null:
                    sample_forced = {
                        "full": _downsample_xy(full.time, full.trajectory),
                        "forcing": _downsample_xy(full.time, full.param_values),
                        "segment": _downsample_xy(seg.time, seg.trajectory),
                    }
                if k == 0 and is_null:
                    sample_null = {
                        "full": _downsample_xy(full.time, full.trajectory),
                        "forcing": _downsample_xy(full.time, full.param_values),
                        "segment": _downsample_xy(seg.time, seg.trajectory),
                    }

        y_arr = np.asarray(y_true, dtype=int)
        roc_res = metrics.ensemble_roc(y_arr, ind_series)
        indicator_reports = {}
        for ind_name, scores in roc_res.scores.items():
            decision = evaluate_capability_gate(y_arr, scores, policy)
            curve = roc_res.curves[ind_name]
            indicator_reports[ind_name] = {
                **decision.to_dict(),
                "roc": _downsample_roc(curve.fpr, curve.tpr),
                "scores": [
                    None if not np.isfinite(v) else round(float(v), 5) for v in scores
                ],
            }

        out.append(
            {
                **spec,
                "n_per_class": n_per_class,
                "y_true": y_arr.tolist(),
                "indicators": indicator_reports,
                "sample_forced": sample_forced,
                "sample_null": sample_null,
            }
        )
        best = max(
            indicator_reports.items(),
            key=lambda kv: -1.0 if not np.isfinite(kv[1]["auroc"]) else kv[1]["auroc"],
        )
        print(
            f"[TipBox] {sys_id:15s} ({spec['regime']:11s}) best={best[0]:8s} "
            f"AUROC={best[1]['auroc']:.3f} [{best[1]['ci_low']:.3f}, {best[1]['ci_high']:.3f}] -> {best[1]['verdict']}"
        )

    return out


def build_full_report() -> dict:
    audit_json_path = Path(
        r"C:\Users\nuba\.gemini\antigravity\brain\d402860e-4594-417d-89e6-9159563d9dd1\scratch\causaldynamics_audit_results.json"
    )
    cd_raw = json.loads(audit_json_path.read_text(encoding="utf-8"))

    causal_checks = [
        {
            "id": "solve_random_systems_alignment",
            "title": "solve_random_systems ground-truth alignment",
            "module": "src/causaldynamics/systems.py:328-369",
            "pr": "https://github.com/kausable/CausalDynamics/pull/7",
            "verdict_before": "HOLD",
            "verdict_after": "SHIP",
            "metric_label": "Wrong ground-truth graph rate (200 3D draws)",
            "value_before": (
                f"{cd_raw['audit_1_pre_pr7_mismatch']['wrong_ground_truth_graph_rate'] * 100:.1f}% "
                f"(mean SHD {cd_raw['audit_1_pre_pr7_mismatch']['mean_edge_shd_out_of_9']:.2f}/9)"
            ),
            "value_after": "0.0% (5/5 exact dysts match; 17/17 tests)",
            "summary": (
                "Selected models were instantiated and never called; every trajectory came from a "
                "fallback attractor explicitly excluding selected_systems[i], corrupting Jacobian "
                "adjacency ground truth."
            ),
        },
        {
            "id": "standardize_dead_relu_nan",
            "title": "propagate_mlp(standardize=True) zero-variance NaN",
            "module": "src/causaldynamics/mlp.py:112-117 & initialization.py:165-170",
            "pr": None,
            "verdict_before": "HOLD",
            "verdict_after": "HOLD",
            "metric_label": "Graphs with NaN under mixed / ReLU activations (200 SCMs)",
            "value_before": (
                f"{cd_raw['audit_2_standardize_nan_rate']['propagate_mlp_standardize_mixed_nan_rate'] * 100:.1f}% "
                "mixed / "
                f"{cd_raw['audit_2_standardize_nan_rate']['propagate_mlp_standardize_relu_nan_rate'] * 100:.1f}% "
                "ReLU (100% non-root in initialize_x)"
            ),
            "value_after": "Open (eval.py masks NaN to 0 via nan_to_num)",
            "summary": (
                "Dividing by sqrt(res_var) without a variance floor turns dead-ReLU outputs into "
                "0/0 NaNs that infect 33.3% of downstream nodes on average when triggered."
            ),
        },
        {
            "id": "process_confounders_axis",
            "title": "process_confounders axis convention on coupled SCMs",
            "module": "src/causaldynamics/utils.py:135,171",
            "pr": None,
            "verdict_before": "HOLD",
            "verdict_after": "HOLD",
            "metric_label": "Dropped node on canonical 4-node confounded DAG (3->1->0, 3->2->0)",
            "value_before": (
                f"Dropped node {cd_raw['audit_3_confounder_axis_convention']['coupled_4node_dropped_node'][0]} "
                "(sink/collider) instead of node "
                f"{cd_raw['audit_3_confounder_axis_convention']['coupled_4node_true_confounder']} (confounder)"
            ),
            "value_after": "Open (simple systems j->i pass; coupled i->j inverted)",
            "summary": (
                "Summing over in_dim counts children for Jacobian matrices (j->i) but counts "
                "parents for coupled SCMs (i->j), dropping the collider/sink instead of the "
                "unobserved confounder."
            ),
        },
        {
            "id": "float32_trajectory_truncation",
            "title": "Post-solve float32 trajectory storage",
            "module": "src/causaldynamics/systems.py:243,363",
            "pr": None,
            "verdict_before": "SHIP",
            "verdict_after": "SHIP",
            "metric_label": "Relative L2 truncation error across 5 chaotic attractors",
            "value_before": "2.2e-8 to 2.6e-8 (max lag-1 corr shift <= 1.1e-8)",
            "value_after": "Benign (null finding confirmed)",
            "summary": (
                "Unlike large-background climate stencils, zero-centered chaotic attractors keep "
                "full lag-1 correlation accuracy after float64-to-float32 conversion."
            ),
        },
    ]

    tipbox_systems = run_tipbox_suite(n_per_class=25)
    harness_report = run_causaldynamics_harness(n_systems=12)
    return {
        "generated_at": "2026-12-08",
        "default_policy": GatePolicy().to_dict() if hasattr(GatePolicy(), "to_dict") else {
            "min_auroc": 0.70,
            "max_ci_half_width": 0.15,
            "max_missing_rate": 0.05,
        },
        "upstream_prs": [
            {
                "repo": "kausable/CausalDynamics",
                "number": 7,
                "url": "https://github.com/kausable/CausalDynamics/pull/7",
                "title": "Fix solve_random_systems to integrate selected models and return matching system names",
            },
            {
                "repo": "juannat7/tipbox",
                "number": 26,
                "url": "https://github.com/juannat7/tipbox/pull/26",
                "title": "Add Ritchie 2023 3-bus power grid rate-induced tipping model (r_power_grid)",
            },
        ],
        "causaldynamics_checks": causal_checks,
        "causaldynamics_raw": cd_raw,
        "causaldynamics_harness": harness_report,
        "tipbox_systems": tipbox_systems,
    }


def _clean_json(obj):
    if isinstance(obj, float):
        return obj if np.isfinite(obj) else None
    if isinstance(obj, dict):
        return {k: _clean_json(v) for k, v in obj.items()}
    if isinstance(obj, list):
        return [_clean_json(v) for v in obj]
    return obj


if __name__ == "__main__":
    report = _clean_json(build_full_report())
    out_file = (
        Path(__file__).resolve().parents[2] / "web" / "src" / "data" / "gate_report.json"
    )
    out_file.parent.mkdir(parents=True, exist_ok=True)
    out_file.write_text(
        json.dumps(report, indent=2, allow_nan=False) + "\n", encoding="utf-8"
    )
    print(f"Wrote {out_file} ({out_file.stat().st_size} bytes)")
