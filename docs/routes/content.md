# Content API Routes

Base prefix: `/v1/content`

---

## `POST /v1/content/create`

### Purpose
Create a new content item within a process.

### What the route does
1. Validates the request body.
2. Verifies the process exists.
3. Inserts a new row into `contents`.
4. Promotes the uploaded S3 object if `s3Key` is provided (retags `status=unclaimed` → `status=claimed`).
5. Returns the created content.

### How it does it

#### Request body schema
| Field             | Type                                                                                              | Required | Notes                                      |
|:------------------|:--------------------------------------------------------------------------------------------------|:---------|:-------------------------------------------|
| `title`           | `string`                                                                                          | Yes      | Content title. Must be unique per process. |
| `type`            | `enum('Video' / 'Presentation' / 'PDF' / 'Document' / 'Spreadsheet' / 'Embedded Link' / 'Image')` | Yes      | Content type.                              |
| `difficultyLevel` | `enum('Beginner' / 'Intermediate' / 'Advanced')`                                                  | Yes      | Difficulty classification.                 |
| `processId`       | `UUID`                                                                                            | Yes      | The process this content belongs to.       |
| `description`     | `string`                                                                                          | No       | Optional description.                      |
| `duration`        | `integer`                                                                                         | No       | Estimated time for the learner in minutes. |
| `url`             | `string`                                                                                          | No       | External link URL.                         |
| `videoLength`     | `integer`                                                                                         | No       | Video length in seconds.                   |
| `s3Key`           | `string`                                                                                          | No       | S3 key of the uploaded file.               |

#### Database objects touched

**`processes` table**
- Query by `id` = `processId` to confirm the process exists.

**`contents` table**
- Insert a single row with:
  - `title`, `type`, `difficulty_level`, `process_id`, `description`, `duration`, `url`, `video_length`, `s3_key` from request.
  - `status`: defaults to `"Draft"`.
  - `tagging_status`: defaults to `"Untagged"`.
  - `created_by`: from the authenticated user context.

#### Data transformations
- `title` uniqueness is enforced per process by the `contents_process_id_title_key` unique constraint.
- S3 promotion: if `s3Key` is provided, the corresponding S3 object is retagged from `status=unclaimed` to `status=claimed` after the DB row is inserted (see `docs/flows/upload-pipeline.md`).

#### Response contract
- `201 Created` - Returns the full `ContentSchema` object.
- `422 Unprocessable Entity` - Zod validation failure.

---

## `PATCH /v1/content/update/{content_id}`

### Purpose
Update metadata of an existing content item. File changes are not allowed.

### What the route does
1. Validates the `content_id` path parameter and request body.
2. Finds the content by ID.
3. Applies the provided fields as an update.
4. Returns the updated content.

### How it does it

#### Request body schema
All fields are optional. Partial updates are supported. File-related fields (`type`, `processId`, `url`, `s3Key`) cannot be changed.

| Field             | Type                                                   | Required | Notes                      |
|:------------------|:-------------------------------------------------------|:---------|:---------------------------|
| `title`           | `string`                                               | No       | Content title.             |
| `difficultyLevel` | `enum('Beginner' / 'Intermediate' / 'Advanced')`       | No       | Difficulty classification. |
| `description`     | `string`                                               | No       | Content description.       |
| `status`          | `enum('Draft' / 'Published' / 'Archived' / 'Deleted')` | No       | Publication status.        |
| `videoLength`     | `integer`                                              | No       | Video length in seconds.   |

#### Database objects touched

**`contents` table**
- Query by `id` = `content_id`.
- If found, update only the fields present in the request body.
- `updated_by`: set from the authenticated user context.

#### Data transformations
- Only fields present in the request body are written; omitted fields retain their existing values.
- `type`, `process_id`, `url`, and `s3_key` are never modified by this route.

#### Response contract
- `200 OK` - Returns the full updated `ContentSchema` object.
- `404 Not Found` - `{ message: "Content not found" }` if no content matches `content_id`.
- `422 Unprocessable Entity` - Zod validation failure.

---

## `GET /v1/content/process/{process_id}`

### Purpose
Retrieve paginated content items for a specific process, with optional search and type filters.

### What the route does
1. Validates the `process_id` path parameter and optional query parameters.
2. Verifies the process exists.
3. Queries content by `process_id`, optionally filtering by title search and type.
4. Returns the paginated results.

### How it does it

#### Request body schema
No request body.

| Param / Query | Type                                                                                                      | Required | Notes                                                    |
|:--------------|:----------------------------------------------------------------------------------------------------------|:---------|:---------------------------------------------------------|
| `process_id`  | `UUID` (path)                                                                                             | Yes      | Process to list content for.                             |
| `page`        | `integer` (query)                                                                                         | No       | Page number for pagination.                              |
| `limit`       | `integer` (query)                                                                                         | No       | Items per page.                                          |
| `query`       | `string` (query)                                                                                          | No       | Search filter. Matches titles containing this substring. |
| `type`        | `enum('Video' / 'Presentation' / 'PDF' / 'Document' / 'Spreadsheet' / 'Embedded Link' / 'Image')` (query) | No       | Filter by content type.                                  |
| `status`      | `enum('Draft' / 'Published' / 'Archived' / 'Deleted')` (query)                                            | No       | Filter by publication status.                            |

#### Database objects touched

**`processes` table**
- Query by `id` = `process_id` to confirm the process exists.

**`contents` table**
- Query by `process_id` = `process_id`.
- If `query` is provided, filter where `title` ILIKE `%query%`.
- If `type` is provided, filter where `type` = `type`.
- If `status` is provided, filter where `status` = `status`.
- Apply `LIMIT` and `OFFSET` based on `page` and `limit`.

**`content_tags` join table + `tags` table**
- For each content item, query `content_tags` by `content_id` and join `tags` to populate the `tags` array.

#### Data transformations
- Pagination offset calculated as `(page - 1) * limit`.
- Each content item's `tags` array is populated from the joined `tags` rows.

#### Response contract
- `200 OK` - Returns `ContentSchema[]`.
- `404 Not Found` - `{ message: "Process not found" }` if the process does not exist.

---

## `GET /v1/content/{content_id}`

### Purpose
Retrieve a single content item by its ID.

### What the route does
1. Validates the `content_id` path parameter.
2. Queries `contents` by ID.
3. Returns the content.

### How it does it

#### Request body schema
No request body.

| Param        | Type          | Required | Notes                     |
|:-------------|:--------------|:---------|:--------------------------|
| `content_id` | `UUID` (path) | Yes      | Content item to retrieve. |

#### Database objects touched

**`contents` table**
- Query by `id` = `content_id`.

**`content_tags` join table + `tags` table**
- Query `content_tags` by `content_id` and join `tags` to populate the `tags` array.

#### Data transformations
- The content item's `tags` array is populated from the joined `tags` rows.

#### Response contract
- `200 OK` - Returns the full `ContentSchema` object.
- `404 Not Found` - `{ message: "Content not found" }` if no content matches `content_id`.

---

## `GET /v1/content/check-title/{process_id}`

### Purpose
Check whether a content title is available (not already taken) within a process.

### What the route does
1. Validates the `process_id` path parameter and `title` query string.
2. Queries `contents` for a row with matching `process_id` and `title`.
3. Returns whether the title is available.

### How it does it

#### Request body schema
No request body.

| Param / Query | Type             | Required | Notes                            |
|:--------------|:-----------------|:---------|:---------------------------------|
| `process_id`  | `UUID` (path)    | Yes      | Process to check within.         |
| `title`       | `string` (query) | Yes      | Title to check for availability. |

#### Database objects touched

**`contents` table**
- Query by `process_id` = `process_id` AND `title` = `title` (case-insensitive comparison recommended).

#### Data transformations
- None.

#### Response contract
- `200 OK` - Returns `{ available: boolean }`. `true` if no content with this title exists in the process; `false` otherwise.
