# Quiz API Routes

Base prefix: `/v1/quiz`

Four stateless routes that power the trainee and manager quiz-taking experience. Role-gated server-side: managers get answer keys via `isTrainerOrAdmin`, trainees in Test mode never receive `isCorrect`.

All attempt-based routes (`/attempt`, `/sync`) take an `attempt_id` that is an `attempts.id`. The `type` path segment on `/attempt/latest` disambiguates whether `quiz_id` is an `assignment_id` or `course_item_id`.

The `attempt_id` used by `/attempt` and `/sync` comes from the `.start` response (for newly created attempts) or from `/attempt/latest` (for resuming or reviewing existing attempts). `course.progress.start` and `assignment.start` both return the created `AttemptSchema` (the attempt row, with its `id`).

---

## `GET /v1/quiz/questions/{meta_assignment_id}?attempt_id=UUID`

### Purpose
Return the questions to render for a quiz attempt or a manager preview.

### What the route does
1. Validates the `meta_assignment_id` path parameter and the optional `attempt_id` query parameter.
2. Fetches `meta_assignments` joined to `tasks` in one query. 404 if not found. 422 if the meta-assignment is not a Task type.
3. Branches on `attempt_id`:
   - **Without `attempt_id`** (manager preview): Verifies the caller is a trainer/admin via `isTrainerOrAdmin`. Returns the full question pool with `isCorrect` always present.
   - **With `attempt_id`** (trainee): Fetches the attempt by `id`. Verifies ownership — the attempt's parent (`assignments` or `course_enrollments` + `course_items`) must link back to the `meta_assignment_id` and the `traineeId` must match the caller. For randomized quizzes with a stored `rand_questions`, returns that subset; otherwise the full pool. `isCorrect` included only if the meta-assignment's `isPractice` is true.

### How it does it

#### Request body schema
No request body.

| Param / Query          | Type     | Required | Notes                                                                                          |
|:-----------------------|:---------|:---------|:-----------------------------------------------------------------------------------------------|
| `meta_assignment_id`   | `UUID` (path) | Yes      | The meta-assignment for the quiz.                                                         |
| `attempt_id`           | `UUID` (query) | No       | If present, fetch questions for this specific attempt. If absent, manager preview mode. |

#### Database objects touched

**`meta_assignments` + `tasks` tables**
- Query `meta_assignments` by `id` = `meta_assignment_id`, left join `tasks` via `task_id`. Reads `isPractice`, `type`, `task.type`.

**`attempts` table** (when `attempt_id` is provided)
- Query by `id` = `attempt_id`. Provides `rand_questions` and parent FKs for ownership verification.

**`assignments` / `course_enrollments` + `course_items` tables** (when `attempt_id` is provided)
- One query to verify: the parent's `traineeId` matches the caller AND the parent's `metaAssignmentId` matches the path param.

**`task_questions` join table**
- Query by `task_id`, ordered by `sort_order`, for the full pool (used when not randomized).

**`questions` / `question_options` tables**
- Query by the resolved question IDs; map to `QuizQuestionSchema`.

**`user_processes` join table**
- Via `isTrainerOrAdmin(userId, processId)` for manager detection (preview mode only).

#### Data transformations
- `isCorrect` is included when: preview mode (always) OR the meta-assignment's `isPractice` is true. Otherwise omitted entirely.
- For randomized quizzes, the attempt's stored `rand_questions` subset is returned in its stored order.

#### Response contract
- `200 OK` - `QuizQuestionSchema[]`.
- `403 Forbidden` - `{ message }` - caller is not the attempt owner or not a trainer/admin.
- `404 Not Found` - `{ message }` - meta-assignment or attempt not found.
- `422 Unprocessable Entity` - `{ message }` - the meta-assignment is not a Task type.

---

## `GET /v1/quiz/attempt/latest/{type}/{quiz_id}`

### Purpose
Resolve the latest attempt (in-progress or completed) for a quiz identified by its assignment or course item id.

### What the route does
1. Validates the `type` and `quiz_id` path parameters.
2. Branches on `type`:
   - `Assignment`: verifies the caller is the assignment's `traineeId`. Queries `attempts` by `assignment_id`, ordered by `attempt_number DESC`, takes the first. 404 if no attempts exist.
   - `CourseItem`: queries `attempts` joined to `course_enrollments` where `item_id = quiz_id` and `trainee_id = userId`. 404 if no attempt exists.
3. Returns the `AttemptInfoSchema`.

#### Request body schema
No request body.

| Param     | Type                                        | Required | Notes                                   |
|:----------|:--------------------------------------------|:---------|:----------------------------------------|
| `type`    | `enum('Assignment' / 'CourseItem')` (path) | Yes      | Which namespace to resolve from.        |
| `quiz_id` | `UUID` (path)                               | Yes      | `assignment_id` or `course_item_id`.    |

#### Database objects touched

**`assignments` table** (type=Assignment)
- Query by `id` = `quiz_id` to verify `traineeId`.

**`attempts` table**
- Query by `assignment_id` = `quiz_id` (Assignment) or `item_id` = `quiz_id` (CourseItem), ordered by `attempt_number DESC`, limit 1.

**`course_enrollments` table** (type=CourseItem)
- Joined to `attempts` for `traineeId` ownership check.

#### Response contract
- `200 OK` - `AttemptInfoSchema` - the latest attempt, including any saved answers.
- `403 Forbidden` - `{ message }` - caller is not the assignee/enrollee.
- `404 Not Found` - `{ message }` - no attempt found for this quiz.

---

## `GET /v1/quiz/attempt/{attempt_id}`

### Purpose
Return the current state of a single quiz attempt — for resume-after-refresh while in progress, and for post-submit review.

### What the route does
1. Validates the `attempt_id` path parameter.
2. Fetches the `attempts` row by `id`. 404 if missing.
3. Authorizes: fetches the parent's `traineeId` in one query based on `attempt.type` (`assignments` or `course_enrollments` + `course_items`). 403 if the caller is not the owner.
4. Maps the row into `AttemptInfoSchema` and returns it.

#### Request body schema
No request body.

| Param         | Type          | Required | Notes                |
|:--------------|:--------------|:---------|:---------------------|
| `attempt_id`  | `UUID` (path) | Yes      | `attempts.id`.       |

#### Database objects touched

**`attempts` table**
- Query by `id` = `attempt_id`.

**`assignments` table** (when `attempt.type = 'Assignment'`)
- Query by `id` = `attempt.assignmentId` for `traineeId` ownership check.

**`course_enrollments` + `course_items` tables** (when `attempt.type = 'CourseItem'`)
- Query `course_enrollments` by `id` = `attempt.enrollmentId`, join `course_items` by `attempt.itemId` for `traineeId` ownership check.

#### Data transformations
- `answers` is parsed from the JSONB column into `{ questionId, selectedOptionIds }[]`. While In Progress it is the trainee's draft (saved by `/sync`); once Completed/Failed it is the final submission.

#### Response contract
- `200 OK` - `AttemptInfoSchema` - the attempt's current state, including any saved answers.
- `403 Forbidden` - `{ message }` - caller is not the owner of this attempt.
- `404 Not Found` - `{ message }` - attempt not found.

---

## `PATCH /v1/quiz/sync/{attempt_id}`

### Purpose
Save the trainee's current answers as a draft snapshot, enabling resume-after-refresh.

### What the route does
1. Validates the `attempt_id` path parameter and the `answers` body.
2. Fetches the `attempts` row by `id`. 404 if missing.
3. Authorizes: fetches the parent's `traineeId` in one query. 403 if not the owner.
4. Checks the attempt is currently `In Progress`. 422 otherwise.
5. Overwrites the attempt's `answers` JSONB column with the new `answers` array. Does not touch grading fields.
6. Returns 204 No Content.

#### Request body schema

| Field     | Type                                                | Required | Notes                                |
|:----------|:----------------------------------------------------|:---------|:-------------------------------------|
| `answers` | `{ questionId: UUID, selectedOptionIds: UUID[] }[]` | Yes      | The current set of selected answers. |

#### Database objects touched

**`attempts` table**
- Query by `id` = `attempt_id`. Update `answers` = body `answers` only when `status = 'In Progress'`.

**`assignments` / `course_enrollments` tables**
- One query to verify `traineeId` ownership based on `attempt.type`.

#### Data transformations
- Sync writes a draft; the submit handler (on `/assignment/submit/{assignment_id}` and `/course/progress/{enrollment_id}/submit/{item_id}`) writes the final `answers` and grades in the same transaction. The distinction is enforced by the status gate.

#### Response contract
- `204 No Content` - draft saved.
- `403 Forbidden` - `{ message }` - caller is not the owner of this attempt.
- `404 Not Found` - `{ message }` - attempt not found.
- `422 Unprocessable Entity` - `{ message }` - attempt is not In Progress.
