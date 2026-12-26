# Security policy

## Supported versions

| Version | Supported |
|---|---|
| 0.1.x | Yes |

## Reporting a vulnerability

Please report security issues privately to [info@wisenitsolutions.com](mailto:info@wisenitsolutions.com), not in a public issue. Include the version, a description and, if possible, a minimal reproduction. We aim to acknowledge reports within five working days.

## Scope and design

wisen-ngsignalguard is a development tool. It:

- sends nothing and contains no network or storage code;
- never records state values, and redacts property names that look sensitive;
- is disabled in production builds unless `productionEnabled: true` is set;
- keeps diagnostics in memory, per application and limited in number;
- ignores `__proto__`, `constructor` and `prototype` keys in `patchSignal()`.

Redaction is based on patterns; see [docs/privacy.md](docs/privacy.md). Check exported diagnostics before you share them.

The guard modes and `immutableSignal()` prevent mistakes. They are not a security boundary against malicious code running in the same page.
