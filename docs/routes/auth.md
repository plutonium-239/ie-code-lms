# Auth API Routes

Base prefix: `/v1/auth`

All routes accept `application/json`.

---

## `POST /v1/auth/register`

### Purpose
Create a new user account. Admin-only. No self sign-up.

### What the route does
1. Validates the request body.
2. Checks for uniqueness collision on `empId`.
3. Sets the initial password to `<EMPID>@IE` (all letters of empId capitalized). `is_temp_password_updated` is set to `false`.
4. Hashes the password and inserts a new row into `users`.
5. If `email` is provided, sends a registration email to the user containing their name and temporary password.
6. Returns `201 Created` with the new user's `id` on success.

### How it does it

#### Request body schema
| Field          | Type                   | Required | Notes                                                                                        |
|:---------------|:-----------------------|:---------|:---------------------------------------------------------------------------------------------|
| `name`         | `string`               | Yes      | Display name.                                                                                |
| `empId`        | `string`               | Yes      | Employee ID. Must be globally unique (`users_emp_id_key`).                                   |
| `email`        | `string` (valid email) | No       | Optional. If provided, must be globally unique (`users_email_key`).                          |
| `mobileNumber` | `string`               | No       | Stored as `mobile_number` varchar(20).                                                       |
| `permissions`  | `string[]`             | No       | Allowed values: `"Add Users"`, `"Assign Tasks"`, `"Review Tasks"`, `"Add Content"`, `"All"`. |

#### Database objects touched

**`users` table**
- Query by `emp_id` = `empId` to check for duplicate.
- Insert a single row with:
  - `id`: `uuid` - auto-generated (`defaultRandom()`).
  - `name`: `varchar(255)` - from request.
  - `emp_id`: `varchar(100)` - from request.
  - `email`: `varchar(255)` - from request or `NULL`.
  - `mobile_number`: `varchar(20)` - from request, or `NULL`.
  - `permissions`: `user_permission_enum[]` - from request, or `NULL`.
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
Generate a password reset OTP. Behavior depends on the caller's authentication context.

### What the route does
1. Validates the request body (`empId`).
2. Looks up the user by `empId`.
3. If the user does not exist, returns `404`.
4. Generates a 4-digit OTP, sets an expiry timestamp (10 minutes), and stores both on the user row.
5. If the caller is authenticated (admin context from JWT): returns the OTP directly in the response body.
6. If the caller is not authenticated and the user has an email: sends the OTP via email, returns `204`.
7. If the caller is not authenticated and the user has no email: returns `404` (cannot deliver OTP).

### How it does it

#### Request body schema
| Field   | Type     | Required | Notes                                |
|:--------|:---------|:---------|:-------------------------------------|
| `empId` | `string` | Yes      | Employee ID of the account to reset. |

#### Database objects touched

**`users` table**
- Query `users` by `emp_id`.
- If found, update it:
  - `password_reset_token`: set to a randomly generated 4-digit string (e.g., `"0384"`).
  - `password_reset_token_expiry`: set to a future timestamp (10 minutes from now).

#### Data transformations
- OTP generation: `crypto.randomUUID()` used to derive a random 4-digit string, zero-padded.
- The OTP is persisted as-is in `password_reset_token`. No hashing.
- Expiry: stored as a timestamp with timezone. Must reject tokens where `NOW() > password_reset_token_expiry`.

#### Response contract
- `200 OK` - `{ token: "<4-digit OTP string>" }` — when caller is authenticated (admin context).
- `204 No Content` — when caller is not authenticated and OTP was emailed to the user.
- `404 Not Found` - `{ message: "User not found" }` — when the user doesn't exist, or when the caller is unauthenticated and the user has no email.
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
