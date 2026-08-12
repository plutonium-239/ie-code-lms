# Assignment API Routes

Base prefix: `/v1/assignment`

---

## `POST /v1/assignment/create`

### Purpose
Create a new assignment linking a user to either a content item or a task within a process.

### What the route does
1. Validates the request body.
2. Verifies the process, assignees, and referenced content/task exist.
3. Inserts new rows into `assignments` for each assignee.
4. Returns the created assignment.

### How it does it

#### Request body schema
| Field               | Type                       | Required | Notes                                                                    |
|:--------------------|:---------------------------|:---------|:-------------------------------------------------------------------------|
| `assigneeIds`       | `UUID[]`                   | Yes      | List of users being assigned.                                            |
| `processId`         | `UUID`                     | Yes      | The process context.                                                     |
| `type`              | `enum('Content' / 'Task')` | Yes      | Determines which reference field is required.                            |
| `taskId`            | `UUID`                     | No       | Required when `type` = `"Task"`. Must be null when `type` = `"Content"`. |
| `contentId`         | `UUID`                     | No       | Required when `type` = `"Content"`. Must be null when `type` = `"Task"`. |
| `title`             | `string`                   | No       | Optional assignment title.                                               |
| `maxAttempts`       | `integer`                  | No       | Maximum allowed attempts.                                                |
| `passingPercentage` | `integer`                  | No       | Minimum score to pass.                                                   |
| `dueDate`           | `ISO datetime`             | No       | Assignment deadline.                                                     |

#### Database objects touched

**`processes` table**
- Query by `id` = `processId` to confirm the process exists.

**`users` table**
- Query by `id` = `assigneeId` to confirm the user exists for each assignee.

**`contents` table**
- If `type` = `"Content"`, query by `id` = `contentId` to confirm the content exists and belongs to the process.

**`tasks` table**
- If `type` = `"Task"`, query by `id` = `taskId` to confirm the task exists and belongs to the process.

**`assignments` table**
- For each assignee, insert a single row with:
  - `assignee_id`, `process_id`, `type`, `task_id`, `content_id`, `title`, `max_attempts`, `passing_score`, `due_date` from request.
  - `status`: defaults to `"Pending"`.
  - `created_by`: from the authenticated user context.
  - `created_at`, `updated_at`: default `CURRENT_TIMESTAMP`.

#### Data transformations
- The `type` field determines which foreign key column is populated. Exactly one of `task_id` or `content_id` must be non-null, enforced by the `chk_assignment_reference` check constraint.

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
3. Queries assignments by `process_id` and `assignee_id`, optionally filtering by status and title search.
4. Returns the paginated results.

### How it does it

#### Request body schema
No request body.

| Param / Query | Type                                                                            | Required | Notes                                                              |
|:--------------|:--------------------------------------------------------------------------------|:---------|:-------------------------------------------------------------------|
| `process_id`  | `UUID` (path)                                                                   | Yes      | Process context.                                                   |
| `user_id`     | `UUID` (path)                                                                   | Yes      | User to list assignments for.                                      |
| `status`      | `enum('Pending' / 'In Progress' / 'Completed' / 'Archived' / 'Failed')` (query) | No       | Filter by assignment status. Note: "Overdue" is not a stored status — it is computed on the frontend from `dueDate` + non-completed status. |
| `query`       | `string` (query)                                                                | No       | Search filter. Matches assignment title containing this substring. |
| `page`        | `integer` (query)                                                               | No       | Page number for pagination.                                        |
| `limit`       | `integer` (query)                                                               | No       | Items per page.                                                    |

#### Database objects touched

**`processes` table**
- Query by `id` = `process_id` to confirm the process exists.

**`users` table**
- Query by `id` = `user_id` to confirm the user exists.

**`assignments` table**
- Query by `process_id` = `process_id` AND `assignee_id` = `user_id`.
- If `status` is provided, filter where `status` = `status`.
- If `query` is provided, filter where `title` ILIKE `%query%`.
- Apply `LIMIT` and `OFFSET` based on `page` and `limit`.

#### Data transformations
- Pagination offset calculated as `(page - 1) * limit`.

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
- None.

#### Response contract
- `200 OK` - Returns `AssignmentSchema[]`.
- `404 Not Found` - `{ message: "Process not found" }` if the process does not exist.

---

## `GET /v1/assignment/{assignment_id}`

### Purpose
Retrieve a single assignment by its ID.

### What the route does
1. Validates the `assignment_id` path parameter.
2. Queries `assignments` by ID.
3. Returns the assignment.

### How it does it

#### Request body schema
No request body.

| Param           | Type          | Required | Notes                   |
|:----------------|:--------------|:---------|:------------------------|
| `assignment_id` | `UUID` (path) | Yes      | Assignment to retrieve. |

#### Database objects touched

**`assignments` table**
- Query by `id` = `assignment_id`.

#### Data transformations
- None.

#### Response contract
- `200 OK` - Returns the full `AssignmentSchema` object.
- `404 Not Found` - `{ message: "Assignment not found" }` if no assignment matches `assignment_id`.

---

## `PATCH /v1/assignment/start/{assignment_id}`

### Purpose
Start an assignment attempt. Transitions the assignment to `"In Progress"` and creates a response record.

### What the route does
1. Validates the `assignment_id` path parameter.
2. Finds the assignment by ID.
3. Verifies the assignment is in `"Pending"` status (or a previous attempt was completed - re-attempts).
4. Updates the assignment status to `"In Progress"`.
5. Creates a new row in `assignment_responses` with `completed: false` and an incremented attempt number.
6. Returns the updated assignment.

### How it does it

#### Request body schema
No request body.

#### Database objects touched

**`assignments` table**
- Query by `id` = `assignment_id`.
- Update `status` to `"In Progress"`.
- `updated_by`: set from the authenticated user context.

**`assignment_responses` table**
- Query `MAX(attempt)` for this `assignment_id` to determine the next attempt number.
- Insert a row with:
  - `assignment_id`, `trainee_id` = assignment's `assignee_id`, `process_id` = assignment's `process_id`.
  - `attempt`: max existing attempt + 1 (or 1 if no prior attempts).
  - `completed`: `false`.
  - `seen`: `true`.
  - `marks`: `0` (placeholder, scored on submit).
  - `rand_questions`: for `Randomized Quiz` tasks, an array of question UUIDs randomly selected from the task's question pool, split by difficulty (`num_easy` easy, `num_medium` medium, `num_hard` hard). Selection is uniform within each difficulty bucket.

#### Data transformations
- The attempt counter increments per start, enabling re-attempts after a previous submission.
- For `Randomized Quiz` tasks, questions are randomly selected from the task's `task_questions` pool at start time and stored in `rand_questions` on the response row. This ensures the same question set is used for scoring on submit.

#### Response contract
- `200 OK` - Returns the full updated `AssignmentSchema` object.
- `404 Not Found` - `{ message: "Assignment not found" }` if no assignment matches `assignment_id`.
- `422 Unprocessable Entity` - If the assignment is already in `"In Progress"` status.

---

## `PATCH /v1/assignment/submit/{assignment_id}`

### Purpose
Submit answers for a task-type assignment and record the response.

### What the route does
1. Validates the `assignment_id` path parameter and request body.
2. Finds the assignment by ID.
3. Verifies the assignment is of type `"Task"` and is in `"In Progress"` status.
4. Finds the latest (incomplete) `assignment_responses` row for this assignment.
5. Determines the question set: if the response has `rand_questions` (randomized quiz), uses that; otherwise uses the task's `task_questions`.
6. Validates the submitted answers against the determined question set.
7. Scores the answers.
8. For randomized quizzes, `max_marks` is computed from the sum of the selected questions' `max_marks` (since it varies per attempt).
9. Updates the `assignment_responses` row with marks, percentage, passed, and submitted answers.
10. Updates the assignment status to `"Completed"`.
11. Returns the updated assignment.

### How it does it

#### Request body schema
| Field     | Type                                                | Required | Notes                                                                                                                      |
|:----------|:----------------------------------------------------|:---------|:---------------------------------------------------------------------------------------------------------------------------|
| `answers` | `{ questionId: UUID, selectedOptionIds: UUID[] }[]` | Yes      | Array of answers. `selectedOptionIds` are the UUIDs of the options the learner selected. Must contain at least one answer. |

#### Database objects touched

**`assignments` table**
- Query by `id` = `assignment_id` to retrieve the assignment and verify type and status.

**`assignment_responses` table**
- Query for the latest incomplete response row (`completed = false`) for this `assignment_id`.
- Update that row with:
  - `response`: JSON containing the submitted answers.
  - `marks`: calculated score.
  - `percentage_score`: `(marks / max_marks) * 100`.
  - `passed`: `percentage_score >= passing_percentage`.
  - `completed`: `true`.
  - `completion_date`: `CURRENT_TIMESTAMP`.

**`tasks` table**
- Query by `id` = assignment's `task_id` to get task metadata (passing percentage, max marks).

**`task_questions` join table**
- Query by `task_id` to get all questions and their correct options.

**`question_options` table**
- For objective questions, verify the submitted `selectedOptionIds` against `is_correct` flags.

**`assignments` table**
- Update `status` to `"Completed"`.
- `updated_by`: set from the authenticated user context.

#### Data transformations
- For objective questions: each correct option earns proportional marks. Wrong options or missing answers earn zero.
- Subjective questions are not yet implemented - leave as is for now.
- `percentage_score` is calculated from total marks achieved divided by `max_marks`.
- `passed` is determined by comparing `percentage_score` to the task's `passing_percentage`.

#### Response contract
- `200 OK` - Returns the full updated `AssignmentSchema` object.
- `404 Not Found` - `{ message: "Assignment not found" }` if no assignment matches `assignment_id`.
- `422 Unprocessable Entity` - Zod validation failure or the assignment is not in a submittable state.

---

## `POST /v1/assignment/reassign/{assignment_id}`

### Purpose
Re-assign an existing (task) assignment to its assignee.

### What the route does
1. Validates the path parameter `assignment_id`.
2. Finds the assignment by ID.
3. Verifies the assignment is of type `"Task"` and is in `"Failed"` status.
4. Creates a new assignment row for the assignee with the same content/task reference and other assignment parameters.
5. Returns success.

### How it does it

#### Request body schema
No request body.

#### Database objects touched

**`assignments` table**
- Query by `id` = `assignment_id` to get the original assignment details.
- Insert a new row copying everything from the old assignment and incrementing `reassigned_index` by 1.

#### Data transformations
- The only transformation is the incrementing of the `reassigned_index`.

#### Response contract
- `201 Created` - Empty body. Successfully reassigned.
- `404 Not Found` - `{ message: "Assignment not found" }` if the assignment does not exist.
- `422 Unprocessable Entity` - Zod validation failure.

---

## `POST /v1/assignment/assign`

### Purpose
Assign additional trainees to an existing assignment.

### What the route does
1. Validates the request body - both `contentId` and `taskId` should not be present.
2. Finds the assignment by the referring content ID or task ID.
3. Verifies each trainee ID exists and is linked to the assignment's process, and is not already assigned.
4. Creates a new assignment row for each trainee with the same content/task reference and other assignment parameters.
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

**`assignments` table**
- Query by `id` = `assignment_id` to get the original assignment details.

**`users` table**
- Query by `id` IN `traineeIds` to confirm all trainees exist.

**`user_processes` join table**
- Verify each trainee is enrolled in the assignment's process.

**`assignments` table**
- For each trainee ID, insert a new row copying:
  - `process_id`, `type`, `task_id`, `content_id`, `title`, `max_attempts`, `passing_score`, `due_date` from the original assignment.
  - `assignee_id` = the trainee ID.
  - `status`: defaults to `"Pending"`.
  - `created_by`: from the authenticated user context.

#### Data transformations
- Each trainee gets an independent assignment row with identical parameters.

#### Response contract
- `201 Created` - Empty body. Trainees successfully assigned.
- `404 Not Found` - `{ message: "Assignment not found" }` if the assignment does not exist, or `{ message: "Trainee <id> is not enrolled in this process" }` if a trainee is not in the process, or `{message: "Content/Task not found"}` if the content/task is not found.
- `422 Unprocessable Entity` - Zod validation failure.
