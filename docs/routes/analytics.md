# Analytics API Routes

Base prefix: `/v1/analytics`

---

## `GET /v1/analytics/batch/{batch_id}/summary`

### Purpose
High-level batch health: how many trainees are on track / behind / ahead, how many are active, and overall content engagement.

### What the route does
1. Validates the `batch_id` path parameter.
2. Verifies the batch exists.
3. Resolves the set of trainee IDs enrolled in the batch via `user_processes`.
4. Aggregates across `assignments`, `attempts`, `course_enrollments`, and `meta_assignments` scoped to those trainees.
5. Returns the summary object.

### How it does it

#### Request body schema
No request body.

| Param      | Type          | Required | Notes                            |
|:-----------|:--------------|:---------|:---------------------------------|
| `batch_id` | `UUID` (path) | Yes      | Batch to summarize.              |

#### Database objects touched

**`batches` table**
- Query by `id` = `batch_id` to confirm the batch exists. Provides `process_id`.

**`user_processes` table**
- Query by `batch_id` and `role` = `"Trainee"` and `is_blocked` = `false` to resolve trainee IDs.

**`assignments` table**
- Query by `process_id` and `trainee_id` IN batch trainees. For each assignment:
  - `overallProgress`: if `status` = `"Completed"`, classify as `ahead` if completed ≥3 days before `dueDate` (from `meta_assignments`), else `onTrack`. If not completed and `now > dueDate`, classify as `behind`.
  - `activeTrainees`: add `traineeId` if `updatedAt` (or linked attempt's `createdAt`) is within the last 7 days.
  - `contentEngagement`: for `meta_assignments.type` = `"Content"`, count total vs. `status` = `"Completed"`.

**`meta_assignments` table**
- Fetched per assignment for `dueDate`, `type`, `title`.

**`attempts` table**
- Query by `type` = `"Assignment"` and `assignment_id` IN the assignment IDs. Used for completion timestamps and activity.

**`course_enrollments` table**
- Query by `process_id` and `trainee_id` IN batch trainees. Contributes to `overallProgress` and `activeTrainees`.

**`attempts` table** (for course items)
- Query by `type` = `"CourseItem"` and `enrollment_id` IN the enrollment IDs. `type` = `"Content"` items feed `contentEngagement`.

#### Data transformations
- `activeTrainees` is a count of **unique** trainee IDs across both assignments and course enrollments active in the last 7 days.
- `contentEngagement` = `round((completedContent / totalContent) * 100, 1)`, defaulting to `0`.
- `overallProgress` counts are plain integers.

#### Response contract
- `200 OK` - Returns `{ overallProgress: { onTrack, behind, ahead }, activeTrainees, contentEngagement }`.
- `404 Not Found` - `{ message: "Batch not found" }`.

---

## `GET /v1/analytics/batch/{batch_id}/bottlenecks`

### Purpose
Identify which modules / content items are slowing trainees down, by average time taken, average score, and failure rate.

### What the route does
1. Validates the `batch_id` path parameter.
2. Verifies the batch exists.
3. Resolves the set of trainee IDs.
4. Groups assignments and course-item attempts by their source name, scoped to those trainees.
5. Returns one bottleneck row per group.

### How it does it

#### Request body schema
No request body.

| Param      | Type          | Required | Notes                  |
|:-----------|:--------------|:---------|:-----------------------|
| `batch_id` | `UUID` (path) | Yes      | Batch to analyze.     |

#### Database objects touched

**`batches` + `user_processes` tables**
- Confirm the batch exists. Resolve batch trainee IDs.

**`assignments` + `meta_assignments` tables**
- Query assignments by `process_id` and `trainee_id` IN batch trainees. Group key = `meta_assignments.title` (fallback `"Unknown"`).
  - `avgTime`: average days between `assignments.createdAt` and the latest attempt's `completedAt`.
  - `avgScore`: average `attempts.marks` for `meta_assignments.type` = `"Task"`.
  - `failureRate`: percentage where `attemptNumber` > 1 or `status` = `"Failed"`.

**`attempts` table**
- Query by `type` = `"Assignment"` and `assignment_id` IN the assignment IDs.

**`course_enrollments` + `course_items` + `meta_assignments` + `courses` tables**
- Query enrollments by `process_id` and `trainee_id` IN batch trainees. For each item, group key = `"{course.title} - Item"`.
  - `avgTime`: average days between `enrollment.createdAt` and `enrollment.updatedAt` (proxy).
  - `avgScore`: average `attempts.marks` for `meta_assignments.type` = `"Task"`.
  - `failureRate`: percentage where `attemptNumber` > 1 or `status` = `"Failed"`.

**`attempts` table** (for course items)
- Query by `type` = `"CourseItem"` and `enrollment_id` IN the enrollment IDs.

#### Data transformations
- `avgTime` rounded to 1 decimal; `avgScore` to 2; `failureRate` to 1. All default to `0` when denominator is zero.

#### Response contract
- `200 OK` - Returns `{ name, avgTime, avgScore, failureRate }[]`.
- `404 Not Found` - `{ message: "Batch not found" }`.

---

## `GET /v1/analytics/batch/{batch_id}/attempts`

### Purpose
Paginated list of quiz attempts in the batch (from both standalone assignments and course items), plus per-task average scores.

### What the route does
1. Validates the `batch_id` path parameter and optional `page`/`limit` query parameters.
2. Verifies the batch exists.
3. Resolves the set of trainee IDs.
4. Loads all assignment and course-item quiz attempts scoped to those trainees.
5. Builds a flat list of `analyzedAttemptSchema` rows and a per-task average aggregate.
6. Paginates the `attempts` array; `tasks` is returned unpaginated.
7. Returns both with a `total` count.

### How it does it

#### Request body schema
No request body.

| Param      | Type             | Required | Notes                                           |
|:----------|:-----------------|:---------|:------------------------------------------------|
| `batch_id`| `UUID` (path)    | Yes      | Batch to scope to.                              |
| `page`    | `integer` (query)| No       | Page number (1-based). Defaults to `1`.         |
| `limit`   | `integer` (query)| No       | Items per page. Defaults to `20`.              |

#### Database objects touched

**`batches` + `user_processes` tables**
- Confirm the batch exists. Resolve batch trainee IDs.

**`attempts` + `assignments` + `meta_assignments` + `tasks` tables** (assignment attempts)
- Query `attempts` by `type` = `"Assignment"`, join `assignments` (for `traineeId`), `meta_assignments` (for `title`, `isPractice`, `type`), `tasks` (for `taskId`, `maxMarks`, `passingPercentage`).
- Each attempt row produces an `analyzedAttemptSchema` with `type` = `"Assignment"`.

**`attempts` + `course_enrollments` + `course_items` + `meta_assignments` + `courses` + `tasks` tables** (course-item attempts)
- Query `attempts` by `type` = `"CourseItem"`, join `course_enrollments` (for `traineeId`), `course_items` + `meta_assignments` (for `title`, `isPractice`, `type`), `courses` (for `sourceTitle`), `tasks` (for `taskId`, `maxMarks`, `passingPercentage`).
- Each attempt row produces an `analyzedAttemptSchema` with `type` = `"CourseItem"`.

**`task_questions` + `question_tags` + `tags` tables**
- For each task, aggregate tag names. Populates the `tags` array on each attempt.

#### Data transformations
- `analyzedAttemptSchema` extends `baseAttemptSchema` with: `type`, `taskId`, `title`, `sourceTitle`, `isPractice`, `tags`, `passingPercentage`, `maxMarks`, `traineeId`.
- `marks` is non-null on scored attempts (asserted via `!` since the query filters to `meta_assignments.type` = `"Task"`).
- `tasks` aggregate: only Test-mode attempts (`isPractice` ≠ `true`) contribute to `avgScore`.
- Pagination: `offset = (page - 1) * limit`. `total` is the full unpaginated attempt count.

#### Response contract
- `200 OK` - Returns `{ attempts: analyzedAttemptSchema[], tasks: { id, title, avgScore }[], total }`.
- `404 Not Found` - `{ message: "Batch not found" }`.

---

## `GET /v1/analytics/trainee/{batch_id}/{trainee_id}/overview`

### Purpose
Single-trainee completion percentage and on-track/behind status within a batch.

### What the route does
1. Validates the `batch_id` and `trainee_id` path parameters.
2. Verifies the batch exists, the trainee exists, and the trainee is enrolled in the batch.
3. Sums completed vs. total items across assignments and course-item attempts.
4. Returns the overview.

### How it does it

#### Request body schema
No request body.

| Param       | Type          | Required | Notes                  |
|:-----------|:-------------|:---------|:-----------------------|
| `batch_id`  | `UUID` (path)| Yes      | Batch context.          |
| `trainee_id`| `UUID` (path)| Yes      | Trainee to summarize.  |

#### Database objects touched

**`batches` + `users` + `user_processes` tables**
- Confirm the batch exists, the user exists, and the trainee is enrolled in the batch.

**`assignments` + `meta_assignments` tables**
- Query by `process_id` and `trainee_id`. Total = row count; completed = count where `status` = `"Completed"`. `meta_assignments` provides `dueDate` for the behind check.

**`course_enrollments` + `attempts` tables**
- Query enrollments by `process_id` and `trainee_id`. For each enrollment's course-item attempts: total = attempt count; completed = count where `status` = `"Completed"`.

#### Data transformations
- `completionPercentage` = `round((completedAssignments + completedAttempts) / (totalAssignments + totalAttempts) * 100, 1)`.
- `status` = `"Behind"` if any assignment is non-completed with `now > dueDate`, or any course-item attempt has `status` = `"Failed"`; otherwise `"On Track"`.

#### Response contract
- `200 OK` - Returns `{ completionPercentage, status }` where `status` ∈ `"On Track" | "Behind"`.
- `404 Not Found` - `{ message: "Batch or trainee not found" }`.

---

## `GET /v1/analytics/trainee/{batch_id}/{trainee_id}/attempts-timeline`

### Purpose
A single trainee's quiz attempts in a batch, returned alongside the batch-wide per-task averages for context.

### What the route does
1. Validates the `batch_id` and `trainee_id` path parameters.
2. Verifies the batch exists, the trainee exists, and the trainee is enrolled in the batch.
3. Builds the batch-wide attempts aggregate (same logic as `GET /batch/{batch_id}/attempts`).
4. Filters the `attempts` array to the given `trainee_id`; the `tasks` array is returned unfiltered.
5. Returns both.

### How it does it

#### Request body schema
No request body.

| Param       | Type          | Required | Notes                   |
|:-----------|:-------------|:---------|:------------------------|
| `batch_id`  | `UUID` (path)| Yes      | Batch context.           |
| `trainee_id`| `UUID` (path)| Yes      | Trainee to filter for.  |

#### Database objects touched
Same as `GET /batch/{batch_id}/attempts`, plus:

**`users` + `user_processes` tables**
- Confirm the trainee exists and is enrolled in the batch with `role` = `"Trainee"`.

#### Data transformations
- `attempts` is filtered to rows where `traineeId` = `trainee_id`.
- `tasks` (per-task averages) is not filtered — it represents the batch-wide baseline.
- `total` reflects the trainee's attempt count (after filtering).

#### Response contract
- `200 OK` - Returns `{ attempts: analyzedAttemptSchema[], tasks: { id, title, avgScore }[], total }`.
- `404 Not Found` - `{ message: "Batch or trainee not found" }`.
