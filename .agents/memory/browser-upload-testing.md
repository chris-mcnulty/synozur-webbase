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

The remote browser's upload restriction is not a restriction on the project's
local Playwright regression runner. Test-owned fixtures with fully intercepted
API responses can verify UI behavior without accessing real storage or sessions.

**Why:** Repeatable confirmation and validation coverage should not depend on
authorizing a remote browser upload or overwriting a development asset.

**How to apply:** Follow the existing isolated browser-test convention for
automatic UI regressions. Describe these as isolated UI checks, not proof of
live sign-in, storage publication, or server authorization; never alter the
remote allowlist or production authentication to make a test pass.
