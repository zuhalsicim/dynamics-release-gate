# Security Policy

## Supported Versions

Security fixes are applied to the latest release on the `main` branch (`1.2.x`).

| Version | Supported |
| :--- | :--- |
| `1.2.x` | Yes |
| `< 1.2.0` | No |

## Reporting a Vulnerability

Please report security vulnerabilities privately rather than opening a public issue:

- Use GitHub Private Vulnerability Reporting at `https://github.com/zuhalsicim/dynamics-release-gate/security/advisories/new`, or
- Email `sicimzuhal@gmail.com` with reproduction steps, affected files, and impact details.

You can expect an acknowledgment within 72 hours and a coordinated fix once verified.

## Security Design Notes

- The web inspector (`web/`) is a static client-side application with zero runtime server endpoints or credential storage; saved Grid Operator level stars use `window.localStorage` with strict numeric validation.
- All GitHub Actions workflows pin third-party actions to full commit SHAs, disable persisted checkout credentials, scope `pages: write` and `id-token: write` strictly to the deployment job, and are audited in CI with `zizmor`.
