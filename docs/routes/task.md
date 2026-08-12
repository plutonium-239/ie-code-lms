# Task API Routes

Base prefix: `/v1/task`

---

## `POST /v1/task/create`

### Purpose
Create a new task within a process and optionally link it to existing questions.

### What the route does
1. Validates the request body.
2. Verifies the process exists.
3. Inserts a new row into `tasks`.
4. If `questions` are provided, inserts rows into `task_questions` linking each question to the new task.
5. Returns the created task.

### How it does it

#### Request body schema
| Field               | Type                                              | Required | Notes                                                                                              |
|:--------------------|:--------------------------------------------------|:---------|:---------------------------------------------------------------------------------------------------|
| `title`             | `string`                                          | Yes      | Task title. Must be unique per process.                                                            |
| `type`              | `enum('Quiz' / 'Simulation' / 'Randomized Quiz')` | Yes      | Task type.                                                                                         |
| `processId`         | `UUID`                                            | Yes      | The process this task belongs to.                                                                  |
| `description`       | `string`                                          | No       | Task description.                                                                                  |
| `dueDate`           | `ISO datetime`                                    | No       | Deadline for the task.                                                                             |
| `maxAttempts`       | `integer`                                         | No       | Maximum allowed attempts. Defaults to `3`.                                                         |
| `duration`          | `integer`                                         | No       | Time limit in minutes.                                                                             |
| `passingPercentage` | `integer`                                         | No       | Minimum percentage to pass (0–100).                                                                |
| `numEasy`           | `integer`                                         | No       | Number of easy questions per attempt. Required for `Randomized Quiz`.                              |
| `numMedium`         | `integer`                                         | No       | Number of medium questions per attempt. Required for `Randomized Quiz`.                            |
| `numHard`           | `integer`                                         | No       | Number of hard questions per attempt. Required for `Randomized Quiz`.                              |
| `questions`         | `UUID[]`                                          | Yes      | Question IDs to include in the task (pool for randomized quizzes). Must contain at least one UUID. |

#### Database objects touched

**`processes` table**
- Query by `id` = `processId` to confirm the process exists.

**`questions` table**
- Aggregate the sum of all questions with ids from `questions`.

**`tasks` table**
- Insert a single row with:
  - `title`, `type`, `process_id`, `description`, `due_date`, `max_attempts`, `duration`, `passing_percentage` from request.
  - `status`: defaults to `"Draft"`.
  - `created_by`: from the authenticated user context.
  - `created_at`, `updated_at`: default `CURRENT_TIMESTAMP`.
  - `maxMarks`: the sum of all questions's `max_marks`

**`task_questions` join table**
- For each UUID in `questions`:
  - Verify the question exists and belongs to the same process.
  - Insert a row with `task_id` = new task id, `question_id` = the UUID, and `sort_order` set to the array index.

#### Data transformations
- `title` uniqueness is enforced per process by the `tasks_process_id_title_key` unique constraint.
- `sort_order` in `task_questions` is derived from the array index of each question ID.
- `maxMarks` is computed from the sum of linked questions' `max_marks`. For `Randomized Quiz` tasks, `maxMarks` is `null` (it varies per attempt).
- For `Randomized Quiz` tasks, the handler validates that the question pool contains at least `numEasy * maxAttempts` easy questions, `numMedium * maxAttempts` medium questions, and `numHard * maxAttempts` hard questions. Returns 422 if the pool is insufficient.

#### Response contract
- `201 Created` - Returns the full `TaskSchema` object.
- `422 Unprocessable Entity` - Zod validation failure.

---

## `PATCH /v1/task/update/{task_id}`

### Purpose
Update an existing task and optionally replace its linked questions.

### What the route does
1. Validates the `task_id` path parameter and request body.
2. Finds the task by ID.
3. If the `status` is not `Draft`, and the request body contains `type`/`questions`/`passingPercentage` then reject the request with a 422.
4. Applies the provided fields as an update on `tasks`.
5. If `questions` are provided, deletes all existing `task_questions` for this task and inserts the new set.
6. Returns the updated task.

### How it does it

#### Request body schema
All fields are optional. Partial updates are supported.

| Field               | Type                                                   | Required | Notes                                                                       |
|:--------------------|:-------------------------------------------------------|:---------|:----------------------------------------------------------------------------|
| `title`             | `string`                                               | No       | Task title.                                                                 |
| `type`              | `enum('Quiz' / 'Simulation')`                          | No       | Task type.                                                                  |
| `description`       | `string`                                               | No       | Task description.                                                           |
| `dueDate`           | `ISO datetime`                                         | No       | Deadline.                                                                   |
| `maxAttempts`       | `integer`                                              | No       | Maximum allowed attempts.                                                   |
| `duration`          | `integer`                                              | No       | Time limit in minutes.                                                      |
| `passingPercentage` | `integer`                                              | No       | Minimum percentage to pass.                                                 |
| `status`            | `enum('Draft' / 'Published' / 'Archived' / 'Deleted')` | No       | Publication status.                                                         |
| `questions`         | `UUID[]`                                               | No       | If provided, replaces all linked questions. Must contain at least one UUID. |

#### Database objects touched

**`questions` table**
- If `questions` is present in the request body:
  - Aggregate the sum of all questions with ids from `questions`.

**`tasks` table**
- Query by `id` = `task_id`.
- If found, update only the fields present in the request body.
- `updated_by`: set from the authenticated user context.
- If `questions` is present in the request body:
  - `maxMarks`: the sum of all questions's `max_marks`

**`task_questions` join table**
- If `questions` is present in the request body:
  - Delete all existing rows where `task_id` = `task_id`.
  - Insert new rows for each question ID with `task_id`, `question_id`, and `sort_order` from array index.

#### Data transformations
- Question replacement is atomic: old links are removed before new ones are inserted.
- `sort_order` is derived from the array index of each question ID.

#### Response contract
- `200 OK` - Returns the full updated `TaskSchema` object.
- `404 Not Found` - `{ message: "Task not found" }` if no task matches `task_id`.
- `422 Unprocessable Entity` - Zod validation failure.

---

## `GET /v1/task/process/{process_id}`

### Purpose
Retrieve paginated tasks for a specific process, with optional title/description search and type/status filters.

### What the route does
1. Validates the `process_id` path parameter and optional query parameters.
2. Verifies the process exists.
3. Queries tasks by `process_id`, optionally filtering by title/description search, type, and status.
4. Returns the paginated results.

### How it does it

#### Request body schema
No request body.

| Param / Query | Type                                                           | Required | Notes                                          |
|:--------------|:---------------------------------------------------------------|:---------|:-----------------------------------------------|
| `process_id`  | `UUID` (path)                                                  | Yes      | Process to list tasks for.                     |
| `page`        | `integer` (query)                                              | No       | Page number for pagination.                     |
| `limit`       | `integer` (query)                                              | No       | Items per page.                                 |
| `query`       | `string` (query)                                               | No       | Search filter. Matches title or description.    |
| `type`        | `enum('Quiz' / 'Simulation' / 'Randomized Quiz')` (query)     | No       | Filter by task type.                            |
| `status`      | `enum('Draft' / 'Published' / 'Archived' / 'Deleted')` (query) | No       | Filter by publication status.                   |

#### Database objects touched

**`processes` table**
- Query by `id` = `process_id` to confirm the process exists.

**`tasks` table**
- Query by `process_id` = `process_id`.
- If `query` is provided, filter where `title` ILIKE `%query%` OR `description` ILIKE `%query%`.
- If `type` is provided, filter where `type` = `type`.
- If `status` is provided, filter where `status` = `status`.
- Apply `LIMIT` and `OFFSET` based on `page` and `limit`.

#### Data transformations
- Pagination offset calculated as `(page - 1) * limit`.

#### Response contract
- `200 OK` - Returns `TaskSchema[]`.
- `404 Not Found` - `{ message: "Process not found" }` if the process does not exist.

---

## `GET /v1/task/{task_id}`

### Purpose
Retrieve a single task by its ID.

### What the route does
1. Validates the `task_id` path parameter.
2. Queries `tasks` by ID.
3. Returns the task.

### How it does it

#### Request body schema
No request body.

| Param     | Type          | Required | Notes             |
|:----------|:--------------|:---------|:------------------|
| `task_id` | `UUID` (path) | Yes      | Task to retrieve. |

#### Database objects touched

**`tasks` table**
- Query by `id` = `task_id`.

#### Data transformations
- None.

#### Response contract
- `200 OK` - Returns the full `TaskSchema` object.
- `404 Not Found` - `{ message: "Task not found" }` if no task matches `task_id`.

---

## `GET /v1/task/check-title/{process_id}`

### Purpose
Check whether a task title is available (not already taken) within a process.

### What the route does
1. Validates the `process_id` path parameter and `title` query string.
2. Queries `tasks` for a row with matching `process_id` and `title`.
3. Returns whether the title is available.

### How it does it

#### Request body schema
No request body.

| Param / Query | Type             | Required | Notes                            |
|:--------------|:-----------------|:---------|:---------------------------------|
| `process_id`  | `UUID` (path)    | Yes      | Process to check within.         |
| `title`       | `string` (query) | Yes      | Title to check for availability. |

#### Database objects touched

**`tasks` table**
- Query by `process_id` = `process_id` AND `title` = `title` (case-insensitive comparison recommended).

#### Data transformations
- None.

#### Response contract
- `200 OK` - Returns `{ available: boolean }`. `true` if no task with this title exists in the process; `false` otherwise.
