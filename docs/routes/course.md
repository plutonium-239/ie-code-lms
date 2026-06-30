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
| Field               | Type             | Required | Notes                                     |
|:--------------------|:-----------------|:---------|:------------------------------------------|
| `title`             | `string`         | Yes      | Course title. Must be unique per process. |
| `description`       | `string`         | No       | Course description.                       |
| `processId`         | `UUID`           | Yes      | The process this course belongs to.       |
| `thumbnail`         | `string`         | No       | Thumbnail image URL.                      |
| `modules`           | `ModuleSchema[]` | No       | Array of modules, each containing items.  |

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

| Field               | Type                                                   | Required | Notes                                        |
|:--------------------|:-------------------------------------------------------|:---------|:---------------------------------------------|
| `title`             | `string`                                               | No       | Course title.                                |
| `description`       | `string`                                               | No       | Course description.                          |
| `thumbnail`         | `string`                                               | No       | Thumbnail image URL.                         |
| `status`            | `enum('Draft' / 'Published' / 'Archived' / 'Deleted')` | No       | Publication status.                          |
| `modules`           | `ModuleSchema[]`                                       | No       | If provided, replaces all modules and items. |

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
| Field         | Type          | Required | Notes                           |
|:--------------|:--------------|:---------|:--------------------------------|
| `assigneeIds` | `UUID[]`      | Yes      | At least one user ID to enroll. |
| `dueDate`     | `ISO datetime`| Yes      | Enrollment deadline.            |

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

## `GET /v1/course/enrollments/{process_id}/{user_id}`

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
