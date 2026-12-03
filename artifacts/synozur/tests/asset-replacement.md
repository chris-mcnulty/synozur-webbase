# File replacement regression checks

```sh
pnpm --filter @workspace/api-server run test:asset-replacement
E2E_BASE_URL=http://localhost:80 pnpm --filter @workspace/synozur run test:asset-replacement
```

The browser command needs the managed Synozur web workflow running, but no API
server, database, credentials, or real storage. Outside Replit, install Chromium
with `pnpm --filter @workspace/synozur exec playwright install chromium`.
`PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` can select an existing browser.
Both commands are registered as automatic project validations.

## Coverage

- Media and legacy PDF selection, confirmation contents, Cancel without a write,
  selecting the same file again, and exactly one binary PUT on confirmation.
- File name/type headers and exact uploaded bytes; stable URL, title, tags,
  category and identity.
- Success toast, closed dialogs, list refetch, fresh metadata on reopening
  without navigation, and metadata after a full reload.
- Empty, non-PDF, wrong-MIME and over-50-MB validation toasts without a request.
- Server validation errors, non-JSON 413/500 responses, unchanged metadata on
  failure, and retrying the selected file.
- Disabled confirmation/Cancel and blocked Escape during upload.
- Image dimensions, byte size, versioned thumbnail/detail image URLs, stable
  download URL, and disabling replacement while title edits are unsaved.

## Isolation and upload fixtures

This follows `booking-share-image.spec.ts`: real page, component, file chooser,
dialogs, toasts and React Query, with per-test API responses (including a
fictional authorized session). All API calls are intercepted and unexpected
writes fail; service workers are blocked so they cannot escape interception.
No real authentication settings, sessions, stored files or production data are
changed. This is an isolated UI regression suite, not a live sign-in/storage test.

The test-owned PDF/PNG buffers are supplied through Playwright's file-chooser
fixture API. The oversized-file case uses a disposable sparse file in the
ignored test-output directory, because Playwright limits buffer uploads to 50 MB.
These fixtures do not read user uploads or require modifications to the
remote testing browser's filesystem upload allowlist. Invalid payloads are
deliberate validation fixtures, including files the chooser's `accept` hint would
normally hide. The API unit suite separately verifies decoded bytes, PDF
signatures, size/type validation, atomic publish and cleanup behavior.
