# Assignment API Routes

Base prefix: `/v1/assignment`

---

## `POST /v1/assignment/create`

### Purpose
Create a new assignment linking one or more trainees to either a content item or a task within a process.

### What the route does
1. Validates the request body.
2. Verifies the process, assignees, and referenced content/task exist.
3. Creates a single `meta_assignments` row holding the shared metadata (type, task/content ref, title, due date, max attempts, passing percentage, is_practice).
4. Inserts one `assignments` row per assignee, each referencing the `meta_assignment`.
5. Returns the created assignments (merged with their meta_assignment fields).

### How it does it

#### Request body schema
| Field               | Type                       | Required | Notes                                                                    |
|:--------------------|:---------------------------|:---------|:-------------------------------------------------------------------------|
| `traineeIds`        | `UUID[]`                   | Yes      | List of users being assigned.                                            |
| `processId`         | `UUID`                     | Yes      | The process context.                                                     |
| `type`              | `enum('Content' / 'Task')` | Yes      | Determines which reference field is required.                            |
| `taskId`            | `UUID`                     | No       | Required when `type` = `"Task"`. Must be null when `type` = `"Content"`. |
| `contentId`         | `UUID`                     | No       | Required when `type` = `"Content"`. Must be null when `type` = `"Task"`. |
| `title`             | `string`                   | No       | Optional assignment title.                                               |
| `maxAttempts`       | `integer`                  | No       | Maximum allowed attempts.                                                |
| `passingPercentage` | `integer`                  | No       | Minimum score to pass. Required when `type` = `"Task"` (enforced by DB check constraint). |
| `dueDate`           | `ISO datetime`             | Yes      | Assignment deadline.                                                     |

#### Database objects touched

**`processes` table**
- Query by `id` = `processId` to confirm the process exists.

**`users` table**
- Query by `id` = `traineeId` to confirm the user exists for each assignee.

**`contents` table**
- If `type` = `"Content"`, query by `id` = `contentId` to confirm the content exists and belongs to the process.

**`tasks` table**
- If `type` = `"Task"`, query by `id` = `taskId` to confirm the task exists and belongs to the process.

**`meta_assignments` table**
- Insert one row with `process_id`, `type`, `task_id`/`content_id`, `title`, `due_date`, `max_attempts`, `passing_percentage`, `is_practice` from the request body.
- `created_by`/`updated_by`: from the authenticated user context.

**`assignments` table**
- For each assignee, insert a single row with:
  - `meta_assignment_id` = the created meta_assignment's ID.
  - `trainee_id` = the assignee ID.
  - `process_id` = `processId` from the request.
  - `status`: defaults to `"Pending"`.
  - `reassigned_index`: defaults to `0`.
  - `created_by`/`updated_by`: from the authenticated user context.

#### Data transformations
- The `type` field determines which foreign key column is populated on `meta_assignments`. Exactly one of `task_id` or `content_id` must be non-null, enforced by the `chk_meta_assignment_reference` check constraint.
- `is_practice` only applies when `type` = `"Task"` (enforced by `chk_meta_assignment_quiz_mode`).
- `passing_percentage` is required when `type` = `"Task"` (enforced by `chk_meta_assignment_passing`).
- The response is an `AssignmentSchema` object: standalone assignment state (`id`, `traineeId`, `processId`, `status`, `reassignedIndex`, timestamps) with the `meta_assignment` row embedded as a nested `metaAssignment` object.

#### Response contract
- `201 Created` - Returns `AssignmentSchema[]` (one per assignee).
- `422 Unprocessable Entity` - Zod validation failure or the type-reference constraint is violated.

---

## `GET /v1/assignment/user/{process_id}/{user_id}`

### Purpose
Retrieve paginated assignments for a specific user within a process, with optional status filter and search.

### What the route does
1. Validates the `process_id`, `user_id` path parameters and optional query parameters.
2. Verifies the process and user exist.
3. Queries assignments by `process_id` and `trainee_id`, optionally filtering by status and title search (title is on `meta_assignments`).
4. Returns the paginated results.

### How it does it

#### Request body schema
No request body.

| Param / Query | Type                                                                            | Required | Notes                                                                                                                                       |
|:--------------|:--------------------------------------------------------------------------------|:---------|:--------------------------------------------------------------------------------------------------------------------------------------------|
| `process_id`  | `UUID` (path)                                                                   | Yes      | Process context.                                                                                                                            |
| `user_id`     | `UUID` (path)                                                                   | Yes      | User to list assignments for.                                                                                                               |
| `status`      | `enum('Pending' / 'In Progress' / 'Completed' / 'Archived' / 'Failed')` (query) | No       | Filter by assignment status. Note: "Overdue" is not a stored status — it is computed on the frontend from `dueDate` + non-completed status. |
| `query`       | `string` (query)                                                                | No       | Search filter. Matches assignment title containing this substring (title is on `meta_assignments`).                                          |
| `page`        | `integer` (query)                                                               | No       | Page number for pagination.                                                                                                                 |
| `limit`       | `integer` (query)                                                               | No       | Items per page.                                                                                                                             |

#### Database objects touched

**`processes` table**
- Query by `id` = `process_id` to confirm the process exists.

**`users` table**
- Query by `id` = `user_id` to confirm the user exists.

**`assignments` table**
- Query by `process_id` = `process_id` AND `trainee_id` = `user_id`.
- If `status` is provided, filter where `status` = `status`.

**`meta_assignments` table**
- Join via `meta_assignment_id` to access `title` for search filtering.
- If `query` is provided, filter where `meta_assignments.title` ILIKE `%query%`.

#### Data transformations
- Pagination offset calculated as `(page - 1) * limit`.
- The response is an `AssignmentSchema` object: standalone assignment state (`id`, `traineeId`, `processId`, `status`, `reassignedIndex`, timestamps) with the `meta_assignment` row embedded as a nested `metaAssignment` object.

#### Response contract
- `200 OK` - Returns `AssignmentSchema[]`.
- `404 Not Found` - `{ message: "User or process not found" }` if either the user or process does not exist.

---

## `GET /v1/assignment/process/{process_id}`

### Purpose
Retrieve all assignments within a specific process. This is an admin overview endpoint — the frontend groups assignments by task/content and shows per-group assignee counts and statuses. It does not support search or pagination because the grouping model does not fit flat-list pagination (groups would be split across pages).

### What the route does
1. Validates the `process_id` path parameter.
2. Verifies the process exists.
3. Queries assignments by `process_id`.
4. Returns the results.

### How it does it

#### Request body schema
No request body.

| Param        | Type          | Required | Notes                            |
|:-------------|:--------------|:---------|:---------------------------------|
| `process_id` | `UUID` (path) | Yes      | Process to list assignments for. |

#### Database objects touched

**`processes` table**
- Query by `id` = `process_id` to confirm the process exists.

**`assignments` table**
- Query by `process_id` = `process_id`.

#### Data transformations
- The response is an `AssignmentSchema` object: standalone assignment state (`id`, `traineeId`, `processId`, `status`, `reassignedIndex`, timestamps) with the `meta_assignment` row embedded as a nested `metaAssignment` object.

#### Response contract
- `200 OK` - Returns `AssignmentSchema[]`.
- `404 Not Found` - `{ message: "Process not found" }` if the process does not exist.

---

## `GET /v1/assignment/{assignment_id}`

### Purpose
Retrieve a single assignment by its ID.

### What the route does
1. Validates the `assignment_id` path parameter.
2. Queries `assignments` by ID, joining `meta_assignments`.
3. Returns the assignment.

### How it does it

#### Request body schema
No request body.

| Param           | Type          | Required | Notes                   |
|:----------------|:--------------|:---------|:------------------------|
| `assignment_id` | `UUID` (path) | Yes      | Assignment to retrieve. |

#### Database objects touched

**`assignments` table**
- Query by `id` = `assignment_id`, inner join `meta_assignments` via `meta_assignment_id`.

#### Data transformations
- The response is an `AssignmentSchema` object: standalone assignment state (`id`, `traineeId`, `processId`, `status`, `reassignedIndex`, timestamps) with the `meta_assignment` row embedded as a nested `metaAssignment` object.

#### Response contract
- `200 OK` - Returns the full `AssignmentSchema` object.
- `404 Not Found` - `{ message: "Assignment not found" }` if no assignment matches `assignment_id`.

---

## `PATCH /v1/assignment/start/{assignment_id}`

### Purpose
Start an assignment attempt. Transitions the assignment to `"In Progress"` and creates an attempt record.

### What it route does
1. Validates the `assignment_id` path parameter.
2. Finds the assignment by ID.
3. If the assignment is already `"In Progress"`, checks for an existing incomplete attempt. If one exists, returns it. If not, falls through to create a new one.
4. Checks max attempts: queries `MAX(attempt_number)` from `attempts` where `assignment_id` matches. If `next_attempt >= meta_assignment.max_attempts`, rejects with 422.
5. For `Randomized Quiz` tasks, selects a random subset of questions from the task's `task_questions` pool (split by difficulty: `num_easy`/`num_medium`/`num_hard`), stored as `rand_questions` on the attempt.
6. Inserts a new `attempts` row with `type = 'Assignment'`, `assignment_id`, `attempt_number`, `status = 'In Progress'`, and `rand_questions` (if applicable).
7. Updates the assignment `status` to `"In Progress"`.
8. Returns the created attempt.

### How it does it

#### Request body schema
No request body.

#### Database objects touched

**`assignments` table**
- Query by `id` = `assignment_id`.
- Update `status` to `"In Progress"`.
- `updated_by`: set from the authenticated user context.

**`meta_assignments` table**
- Query by `id` = `assignment.meta_assignment_id` to get `max_attempts` and `task_id`.

**`tasks` table**
- Query by `id` = `meta_assignment.task_id` to check if `type = 'Randomized Quiz'`.

**`attempts` table**
- Query `MAX(attempt_number)` where `assignment_id` = `assignment_id` to determine the next attempt number.
- Insert a row with:
  - `type`: `'Assignment'`.
  - `assignment_id`: the assignment ID.
  - `attempt_number`: max existing attempt + 1 (or 1 if no prior attempts).
  - `status`: `'In Progress'`.
  - `rand_questions`: for `Randomized Quiz` tasks, the randomly selected question UUIDs.

#### Data transformations
- The attempt counter increments per start, enabling re-attempts after a previous submission.
- For `Randomized Quiz` tasks, questions are randomly selected from the task's `task_questions` pool at start time and stored in `rand_questions` on the attempt row. This ensures the same question set is used for scoring on submit.

#### Response contract
- `200 OK` - Returns the `AttemptSchema` (the attempt, including its `id` which the frontend uses as `attemptId` for the `/quiz` routes).
- `404 Not Found` - `{ message: "Assignment not found" }` if no assignment matches `assignment_id`.
- `422 Unprocessable Entity` - `{ message: "Maximum attempts (N) exceeded." }` if the attempt count exceeds `max_attempts`.

---

## `PATCH /v1/assignment/submit/{assignment_id}`

### Purpose
Submit answers for a task-type assignment and record the response.

### What the route does
1. Validates the `assignment_id` path parameter and request body.
2. Finds the assignment by ID, joining `meta_assignments` for `passing_percentage` and `task_id`.
3. Verifies the assignment is in `"In Progress"` status.
4. Finds the latest incomplete attempt (`status = 'In Progress'`) for this assignment.
5. Determines the question set: if the attempt has `rand_questions` (randomized quiz), uses that; otherwise uses the task's `task_questions` in `sort_order`.
6. Validates the submitted answers against the determined question set (order must match).
7. Scores the answers (see `quiz-scoring.md`).
8. Updates the `attempts` row with marks, percentage, status, completed_at, and answers.
9. Updates the assignment `status` to `"Completed"` (if passed) or `"Failed"` (if below passing percentage).
10. Returns the updated assignment.

### How it does it

#### Request body schema
| Field     | Type                                                | Required | Notes                                                                                                                      |
|:----------|:----------------------------------------------------|:---------|:---------------------------------------------------------------------------------------------------------------------------|
| `answers` | `{ questionId: UUID, selectedOptionIds: UUID[] }[]` | Yes      | Array of answers. `selectedOptionIds` are the UUIDs of the options the learner selected. Must contain at least one answer. |

#### Database objects touched

**`assignments` table**
- Query by `id` = `assignment_id`, inner join `meta_assignments` via `meta_assignment_id`.

**`attempts` table**
- Query for the latest attempt where `assignment_id` = `assignment_id` AND `status` = `'In Progress'`.
- Update that row with:
  - `answers`: JSON containing the submitted answers.
  - `marks`: calculated score.
  - `percentage_score`: `(marks / max_marks) * 100`.
  - `status`: `'Completed'` if passed, `'Failed'` if below threshold.
  - `completed_at`: `CURRENT_TIMESTAMP`.

**`tasks` table**
- Query by `id` = `meta_assignment.task_id` to get task metadata (type, passing percentage, max marks).

**`task_questions` join table**
- Query by `task_id` to get all questions and their sort order.

**`questions` table**
- Query by `id` IN the question IDs to get `max_marks` for each question.

**`question_options` table**
- Query by `question_id` IN the question IDs to verify the submitted `selectedOptionIds` against `is_correct` flags.

**`assignments` table**
- Update `status` to `"Completed"` (if passed) or `"Failed"`.
- `updated_by`: set from the authenticated user context.

#### Data transformations
- For objective questions: each correct answer earns `question.max_marks`. Wrong or missing answers earn zero. No partial credit — the set of `selected_option_ids` must exactly match the set of correct option IDs.
- `percentage_score` is calculated from total marks achieved divided by `max_marks` (the task's `max_marks`, or the sum of selected questions' `max_marks` for randomized quizzes).
- `status` on the attempt is set to `'Completed'` if `percentage_score >= passing_percentage`, else `'Failed'`.
- `passing_percentage` comes from `meta_assignments` (NOT NULL for Task type, enforced by DB check constraint).

#### Response contract
- `200 OK` - Returns the full updated `AssignmentSchema` object.
- `404 Not Found` - `{ message: "Assignment not found" }` if no assignment matches `assignment_id`.
- `422 Unprocessable Entity` - Zod validation failure or the assignment is not in a submittable state.

---

## `POST /v1/assignment/reassign/{assignment_id}`

### Purpose
Re-assign an existing (task) assignment to its trainee after failure.

### What the route does
1. Validates the path parameter `assignment_id`.
2. Finds the assignment by ID, joining `meta_assignments`.
3. Verifies the assignment is in `"Failed"` status.
4. Creates a new `assignments` row for the trainee with the same `meta_assignment_id` and an incremented `reassigned_index`.
5. Returns success.

### How it does it

#### Request body schema
No request body.

#### Database objects touched

**`assignments` table**
- Query by `id` = `assignment_id`, inner join `meta_assignments` via `meta_assignment_id`.
- Insert a new row copying `meta_assignment_id`, `trainee_id`, `process_id` from the original assignment, incrementing `reassigned_index` by 1.
- `status`: defaults to `"Pending"`.
- `created_by`/`updated_by`: from the authenticated user context.

#### Data transformations
- The only transformation is the incrementing of `reassigned_index`.
- The `meta_assignment` is reused — its metadata (task/content ref, due date, etc.) is shared across all reassigned copies.

#### Response contract
- `201 Created` - Empty body. Successfully reassigned.
- `404 Not Found` - `{ message: "Assignment not found" }` if the assignment does not exist.
- `422 Unprocessable Entity` - If the assignment is not in `"Failed"` status.

---

## `POST /v1/assignment/assign`

### Purpose
Assign additional trainees to an existing assignment.

### What the route does
1. Validates the request body — either `taskId` or `contentId` must be present (XOR).
2. Finds the `meta_assignment` by the referring `task_id` or `content_id`.
3. Verifies each trainee ID exists and is linked to the assignment's process.
4. Creates a new `assignments` row for each trainee, all referencing the same `meta_assignment`.
5. Returns success.

### How it does it

#### Request body schema
| Field        | Type     | Required | Notes                                                     |
|:-------------|:---------|:---------|:----------------------------------------------------------|
| `taskId`     | `UUID`   | No       | The ID of the task in the assignment being reassigned.    |
| `contentId`  | `UUID`   | No       | The ID of the content in the assignment being reassigned. |
| `traineeIds` | `UUID[]` | Yes      | At least one trainee ID.                                  |

`taskId` XOR `contentId` must be true. (only one must be present)

#### Database objects touched

**`meta_assignments` table**
- Query by `task_id` = `taskId` (or `content_id` = `contentId`) to find the existing meta_assignment.

**`users` table**
- Query by `id` IN `traineeIds` to confirm all trainees exist.

**`user_processes` join table**
- Verify each trainee is enrolled in the meta_assignment's process.

**`assignments` table**
- For each trainee ID, insert a new row with:
  - `meta_assignment_id` = the found meta_assignment's ID.
  - `trainee_id` = the trainee ID.
  - `process_id` = `meta_assignment.process_id`.
  - `status`: defaults to `"Pending"`.
  - `reassigned_index`: `0`.
  - `created_by`/`updated_by`: from the authenticated user context.

#### Data transformations
- Each trainee gets an independent assignment row referencing the same `meta_assignment`.

#### Response contract
- `201 Created` - Empty body. Trainees successfully assigned.
- `404 Not Found` - `{ message: "Content/Task not found" }` if the meta_assignment does not exist, or `{ message: "Trainee <id> is not enrolled in this process" }` if a trainee is not in the process.
- `422 Unprocessable Entity` - Zod validation failure.
