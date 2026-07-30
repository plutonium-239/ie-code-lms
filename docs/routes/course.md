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
4. If modules are provided, inserts rows into `course_modules` and `course_items` for each module and item.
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

`ItemSchema` shape:
| Field        | Type                       | Required | Notes                               |
|:-------------|:---------------------------|:---------|:------------------------------------|
| `sort_order` | `integer`                  | Yes      | Display order within the module.    |
| `type`       | `enum('Content' / 'Task')` | Yes      | Item type.                          |
| `content_id` | `UUID`                     | No       | Required when `type` = `"Content"`. |
| `task_id`    | `UUID`                     | No       | Required when `type` = `"Task"`.    |

#### Database objects touched

**`processes` table**
- Query by `id` = `processId` to confirm the process exists.

**`courses` table**
- Insert a single row with `title`, `description`, `process_id`, `thumbnail`, `status` defaults to `"Draft"`.
- `created_by`: from the authenticated user context.
- `created_at`, `updated_at`: default `CURRENT_TIMESTAMP`.

**`course_modules` table**
- For each module in `modules`:
  - Insert a row with `course_id` = new course id, `sort_order`, `title`, `description`.

**`course_items` table**
- For each item in a module's `items` array:
  - Insert a row with `module_id` = the module's id, `sort_order`, `type`, `content_id`, `task_id`.

#### Data transformations
- `title` uniqueness is enforced per process by the `courses_process_id_title_key` unique constraint.
- For each item, exactly one of `content_id` or `task_id` must be non-null based on `type`, enforced by the `chk_item_reference` check constraint.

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

#### Data transformations
- None.

#### Response contract
- `200 OK` - Returns `CourseSchema[]`.
- `404 Not Found` - `{ message: "Process not found" }` if the process does not exist.

---

## `GET /v1/course/{course_id}`

### Purpose
Retrieve a single course by its ID, including all modules and items.

### What the route does
1. Validates the `course_id` path parameter.
2. Queries `courses` by ID.
3. Joins `course_modules` and `course_items` to build the full course structure.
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
- `200 OK` - Returns the full `CourseSchema` object (including resolved modules and items).
- `404 Not Found` - `{ message: "Course not found" }` if no course matches `course_id`.

---

## `PATCH /v1/course/update/{course_id}`

### Purpose
Update an existing course, including optionally replacing all modules and items.

### What the route does
1. Validates the `course_id` path parameter and request body.
2. Finds the course by ID.
3. Applies the provided fields as an update on `courses`.
4. If `modules` are provided, deletes all existing modules and items for this course and inserts the new set.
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
- Query by `id` = `course_id`.
- If found, update only the fields present in the request body.
- `updated_by`: set from the authenticated user context.

**`course_modules` table**
- If `modules` is present in the request body:
  - Delete all existing rows where `course_id` = `course_id`.
  - Insert new rows for each module with `course_id`, `sort_order`, `title`, `description`.

**`course_items` table**
- For each item in the new modules:
  - Insert a row with `module_id` = the module's id, `sort_order`, `type`, `content_id`, `task_id`.

#### Data transformations
- Module/item replacement is atomic: old modules and items are removed before new ones are inserted.
- For each item, exactly one of `content_id` or `task_id` must be non-null based on `type`.

#### Response contract
- `200 OK` - Returns the full updated `CourseSchema` object.
- `404 Not Found` - `{ message: "Course not found" }` if no course matches `course_id`.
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

### How it does it

#### Request body schema
No request body.

| Param       | Type          | Required | Notes                         |
|:------------|:--------------|:---------|:------------------------------|
| `course_id` | `UUID` (path) | Yes      | Course to list assignees for. |

#### Database objects touched

**`courses` table**
- Query by `id` = `course_id` to confirm the course exists.

**`course_enrollments` table**
- Query by `course_id` = `course_id`.

#### Data transformations
- None.

#### Response contract
- `200 OK` - Returns `EnrollmentSchema[]`.
- `404 Not Found` - `{ message: "Course not found" }` if the course does not exist.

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
| Field         | Type           | Required | Notes                           |
|:--------------|:---------------|:---------|:--------------------------------|
| `assigneeIds` | `UUID[]`       | Yes      | At least one user ID to enroll. |
| `dueDate`     | `ISO datetime` | Yes      | Enrollment deadline.            |

#### Database objects touched

**`courses` table**
- Query by `id` = `course_id` to get the course details and confirm it exists.

**`users` table**
- Query by `id` IN `assigneeIds` to confirm all users exist.

**`user_processes` join table**
- Verify each user is enrolled in the course's process.

**`course_enrollments` table**
- For each user ID, insert a row with:
  - `course_id` = `course_id`
  - `trainee_id` = the user ID
  - `process_id` = the course's process
  - `assigned_by` = the authenticated user
  - `status`: defaults to `"Pending"`

#### Data transformations
- None.

#### Response contract
- `201 Created` - Empty body. Users successfully enrolled.
- `404 Not Found` - `{ message: "Course not found" }` if the course does not exist, or `{ message: "User <id> is not enrolled in this process" }` if a user ID is not in the process.
- `422 Unprocessable Entity` - Zod validation failure.

---

## `GET /v1/course/check-title/{process_id}`

### Purpose
Check whether a course title is available within a process.

### What the route does
1. Validates the `process_id` path parameter and `query` query string.
2. Queries `courses` for a row with matching `process_id` and `title`.
3. Returns whether the title is available.

### How it does it

#### Request body schema
No request body.

| Param / Query | Type             | Required | Notes                            |
|:--------------|:-----------------|:---------|:---------------------------------|
| `process_id`  | `UUID` (path)    | Yes      | Process to check within.         |
| `query`       | `string` (query) | Yes      | Title to check for availability. |

#### Database objects touched

**`courses` table**
- Query by `process_id` = `process_id` AND `title` = `query` (case-insensitive comparison recommended).

#### Data transformations
- None.

#### Response contract
- `200 OK` - Returns `{ available: boolean }`. `true` if no course with this title exists; `false` otherwise.

---

## `GET /v1/course/enrollments/user/{process_id}/{user_id}`

### Purpose
Retrieve all course enrollments for a specific user within a process.

### What the route does
1. Validates the `process_id` and `user_id` path parameters.
2. Verifies the process and user exist.
3. Queries `course_enrollments` by `process_id` and `trainee_id`.
4. Returns the enrollments.

### How it does it

#### Request body schema
No request body.

| Param        | Type          | Required | Notes                        |
|:-------------|:--------------|:---------|:-----------------------------|
| `process_id` | `UUID` (path) | Yes      | Process context.             |
| `user_id`    | `UUID` (path) | Yes      | User to get enrollments for. |

#### Database objects touched

**`processes` table**
- Query by `id` = `process_id` to confirm the process exists.

**`users` table**
- Query by `id` = `user_id` to confirm the user exists.

**`course_enrollments` table**
- Query by `process_id` = `process_id` AND `trainee_id` = `user_id`.

#### Data transformations
- None.

#### Response contract
- `200 OK` - Returns `EnrollmentSchema[]`.
- `404 Not Found` - `{ message: "User or process not found" }` if either does not exist.

---

## `GET /v1/course/enrollments/process/{process_id}`

### Purpose
Retrieve every course enrollment across an entire process (all trainees).

### What the route does
1. Validates the `process_id` path parameter.
2. Verifies the process exists.
2. Verifies that the authenticated user is a trainer/admin of the process. Otherwise returns 403.
3. Queries `course_enrollments` by `process_id`.
4. Returns the enrollments.

### How it does it

#### Request body schema
No request body.

| Param        | Type          | Required | Notes                                |
|:-------------|:--------------|:---------|:-------------------------------------|
| `process_id` | `UUID` (path) | Yes      | Process to list all enrollments for. |

#### Database objects touched

**`processes` table**
- Query by `id` = `process_id` to confirm the process exists.

**`course_enrollments` table**
- Query by `process_id` = `process_id`.

#### Data transformations
- None.

#### Response contract
- `200 OK` - Returns `EnrollmentSchema[]`.
- `403 Forbidden` - `{ message: "Not authorized to access this resource." }`
- `404 Not Found` - `{ message: "Process not found" }` if the process does not exist.

---

## `GET /v1/course/enrollment/{enrollment_id}`

### Purpose
Retrieve a single enrollment by its ID.

### What the route does
1. Validates the `enrollment_id` path parameter.
2. Queries `course_enrollments` by ID.
3. Returns the enrollment.

### How it does it

#### Request body schema
No request body.

| Param           | Type          | Required | Notes                   |
|:----------------|:--------------|:---------|:------------------------|
| `enrollment_id` | `UUID` (path) | Yes      | Enrollment to retrieve. |

#### Database objects touched

**`course_enrollments` table**
- Query by `id` = `enrollment_id`.

#### Data transformations
- None.

#### Response contract
- `200 OK` - Returns the full `EnrollmentSchema` object.
- `404 Not Found` - `{ message: "Enrollment not found" }` if no enrollment matches `enrollment_id`.

---

## `GET /v1/course/progress/{enrollment_id}`

### Purpose
Retrieve the full progress tree for an enrollment - all modules and items with their current progress states.

### What the route does
1. Validates the `enrollment_id` path parameter.
2. Verifies the enrollment exists.
3. Loads the course structure (modules + items) ordered by `sort_order`.
4. Joins with `enrollment_item_progress` for each item.
5. Computes the locked/unlocked state for each item (sequential unlocking - an item is unlocked only when the previous item in the same module is `Completed`, and the previous module's last item is `Completed`).
6. Returns the full progress tree.

### How it does it

#### Request body schema
No request body.

| Param           | Type          | Required | Notes                           |
|:----------------|:--------------|:---------|:--------------------------------|
| `enrollment_id` | `UUID` (path) | Yes      | Enrollment to get progress for. |

#### Database objects touched

**`course_enrollments` table**
- Query by `id` = `enrollment_id` to confirm the enrollment exists and get `course_id`.

**`course_modules` table**
- Query by `course_id`, ordered by `sort_order`.

**`course_items` table**
- Query by `module_id` IN (the retrieved module IDs), ordered by `sort_order`.

**`enrollment_item_progress` table**
- Query by `enrollment_id` = `enrollment_id` to get all existing progress rows.

#### Data transformations
- Items without a progress row are `Locked` by default.
- The first item in the first module is `Pending` (unlocked) if no progress exists yet.
- An item is `Pending` (unlocked) only when the previous item (by `sort_order`, across module boundaries) is `Completed`.
- Items with existing progress rows use their stored `status`.

#### Response contract
- `200 OK` - Returns `{ enrollment: EnrollmentSchema, modules: [{ ...ModuleSchema, items: [{ ...ItemSchema, progress: EnrollmentItemProgressSchema | null }] }] }`.
- `404 Not Found` - `{ message: "Enrollment not found" }` if the enrollment does not exist.

---

## `PATCH /v1/course/progress/{enrollment_id}/start/{item_id}`

### Purpose
Start a course item attempt. Transitions the item to `"In Progress"` and creates a progress record.

### What the route does
1. Validates the `enrollment_id` and `item_id` path parameters.
2. Verifies the enrollment exists.
3. Verifies the item exists and belongs to the enrollment's course.
4. Verifies the item is unlocked (the previous item is `Completed`, or it is the first item).
5. Upserts the `enrollment_item_progress` row: sets status to `"In Progress"`, increments attempt.
6. Unlocks the next item (sets its status from `Locked` to `Pending` if it has no progress row, or creates a progress row with `Pending`).
7. Returns the updated item progress.

### How it does it

#### Request body schema
No request body.

#### Database objects touched

**`course_enrollments` table**
- Query by `id` = `enrollment_id` to confirm enrollment and get `course_id`.

**`course_items` table**
- Query by `id` = `item_id` to confirm the item exists and belongs to the course.

**`course_modules` table + `course_items` table**
- Determine the previous and next items by `sort_order` across module boundaries to check unlock state and unlock the next item.

**`enrollment_item_progress` table**
- Upsert the row for `(enrollment_id, item_id)`:
  - If no row exists: insert with `status = "In Progress"`, `attempt = 1`.
  - If a row exists (re-attempt): update `status = "In Progress"`, `attempt = attempt + 1`.
- For `Randomized Quiz` task items: randomly select `num_easy`/`num_medium`/`num_hard` questions from the task's pool (split by difficulty) and store in `rand_questions`.
- For the next item: if no progress row exists, insert with `status = "Pending"`.

#### Data transformations
- The attempt counter increments per start, enabling re-attempts.
- Unlocking is sequential: only the immediately next item is unlocked.
- For `Randomized Quiz` items, questions are randomly selected at start time and stored in `rand_questions` on the progress row.

#### Response contract
- `200 OK` - Returns the updated `EnrollmentItemProgressSchema` object.
- `404 Not Found` - `{ message: "Enrollment or item not found" }` if either does not exist.
- `422 Unprocessable Entity` - If the item is `Locked` (previous item not completed) or already `In Progress`.

---

## `PATCH /v1/course/progress/{enrollment_id}/submit/{item_id}`

### Purpose
Submit answers for a task-type (quiz) course item, or mark a content-type item as completed.

### What the route does
1. Validates the `enrollment_id` and `item_id` path parameters and request body.
2. Verifies the enrollment exists.
3. Verifies the item exists and belongs to the enrollment's course.
4. Verifies the item's progress status is `"In Progress"`.
5. For task-type items: determines the question set (uses `rand_questions` from the progress row for randomized quizzes, otherwise uses the task's `task_questions`). Scores the submitted answers using the quiz scoring flow.
6. For content-type items: marks the item as `"Completed"` (no answers needed).
7. Updates the `enrollment_item_progress` row with results.
8. Returns the updated item progress.

### How it does it

#### Request body schema
For content-type items, no body is required (or an empty body).

| Field     | Type                                                | Required | Notes                                                                                                                                |
|:----------|:----------------------------------------------------|:---------|:-------------------------------------------------------------------------------------------------------------------------------------|
| `answers` | `{ questionId: UUID, selectedOptionIds: UUID[] }[]` | No       | Required for task-type items. `selectedOptionIds` are the UUIDs of the options the learner selected. Ignored for content-type items. |

#### Database objects touched

**`course_enrollments` table**
- Query by `id` = `enrollment_id` to confirm enrollment and get `course_id`.

**`course_items` table**
- Query by `id` = `item_id` to confirm the item and determine its `type`.

**`enrollment_item_progress` table**
- Query for the progress row by `(enrollment_id, item_id)`.
- Update with:
  - `status`: `"Completed"` if passed or content-type, `"Failed"` if task-type and not passed.
  - `submitted_answers`: JSON containing the submitted answers (for task-type).
  - `marks`: calculated score (for task-type), `null` for content-type.
  - `percentage_score`: `(marks / max_marks) * 100` (for task-type), `null` for content-type.
  - `qualified`: `true` if passed or content-type, `false` if failed.

**`tasks` table**
- If task-type, query by `id` = item's `task_id` to get task metadata (passing percentage, max marks).

**`task_questions` + `question_options` tables**
- If task-type, query to get all questions and their correct options for scoring.

#### Data transformations
- Scoring follows the `docs/flows/quiz-scoring.md` flow for objective quiz questions.
- Content-type items are marked completed with no scoring.

#### Response contract
- `200 OK` - Returns the updated `EnrollmentItemProgressSchema` object.
- `404 Not Found` - `{ message: "Enrollment or item not found" }` if either does not exist.
- `422 Unprocessable Entity` - If the item is not in `"In Progress"` status, or task-type answers are missing/invalid.

---

## `POST /v1/course/reassign/{enrollment_id}`

### Purpose
Re-assign an existing course to its assignee.

### What the route does
1. Validates the `enrollment_id` path parameter.
2. Finds the enrollment by ID.
3. Verifies the item's progress status is `"Failed"`.
4. Creates a new course enrollment row for the assignee with the same course id and other enrollment parameters.
5. Returns success.

### How it does it

#### Request body schema
No request body.

#### Database objects touched

**`course_enrollments` table**
- Query by `id` = `enrollment_id` to get the original enrollment details.
- Insert a new row copying everything from the previous enrollment and incrementing `reassigned_index` by 1.

#### Data transformations
- The only transformation is the incrementing of the `reassigned_index`.

#### Response contract
- `201 Created` - Empty body. Sucessfully reassigned.
- `404 Not Found` - `{ message: "Enrollment not found" }` if the enrollment does not exist.
- `422 Unprocessable Entity` - Zod validation failure.
