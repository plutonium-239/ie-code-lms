# Auth API Routes

Base prefix: `/v1/auth`

All routes accept `application/json`.

---

## `POST /v1/auth/register`

### Purpose
Create a new user account. Requires the caller to be an Admin of at least one process or a super admin. No self sign-up.

### What the route does
1. Validates the request body.
2. Rejects callers who are not an Admin anywhere or a super admin (`403`).
3. Checks for uniqueness collision on `empId`.
3. Sets the initial password to `<EMPID>@IE` (all letters of empId capitalized). `is_temp_password_updated` is set to `false`.
4. Hashes the password and inserts a new row into `users`.
5. If `email` is provided, sends a registration email to the user containing their name and temporary password.
6. Returns `201 Created` with the new user's `id` on success.

### How it does it

#### Request body schema
| Field          | Type                   | Required | Notes                                                               |
|:---------------|:-----------------------|:---------|:--------------------------------------------------------------------|
| `name`         | `string`               | Yes      | Display name.                                                       |
| `empId`        | `string`               | Yes      | Employee ID. Must be globally unique (`users_emp_id_key`).          |
| `email`        | `string` (valid email) | No       | Optional. If provided, must be globally unique (`users_email_key`). |
| `mobileNumber` | `string`               | No       | Stored as `mobile_number` varchar(20).                              |

#### Database objects touched

**`users` table**
- Query by `emp_id` = `empId` to check for duplicate.
- Insert a single row with:
  - `id`: `uuid` - auto-generated (`defaultRandom()`).
  - `name`: `varchar(255)` - from request.
  - `emp_id`: `varchar(100)` - from request.
  - `email`: `varchar(255)` - from request or `NULL`.
  - `mobile_number`: `varchar(20)` - from request, or `NULL`.
  - `is_super_admin`: `boolean` - always `false` for API-created users (seeded directly in the DB).
  - `password`: `text` - **hashed** value of `<EMPID>@IE`.
  - `is_verified`: `boolean` - default `false`.
  - `online`: `boolean` - default `false`.
  - `is_temp_password_updated`: `boolean` - `false` (temp password, user must change on first login).
  - `created_by`: from the authenticated user context.

#### Data transformations
- Password is derived from `empId`: uppercase all letters, append `@IE`. E.g., `empId` = `ab123` → password = `AB123@IE`.
- Password is hashed with bcrypt before storage.

#### Response contract
- `201 Created` - `{ id: "<uuid>" }` - Registration succeeded. The ID lets the caller enroll the user into a process.
- `403 Forbidden` - `{ message: "Not authorized" }` - caller is not an Admin anywhere or a super admin.
- `409 Conflict` - `{ message: "User with this Employee ID already exists" }`
- `422 Unprocessable Entity` - Zod validation failure.

---

## `POST /v1/auth/login`

### Purpose
Authenticate an existing user by employee ID and issue a signed JWT.

### What the route does
1. Validates the request body (`empId` + `password`).
2. Looks up the user by `empId` in `users`.
3. Compares the submitted password against the stored hash using a constant-time comparison.
4. Generates a JWT containing the user's identity and per-process roles.
5. Sets CloudFront signed cookies for allowing access to S3 content behind cloudfront.
6. Returns the JWT in a JSON body.

### How it does it

#### Request body schema
| Field      | Type     | Required | Notes                         |
|:-----------|:---------|:---------|:------------------------------|
| `empId`    | `string` | Yes      | Must match a registered user. |
| `password` | `string` | Yes      | Plaintext password to verify. |

#### Database objects touched

**`users` table**
- Query `users` by `emp_id` (unique index `users_emp_id_key`).
- Retrieve the full row, specifically:
  - `id`
  - `password` (stored hash)
  - `name`

**`user_processes` table**
- Query by `user_id` = `users.id` to retrieve all process-role pairs for the JWT payload.
  - Select `process_id` and `role` for each row.

#### Data transformations
- Password verification: bcrypt comparison. Must be constant-time to prevent timing attacks.
- JWT construction (using the `jose` library):
  - Sign with `JWT_SECRET_KEY` (from env).
  - Expiry: `JWT_EXPIRY` (default `"7d"`).
  - Payload claims:
    - `sub`: user `id` (UUID)
    - `iat`, `exp`: standard JWT timestamps
  - Algorithm: HS256.
- `roles`: object mapping process IDs to role strings, e.g. `{ "<processUuid>": "Admin", "<processUuid>": "Trainee" }`.
- `isTempPassword`: `true` when `users.is_temp_password_updated` is `false`, indicating the user is still using their initial `<EMPID>@IE` password and must set a new one on first login.

#### Response contract
- `200 OK` - `{ roles, isTempPassword }` — JWT is set as an HttpOnly cookie. The frontend uses `isTempPassword` to redirect to the first-time password-set page.
- `401 Unauthorized` - `{ message: "Invalid employee ID or password" }`
  - If no user exists with the given empId
  - If the user exists but the password hash does not verify
- `422 Unprocessable Entity` - Zod validation failure.

---

## `POST /v1/auth/token`

### Purpose
Generate a short-lived JWT for training-sim to authenticate users.

### What the route does
1. Generates a JWT, sets a short expiry (9h), with the `subject` set to the user_id and a `roles` payload set to the user's roles.
2. Returns the JWT.

### How it does it

#### Request body schema
No request body.

#### Database objects touched

**`user_processes` table**
- Query `user_processes` by `id` = the authenticated user's `userId` to find all processes the user is a part of.

#### Data transformations
- JWT construction (using the `jose` library):
  - Sign with `TRAININGSIM_JWT_SECRET_KEY` (from env).
  - Expiry: `TRAININGSIM_JWT_EXPIRY` (default `"7d"`).
  - Payload claims:
    - `sub`: user `id` (UUID)
    - `iat`, `exp`: standard JWT timestamps
    - `roles`: object mapping process IDs to role strings, e.g. `{ "<processUuid>": "Admin", "<processUuid>": "Trainee" }`.
  - Algorithm: HS256.

#### Response contract
- `200 OK` - `{ token: "<JWT>" }`.

---

## `POST /v1/auth/forgot-password`

### Purpose
Generate a password reset OTP. Behavior depends on the caller's authentication context and whether `processId` is provided.

### What the route does
1. Validates the request body (`empId`, optional `processId`).
2. Looks up the user by `empId`.
3. If the user does not exist, returns `404`.
4. Admin path (caller is authenticated, `processId` is provided, and the caller is an Admin of that process):
   - If the user is enrolled in that process, generates a 4-digit OTP, sets an expiry timestamp (10 minutes), stores both on the user row, and returns the OTP in the response body.
   - If the user is not enrolled in that process, falls through to the self-service path.
5. Self-service path (any caller not covered by the admin path):
   - If the caller is authenticated and is not the target user, returns `403`.
   - If the user has no registered email, returns `404` (the OTP cannot be delivered).
   - Otherwise generates the OTP the same way, sends it via email, and returns `204`.

### How it does it

#### Request body schema
| Field       | Type     | Required | Notes                                                             |
|:------------|:---------|:---------|:------------------------------------------------------------------|
| `empId`     | `string` | Yes      | Employee ID of the account to reset.                              |
| `processId` | `UUID`   | No       | Process whose Admin receives the OTP for any user enrolled in it. |

#### Database objects touched

**`users` table**
- Query `users` by `emp_id`.
- If an OTP is generated, update it:
  - `password_reset_token`: set to a randomly generated 4-digit string (e.g., `"0384"`).
  - `password_reset_token_expiry`: set to a future timestamp (10 minutes from now).

**`user_processes` table** (admin path only)
- Query by `user_id` = caller and `process_id` = request `processId` to confirm the caller's role is `Admin` there.
- Query by `user_id` = target user and `process_id` = request `processId` to confirm the user is enrolled in the process.

#### Data transformations
- OTP generation: `Math.random()` picks an integer from 1000 to 9999, stored as a string.
- The OTP is persisted as-is in `password_reset_token`. No hashing.
- Expiry: stored as a timestamp with timezone. Must reject tokens where `NOW() > password_reset_token_expiry`.

#### Response contract
- `200 OK` - `{ token: "<4-digit OTP string>" }` — admin path: the caller is an Admin of `processId` and the user is enrolled in it.
- `204 No Content` — self-service path: the OTP was emailed to the user's registered address.
- `403 Forbidden` - `{ message: "Not authorized" }` — the caller is authenticated but is neither the target user nor an Admin of `processId` for them.
- `404 Not Found` - `{ message: "User not found" }` — when the user doesn't exist, or when the self-service path finds the user has no email.
- `422 Unprocessable Entity` - Zod validation failure (e.g., missing `empId`).

---

## `POST /v1/auth/reset-password`

### Purpose
Complete the password reset flow using an empId and 4-digit OTP.

### What the route does
1. Validates the request body (`empId`, `token`, `newPassword`, `confirmPassword`).
2. Enforces that `newPassword === confirmPassword`. This is done in the zod schema through a refinement.
3. Looks up a user whose `emp_id` matches the submitted `empId`, whose `password_reset_token` matches the submitted `token`, and whose `password_reset_token_expiry` is in the future.
4. Hashes the new password and updates the user row.
5. Clears the reset token and expiry so the token cannot be reused.
6. Returns `204 No Content` on success.

### How it does it

#### Request body schema
| Field             | Type     | Required | Notes                                          |
|:------------------|:---------|:---------|:-----------------------------------------------|
| `empId`           | `string` | Yes      | Employee ID of the account being reset.        |
| `token`           | `string` | Yes      | The 4-digit OTP from the forgot-password flow. |
| `newPassword`     | `string` | Yes      | The desired new plaintext password.            |
| `confirmPassword` | `string` | Yes      | Must match `newPassword` exactly.              |

#### Database objects touched

**`users` table**
- Query `users` with:
  - `emp_id = <submitted empId>`
  - `password_reset_token = <submitted token>`
  - `password_reset_token_expiry > NOW()`
- If found, update the same row:
  - `password`: set to the **hashed** new password.
  - `is_temp_password_updated`: set to `true`.
  - `password_reset_token`: set to `NULL`.
  - `password_reset_token_expiry`: set to `NULL`.

#### Data transformations
- Password hashing: Same algorithm and parameters as `register`.
- Token clearing: Explicitly set both token columns to `NULL` to prevent replay attacks.

#### Response contract
- `204 No Content` - Password successfully reset.
- `400 Bad Request` - `{ message: "Invalid or expired reset token" }`
  - Returned if no user matches the empId + token combination, or the token has expired.
- `422 Unprocessable Entity` - Zod validation failure, or `newPassword !== confirmPassword`.

---

## `POST /v1/auth/set-password`

### Purpose
Set a new password on first login, replacing the temporary `<EMPID>@IE` password. Requires authentication.

### What the route does
1. Validates the request body (`newPassword`, `confirmPassword`).
2. Enforces that `newPassword === confirmPassword`. This is done in the zod schema through a refinement.
3. Hashes the new password and updates the authenticated user's row.
4. Sets `is_temp_password_updated` to `true`.
5. Returns `204 No Content` on success.

### How it does it

#### Request body schema
| Field             | Type     | Required | Notes                               |
|:------------------|:---------|:---------|:------------------------------------|
| `newPassword`     | `string` | Yes      | The desired new plaintext password. |
| `confirmPassword` | `string` | Yes      | Must match `newPassword` exactly.   |

#### Database objects touched

**`users` table**
- Query `users` by `id` = authenticated user's `userId` (from JWT context).
- Update the row:
  - `password`: set to the **hashed** new password.
  - `is_temp_password_updated`: set to `true`.

#### Data transformations
- Password hashing: Same algorithm and parameters as `register` and `reset-password`.

#### Response contract
- `204 No Content` - Password successfully set.
- `422 Unprocessable Entity` - Zod validation failure, or `newPassword !== confirmPassword`.
