# Published trip edit cutoff implementation plan

> Execute inline using superpowers:executing-plans. The user approved the 30-minute cutoff and explicit cancellation alternative.

## Approved design

Close route/time editing at or within the configured cutoff before either current or proposed departure, including trips without bookings. Default 30 minutes, typed system setting `tripEditCutoffMinutes` / `trip.edit_cutoff_minutes`. Check database time under the existing trip lock in both preview and commit. Never apply the edit cutoff to cancellation or successful idempotent replays. Existing BOARD cancellation restriction and transactional notifications remain unchanged. Mobile blocks the editor, updates on deadline/foreground without polling, and offers the existing explicit cancellation form. No schema migration, new queue or penalty policy is needed.

## Tasks

- [x] Add failing service regressions for boundary, proposed departure, empty bookings and preview-to-confirm expiry; verify setting validation/default.
- [x] Implement typed setting and transaction-bound checks in preview and change.
- [x] Add a mobile edit-window hook and focused deadline regression; block management/editor UI while keeping explicit cancellation.
- [x] Update settings catalog and durable rules; run focused tests, TypeScript and changed-file lint. Preserve unrelated changes; do not commit or push without authorization.
