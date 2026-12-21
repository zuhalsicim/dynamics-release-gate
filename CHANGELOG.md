# Changelog

All notable changes to `dynamics-release-gate` are documented in this file.

## [Unreleased]

### Added
- Split `python/symplectic_drift.py` into pure-stdlib `dynamics_gate/{integrators,audit,cli}.py` submodules with 1:1 tests (`test_integrators.py`, `test_audit.py`, `test_cli.py`, `test_harness.py`) while keeping `python/symplectic_drift.py` as a backwards-compatible entrypoint.
- Modularized the React inspector into `web/src/components/{Header,GateControls,DriftChart,PhasePortraitCanvas,GridTelemetryCanvas}.tsx` and `web/src/sim/{gateLogic,powerGridRk4,symplecticDrift,gridGamePhysics}.ts` with component and simulation unit tests.
- Added runnable `examples/01_quickstart.py` and `examples/02_custom_array_audit.py` verified in CI.
- Added `NOTICE`, 2-line Apache-2.0 SPDX headers enforced by `scripts/check_spdx.py`, `ARCHITECTURE.md`, `CONTRIBUTING.md`, `SECURITY.md`, `CITATION.cff`, `.typos.toml`, `.github/pull_request_template.md`, SHA-pinned GitHub Actions, and `zizmor` workflow security auditing.

## [1.2.0] - 2026-12-20

### Added
- Real-time interactive 3-bus RK4 Grid Operator game (`GridDispatchGame`), symplectic vs RK4 Hamiltonian energy-drift lab, pre-collapse variance normalization fix, and offline PWA support.
