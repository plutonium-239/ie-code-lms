# Asset API Routes

Base prefix: `/asset`

---

## `POST /asset/upload`

### Purpose
Issue a presigned S3 PUT URL for direct client-side file upload.

### What the route does
1. Validates the request body.
2. Checks the user is authorized for the requested `useCase` (see `docs/flows/authorization.md`):
   - `course-content`: Trainer or Admin of `processId` in `user_processes`.
   - `process-banner` / `process-profile-picture`: Admin of `processId` in `user_processes`.
   - `user-profile-picture`: at least one `user_processes` row with role `Admin` or `Trainer`.
   - Super admins pass every use case.
4. Rejects the request if the declared `contentLength` exceeds 200 MB.
5. Derives an S3 key and generates a presigned PUT URL with binding conditions.
6. Returns the presigned URL and the S3 key.

### How it does it

#### Request body schema
| Field           | Type                                                                                             | Required | Notes                                                                                                                                                                                                                    |
|:----------------|:-------------------------------------------------------------------------------------------------|:---------|:-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| `filename`      | `string`                                                                                         | Yes      | Original file name. Only the extension is used; the base is discarded in favor of a UUID.                                                                                                                                |
| `contentType`   | `string`                                                                                         | Yes      | MIME type, e.g. `video/mp4`, `image/png`. Bound into the signed URL.                                                                                                                                                     |
| `contentLength` | `integer`                                                                                        | Yes      | Declared file size in bytes (`file.size` client-side). Rejected with 422 if over 200 MB. Bound into the signed URL as the exact `Content-Length`, so S3 rejects uploads whose actual size differs.                       |
| `useCase`       | `enum('course-content' / 'process-banner' / 'process-profile-picture' / 'user-profile-picture')` | Yes      | Determines the permission gate and the S3 key prefix.                                                                                                                                                                    |
| `processId`     | `UUID`                                                                                           | No       | Required for `course-content`, `process-banner` and `process-profile-picture` — the process whose Trainer/Admin gate applies. Ignored for `user-profile-picture`.                                                                                                                        |

#### Database objects touched

**`users` table**
- Query by `id` = authenticated `userId` to read `is_super_admin`.

**`user_processes` table**
- Role checks per use case: `course-content` and `process-banner`/`process-profile-picture` look up the caller's role for `processId`; `user-profile-picture` checks for any `Admin`/`Trainer` row.

No writes are performed against the database by this route. The S3 object is created by the client's PUT to the presigned URL, not by this handler.

#### Data transformations
- S3 key format: `media/uploads/{useCase}/{userId}/{uuid}.{ext}`. `uuid` is a fresh v4 UUID; `ext` is the lowercased substring after the last `.` in `filename` (omitted if `filename` has no extension).
- The presigned PUT URL is signed with conditions: 
   - `Content-Type` bound to the requested `contentType` (S3 rejects mismatches server-side)
   - `Content-Length` bound to the exact declared `contentLength` (max 200 MB; S3 rejects uploads of any other size, so the client cannot lie about the declared size)
   - `Tagging: status=unclaimed` as a signed header (the client cannot strip it and must send `x-amz-tagging`; the object enters S3 already tagged for cleanup).

#### Response contract
- `200 OK` - `{ uploadUrl: string, s3Key: string }` — the presigned URL (short-lived; TTL set by the backend) and the object key.
- `403 Forbidden` - `{ message: string }` — user not authorized for the requested `useCase`.
- `422 Unprocessable Entity` - Zod validation failure, or `{ message: string }` when the declared size exceeds 200 MB.

---
