Explains the authorization model: who may call which API route, and which checks the backend enforces.

# Concepts

There are exactly two authorization concepts:

- **Per-process role** — `user_processes.role` (`Admin`, `Trainer`, `Trainee`). A role only applies within the process of that `user_processes` row. Trainers handle content/assignment authoring; Admins additionally handle user management (enrollments, blocking, password resets).
- **Super admin** — `users.is_super_admin` (boolean). A global flag for cross-process authority: creating processes, listing all processes. It is not settable through any API route; it is seeded directly in the database. A super admin can only be enrolled into processes with the `Admin` role — never `Trainer` or `Trainee` (enforced by the enroll routes).

The legacy `users.permissions` array (`Add Users`, `Assign Tasks`, `Review Tasks`, `Add Content`, `All`) was removed in migration `2026-09-15`; its only meaningful value was `All`, which became `is_super_admin`.

`requireAuth` (JWT verification) still guards every route group globally; the gates below run on top of it inside the handlers. A request failing a gate gets a `403` (documented in each route's spec).

# Gate matrix

| Gate | Meaning |
|:--|:--|
| Public | No authentication required |
| Self | Any authenticated user, but only for their own resources |
| Process member | Caller has a `user_processes` row (any role) in the process |
| Trainer/Admin | Caller's role in the process is `Trainer` or `Admin` |
| Process Admin | Caller's role in the process is `Admin` |
| Admin anywhere | Caller is `Admin` in at least one process, or a super admin |
| Super admin | `users.is_super_admin` |

## Auth (`/auth`)

| Route | Gate |
|:--|:--|
| `POST /login`, `POST /logout`, `POST /reset-password` | Public |
| `POST /set-password`, `GET /token` | Authenticated (self) |
| `POST /register` | Admin anywhere |
| `POST /forgot-password` | Dual path — **admin path:** Process Admin of `processId` (optional), OTP returned in the response, target must be enrolled in that process; **self-service path:** authenticated callers may only request their own empId, OTP is emailed (requires a registered email, otherwise 404) |

## Users (`/user`)

| Route | Gate |
|:--|:--|
| `GET /me`, `PATCH /update` | Self |
| `GET /process/{process_id}` | Process Admin (roster is PII) |
| `GET /email`, `GET /empid`, `GET /lookup` | Admin anywhere (used in user-creation flows) |

## Processes (`/process`)

| Route | Gate |
|:--|:--|
| `POST /create` | Super admin |
| `PATCH /update/{process_id}` | Process Admin |
| `GET /all` | Super admin |
| `GET /user-processes/{user_id}` | Self, or Admin anywhere |
| `GET /{process_id}` | Process member (others get 404 so ids don't leak) |
| `POST /batch/create/{process_id}`, `GET /batch/{process_id}` | Trainer/Admin |
| `POST /users/{batch_id}`, `POST /enroll/{process_id}` | Process Admin — only Admins may enroll users with a role |
| `GET /stats/{process_id}` | Trainer/Admin |
| `PATCH /users/block/{process_id}/{user_id}` | Process Admin — user management is an admin duty |

## Authoring domains (all Trainer/Admin of the process)

- `/content`: `create`, `update`, `process`, `check-title`
- `/task`: `create`, `update`, `process`, `check-title`
- `/question`: `create`, `update`, `check-title`, `process`
- `/tag`: all routes (`create`, `process`, `update`, `content-generated/*`)
- `/generated-session`: all routes
- `/course`: `create`, `all`, `update`, `check-title`, `assignees`, `assign`, `reassign`
- `/assignment`: `create`, `assign`, `reassign`, `process`
- `/analytics`: all routes (gate is on the batch's process)
- `/asset` upload: per-useCase — `course-content` Trainer/Admin of `processId`, `process-banner`/`process-profile-picture` Process Admin of `processId`, `user-profile-picture` any Admin/Trainer role anywhere; super admin passes every useCase

## Trainee-accessible reads

| Route | Gate |
|:--|:--|
| `GET /course/{course_id}` | Trainer/Admin, or caller has an enrollment for the course |
| `GET /course/enrollments/user/...` | Self, or Trainer/Admin |
| `GET /course/enrollment/{id}`, `GET /course/progress/{id}` | Enrollment owner, or Trainer/Admin |
| `PATCH /course/progress/.../start`, `.../submit` | Enrollment owner only |
| `GET /assignment/user/...` | Self, or Trainer/Admin |
| `GET /assignment/{id}` | Assignment owner, or Trainer/Admin |
| `PATCH /assignment/start`, `/submit` | Assignment owner only |
| `GET /quiz/questions` (with `attempt_id`) | Attempt owner; without `attempt_id` (manager preview): Trainer/Admin |
| `GET /quiz/attempt/latest`, `GET /quiz/attempt/{id}`, `PATCH /quiz/sync` | Attempt owner |

# Known gaps (planned)

Trainees can still read `GET /task/{task_id}` and `GET /content/{content_id}` without an assignment check. The trainee Player fetches these directly, so gating them requires serving the task/content record through the already-gated assignment/enrollment routes (or embedding it there) instead of a per-request "is this assigned to this user?" join, which is too expensive to run on every request. Until that restructure lands, task/content *metadata* is readable by any authenticated user; the media files themselves remain protected by CloudFront signed cookies.