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
4. Aggregates across `assignments`, `assignment_responses`, `course_enrollments`, and `enrollment_item_progress` scoped to those trainees.
5. Returns the summary object.

### How it does it

#### Request body schema
No request body.

| Param      | Type          | Required | Notes                            |
|:-----------|:--------------|:---------|:---------------------------------|
| `batch_id` | `UUID` (path) | Yes      | Batch to summarize.              |

#### Database objects touched

**`batches` table**
- Query by `id` = `batch_id` to confirm the batch exists. Provides `process_id` for subsequent queries.

**`user_processes` table**
- Query by `batch_id` = `batch_id` and `role` = `"Trainee"` and `is_blocked` = `false` to resolve the set of trainee user IDs. All subsequent queries are scoped to this set.

**`assignments` table**
- Query by `process_id` (from the batch) and `assignee_id` IN batch trainee IDs. For each assignment:
  - `overallProgress`: if `status` = `"Completed"`, classify as `ahead` if completed ≥3 days before `dueDate`, else `onTrack`. If `status` ≠ `"Completed"` and `now > dueDate`, classify as `behind`. Completion date sourced from `assignment_responses.completionDate`.
  - `activeTrainees`: add `assigneeId` to the active set if `updatedAt` (or the linked response's `createdAt`) is within the last 7 days.
  - `contentEngagement`: for `type` = `"Content"`, count total vs. `status` = `"Completed"`.

**`assignment_responses` table**
- Query by `process_id` (from the batch) and `trainee_id` IN batch trainee IDs. Used for completion timestamps, scores, and attempt counts. Feed `completionDate`/`createdAt` into `overallProgress` and `activeTrainees`.

**`course_enrollments` table**
- Query by `process_id` (from the batch) and `trainee_id` IN batch trainee IDs. Contributes to `overallProgress` (enrollment `status` = `"Completed"` → `onTrack`; `"Failed"`/`"Archived"` → `behind`) and `activeTrainees` (`updatedAt`/`createdAt` within 7 days).

**`enrollment_item_progress` table**
- For each enrollment, iterate items. `type` = `"Content"` items feed `contentEngagement` (total vs. `status` = `"Completed"`).

#### Data transformations
- `activeTrainees` is a count of **unique** trainee IDs across both assignments and course enrollments active in the last 7 days.
- `contentEngagement` = `round((completedContent / totalContent) * 100, 1)`, defaulting to `0` when there is no content.
- `overallProgress` counts are plain integers (not percentages).

#### Response contract
- `200 OK` - Returns `analyticsProcessSummary`: `{ overallProgress: { onTrack, behind, ahead }, activeTrainees, contentEngagement }`.
- `404 Not Found` - `{ message: "Batch not found" }`.

---

## `GET /v1/analytics/batch/{batch_id}/bottlenecks`

### Purpose
Identify which modules / content items are slowing trainees down, by average time taken, average score, and failure rate.

### What the route does
1. Validates the `batch_id` path parameter.
2. Verifies the batch exists.
3. Resolves the set of trainee IDs enrolled in the batch.
4. Groups assignments and course-item progress by their module/content name, scoped to those trainees.
5. Returns one bottleneck row per group.

### How it does it

#### Request body schema
No request body.

| Param      | Type          | Required | Notes                  |
|:-----------|:--------------|:---------|:-----------------------|
| `batch_id` | `UUID` (path) | Yes      | Batch to analyze.     |

#### Database objects touched

**`batches` + `user_processes` tables**
- Confirm the batch exists. Resolve batch trainee IDs (same as summary).

**`assignments` + `assignment_responses` tables**
- Query assignments by `process_id` (from the batch) and `assignee_id` IN batch trainee IDs. Group key = `assignments.title` (fallback `"Unknown"`).
  - `avgTime`: average days between `assignments.createdAt` and `assignment_responses.completionDate`.
  - `avgScore`: average `assignment_responses.marks` for `type` = `"Task"` assignments.
  - `failureRate`: percentage of assignments where `assignment_responses.attempt` > 1 or `assignment_responses.passed` = `false`.

**`course_enrollments` + `enrollment_item_progress` + `courses` tables**
- Query enrollments by `process_id` (from the batch) and `trainee_id` IN batch trainee IDs. For each item, group key = `"{course.title} - Item"`.
  - `avgTime`: average days between `enrollment_item_progress.createdAt` and the item's completion (sourced from the enrollment's `updatedAt` when an item-level completion column is absent).
  - `avgScore`: average `enrollment_item_progress.marks` for `type` = `"Task"` items.
  - `failureRate`: percentage of items where `enrollment_item_progress.attempt` > 1 or `status` = `"Failed"`.

#### Data transformations
- `avgTime` rounded to 1 decimal place; `avgScore` to 2; `failureRate` to 1. All default to `0` when their denominator is zero.
- Result is an array of `{ name, avgTime, avgScore, failureRate }`.

#### Response contract
- `200 OK` - Returns `analyticsBottleneck[]`.
- `404 Not Found` - `{ message: "Batch not found" }`.

---

## `GET /v1/analytics/batch/{batch_id}/attempts`

### Purpose
Paginated list of quiz attempts in the batch (from both standalone assignments and course items), plus per-task average scores.

### What the route does
1. Validates the `batch_id` path parameter and optional `page`/`limit` query parameters.
2. Verifies the batch exists.
3. Resolves the set of trainee IDs enrolled in the batch.
4. Loads all `assignment_responses` and course-item responses scoped to those trainees.
5. Builds a flat list of attempts and a per-task average aggregate.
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

**`assignment_responses` + `assignments` + `tasks` tables**
- Query responses by `process_id` (from the batch) and `trainee_id` IN batch trainee IDs. For each response:
  - `taskId`, `title` (from `assignments.title` or `tasks.title`), `score` = `assignment_responses.marks`, `attempt` = `assignment_responses.attempt`, `lastAttemptDate` = `assignment_responses.createdAt`, `traineeId` = `assignment_responses.traineeId`, `assignmentId` = `assignment_responses.assignmentId`.
  - `maxMarks` and `passingPercentage` from the linked `tasks` row.
  - `partOf` = `"Assignment"`.
  - `isPractice`: from the assignment's `is_practice` column.

**`enrollment_item_progress` + `course_enrollments` + `course_items` + `courses` + `tasks` tables**
- For course-item attempts: `taskId` from `course_items.taskId`, `score` = `enrollment_item_progress.marks`, `attempt` = `enrollment_item_progress.attempt`, `lastAttemptDate` = `enrollment_item_progress.createdAt`, `traineeId` = `course_enrollments.traineeId`.
  - `partOf` = `"Course {course.title}"`.
  - `maxMarks` and `passingPercentage` from the linked `tasks` row.
  - `isPractice`: from the course item's `is_practice` column.

**`task_questions` + `question_tags` + `tags` tables**
- For each task, aggregate tag names via `task_questions` → `question_tags` → `tags`. Populates the `tags` array on each attempt.

#### Data transformations
- `tasks` aggregate: only Test-mode attempts (`is_practice = false`) contribute to `avgScore` (legacy behavior).
- `avgScore` per task = `round(sum(scores) / count, 2)`.
- `assignmentId` is omitted for course-item attempts (no assignment row exists).
- Pagination: `offset = (page - 1) * limit`. The `attempts` array is sliced to `[offset, offset + limit)`. `total` is the full unpaginated attempt count.

#### Response contract
- `200 OK` - Returns `analyticsAttemptsResponse`: `{ attempts: analyticsAttempt[], tasks: analyticsTaskAggregate[], total: number }`.
- `404 Not Found` - `{ message: "Batch not found" }`.

---

## `GET /v1/analytics/trainee/{batch_id}/{trainee_id}/overview`

### Purpose
Single-trainee completion percentage and on-track/behind status within a batch.

### What the route does
1. Validates the `batch_id` and `trainee_id` path parameters.
2. Verifies the batch exists, the trainee exists, and the trainee is enrolled in the batch.
3. Sums completed vs. total items across assignments and course items.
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
- Confirm the batch exists, the user exists, and a `user_processes` row links the trainee to the batch with `role` = `"Trainee"`.

**`assignments` table**
- Query by `process_id` (from the batch) and `assignee_id` = `trainee_id`. Total = row count; completed = count where `status` = `"Completed"`.

**`course_enrollments` + `enrollment_item_progress` tables**
- Query enrollments by `process_id` (from the batch) and `trainee_id`. For each enrollment's items: total = item count; completed = count where `status` = `"Completed"`.

#### Data transformations
- `completionPercentage` = `round((completedAssignments + completedItems) / (totalAssignments + totalItems) * 100, 1)`, defaulting to `0` when the denominator is zero.
- `status` = `"Behind"` if any assignment is non-completed with `now > dueDate`, or any enrollment item has `status` = `"Failed"`; otherwise `"On Track"`.

#### Response contract
- `200 OK` - Returns `analyticsTraineeOverview`: `{ completionPercentage, status }` where `status` ∈ `"On Track" | "Behind"`.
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
- `tasks` (per-task averages) is not filtered — it represents the batch-wide baseline against which the trainee's attempts are compared.
- `total` reflects the trainee's attempt count (after filtering).

#### Response contract
- `200 OK` - Returns `analyticsAttemptsResponse`: `{ attempts: analyticsAttempt[], tasks: analyticsTaskAggregate[], total: number }`.
- `404 Not Found` - `{ message: "Batch or trainee not found" }`.
