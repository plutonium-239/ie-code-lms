# Process API Routes

Base prefix: `/v1/process`

---

## `POST /v1/process/create`

### Purpose
Create a new training process.

### What the route does
1. Validates the request body.
2. Generates a unique `code` for the process from its name.
3. Inserts a new row into `processes`.
4. Promotes any uploaded S3 objects (retags `status=unclaimed` → `status=claimed`).
5. Returns the created process object.

### How it does it

#### Request body schema
| Field             | Type            | Required | Notes                                  |
|:------------------|:----------------|:---------|:---------------------------------------|
| `name`            | `string`        | Yes      | Process display name.                  |
| `description`     | `string`        | Yes      | Process description.                   |
| `metaDescription` | `string / null` | Yes      | Can be `null`. Short meta description. |
| `lineOfBusiness`  | `string[]`      | Yes      | Array of business line names.          |
| `maxTrainees`     | `integer`       | Yes      | Maximum number of trainees allowed.    |
| `profilePicture`  | `string / null` | Yes      | S3 key of the process profile image.   |
| `bannerImage`     | `string / null` | Yes      | S3 key of the process banner image.    |

#### Database objects touched

**`processes` table**
- Insert a single row with:
  - `id`: auto-generated UUID.
  - `name`, `description`, `meta_description`, `line_of_business`, `max_trainees`, `profile_picture`, `banner_image`: from request.
  - `code`: generated server-side. Must be unique (`processes_code_key`), not null, max 50 characters.
  - `status`: defaults to `"Active"` via `process_status_enum`.
  - `created_by`: set from the authenticated user context.

#### Data transformations
- `code` generation: derived automatically from the process name (e.g., slugified name plus a random suffix) and checked for uniqueness against the existing `processes.code` values before insert. Must not exceed 50 characters.
- S3 promotion: if `profilePicture` or `bannerImage` is provided, the corresponding S3 object is retagged from `status=unclaimed` to `status=claimed` after the DB row is inserted (see `docs/flows/upload-pipeline.md`).

#### Response contract
- `201 Created` - Returns the full `ProcessSchema` object (includes auto-generated `id`, `code`, `status`, `createdAt`, `updatedAt`).
- `422 Unprocessable Entity` - Zod validation failure (malformed URL, missing required field, wrong type, etc.).

---

## `PATCH /v1/process/update/{process_id}`

### Purpose
Update an existing process by ID.

### What the route does
1. Validates the `process_id` path parameter and request body.
2. Finds the process in `processes` by ID.
3. Applies the provided fields as an update.
4. Promotes any newly uploaded S3 objects (retags `status=unclaimed` → `status=claimed`).
5. Returns the updated process object.

### How it does it

#### Request body schema
All fields are optional. Partial updates are supported.

| Field             | Type                          | Required | Notes                         |
|:------------------|:------------------------------|:---------|:------------------------------|
| `name`            | `string`                      | No       | Process display name.         |
| `description`     | `string`                      | No       | Process description.          |
| `metaDescription` | `string / null`               | No       | Short meta description.       |
| `lineOfBusiness`  | `string[]`                    | No       | Array of business line names. |
| `maxTrainees`     | `integer`                     | No       | Maximum trainees allowed.     |
| `profilePicture`  | `string / null`               | No       | S3 key of the profile image.  |
| `bannerImage`     | `string / null`               | No       | S3 key of the banner image.   |
| `status`          | `enum('Active' / 'Inactive')` | No       | Process status.               |

#### Database objects touched

**`processes` table**
- Query by `id` = `process_id`.
- If found, update only the fields present in the request body.
- `updated_by`: set from the authenticated user context.

#### Data transformations
- Only fields present in the request body are written; omitted fields retain their existing values.
- The `code` field is never modified by this route.
- S3 promotion: if `profilePicture` or `bannerImage` is provided, the corresponding S3 object is retagged from `status=unclaimed` to `status=claimed` after the DB row is updated (see `docs/flows/upload-pipeline.md`).

#### Response contract
- `200 OK` - Returns the full updated `ProcessSchema` object.
- `404 Not Found` - `{ message: "Process not found" }` if no row matches `process_id`.

---

## `GET /v1/process/all`

### Purpose
Retrieve every process in the system.

### What the route does
1. Queries all rows from `processes`.
2. Returns them as an array.

### How it does it

#### Request body schema
No request body.

#### Database objects touched

**`processes` table**
- Select all rows.

#### Data transformations
- None.

#### Response contract
- `200 OK` - Returns `ProcessSchema[]` (array of all processes).

---

## `GET /v1/process/user-processes/{user_id}`

### Purpose
Retrieve all processes that a specific user is enrolled in and not blocked from.

### What the route does
1. Validates the `user_id` path parameter.
2. Verifies the user exists.
3. Joins `user_processes` to `processes` to find all linked processes.
4. Returns the matching processes.

### How it does it

#### Request body schema
No request body.

#### Database objects touched

**`users` table**
- Query by `id` = `user_id` to confirm the user exists.

**`user_processes` join table**
- Query by `user_id` = `user_id` and `is_blocked` = `false` to retrieve all `process_id` values.

**`processes` table**
- Query by `id` IN (the retrieved `process_id` values).

#### Data transformations
- The join resolves `process_id` foreign keys into full `processes` rows.

#### Response contract
- `200 OK` - Returns `ProcessSchema[]` for the user.
- `404 Not Found` - `{ message: "User not found" }` if no user matches `user_id`.

---

## `GET /v1/process/{process_id}`

### Purpose
Retrieve a single process by its ID.

### What the route does
1. Validates the `process_id` path parameter.
2. Queries `processes` by ID.
3. If the user is authed, check if the user is blocked from the process and return 404.
4. Returns the process object.

### How it does it

#### Request body schema
No request body.

#### Database objects touched

**`processes` table**
- Query by `id` = `process_id`.

**`user_processes` join table**
- Query by `user_id` = `c.get('user_id')` and `process_id` = `process_id`.

#### Data transformations
- Checks if the matching `user_process` has `is_blocked` set and if so return 404.

#### Response contract
- `200 OK` - Returns the full `ProcessSchema` object.
- `404 Not Found` - `{ message: "Process not found" }` if no row matches `process_id`.

---

## `POST /v1/process/batch/create/{process_id}`

### Purpose
Create a batch in a process.

### What the route does
1. Validates the `process_id` path parameter.
2. Verifies the process exists.
3. Inserts a row into `batches`.
4. Returns success.

### How it does it

#### Request body schema
| Field       | Type       | Required | Notes                      |
|:------------|:-----------|:---------|:---------------------------|
| `name`      | `string`   | Yes      | A name given to the batch. |
| `startDate` | `ISO date` | No       |                            |


#### Database objects touched

**`processes` table**
- Query by `id` = `process_id` to confirm the process exists.

**`batches` table**
- Insert a single row:
  - `id`: `uuid` - auto-generated (`defaultRandom()`).
  - `process_id` -> `process_id`
  - `name` -> `name`
  - `startDate` -> `startDate` if exists
  - `created_by` - set from the authenticated user context

#### Data transformations
- None.

#### Response contract
- `201 Created` - Empty body. Users successfully added.
- `404 Not Found` - `{ message: "Process or Users not found" }` if the process does not exist or any `userIds` do not resolve to existing users.

---

## `GET /v1/process/batch/{process_id}`

### Purpose
Get all batches in a process.

### What the route does
1. Validates the `process_id` path parameter.
2. Verifies the process exists.
3. Queries rows from `batches`.
4. Returns success.

### How it does it

#### Request body schema
No request body

#### Database objects touched

**`processes` table**
- Query by `id` = `process_id` to confirm the process exists.

**`batches` table**
- Query by `process_id` to get all rows.

#### Data transformations
- None.

#### Response contract
- `200 OK` - Returns the list of batches.
- `404 Not Found` - `{ message: "Process or Users not found" }` if the process does not exist.

---

## `POST /v1/process/users/{batch_id}`

### Purpose
Assign one or more existing users to a batch with a role.

### What the route does
1. Validates the `batch_id` path parameter and request body.
2. Verifies the batch exists (which implicitly means the process exists).
3. Verifies every user in the enrollments list exists in `users`.
4. Inserts rows into `user_processes` for each valid user.
5. Returns success.

### How it does it

#### Request body schema
| Field         | Type                             | Required | Notes                            |
|:--------------|:---------------------------------|:---------|:---------------------------------|
| `enrollments` | `{ userId: UUID, role: enum }[]` | Yes      | Must contain at least one entry. |

The `role` enum values are `"Admin"`, `"Trainer"`, `"Trainee"`.

#### Database objects touched

**`batches` table**
- Query by `id` = `batch_id` to confirm the batch exists.
- Get `process_id` from the batch.

**`users` table**
- Query by `id` IN `enrollments[].userId` to confirm all referenced users exist.

**`user_processes` join table**
- Insert one row per enrollment:
  - `user_id` -> the user UUID
  - `process_id` -> `process_id` (from the batch)
  - `batch_id` -> `batch_id`
  - `role` -> the role from the enrollment
- The composite primary key `(user_id, process_id)` prevents duplicate enrollments.

#### Data transformations
- None.

#### Response contract
- `201 Created` - Empty body. Users successfully added.
- `404 Not Found` - `{ message: "Batch or Users not found" }` if the batch does not exist or any user IDs do not resolve to existing users.

---

## `POST /v1/process/enroll/{process_id}`

### Purpose
Enroll one or more existing users directly into a process (without a batch) with a role.

### What the route does
1. Validates the `process_id` path parameter and request body.
2. Verifies the process exists.
3. Verifies every user in the enrollments list exists in `users`.
4. Inserts rows into `user_processes` for each valid user.
5. Returns success.

### How it does it

#### Request body schema
| Field         | Type                             | Required | Notes                            |
|:--------------|:---------------------------------|:---------|:---------------------------------|
| `enrollments` | `{ userId: UUID, role: enum }[]` | Yes      | Must contain at least one entry. |

The `role` enum values can only be `"Admin"`, `"Trainer"` (not `"Trainee"`).

#### Database objects touched

**`processes` table**
- Query by `id` = `process_id` to confirm the process exists.

**`users` table**
- Query by `id` IN `enrollments[].userId` to confirm all referenced users exist.

**`user_processes` join table**
- Insert one row per enrollment:
  - `user_id` -> the user UUID
  - `process_id` -> `process_id`
  - `batch_id` -> `NULL` (direct enrollment, no batch)
  - `role` -> the role from the enrollment
- The composite primary key `(user_id, process_id)` prevents duplicate enrollments.

#### Data transformations
- None.

#### Response contract
- `201 Created` - Empty body. Users successfully enrolled.
- `404 Not Found` - `{ message: "Process or Users not found" }` if the process does not exist or any user IDs do not resolve to existing users.

---

## `GET /v1/process/stats/{process_id}`

### Purpose
Get aggregate counts of content, tasks, courses, and assignments within a process.

### What the route does
1. Validates the `process_id` path parameter.
2. Verifies the process exists.
3. Counts rows in `contents`, `tasks`, `courses`, and `assignments` where `process_id` matches.
4. Returns the four counts.

### How it does it

#### Request body schema
No request body.

#### Database objects touched

**`processes` table**
- Query by `id` = `process_id` to confirm the process exists.

**`contents` table**
- Count rows where `process_id` = `process_id`.

**`tasks` table**
- Count rows where `process_id` = `process_id`.

**`courses` table**
- Count rows where `process_id` = `process_id`.

**`assignments` table**
- Count rows where `process_id` = `process_id`.

#### Data transformations
- Four independent `COUNT(*)` queries are aggregated into a single response object.

#### Response contract
- `200 OK` - Returns `{ contentCount: integer, taskCount: integer, courseCount: integer, assignmentCount: integer }`.
- `404 Not Found` - `{ message: "Process not found" }` if no row matches `process_id`.

---

## `PATCH /v1/process/users/block/{process_id}/{user_id}`

### Purpose
Block or unblock a user from a process.

### What the route does
1. Validates `process_id`, `user_id`, and the request body.
2. Verifies the process exists.
3. Verifies the user exists and is linked to the process via `user_processes`.
4. Updates the user's `is_blocked` flag in `user_processes` according to the action.
5. Returns success.

### How it does it

#### Request body schema
| Field    | Type                        | Required | Notes                                 |
|:---------|:----------------------------|:---------|:--------------------------------------|
| `action` | `enum('block' / 'unblock')` | Yes      | Whether to block or unblock the user. |

#### Database objects touched

**`user_processes` join table**
- Query by `user_id` = `user_id` AND `process_id` = `process_id` to confirm existence and that the user is enrolled in the process.
- Update `is_blocked`:
  - `"block"` -> `true`
  - `"unblock"` -> `false`

#### Data transformations
- `action` string is mapped to boolean `true` / `false` for the `is_blocked` column.

#### Response contract
- `204 No Content` - Block status updated successfully.
- `404 Not Found` - `{ message: "Process or User not found" }` if the process does not exist, the user does not exist, or the user is not linked to the process.
