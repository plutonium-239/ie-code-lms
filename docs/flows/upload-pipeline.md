Explains the file upload pipeline: how presigned S3 URLs are issued, how objects are tagged for cleanup, and how consuming routes promote uploaded objects.

# Overview
Files are uploaded directly to S3 by the client using a presigned PUT URL obtained from `POST /upload`. The backend never handles the binary payload. After upload, the client passes the returned `s3Key` to the consuming route (content create, process create/update, user update), which stores it in a DB row and promotes the object (see Promotion below).

# Object Tagging
Uploaded objects land in S3 tagged `status=unclaimed`. This tag is forced via the signed `x-amz-tagging` header baked into the presigned URL — the client cannot strip or alter it. The tag is the basis for lifecycle cleanup.

# Lifecycle Cleanup
An S3 lifecycle rule on the `uploads/` prefix filters by tag `status=unclaimed` and expires matching objects after 1 day. Objects never promoted (abandoned uploads, or abuse by an authenticated user who never creates the referencing DB row) are deleted automatically. Because S3 lifecycle filters on tag presence (not absence), the model is inverted: the default state is "unclaimed = will expire", and promotion opts the object out of expiration by retagging.

# Promotion
The consuming route — the one that stores the `s3Key` in a DB row — is responsible for promotion. Once the DB row referencing the key is committed, the handler calls `PutObjectTagging` to overwrite the tag with `status=claimed`. Promoted objects are excluded from the lifecycle rule and persist indefinitely.

Consuming routes and their promotion points:
- `POST /content/create` — stores `s3Key` on the `contents` row, promotes after insert.
- `POST /process/create` — stores `bannerImage` / `profilePicture` (derived from `s3Key`) on the `processes` row, promotes after insert.
- `PATCH /process/update/{process_id}` — stores `bannerImage` / `profilePicture` on the `processes` row, promotes after update.
- `PATCH /user/update` — stores `profilePicture` on the `users` row, promotes after update.

# Abuse Prevention
An authenticated user who can request a presigned URL but never promotes the object gets at most ~1 day of free S3 storage per object, bounded by the 200 MB size cap and the lifecycle TTL. S3 lifecycle processing adds up to ~24h of lag, so the practical max age is up to ~48h.
