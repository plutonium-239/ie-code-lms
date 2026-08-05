# Asset API Routes

Base prefix: `/asset`

---

## `POST /asset/upload`

### Purpose
Issue a presigned S3 PUT URL for direct client-side file upload.

### What the route does
1. Validates the request body.
2. Loads the authenticated user's `permissions` (and, depending on `useCase`, their `user_processes` roles).
3. Checks the user is authorized for the requested `useCase`:
   - `course-content`: `permissions` includes `Add Content` or `All`.
   - `process-banner` / `process-profile-picture`: `processId` provided — user has role `Admin` in `user_processes` for that process; `processId` absent — `permissions` includes `All`.
   - `user-profile-picture`: `permissions` includes `All`, or has at least one `user_processes` row with role `Admin` or `Trainer`.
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
| `processId`     | `UUID`                                                                                           | No       | Only used for `process-banner` / `process-profile-picture`. When provided, the user must be an admin of that process. When omitted, the user must have `All` permission (new-process case). Ignored for other use cases. |

#### Database objects touched

**`users` table**
- Query by `id` = authenticated `userId` to read `permissions`.

**`user_processes` table**
- For `process-banner` / `process-profile-picture` with `processId` provided: query by `userId` = authenticated `userId`, `processId` = request `processId`, `role` = `Admin` to confirm the user is an admin of that process.
- For `user-profile-picture`: query by `userId` = authenticated `userId`, `role` IN (`Admin`, `Trainer`) to confirm the user is an admin or trainer of at least one process.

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
