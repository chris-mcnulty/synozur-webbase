---
name: Browser file-upload testing limits
description: Generated test fixtures may be blocked by the testing browser's upload allowlist.
---

Browser file selection can require an uploadAllowlist entry for the exact file
path and development origin, even after a tester signs in successfully.
Programmatically generated fixtures are not automatically authorized.

**Why:** A signed-in asset-replacement check could exercise real API uploads and
downloads, but the browser would not select the generated PDF fixtures.

**How to apply:** Use authorized fixtures for file-picker tests. Do not bypass
the allowlist or app authentication. If it blocks the browser journey, distinguish
API verification from unverified confirmation/cancel/toast behavior in the report.
