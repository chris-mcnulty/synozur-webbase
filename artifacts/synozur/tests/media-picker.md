# Older-image picker browser regression

```sh
E2E_BASE_URL=http://localhost:80 pnpm --filter @workspace/synozur run test:media-picker
pnpm --filter @workspace/synozur run test:picker-media
```

Run the managed Synozur web workflow first. No API server, database, storage,
credentials or user uploads are required. The isolated config uses the workspace
Chromium when available; otherwise install Playwright Chromium or supply
`PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH`, as for the asset-replacement suite.

## What it checks

- Real event editor, MediaPickerModal, picker adapter and React Query; a fictional
  authorized admin session is supplied through intercepted API responses.
- Search the saved title “New York City skyline at dusk”, not its stock filename;
  select the older asset and verify the caller previews the exact original URL,
  including its query string.
- Reopen without navigating, search again and find exactly one canonical media
  entry, select again without another promotion, and verify a real UUID and null
  legacy integer in the caller's intercepted save payload.
- Use the visible Locations, Studio, Uncategorized and All categories controls,
  including combined search/category filtering and an empty result.
- Load a second page after 100 newer images, preserve those entries without
  duplicates, show the older image, exhaust pagination, then reset with a filter.

## Isolation

All `/api/` calls are fulfilled locally, including preview image bytes, the
legacy-to-media selection and the event save. Unexpected mutations fail the
test; service workers are blocked. Every test gets fresh in-memory records.
The fixtures neither sign in to the server nor change authentication, production
content, development records or storage. They are test-owned metadata and image
bytes, not copied user uploads. These checks verify signed-in UI behavior under
an authorized fixture, not live identity-provider or backend authorization.
Backend and adapter suites separately cover data merging and conversion rules.
