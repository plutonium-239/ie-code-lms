# Tag API Routes

Tag base prefix: `/v1/tag`
Content tag base prefix: `/v1/tag/content-generated`

---

## `POST /v1/tag/create`

### Purpose
Create multiple new tags scoped to a process.

### What the route does
1. Validates the request body.
2. Verifies the process exists.
3. Checks that no tags with the same name already exist for this process.
4. If any are duplicate, throw error.
5. Inserts new rows into `tags` if all are unique.
6. Returns the created tag.

### How it does it

#### Request body schema
| Field       | Type       | Required | Notes                             |
|:------------|:-----------|:---------|:----------------------------------|
| `tags`      | `NewTag[]` | Yes      | The list of new tags to create.   |
| `processId` | `UUID`     | Yes      | The process these tags belong to. |

where `NewTag` is:
| Field         | Type     | Required | Notes                                                    |
|:--------------|:---------|:---------|:---------------------------------------------------------|
| `name`        | `string` | Yes      | Tag name. Must be unique per process.                    |
| `color`       | `string` | Yes      | Hex color code. Generate a random color if not provided. |
| `description` | `string` | No       | Optional tag description.                                |

#### Database objects touched

**`processes` table**
- Query by `id` = `processId` to confirm the process exists.

**`tags` table**
- For each new tag: 
	- query by `name` = `name` AND `process_id` = `processId` to check for duplicates (`tags_process_id_name_key`).
	- Insert a single row with `name`, `process_id`, `color`, `description`, `created_by` from the authenticated user context.

#### Data transformations
- `color` is generated from the name when omitted.

#### Response contract
- `201 Created` - Returns the full `TagSchema[]` object.
- `404 Not Found` - `{ message: "Process not found" }` if the process does not exist.
- `409 Conflict` - `{ message: "Tag already exists in this process" }` if any name-process combination already exists.
- `422 Unprocessable Entity` - Zod validation failure.

---

## `GET /v1/tag/process/{process_id}`

### Purpose
Retrieve all tags for a specific process, optionally filtered by name.

### What the route does
1. Validates the `process_id` path parameter and optional `q` query string.
2. Verifies the process exists.
3. Queries tags by `process_id`, optionally filtering by name containing `q`.
4. Returns the matching tags.

### How it does it

#### Request body schema
No request body.

| Param / Query | Type             | Required | Notes                                                           |
|:--------------|:-----------------|:---------|:----------------------------------------------------------------|
| `process_id`  | `UUID` (path)    | Yes      | Process to list tags for.                                       |
| `q`           | `string` (query) | No       | Search filter. Matches tags whose name contains this substring. |

#### Database objects touched

**`processes` table**
- Query by `id` = `process_id` to confirm the process exists.

**`tags` table**
- Query by `process_id` = `process_id`.
- If `q` is provided, additionally filter where `name` ILIKE `%q%`.

#### Data transformations
- None.

#### Response contract
- `200 OK` - Returns `TagSchema[]`.
- `404 Not Found` - `{ message: "Process not found" }` if the process does not exist.

---

## `PATCH /v1/tag/update/{id}`

### Purpose
Update an existing tag by ID.

### What the route does
1. Validates the `id` path parameter and request body.
2. Finds the tag by ID.
3. Applies the provided fields as an update.
4. Returns the updated tag.

### How it does it

#### Request body schema
All fields are optional. Partial updates are supported.

| Field         | Type     | Required | Notes            |
|:--------------|:---------|:---------|:-----------------|
| `name`        | `string` | No       | Tag name.        |
| `color`       | `string` | No       | Hex color code.  |
| `description` | `string` | No       | Tag description. |

#### Database objects touched

**`tags` table**
- Query by `id` = `id`.
- If found, update only the fields present in the request body.
- `updated_by`: set from the authenticated user context.

#### Data transformations
- Only fields present in the request body are written; omitted fields retain their existing values.

#### Response contract
- `200 OK` - Returns the full updated `TagSchema` object.
- `404 Not Found` - `{ message: "Tag not found" }` if no tag matches `id`.
- `422 Unprocessable Entity` - Zod validation failure.

---

## `GET /v1/tag/content-generated/{content_id}`

### Purpose
Retrieve AI-generated staging tags for a specific content item.

### What the route does
1. Validates the `content_id` path parameter.
2. Verifies the content exists.
3. Queries `generated_content_tags` by `content_id`.
4. Returns the staging tags.

### How it does it

#### Request body schema
No request body.

| Param        | Type          | Required | Notes                                 |
|:-------------|:--------------|:---------|:--------------------------------------|
| `content_id` | `UUID` (path) | Yes      | Content item to get staging tags for. |

#### Database objects touched

**`contents` table**
- Query by `id` = `content_id` to confirm the content exists.

**`generated_content_tags` table**
- Query by `content_id` = `content_id`.

#### Data transformations
- None.

#### Response contract
- `200 OK` - Returns `GeneratedTagSchema[]`.
- `404 Not Found` - `{ message: "Content not found" }` if the content does not exist.

---

## `PUT /v1/tag/content-generated/review`

### Purpose
Approve or reject a batch of AI-generated staging tags.

### What the route does
1. Validates the request body.
2. Verifies that the number of `approve` actions is <= 5. Otherwise returns 422.
3. Updates the status of each generated content tag in `generated_content_tags` according to the action.
4. Returns the updated generated tags.

### How it does it

#### Request body schema
| Field       | Type                                                  | Required | Notes                                                                    |
|:------------|:------------------------------------------------------|:---------|:-------------------------------------------------------------------------|
| `decisions` | `{tagId: UUID, action: enum('approve' / 'reject')}[]` | Yes      | Array of generated content tag IDs to review along with a chosen action. |

#### Database objects touched

**`generated_content_tags` table**
- Update rows where `id` is in `tagIds`.
	- For each `id`, set `status` to `"Selected"` if action is `"approve"`, or `"Rejected"` if action is `"reject"`.

#### Data transformations
- `action` string maps to `content_tag_status_enum` values: `"approve"` → `"Selected"`, `"reject"` → `"Rejected"`.

#### Response contract
- `200 OK` - Returns `GeneratedTagSchema[]` representing the updated generated tags.
- `422 Unprocessable Entity` - Zod validation failure, or when number of approves is more than 5.

---

## `PATCH /v1/tag/content-generated/accept/{content_id}`

### Purpose
Move all approved staging tags for a content item into standard tags and link them to the content.

### What the route does
1. Validates the `content_id` path parameter.
2. Verifies the content exists.
3. Finds all generated content tags for this content with status `"Selected"`.
4. For each selected tag, creates a corresponding row in `tags` (if it does not already exist) and links it to the content via `content_tags`.
5. Updates the content's `tagging_status` to `"Approved"`.
6. Returns the newly created standard tags.

### How it does it

#### Request body schema
No request body.

| Param        | Type          | Required | Notes                              |
|:-------------|:--------------|:---------|:-----------------------------------|
| `content_id` | `UUID` (path) | Yes      | Content item to finalize tags for. |

#### Database objects touched

**`contents` table**
- Query by `id` = `content_id` to confirm the content exists.

**`generated_content_tags` table**
- Query by `content_id` = `content_id` AND `status` = `"Selected"`.

**`tags` table**
- For each selected generated tag, check if a tag with the same `name` and `process_id` (inferred from the content's `process_id`) already exists.
- If not, insert a new row with `name`, `process_id`, `created_by` from the authenticated user context.

**`content_tags` join table**
- Insert one row per finalized tag linking `content_id` to the tag's `id`.

**`contents` table**
- Update the content row to set `tagging_status` to `"Approved"`.

#### Data transformations
- Generated tag names are promoted to standard `tags.name` values.
- The content's `tagging_status` transitions from `"Waiting for Approval"` (or `"Untagged"`) to `"Approved"`.

#### Response contract
- `200 OK` - Returns `TagSchema[]` representing the standard tags now linked to the content.
- `404 Not Found` - `{ message: "Content not found" }` if the content does not exist.
