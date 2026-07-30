# Analytics API Routes

Base prefix: `/v1/analytics`

> **First-draft notes (cross-cutting)**
> - All routes are `GET`, gated by `requireAuth`, and intended for trainers/admins (per-process role check against `user_processes`). Trainees should not have access.
> - The legacy `GET /process/:process_id/pacing` route is **on hold** and intentionally omitted from this draft.
> - **`isPractice` (boolean, `false` = Test, `true` = Practice)** is now a column on `course_items` and `assignments` (Task-type only; NULL for Content). It populates the `isPractice` field on `analyticsAttempt`. Existing task rows are backfilled to `false` (Test).
> - **Completion timestamps live on `assignment_responses`, not `assignments`.** The new `assignments` table has no `completed_at`/`submitted_at` columns; use `assignment_responses.completionDate` (or the response `createdAt`) for "completed at" logic.
> - Legacy returned bottlenecks as a map keyed by module name. This draft returns an **array** of `{ name, ... }` objects for OpenAPI-friendliness.
> - `attempts` arrays are **not paginated** in this draft (matching legacy). Revisit if large processes hit payload limits.
> - All percentages and averages are rounded (`avgTime`/`failureRate`/`contentEngagement` to 1 dp, `avgScore` to 2 dp), matching legacy `round(...)` behavior.

---

## `GET /v1/analytics/process/{process_id}/summary`

### Purpose
High-level process health: how many trainees are on track / behind / ahead, how many are active, and overall content engagement.

### What the route does
1. Validates the `process_id` path parameter.
2. Verifies the process exists.
3. Aggregates across `assignments`, `assignment_responses`, `course_enrollments`, and `enrollment_item_progress` for the process.
4. Returns the summary object.

### How it does it

#### Request body schema
No request body.

| Param        | Type          | Required | Notes                 |
|:-------------|:--------------|:---------|:----------------------|
| `process_id` | `UUID` (path) | Yes      | Process to summarize. |

#### Database objects touched

**`processes` table**
- Query by `id` = `process_id` to confirm the process exists.

**`assignments` table**
- Query by `process_id`. For each assignment:
  - `overallProgress`: if `status` = `"Completed"`, classify as `ahead` if completed ≥3 days before `dueDate`, else `onTrack`. If `status` ≠ `"Completed"` and `now > dueDate`, classify as `behind`. (Completion date sourced from `assignment_responses.completionDate`.)
  - `activeTrainees`: add `assigneeId` to the active set if `updatedAt` (or the linked response's `createdAt`) is within the last 7 days.
  - `contentEngagement`: for `type` = `"Content"`, count total vs. `status` = `"Completed"`.

**`assignment_responses` table**
- Query by `process_id`. Used for completion timestamps, scores, and attempt counts. Feed `completionDate`/`createdAt` into `overallProgress` and `activeTrainees`.

**`course_enrollments` table**
- Query by `process_id`. Contributes to `overallProgress` (enrollment `status` = `"Completed"` → `onTrack`; `"Failed"`/`"Archived"` → `behind`) and `activeTrainees` (`updatedAt`/`createdAt` within 7 days).

**`enrollment_item_progress` table**
- For each enrollment, iterate items. `type` = `"Content"` items feed `contentEngagement` (total vs. `status` = `"Completed"`).

#### Data transformations
- `activeTrainees` is a count of **unique** trainee IDs across both assignments and course enrollments active in the last 7 days.
- `contentEngagement` = `round((completedContent / totalContent) * 100, 1)`, defaulting to `0` when there is no content.
- `overallProgress` counts are plain integers (not percentages).

#### Response contract
- `200 OK` - Returns `analyticsProcessSummary`: `{ overallProgress: { onTrack, behind, ahead }, activeTrainees, contentEngagement }`.
- `404 Not Found` - `{ message: "Process not found" }`.

---

## `GET /v1/analytics/process/{process_id}/bottlenecks`

### Purpose
Identify which modules / content items are slowing trainees down, by average time taken, average score, and failure rate.

### What the route does
1. Validates the `process_id` path parameter.
2. Verifies the process exists.
3. Groups assignments and course-item progress by their module/content name.
4. Returns one bottleneck row per group.

### How it does it

#### Request body schema
No request body.

| Param        | Type          | Required | Notes               |
|:-------------|:--------------|:---------|:--------------------|
| `process_id` | `UUID` (path) | Yes      | Process to analyze. |

#### Database objects touched

**`processes` table**
- Query by `id` = `process_id` to confirm the process exists.

**`assignments` + `assignment_responses` tables**
- Query assignments by `process_id`. Group key = `assignments.title` (fallback `"Unknown"`).
  - `avgTime`: average days between `assignments.createdAt` and `assignment_responses.completionDate`.
  - `avgScore`: average `assignment_responses.marks` for `type` = `"Task"` assignments.
  - `failureRate`: percentage of assignments where `assignment_responses.attempt` > 1 or `assignment_responses.passed` = `false`.

**`course_enrollments` + `enrollment_item_progress` + `courses` tables**
- Query enrollments by `process_id`. For each item, group key = `"{course.title} - Item"`.
  - `avgTime`: average days between `enrollment_item_progress.createdAt` and the item's completion (sourced from the enrollment's `updatedAt` when an item-level completion column is absent).
  - `avgScore`: average `enrollment_item_progress.marks` for `type` = `"Task"` items.
  - `failureRate`: percentage of items where `enrollment_item_progress.attempt` > 1 or `status` = `"Failed"`.

#### Data transformations
- `avgTime` rounded to 1 decimal place; `avgScore` to 2; `failureRate` to 1. All default to `0` when their denominator is zero.
- Result is an **array** of `{ name, avgTime, avgScore, failureRate }`, not a map.

#### Response contract
- `200 OK` - Returns `analyticsBottleneck[]`.
- `404 Not Found` - `{ message: "Process not found" }`.

---

## `GET /v1/analytics/process/{process_id}/all-attempts`

### Purpose
List every quiz attempt in the process (from both standalone assignments and course items), plus per-task average scores.

### What the route does
1. Validates the `process_id` path parameter.
2. Verifies the process exists.
3. Loads all `assignment_responses` and course-item responses for the process.
4. Builds a flat list of attempts and a per-task average aggregate.
5. Returns both.

### How it does it

#### Request body schema
No request body.

| Param        | Type          | Required | Notes                |
|:-------------|:--------------|:---------|:---------------------|
| `process_id` | `UUID` (path) | Yes      | Process to list for. |

#### Database objects touched

**`processes` table**
- Query by `id` = `process_id` to confirm the process exists.

**`assignment_responses` + `assignments` + `tasks` tables**
- Query responses by `process_id`. For each response:
  - `taskId`, `title` (from `assignments.title` or `tasks.title`), `score` = `assignment_responses.marks`, `attempt` = `assignment_responses.attempt`, `lastAttemptDate` = `assignment_responses.createdAt`, `traineeId` = `assignment_responses.traineeId`, `assignmentId` = `assignment_responses.assignmentId`.
  - `maxMarks` and `passingPercentage` from the linked `tasks` row.
  - `partOf` = `"Assignment"`.
  - `isPractice`: from the assignment's `is_practice` column.

**`enrollment_item_progress` + `course_enrollments` + `course_items` + `course_modules` + `courses` + `tasks` tables**
- For course-item attempts: `taskId` from `course_items.taskId`, `score` = `enrollment_item_progress.marks`, `attempt` = `enrollment_item_progress.attempt`, `lastAttemptDate` = `enrollment_item_progress.createdAt`, `traineeId` = `course_enrollments.traineeId`.
  - `partOf` = `"Course {course.title}"`.
  - `maxMarks` and `passingPercentage` from the linked `tasks` row.

**`question_tags` + `tags` tables**
- For each task, aggregate tag names via `task_questions` → `question_tags` → `tags` (legacy aggregated task tags from its questions' tags). Populates the `tags` array on each attempt.

#### Data transformations
- `tasks` aggregate: only **Test**-mode attempts (`is_practice = false`) contribute to `avgScore` (legacy behavior).
- `avgScore` per task = `round(sum(scores) / count, 2)`.
- `assignmentId` is omitted for course-item attempts (no assignment row exists).

#### Response contract
- `200 OK` - Returns `analyticsAttemptsResponse`: `{ attempts: analyticsAttempt[], tasks: analyticsTaskAggregate[] }`.
- `404 Not Found` - `{ message: "Process not found" }`.

---

## `GET /v1/analytics/process/{process_id}/trainees`

### Purpose
List the trainees enrolled in a process, for drill-down into per-trainee analytics.

### What the route does
1. Validates the `process_id` path parameter.
2. Verifies the process exists.
3. Queries the `user_processes` join for trainees in the process.
4. Returns the trainee list.

### How it does it

#### Request body schema
No request body.

| Param        | Type          | Required | Notes                |
|:-------------|:--------------|:---------|:---------------------|
| `process_id` | `UUID` (path) | Yes      | Process to list for. |

#### Database objects touched

**`processes` table**
- Query by `id` = `process_id` to confirm the process exists.

**`user_processes` table**
- Query by `process_id` = `process_id` and `role` = `"Trainee"` and `is_blocked` = `false`.

**`users` table**
- Join by `id` = `user_processes.userId` to select `name`, `empId`, `profilePicture`.

#### Data transformations
- Each row is mapped to `{ id, name, empId, profilePicture }`, where `id` is the user's UUID. `profilePicture` is omitted when null.

#### Response contract
- `200 OK` - Returns `analyticsTrainee[]`.
- `404 Not Found` - `{ message: "Process not found" }`.

---

## `GET /v1/analytics/trainee/{process_id}/{trainee_id}/overview`

### Purpose
Single-trainee completion percentage and on-track/behind status within a process.

### What the route does
1. Validates the `process_id` and `trainee_id` path parameters.
2. Verifies the process and trainee exist, and that the trainee is enrolled in the process.
3. Sums completed vs. total items across assignments and course items.
4. Returns the overview.

### How it does it

#### Request body schema
No request body.

| Param        | Type          | Required | Notes                 |
|:-------------|:--------------|:---------|:----------------------|
| `process_id` | `UUID` (path) | Yes      | Process context.      |
| `trainee_id` | `UUID` (path) | Yes      | Trainee to summarize. |

#### Database objects touched

**`processes` + `users` + `user_processes` tables**
- Confirm the process exists, the user exists, and a `user_processes` row links them with `role` = `"Trainee"`.

**`assignments` table**
- Query by `process_id` = `process_id` and `assignee_id` = `trainee_id`. Total = row count; completed = count where `status` = `"Completed"`.

**`course_enrollments` + `enrollment_item_progress` tables**
- Query enrollments by `process_id` and `trainee_id`. For each enrollment's items: total = item count; completed = count where `status` = `"Completed"`.

#### Data transformations
- `completionPercentage` = `round((completedAssignments + completedItems) / (totalAssignments + totalItems) * 100, 1)`, defaulting to `0` when the denominator is zero.
- `status` = `"Behind"` if any assignment is non-completed with `now > dueDate`, or any enrollment item has `status` = `"Failed"`; otherwise `"On Track"`.

#### Response contract
- `200 OK` - Returns `analyticsTraineeOverview`: `{ completionPercentage, status }` where `status` ∈ `"On Track" | "Behind"`.
- `404 Not Found` - `{ message: "Process or trainee not found" }`.

---

## `GET /v1/analytics/trainee/{process_id}/{trainee_id}/attempts-timeline`

### Purpose
A single trainee's quiz attempts in a process, returned alongside the process-wide per-task averages for context.

### What the route does
1. Validates the `process_id` and `trainee_id` path parameters.
2. Verifies the process and trainee exist, and that the trainee is enrolled in the process.
3. Reuses the process-wide attempts aggregate (same logic as `GET /process/{process_id}/all-attempts`).
4. Filters the `attempts` array to the given `trainee_id`; the `tasks` array is returned unfiltered.
5. Returns both.

### How it does it

#### Request body schema
No request body.

| Param        | Type          | Required | Notes                  |
|:-------------|:--------------|:---------|:-----------------------|
| `process_id` | `UUID` (path) | Yes      | Process context.       |
| `trainee_id` | `UUID` (path) | Yes      | Trainee to filter for. |

#### Database objects touched
Same as `GET /process/{process_id}/all-attempts`, plus:

**`users` + `user_processes` tables**
- Confirm the trainee exists and is enrolled in the process with `role` = `"Trainee"`.

#### Data transformations
- `attempts` is filtered to rows where `traineeId` = `trainee_id`.
- `tasks` (per-task averages) is **not** filtered — it represents the process-wide baseline against which the trainee's attempts are compared.

#### Response contract
- `200 OK` - Returns `analyticsAttemptsResponse`: `{ attempts: analyticsAttempt[], tasks: analyticsTaskAggregate[] }`.
- `404 Not Found` - `{ message: "Process or trainee not found" }`.
