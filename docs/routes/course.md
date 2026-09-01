# Course API Routes

Base prefix: `/v1/course`

---

## `POST /v1/course/create`

### Purpose
Create a new course within a process, optionally with modules and items.

### What the route does
1. Validates the request body.
2. Verifies the process exists.
3. Inserts a new row into `courses`.
4. If modules are provided, inserts rows into `course_modules` and `course_items` for each module and item. For each item, also inserts a `meta_assignments` row holding the shared metadata (type, task/content ref, is_practice).
5. Returns the created course.

### How it does it

#### Request body schema
| Field         | Type             | Required | Notes                                     |
|:--------------|:-----------------|:---------|:------------------------------------------|
| `title`       | `string`         | Yes      | Course title. Must be unique per process. |
| `description` | `string`         | No       | Course description.                       |
| `processId`   | `UUID`           | Yes      | The process this course belongs to.       |
| `thumbnail`   | `string`         | No       | Thumbnail image URL.                      |
| `modules`     | `ModuleSchema[]` | No       | Array of modules, each containing items.  |

`ModuleSchema` shape:
| Field         | Type           | Required | Notes                            |
|:--------------|:---------------|:---------|:---------------------------------|
| `title`       | `string`       | Yes      | Module title.                    |
| `description` | `string`       | No       | Module description.              |
| `sort_order`  | `integer`      | Yes      | Display order within the course. |
| `items`       | `ItemSchema[]` | Yes      | Array of module items.           |

`ItemSchema` shape (request input):
| Field        | Type                       | Required | Notes                               |
|:-------------|:---------------------------|:---------|:------------------------------------|
| `sort_order` | `integer`                  | Yes      | Display order within the module.    |
| `type`       | `enum('Content' / 'Task')` | Yes      | Item type.                          |
| `content_id` | `UUID`                     | No       | Required when `type` = `"Content"`. |
| `task_id`    | `UUID`                     | No       | Required when `type` = `"Task"`.    |
| `is_practice`| `boolean`                  | No       | Only for `type` = `"Task"`.         |

#### Database objects touched

**`processes` table**
- Query by `id` = `processId` to confirm the process exists.

**`courses` table**
- Insert a single row with `title`, `description`, `process_id`, `thumbnail`, `status` defaults to `"Draft"`.
- `created_by`/`updated_by`: from the authenticated user context.

**`course_modules` table**
- For each module: insert with `course_id`, `sort_order`, `title`, `description`.

**`meta_assignments` table**
- For each item: insert with `process_id`, `type`, `task_id`/`content_id`, `is_practice`, `due_date`.
- `created_by`/`updated_by`: from the authenticated user context.

**`course_items` table**
- For each item: insert with `module_id`, `sort_order`, `meta_assignment_id` (1:1 link).

#### Data transformations
- Each course item gets its own `meta_assignment` row (1:1). The meta_assignment holds the shared metadata; the course_items row is just tree position. The response embeds the `metaAssignment` object on each item.

#### Response contract
- `201 Created` - Returns the full `CourseSchema` object (including resolved modules and items).
- `422 Unprocessable Entity` - Zod validation failure.

---

## `GET /v1/course/all/{process_id}`

### Purpose
Retrieve all courses within a specific process.

### What the route does
1. Validates the `process_id` path parameter.
2. Verifies the process exists.
3. Queries courses by `process_id`.
4. Returns the results.

### How it does it

#### Request body schema
No request body.

| Param        | Type          | Required | Notes                        |
|:-------------|:--------------|:---------|:-----------------------------|
| `process_id` | `UUID` (path) | Yes      | Process to list courses for. |

#### Database objects touched

**`processes` table**
- Query by `id` = `process_id` to confirm the process exists.

**`courses` table**
- Query by `process_id` = `process_id`.

#### Response contract
- `200 OK` - Returns `CourseSchema[]`.
- `404 Not Found` - `{ message: "Process not found" }`.

---

## `GET /v1/course/{course_id}`

### Purpose
Retrieve a single course by its ID, including all modules and items.

### What the route does
1. Validates the `course_id` path parameter.
2. Queries `courses` by ID.
3. Loads `course_modules` + `course_items` to build the full course structure.
4. Returns the course.

### How it does it

#### Request body schema
No request body.

| Param       | Type          | Required | Notes               |
|:------------|:--------------|:---------|:--------------------|
| `course_id` | `UUID` (path) | Yes      | Course to retrieve. |

#### Database objects touched

**`courses` table**
- Query by `id` = `course_id`.

**`course_modules` table**
- Query by `course_id` = `course_id`.

**`course_items` table**
- Query by `module_id` IN (the retrieved module IDs).

#### Data transformations
- Modules and items are grouped and ordered by `sort_order` to reconstruct the course hierarchy.

#### Response contract
- `200 OK` - Returns the full `CourseSchema` object.
- `404 Not Found` - `{ message: "Course not found" }`.

---

## `PATCH /v1/course/update/{course_id}`

### Purpose
Update an existing course, including optionally replacing all modules and items.

### What the route does
1. Validates the `course_id` path parameter and request body.
2. Finds the course by ID.
3. Applies the provided fields as an update on `courses`.
4. If `modules` are provided, deletes all existing modules and items for this course and inserts the new set (including new `meta_assignments` rows).
5. Returns the updated course.

### How it does it

#### Request body schema
All fields are optional. Partial updates are supported.

| Field         | Type                                       | Required | Notes                                        |
|:--------------|:-------------------------------------------|:---------|:---------------------------------------------|
| `title`       | `string`                                   | No       | Course title.                                |
| `description` | `string`                                   | No       | Course description.                          |
| `thumbnail`   | `string`                                   | No       | Thumbnail image URL.                         |
| `status`      | `enum('Draft' / 'Published' / 'Archived')` | No       | Publication status.                          |
| `modules`     | `ModuleSchema[]`                           | No       | If provided, replaces all modules and items. |

#### Database objects touched

**`courses` table**
- Query by `id` = `course_id`. Update only the fields present in the request body.

**`course_modules` + `course_items` + `meta_assignments` tables**
- If `modules` is present: delete all existing modules and items, insert new modules, new `meta_assignments` for each item, and new `course_items` referencing them.

#### Response contract
- `200 OK` - Returns the full updated `CourseSchema` object.
- `404 Not Found` - `{ message: "Course not found" }`.
- `422 Unprocessable Entity` - Zod validation failure.

---

## `GET /v1/course/assignees/{course_id}`

### Purpose
Retrieve all enrollments for a specific course.

### What the route does
1. Validates the `course_id` path parameter.
2. Verifies the course exists.
3. Queries `course_enrollments` by `course_id`.
4. Returns the enrollments.

#### Response contract
- `200 OK` - Returns `EnrollmentSchema[]`.
- `404 Not Found` - `{ message: "Course not found" }`.

---

## `POST /v1/course/assign/{course_id}`

### Purpose
Enroll one or more users into a course.

### What the route does
1. Validates the `course_id` path parameter and request body.
2. Verifies the course exists.
3. Verifies each user ID exists and is linked to the course's process.
4. Inserts rows into `course_enrollments` for each user.
5. Returns success.

### How it does it

#### Request body schema
| Field         | Type     | Required | Notes                           |
|:--------------|:---------|:---------|:--------------------------------|
| `assigneeIds` | `UUID[]` | Yes      | At least one user ID to enroll. |

#### Database objects touched

**`courses` table**
- Query by `id` = `course_id`.

**`user_processes` join table**
- Verify each user is enrolled in the course's process.

**`course_enrollments` table**
- For each user ID, insert: `course_id`, `trainee_id`, `process_id`, `status` defaults to `"Pending"`.

#### Response contract
- `201 Created` - Empty body.
- `404 Not Found` - `{ message: "Course not found" }` or `{ message: "User <id> is not enrolled in this process" }`.
- `422 Unprocessable Entity` - Zod validation failure.

---

## `GET /v1/course/check-title/{process_id}`

### Purpose
Check whether a course title is available within a process.

#### Request body schema
No request body.

| Param / Query | Type             | Required | Notes                            |
|:--------------|:-----------------|:---------|:---------------------------------|
| `process_id`  | `UUID` (path)    | Yes      | Process to check within.         |
| `query`       | `string` (query) | Yes      | Title to check for availability. |

#### Response contract
- `200 OK` - Returns `{ available: boolean }`.

---

## `GET /v1/course/enrollments/user/{process_id}/{user_id}`

### Purpose
Retrieve all course enrollments for a specific user within a process.

#### Database objects touched

**`processes` + `users` tables**
- Verify both exist.

**`course_enrollments` table**
- Query by `process_id` AND `trainee_id`.

#### Data transformations
- `EnrollmentSchema.dueDate` is a computed field: the max of all item due dates across the course's `meta_assignments`. It is not stored on `course_enrollments`.

#### Response contract
- `200 OK` - Returns `EnrollmentSchema[]`.
- `404 Not Found` - `{ message: "User or process not found" }`.

---

## `GET /v1/course/enrollments/process/{process_id}`

### Purpose
Retrieve every course enrollment across an entire process (all trainees). Trainer/admin only.

### What the route does
1. Validates the `process_id` path parameter.
2. Verifies the process exists.
3. Verifies the caller is a trainer/admin of the process. 403 otherwise.
4. Queries `course_enrollments` by `process_id`.
5. Returns the enrollments.

#### Response contract
- `200 OK` - Returns `EnrollmentSchema[]`.
- `403 Forbidden` - `{ message: "Not authorized to access this resource." }`.
- `404 Not Found` - `{ message: "Process not found" }`.

---

## `GET /v1/course/enrollment/{enrollment_id}`

### Purpose
Retrieve a single enrollment by its ID.

#### Response contract
- `200 OK` - Returns the full `EnrollmentSchema` object.
- `404 Not Found` - `{ message: "Enrollment not found" }`.

---

## `GET /v1/course/progress/{enrollment_id}`

### Purpose
Retrieve the full progress tree for an enrollment — all modules and items with their latest attempt state.

### What the route does
1. Validates the `enrollment_id` path parameter.
2. Verifies the enrollment exists.
3. Loads the course structure (modules + items) ordered by `sort_order`.
4. Fetches the latest attempt per item from `attempts` (type='CourseItem', filtered by `enrollment_id`).
5. Returns the full progress tree with each item's latest attempt (or null if not started).

### How it does it

#### Database objects touched

**`course_enrollments` table**
- Query by `id` = `enrollment_id`.

**`course_modules` + `course_items` tables**
- Query modules by `course_id`, items by `module_id`, both ordered by `sort_order`.

**`attempts` table**
- Query by `enrollment_id` = `enrollment_id` AND `type = 'CourseItem'`, ordered by `attempt_number DESC`.
- The latest attempt per item is the one with the highest `attempt_number`.

#### Data transformations
- Items without an attempt row have `progress: null`.
- Sequential gating is not stored — the `Locked` state is computed at `/start` time, not returned here.

#### Response contract
- `200 OK` - Returns `{ enrollment: EnrollmentSchema, modules: [{ ...ModuleSchema, items: [{ ...ItemSchema, metaAssignment: MetaAssignmentSchema, progress: AttemptSchema | null }] }] }`.
- `404 Not Found` - `{ message: "Enrollment not found" }`.

---

## `PATCH /v1/course/progress/{enrollment_id}/start/{item_id}`

### Purpose
Start a course item attempt. Creates an `attempts` row (type='CourseItem') and transitions it to `In Progress`.

### What the route does
1. Validates the `enrollment_id` and `item_id` path parameters.
2. Verifies the enrollment and item exist.
3. Resolves the item's `meta_assignment` for task/content type, max attempts, and task_id.
4. Checks sequential gating: the previous item's latest attempt must be `Completed`. 422 if locked.
5. If an in-progress attempt already exists for this item, returns it.
6. Checks max attempts (for Task items). 422 if exceeded.
7. For `Randomized Quiz` tasks: selects a random subset of questions from the task's pool, split by difficulty, stored as `rand_questions` on the attempt.
8. Inserts a new `attempts` row with `type='CourseItem'`, `enrollment_id`, `item_id`, `attempt_number`, `status='In Progress'`, and `rand_questions` (if applicable).
9. Returns the created attempt.

### How it does it

#### Database objects touched

**`course_enrollments` + `course_items` + `meta_assignments` tables**
- Verify enrollment, resolve item's meta_assignment.

**`course_modules` + `course_items` tables**
- Determine the previous item for sequential gating.

**`attempts` table**
- Check for existing in-progress attempt.
- Query `MAX(attempt_number)` to determine the next attempt number.
- Insert the new attempt.

**`tasks` + `task_questions` + `questions` tables** (for Randomized Quiz)
- Resolve the task type, fetch the question pool by difficulty, select the subset.

#### Data transformations
- The attempt counter increments per start, enabling re-attempts.
- Sequential gating is computed — the previous item's latest attempt must be `Completed`.
- For `Randomized Quiz` items, questions are randomly selected at start time and stored in `rand_questions` on the attempt.

#### Response contract
- `200 OK` - Returns the `AttemptSchema` (the created or existing attempt).
- `404 Not Found` - `{ message: "Enrollment or item not found" }`.
- `422 Unprocessable Entity` - If the item is locked or max attempts exceeded.

---

## `PATCH /v1/course/progress/{enrollment_id}/submit/{item_id}`

### Purpose
Submit answers for a task-type course item, or mark a content-type item as completed.

### What the route does
1. Validates the `enrollment_id` and `item_id` path parameters and request body.
2. Verifies the enrollment and item exist. Resolves the item's `meta_assignment`.
3. Finds the latest in-progress attempt for this item.
4. For content items: marks the attempt as `Completed`.
5. For task items: determines the question set, scores the answers (see `quiz-scoring.md`), updates the attempt with marks/percentage/status/completed_at/answers.
6. If any course item fails, the enrollment status is set to `Failed`.
7. Returns the updated attempt.

### How it does it

#### Request body schema
For content-type items, no body is required (or an empty body).

| Field     | Type                                                | Required | Notes                                                                                                                                |
|:----------|:----------------------------------------------------|:---------|:-------------------------------------------------------------------------------------------------------------------------------------|
| `answers` | `{ questionId: UUID, selectedOptionIds: UUID[] }[]` | No       | Required for task-type items. Ignored for content-type items. |

#### Database objects touched

**`course_enrollments` + `course_items` + `meta_assignments` tables**
- Verify enrollment, resolve item's meta_assignment for type/taskId/passingPercentage.

**`attempts` table**
- Query for the latest in-progress attempt by `(enrollment_id, item_id, type='CourseItem', status='In Progress')`.
- Update with: `status`, `marks`, `percentage_score`, `answers`, `completed_at`.

**`tasks` + `task_questions` + `questions` + `question_options` tables**
- For task-type items: resolve the task, question set, and correct options for scoring.

**`course_enrollments` table**
- If the item fails, update `status = 'Failed'`.

#### Data transformations
- Scoring follows `docs/flows/quiz-scoring.md`.
- `passing_percentage` comes from `meta_assignments` (NOT NULL for Task type).
- Content items flip the attempt status to `Completed` with no scoring.

#### Response contract
- `200 OK` - Returns the updated `AttemptSchema`.
- `404 Not Found` - `{ message: "Enrollment or item not found" }`.
- `422 Unprocessable Entity` - If the item is not in progress or task-type answers are missing/invalid.

---

## `POST /v1/course/reassign/{enrollment_id}`

### Purpose
Re-assign an existing course enrollment to its trainee after failure.

### What the route does
1. Validates the `enrollment_id` path parameter.
2. Finds the enrollment by ID.
3. Verifies the enrollment is in `"Failed"` status.
4. Creates a new `course_enrollments` row for the trainee with the same `course_id`, incrementing `reassigned_index`.
5. Returns success.

#### Response contract
- `201 Created` - Empty body.
- `404 Not Found` - `{ message: "Enrollment not found" }`.
- `422 Unprocessable Entity` - If the enrollment is not in `"Failed"` status.
