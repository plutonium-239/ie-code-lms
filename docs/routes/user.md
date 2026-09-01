# User API Routes

Base prefix: `/v1/user`

---

## `GET /v1/user/process/{process_id}`

### Purpose
Retrieve paginated users enrolled in a specific process, with optional search and role filters.

### What the route does
1. Validates the `process_id` path parameter and optional query parameters.
2. Verifies the process exists.
3. Joins `user_processes` to `users` to find all users in the process.
4. Optionally filters by name/email search and role.
5. Returns the paginated results.

### How it does it

#### Request body schema
No request body.

| Param / Query | Type                                            | Required | Notes                                                           |
|:--------------|:------------------------------------------------|:---------|:----------------------------------------------------------------|
| `process_id`  | `UUID` (path)                                   | Yes      | Process to list users for.                                      |
| `batch_id`    | `UUID` (query)                                  | No       | Batch to list users for within the process.                     |
| `page`        | `integer` (query)                               | No       | Page number for pagination.                                     |
| `limit`       | `integer` (query)                               | No       | Items per page.                                                 |
| `query`       | `string` (query)                                | No       | Search filter. Matches name, email, or empId containing this substring. |
| `role`        | `enum('Admin' / 'Trainer' / 'Trainee')` (query) | No       | Filter by role within the process.                              |

#### Database objects touched

**`processes` table**
- Query by `id` = `process_id` to confirm the process exists.

**`user_processes` join table**
- To get all enrolled user IDs, their roles, and their blocked status:
	- Query by `batch_id` = `batch_id` if `batch_id` is provided
	- Query by `process_id` = `process_id`
- If `role` is provided, filter where `role` = `role`.

**`users` table**
- Query by `id` IN (the retrieved `user_id` values).
- If `query` is provided, filter where `name` ILIKE `%query%` OR `email` ILIKE `%query%` OR `emp_id` ILIKE `%query%`.
- Apply `LIMIT` and `OFFSET` based on `page` and `limit`.

#### Data transformations
- Pagination offset calculated as `(page - 1) * limit`.
- The role and `isBlocked` status from `user_processes` are attached to each user in the response.

#### Response contract
- `200 OK` - Returns `UserScopedToProcessSchema[]` (includes `role` and `isBlocked`).
- `404 Not Found` - `{ message: "Process not found" }` if the process does not exist.

---

## `GET /v1/user/me`

### Purpose
Retrieve the authenticated user's own profile.

### What the route does
1. Gets the user ID from the JWT context (`c.get("userId")`).
2. Queries `users` by ID.
3. Returns the user's profile details.

### How it does it

#### Request body schema
No request body.

#### Database objects touched

**`users` table**
- Query by `id` = `userId` (from JWT context).

#### Data transformations
- None. Role/process information is not included - the frontend reads that from the JWT `roles` claim directly.

#### Response contract
- `200 OK` - Returns the `UserSchema` object (without `role`).
- `404 Not Found` - `{ message: "User not found" }` if no user matches the JWT `userId`.

---

## `PATCH /v1/user/update`

### Purpose
Update the authenticated user's own profile.

### What the route does
1. Validates the request body.
2. Gets the user ID from the JWT context (`c.get("userId")`).
3. Finds the user by ID.
4. Applies the provided fields as an update.
5. Promotes the uploaded S3 object if `profilePicture` is provided (retags `status=unclaimed` → `status=claimed`).
6. Returns the updated user.

### How it does it

#### Request body schema
All fields are optional. Partial updates are supported.

| Field            | Type     | Required | Notes                              |
|:-----------------|:---------|:---------|:-----------------------------------|
| `name`           | `string` | No       | Display name.                      |
| `email`          | `string` | No       | Email address. Must remain unique. |
| `mobileNumber`   | `string` | No       | Mobile number.                     |
| `profilePicture` | `string` | No       | S3 key of the profile picture.     |

#### Database objects touched

**`users` table**
- Query by `id` = `userId` (from JWT context).
- If found, update only the fields present in the request body.

#### Data transformations
- Only fields present in the request body are written; omitted fields retain their existing values.
- S3 promotion: if `profilePicture` is provided, the corresponding S3 object is retagged from `status=unclaimed` to `status=claimed` after the DB row is updated (see `docs/flows/upload-pipeline.md`).

#### Response contract
- `200 OK` - Returns the `UserSchema` object (without `role`, since there is no process context).
- `404 Not Found` - `{ message: "User not found" }` if no user matches the JWT `userId`.
- `422 Unprocessable Entity` - Zod validation failure.

---

## `GET /v1/user/email`

### Purpose
Check whether an email address is available (not already registered).

### What the route does
1. Validates the `email` query parameter.
2. Queries `users` for a row with matching `email`.
3. Returns whether the email is available.

### How it does it

#### Request body schema
No request body.

| Param / Query | Type                   | Required | Notes                        |
|:--------------|:-----------------------|:---------|:-----------------------------|
| `email`       | `string` (valid email) | Yes      | Email to check availability. |

#### Database objects touched

**`users` table**
- Query by `email` = `email`.

#### Data transformations
- None.

#### Response contract
- `200 OK` - `{ available: boolean }`. `true` if no user with this email exists; `false` otherwise.

---

## `GET /v1/user/empid`

### Purpose
Check whether an Employee ID is available (not already registered).

### What the route does
1. Validates the `empId` query parameter.
2. Queries `users` for a row with matching `emp_id`.
3. Returns whether the empId is available.

### How it does it

#### Request body schema
No request body.

| Param / Query | Type     | Required | Notes                              |
|:--------------|:---------|:---------|:-----------------------------------|
| `empId`       | `string` | Yes      | Employee ID to check availability. |

#### Database objects touched

**`users` table**
- Query by `emp_id` = `empId`.

#### Data transformations
- None.

#### Response contract
- `200 OK` - `{ available: boolean }`. `true` if no user with this empId exists; `false` otherwise.

---

## `GET /v1/user/lookup`

### Purpose
Search users by name, email, or employee ID across the entire system, independent of any process enrollment.

### What the route does
1. Validates the optional query parameters.
2. Filters `users` by a substring match on name, email, or empId.
3. Paginates the result.
4. Returns the matching users.

### How it does it

#### Request body schema
No request body.

| Param / Query | Type     | Required | Notes                                                                                       |
|:--------------|:---------|:---------|:--------------------------------------------------------------------------------------------|
| `query`       | `string` | No       | Substring search. Matches name, email, or empId containing this substring (case-insensitive). |
| `page`        | `integer`| No       | Page number for pagination. Defaults to 1.                                                  |
| `limit`       | `integer`| No       | Items per page. Defaults to 20.                                                             |

#### Database objects touched

**`users` table**
- If `query` is provided, filter where `name` ILIKE `%query%` OR `email` ILIKE `%query%` OR `emp_id` ILIKE `%query%`.
- Apply `LIMIT` and `OFFSET` based on `page` and `limit`.

#### Data transformations
- Pagination offset calculated as `(page - 1) * limit`.
- Results are returned as `UserSchema[]` (no `role` — lookup is process-agnostic).

#### Response contract
- `200 OK` - Returns `UserSchema[]`. Empty array if no users match.
