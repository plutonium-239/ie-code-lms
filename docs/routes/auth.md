# Auth API Routes

Base prefix: `/v1/auth`

All routes accept `application/json`.

---

## `POST /v1/auth/register`

### Purpose
Create a new user account and optionally enroll the user into one or more processes and assign a temporary password.

### What the route does
1. Validates the request body against the register schema.
2. Checks for uniqueness collisions on `email` and `empId`.
3. Hashes the provided password (or generates and hashes a temporary password if omitted).
4. Inserts a new row into `users`.
5. If `processIds` are provided, inserts rows into `user_processes` for each valid process.
6. Sends an email to the user informing them of account creation which contains their name (and `password`, if generated on the server) and `processIds`.
7. Returns `201 Created` with no body on success.

### How it does it

#### Request body schema
| Field          | Type                                    | Required | Notes                                                                                        |
|:---------------|:----------------------------------------|:---------|:---------------------------------------------------------------------------------------------|
| `name`         | `string`                                | Yes      | Display name.                                                                                |
| `email`        | `string` (valid email)                  | Yes      | Must be globally unique (`users_email_key`).                                                 |
| `empId`        | `string`                                | Yes      | Employee ID. Must be globally unique (`users_emp_id_key`).                                   |
| `role`         | `enum('Admin' / 'Trainer' / 'Trainee')` | Yes      | Stored via `user_role_enum`.                                                                 |
| `mobileNumber` | `string`                                | No       | Stored as `mobile_number` varchar(20).                                                       |
| `permissions`  | `string[]`                              | No       | Allowed values: `"Add Users"`, `"Assign Tasks"`, `"Review Tasks"`, `"Add Content"`, `"All"`. |
| `processIds`   | `UUID[]`                                | No       | Processes to auto-enroll the user into.                                                      |
| `password`     | `string`                                | No       | If omitted, a random temporary password must be generated server-side.                       |

#### Database objects touched

**`users` table** (`backend/src/db/schema/users_processes.ts`)
- Insert a single row with:
  - `id`: `uuid` - auto-generated (`defaultRandom()`).
  - `name`: `varchar(255)` - from request.
  - `email`: `varchar(255)` - from request, lower-cased or normalized before comparison.
  - `emp_id`: `varchar(100)` - from request.
  - `role`: `user_role_enum` - from request.
  - `mobile_number`: `varchar(20)` - from request, or `NULL`.
  - `permissions`: `text[]` - from request, or `NULL`.
  - `password`: `text` - **hashed** value. Never store plaintext.
  - `is_verified`: `boolean` - default `false`.
  - `is_blocked`: `boolean` - default `false`.
  - `online`: `boolean` - default `false`.
  - `is_temp_password_updated`: `boolean` - default `false` if a temp password was generated; `true` if the user supplied their own password.
  - `created_at` / `updated_at`: timestamps - default `CURRENT_TIMESTAMP`.

**`user_processes` join table** (`backend/src/db/schema/jointables.ts`)
- For each UUID in `processIds`:
  - Verify the `processes.id` exists (optional FK pre-check to avoid silent skips).
  - Insert a row into `user_processes`:
    - `user_id` → new user’s `id`
    - `process_id` → the UUID from the array
  - Primary key is composite `(user_id, process_id)`; duplicates are rejected.

#### Data transformations
- Password hashing: Use a secure slow hash (e.g., bcrypt or Argon2). The hashed digest is what gets persisted in `users.password`.
- `is_temp_password_updated` logic:
  - If request contains `password` → set to `true` (user chose their own password).
  - If `password` is omitted → generate a cryptographically random temp password, hash it, store it, and set `is_temp_password_updated` to `false`.

#### Response contract
- `201 Created` - Empty body. Registration succeeded.
- `409 Conflict` - `{ message: "User with this email or Employee ID already exists" }`
  - Must be returned when either `email` or `empId` already exists in `users`.
  - Perform a single query with `OR` condition to avoid side-channel timing attacks.
- `422 Unprocessable Entity` - Zod validation failure (malformed email, missing required field, invalid role, etc.). Sent automatically, no manual response/check required.

---

## `POST /v1/auth/login`

### Purpose
Authenticate an existing user and issue a short-lived signed JWT for subsequent authenticated requests.

### What the route does
1. Validates the request body (email + password).
2. Looks up the user by email in `users`.
3. Compares the submitted password against the stored hash using a constant-time comparison.
4. Generates a JWT containing the user’s identity claims.
5. Returns the JWT in a JSON body.

### How it does it

#### Request body schema
| Field      | Type                   | Required | Notes                         |
|:-----------|:-----------------------|:---------|:------------------------------|
| `email`    | `string` (valid email) | Yes      | Must match a registered user. |
| `password` | `string`               | Yes      | Plaintext password to verify. |

#### Database objects touched

**`users` table** (`backend/src/db/schema/users_processes.ts`)
- Query `users` by `email` (unique index `users_email_key`).
- Retrieve the full row, specifically:
  - `id`
  - `password` (stored hash)
  - `role`
  - `is_blocked`
  - `is_verified`
  - `name`

#### Data transformations
- Password verification: Use the same hashing library as registration. Compare the submitted plaintext password against the stored hash digest. Must be constant-time to prevent timing attacks.
- JWT construction (using the `jose` library):
  - Sign with `JWT_SECRET_KEY` (from env).
  - Expiry: `JWT_EXPIRY` (default `"7d"`).
  - Payload claims (suggested minimum):
    - `sub`: user `id` (UUID)
    - `role`: user `role`
    - `iat`, `exp`: standard JWT timestamps
  - Algorithm: HS256 (or as configured by the project’s JWT library).

#### Response contract
- `200 OK` - `{ token: "<JWT string>" }`
- `401 Unauthorized` - `{ message: "Invalid email or password" }`
  - If no user exists with the given email
  - If the user exists but the password hash does not verify
  - If `is_blocked` is `true` (do not reveal blocking status; treat as invalid credentials?).
  - Do **not** fail login solely because `is_verified` is `false`; verification gates are handled elsewhere.
- `422 Unprocessable Entity` - Zod validation failure.

---

## `POST /v1/auth/forgot-password`

### Purpose
Initiate a password reset flow by generating a cryptographically secure token and emailing a magic link to the user.

### What the route does
1. Validates the request body (email only).
2. Looks up the user by email.
3. If the user exists, generates a random UUID token, sets an expiry timestamp, and stores both on the user row.
4. Send an email containing the raw token (or a frontend URL embedding it). This should be done asynchronously to not block the HTTP response.
4. Returns `204 No Content` regardless of whether the email exists.

### How it does it

#### Request body schema
| Field   | Type                   | Required | Notes                                  |
|:--------|:-----------------------|:---------|:---------------------------------------|
| `email` | `string` (valid email) | Yes      | Email address of the account to reset. |

#### Database objects touched

**`users` table** (`backend/src/db/schema/users_processes.ts`)
- Query `users` by `email` (unique index `users_email_key`).
- If a row is found, update it:
  - `password_reset_token`: set to a newly generated UUID v4.
  - `password_reset_token_expiry`: set to a future timestamp (recommended: 1 hour from now, e.g., `NOW() + INTERVAL '1 hour'`).
  - `updated_at`: set to `CURRENT_TIMESTAMP`.
- If no row is found, perform a no-op (do not leak absence).

#### Data transformations
- Token generation: Generate a random UUID (`crypto.randomUUID()` or equivalent). This is the raw token.
- The token is persisted **as-is** in `password_reset_token`. There is no hashing of the token in this design (the spec stores it as `text`). The consuming `reset-password` route compares the submitted token directly to this column.
- Expiry: Store in `password_reset_token_expiry` as a timestamp with timezone (ISO string). The implementation must reject tokens where `NOW() > password_reset_token_expiry`.

#### Response contract
- `204 No Content` - Always returned, even if the email does not exist in the database.
- `422 Unprocessable Entity` - Zod validation failure (malformed email).

---

## `POST /v1/auth/reset-password`

### Purpose
Complete the password reset flow by consuming a valid reset token and setting a new password.

### What the route does
1. Validates the request body (token, newPassword, confirmPassword).
2. Enforces that `newPassword === confirmPassword`. This is already done in the zod schema through a refinement.
3. Looks up a user whose `password_reset_token` matches the submitted token and whose `password_reset_token_expiry` is in the future.
4. Hashes the new password and updates the user row.
5. Clears the reset token and expiry so the token cannot be reused.
6. Returns `204 No Content` on success.

### How it does it

#### Request body schema
| Field             | Type     | Required | Notes                                     |
|:------------------|:---------|:---------|:------------------------------------------|
| `token`           | `UUID`   | Yes      | The token from the forgot-password email. |
| `newPassword`     | `string` | Yes      | The desired new plaintext password.       |
| `confirmPassword` | `string` | Yes      | Must match `newPassword` exactly.         |

#### Database objects touched

**`users` table** (`backend/src/db/schema/users_processes.ts`)
- Query `users` with:
  - `password_reset_token = <submitted token>`
  - `password_reset_token_expiry > NOW()`
- If found, update the same row:
  - `password`: set to the **hashed** new password.
  - `is_temp_password_updated`: set to `true` (the user has now explicitly set a password).
  - `password_reset_token`: set to `NULL`.
  - `password_reset_token_expiry`: set to `NULL`.
  - `updated_at`: set to `CURRENT_TIMESTAMP`.

#### Data transformations
- Password hashing: Same algorithm and parameters as `register`.
- Token clearing: Explicitly set both token columns to `NULL` to prevent replay attacks.

#### Response contract
- `204 No Content` - Password successfully reset.
- `400 Bad Request` - `{ message: "Invalid or expired reset token" }`
  - Returned if no user matches the token, or the token has expired, or the token is `NULL`.
- `422 Unprocessable Entity` - Zod validation failure, or `newPassword !== confirmPassword`.

---
