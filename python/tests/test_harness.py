# Copyright 2026 Zuhal Karadavut
# SPDX-License-Identifier: Apache-2.0

"""Unit tests mirroring dynamics_gate/harness.py."""

from __future__ import annotations

import numpy as np

from dynamics_gate.harness import evaluate_edge_scores, score_causal_edges


def test_score_causal_edges_hierarchical_reduces_deep_ridge_fits() -> None:
    rng = np.random.default_rng(7)
    t_steps, n_nodes, dim = 240, 5, 2
    roots = [np.cumsum(rng.normal(0.0, 1.0, (t_steps, dim)), axis=0) for _ in range(n_nodes)]
    x1 = 0.85 * roots[0] - 0.55 * roots[2] + 0.30 * roots[1]
    series = np.stack([roots[0], x1, roots[2], roots[3], roots[4]], axis=1)
    a_true = np.zeros((n_nodes, n_nodes), dtype=int)
    a_true[0, 1] = 1
    a_true[2, 1] = 1

    dense_scores, dense_calls = score_causal_edges(series, hierarchical=False)
    hier_scores, hier_calls = score_causal_edges(series, hierarchical=True, screen_fraction=0.5)

    assert dense_scores.shape == (n_nodes, n_nodes)
    assert hier_scores.shape == (n_nodes, n_nodes)
    assert np.all(np.diag(dense_scores) == 0.0)
    assert hier_calls < dense_calls
    assert dense_scores[0, 1] > dense_scores[3, 1]
    assert evaluate_edge_scores(a_true, dense_scores) >= 0.85
    assert evaluate_edge_scores(a_true, hier_scores) >= 0.85


def test_score_causal_edges_handles_constant_node_without_nan() -> None:
    rng = np.random.default_rng(11)
    series = np.cumsum(rng.normal(0.0, 1.0, (60, 4, 2)), axis=0)
    series[:, 3, :] = 5.0
    scores, calls = score_causal_edges(series, hierarchical=False)
    assert calls > 0
    assert np.all(np.isfinite(scores))
