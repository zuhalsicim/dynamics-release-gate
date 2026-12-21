# Copyright 2026 Zuhal Karadavut
# SPDX-License-Identifier: Apache-2.0

"""Unit tests mirroring dynamics_gate/audit.py."""

from __future__ import annotations

import pytest

from dynamics_gate.audit import evaluate_integrator, format_text_report, run_suite
from dynamics_gate.integrators import make_kepler_system


def test_run_suite_and_format_text_report_structure() -> None:
    suite = run_suite("pendulum", dt=0.06, orbits=15, max_symplectic_energy_drift=0.02)
    assert suite["passed"] is True
    assert list(suite["benchmarks"].keys()) == ["pendulum"]
    rendered = format_text_report(suite)
    assert "[PASS] pendulum:" in rendered
    assert "Overall symplectic drift gate: PASS" in rendered


def test_evaluate_integrator_rejects_unknown_name() -> None:
    kepler = make_kepler_system(0.3)
    with pytest.raises(ValueError, match="Unknown integrator"):
        evaluate_integrator(
            kepler,
            "leapfrog_unknown",
            dt=0.05,
            orbits=5,
            max_symplectic_energy_drift=0.05,
        )
