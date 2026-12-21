# Copyright 2026 Zuhal Karadavut
# SPDX-License-Identifier: Apache-2.0

"""Unit tests mirroring dynamics_gate/cli.py."""

from __future__ import annotations

import json

import pytest

from dynamics_gate.cli import main


def test_cli_main_in_process_text_and_json_modes(capsys: pytest.CaptureFixture[str]) -> None:
    rc_text = main(["--benchmark", "pendulum", "--dt", "0.06", "--orbits", "10"])
    out_text = capsys.readouterr().out
    assert rc_text == 0
    assert "Overall symplectic drift gate: PASS" in out_text

    rc_json = main(["--benchmark", "kepler", "--dt", "0.05", "--orbits", "10", "--json"])
    payload = json.loads(capsys.readouterr().out)
    assert rc_json == 0
    assert payload["passed"] is True
    assert "kepler" in payload["benchmarks"]
