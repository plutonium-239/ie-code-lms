# Generated Question Session API Routes

Base prefix: `/v1/generated-session`

---

## `POST /v1/generated-session/create/{process_id}`

### Purpose
Create a new AI question generation session for a process.

### What the route does
1. Validates the `process_id` path parameter and request body.
2. Verifies the process exists.
3. Inserts a new row into `generated_question_sessions`.
4. Calls the external AI service to generate questions based on the session parameters.
5. Inserts the generated questions into `questions` with `generated_session_id` set.
6. Updates the session row with the generated question IDs.
7. Returns the completed session.

### How it does it

#### Request body schema
| Field        | Type      | Required | Notes                                   |
|:-------------|:----------|:---------|:----------------------------------------|
| `title`      | `string`  | No       | Optional session title.                 |
| `numEasy`    | `integer` | Yes      | Number of easy questions to generate.   |
| `numMedium`  | `integer` | Yes      | Number of medium questions to generate. |
| `numHard`    | `integer` | Yes      | Number of hard questions to generate.   |
| `tags`       | `UUID[]`  | No       | Tag IDs to scope the generation.        |
| `contentIds` | `UUID[]`  | No       | Content IDs to use as source material.  |

#### Database objects touched

**`processes` table**
- Query by `id` = `process_id` to confirm the process exists.

**`generated_question_sessions` table**
- Insert a row with `process_id`, `title`, `num_easy`, `num_medium`, `num_hard`, `tags`, `content_ids`, `created_by` from the authenticated user context.
- `questions`: initially empty array.

**`questions` table**
- For each question returned by the AI service:
  - Insert a row with `text`, `type`, `difficulty`, `process_id`, `generated_session_id` = new session id, and `status` = `"Draft"`.
  - For objective questions, insert corresponding rows into `question_options`.

**`generated_question_sessions` table**
- Update the session row to set `questions` to the array of newly created question IDs.

#### Data transformations
- The AI service request is constructed from `numEasy`, `numMedium`, `numHard`, `tags`, and `contentIds`.
- Generated question difficulties map to `difficulty_level_enum` values.
- `questions` array on the session is populated after question insertion completes.

#### Response contract
- `201 Created` - Returns the full `GeneratedSessionSchema` object.
- `422 Unprocessable Entity` - Zod validation failure.

---

## `GET /v1/generated-session/all/{process_id}`

### Purpose
Retrieve all generated question sessions for a specific process.

### What the route does
1. Validates the `process_id` path parameter.
2. Verifies the process exists.
3. Queries `generated_question_sessions` by `process_id`.
4. Returns the sessions.

### How it does it

#### Request body schema
No request body.

| Param        | Type          | Required | Notes                         |
|:-------------|:--------------|:---------|:------------------------------|
| `process_id` | `UUID` (path) | Yes      | Process to list sessions for. |

#### Database objects touched

**`processes` table**
- Query by `id` = `process_id` to confirm the process exists.

**`generated_question_sessions` table**
- Query by `process_id` = `process_id`.

#### Data transformations
- None.

#### Response contract
- `200 OK` - Returns `GeneratedSessionSchema[]`.
- `404 Not Found` - `{ message: "Process not found" }` if the process does not exist.

---

## `PATCH /v1/generated-session/{session_id}`

### Purpose
Bulk update the workflow status of all questions in a generated session.

### What the route does
1. Validates the `session_id` path parameter and request body.
2. Finds the session by ID.
3. Updates the `status` of all questions where `generated_session_id` matches the session.
4. Returns the session.

### How it does it

#### Request body schema
| Field       | Type              | Required     | Notes        |     |                                                      |
|:------------|:------------------|:-------------|:-------------|:----|:-----------------------------------------------------|
| `newStatus` | `enum('Pending' \ | 'Approved' \ | 'Rejected')` | Yes | New status to apply to all questions in the session. |

#### Database objects touched

**`generated_question_sessions` table**
- Query by `id` = `session_id` to confirm the session exists.

**`questions` table**
- Update all rows where `generated_session_id` = `session_id`.
- Set `status` to the value mapped from `newStatus`.
- `updated_by`: set from the authenticated user context.

#### Data transformations
- `newStatus` maps to the question status field: `"Pending"` maps to `"Draft"`, `"Approved"` maps to `"Published"`, `"Rejected"` maps to `"Deleted"`.

#### Response contract
- `200 OK` - Returns the full `GeneratedSessionSchema` object.
- `404 Not Found` - `{ message: "Session not found" }` if no session matches `session_id`.
- `422 Unprocessable Entity` - Zod validation failure.
