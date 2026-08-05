# Question API Routes

Base prefix: `/v1/question`

The `QuestionSchema` response object includes a `tags` array of `TagSchema` objects, populated by joining `question_tags` → `tags`. Tags are assigned to questions at creation time (via `tagIds`) or during AI generation (see `/generated-session`). Tags are not editable after creation.

---

## `POST /v1/question/create`

### Purpose
Create a new question within a process, optionally with answer options and tags.

### What the route does
1. Validates the request body.
2. Verifies the process exists.
3. Inserts a new row into `questions`.
4. If the question type is `"Objective"`, inserts rows into `question_options` linked to the new question.
5. If `tagIds` is provided, inserts rows into `question_tags` linking the question to the specified tags.
6. Returns the created question with its options and tags hydrated.

### How it does it

#### Request body schema
| Field                 | Type                                             | Required | Notes                                                          |
|:----------------------|:-------------------------------------------------|:---------|:---------------------------------------------------------------|
| `text`                | `string`                                         | Yes      | Question text.                                                 |
| `type`                | `enum('Objective' / 'Subjective')`               | Yes      | Question type.                                                 |
| `processId`           | `UUID`                                           | Yes      | The process this question belongs to.                          |
| `allowMultiple`       | `boolean`                                        | No       | Whether multiple options can be selected. Defaults to `false`. |
| `correctAnswerNote`   | `string`                                         | No       | Explanation of the correct answer, shown in review.            |
| `subjectiveGuideline` | `string`                                         | No       | Grading guideline for subjective questions.                    |
| `maxMarks`            | `integer`                                        | No       | Maximum marks for this question.                               |
| `difficulty`          | `enum('Beginner' / 'Intermediate' / 'Advanced')` | No       | Defaults to `"Intermediate"`.                                  |
| `options`             | `{ text: string, isCorrect: boolean }[]`         | No       | Answer options. Required for `"Objective"` type.               |
| `tagIds`              | `UUID[]`                                         | No       | Tag IDs to associate with this question.                       |

#### Database objects touched

**`processes` table**
- Query by `id` = `processId` to confirm the process exists.

**`questions` table**
- Insert a single row with:
  - `text`, `type`, `process_id`, `allow_multiple`, `correct_answer_note`, `subjective_guideline`, `max_marks`, `difficulty` from request.
  - `status`: defaults to `"Draft"`.
  - `created_by`: from the authenticated user context.
  - `created_at`, `updated_at`: default `CURRENT_TIMESTAMP`.

**`question_options` table**
- For each option in `options`:
  - Insert a row with `question_id` = new question id, `text`, `is_correct`, and `sort_order` set to the array index.

**`question_tags` join table**
- For each tag ID in `tagIds`:
  - Insert a row with `question_id` = new question id, `tag_id` = the tag ID.
  - Conflicts (duplicate tag assignments) are ignored.

#### Data transformations
- `options` are only inserted when `type` is `"Objective"`, and will be nullish for a `"Subjective"` question. This is already validated by the zod schema.
- `sort_order` is derived from the array index of each option.
- `tagIds` are validated as UUIDs; the caller must pass existing tag IDs (tags are created via the `/tag` API).

#### Response contract
- `201 Created` - Returns the full `QuestionSchema` object (including resolved options and tags).
- `422 Unprocessable Entity` - Zod validation failure.

---

## `PATCH /v1/question/update/{question_id}`

### Purpose
Update an existing question and optionally replace its answer options.

### What the route does
1. Validates the `question_id` path parameter and request body.
2. Finds the question by ID.
3. If the `status` is not `Draft` and
  the request body contains `text`/`type`/`allowMultiple`/`maxMarks`/`options` 
  OR
  the `type` of the existing question is `"Subjective"` and `options` are provided
  then reject the request with a 422.
4. Applies the provided fields as an update on `questions`.
5. If `options` are provided, deletes all existing options for this question and inserts the new set.
6. Returns the updated question with its options and tags hydrated.

### How it does it

#### Request body schema
All fields are optional. Partial updates are supported.

| Field                 | Type                                                   | Required | Notes                                       |
|:----------------------|:-------------------------------------------------------|:---------|:--------------------------------------------|
| `text`                | `string`                                               | No       | Question text.                              |
| `type`                | `enum('Objective' / 'Subjective')`                     | No       | Question type.                              |
| `allowMultiple`       | `boolean`                                              | No       | Whether multiple options can be selected.   |
| `correctAnswerNote`   | `string`                                               | No       | Explanation shown after answering.          |
| `subjectiveGuideline` | `string`                                               | No       | Grading guideline for subjective questions. |
| `maxMarks`            | `integer`                                              | No       | Maximum marks.                              |
| `difficulty`          | `enum('Beginner' / 'Intermediate' / 'Advanced')`       | No       | Difficulty level.                           |
| `status`              | `enum('Draft' / 'Published' / 'Archived' / 'Deleted')` | No       | Publication status.                         |
| `options`             | `{ text: string, isCorrect: boolean }[]`               | No       | If provided, replaces all existing options. |

#### Database objects touched

**`questions` table**
- Query by `id` = `question_id`.
- If found, update only the fields present in the request body.
- `updated_by`: set from the authenticated user context.

**`question_options` table**
- If `options` is present in the request body:
  - Delete all existing rows where `question_id` = `question_id`.
  - Insert new rows for each option with `question_id`, `text`, `is_correct`, and `sort_order` from array index.

**`question_tags` join table + `tags` table**
- Query `question_tags` by `question_id` and join `tags` to populate the `tags` array.

#### Data transformations
- Option replacement is atomic: old options are removed before new ones are inserted.
- `sort_order` is derived from the array index of each option.

#### Response contract
- `200 OK` - Returns the full updated `QuestionSchema` object (including resolved options and tags).
- `404 Not Found` - `{ message: "Question not found" }` if no question matches `question_id`.
- `422 Unprocessable Entity` - Zod validation failure.

---

## `GET /v1/question/check-title/{process_id}`

### Purpose
Check whether a question text is available (not already taken) within a process.

### What the route does
1. Validates the `process_id` path parameter and `title` query string.
2. Queries `questions` for a row with matching `process_id` and `text`.
3. Returns whether the text is available.

### How it does it

#### Request body schema
No request body.

| Param / Query | Type             | Required | Notes                                    |
|:--------------|:-----------------|:---------|:-----------------------------------------|
| `process_id`  | `UUID` (path)    | Yes      | Process to check within.                 |
| `title`       | `string` (query) | Yes      | Question text to check for availability. |

#### Database objects touched

**`questions` table**
- Query by `process_id` = `process_id` AND `text` = `title` (case-insensitive comparison recommended).

#### Data transformations
- None.

#### Response contract
- `200 OK` - Returns `{ available: boolean }`. `true` if no question with this text exists in the process; `false` otherwise.

---

## `GET /v1/question/process/{process_id}`

### Purpose
Retrieve paginated questions for a specific process, with optional filters.

### What the route does
1. Validates the `process_id` path parameter and optional query parameters.
2. Verifies the process exists.
3. Queries questions by `process_id`, optionally filtering by source, type, status, difficulty, and text search.
4. Returns the paginated results with options and tags hydrated.

### How it does it

#### Request body schema
No request body.

| Param / Query | Type                                                           | Required | Notes                                                                                                 |
|:--------------|:---------------------------------------------------------------|:---------|:------------------------------------------------------------------------------------------------------|
| `process_id`  | `UUID` (path)                                                  | Yes      | Process to list questions for.                                                                        |
| `page`        | `integer` (query)                                              | No       | Page number for pagination.                                                                           |
| `limit`       | `integer` (query)                                              | No       | Items per page.                                                                                       |
| `source`      | `string` (query)                                               | No       | Filter by source (e.g., `"Bank"`, `"Inline"`). Matches `generated_session_id` being null or not null. |
| `type`        | `enum('Objective' / 'Subjective')` (query)                     | No       | Filter by question type.                                                                              |
| `status`      | `enum('Draft' / 'Published' / 'Archived' / 'Deleted')` (query) | No       | Filter by publication status.                                                                         |
| `difficulty`  | `enum('Beginner' / 'Intermediate' / 'Advanced')` (query)       | No       | Filter by difficulty.                                                                                 |
| `tagIds`      | `UUID[]` (query)                                               | No       | Filter by tag IDs. Only questions associated with all of these tags are returned.                     |
| `query`       | `string` (query)                                               | No       | Search filter. Matches question text containing this substring.                                       |

#### Database objects touched

**`processes` table**
- Query by `id` = `process_id` to confirm the process exists.

**`questions` table**
- Query by `process_id` = `process_id`.
- If `source` = `"Bank"`, filter where `generated_session_id` IS NULL.
- If `source` = `"Inline"`, filter where `generated_session_id` IS NOT NULL.
- If `type` is provided, filter where `type` = `type`.
- If `status` is provided, filter where `status` = `status`.
- If `difficulty` is provided, filter where `difficulty` = `difficulty`.
- If `query` is provided, filter where `text` ILIKE `%query%`.
- If `tagIds` is provided, filter to questions that have rows in `question_tags` for all of the given tag IDs (subquery or join).
- Apply `LIMIT` and `OFFSET` based on `page` and `limit`.

**`question_options` table**
- Query by `question_id` for each question found, to populate the response.

**`question_tags` join table + `tags` table**
- For each question found, query `question_tags` by `question_id` and join `tags` to populate the `tags` array.

#### Data transformations
- Pagination offset calculated as `(page - 1) * limit`.
- Each question's `options` array is populated from `question_options` rows.
- Each question's `tags` array is populated from the joined `tags` rows.

#### Response contract
- `200 OK` - Returns `QuestionSchema[]`.
- `404 Not Found` - `{ message: "Process not found" }` if the process does not exist.
