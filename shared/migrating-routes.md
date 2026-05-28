# Migrating Routes

This document maps the exact access patterns requested by the frontend (`api.js`) to the backend routes, using DB-aligned naming and schema definitions.

**Migration Notes for Hono + Zod:**

- **ID Formats:** All IDs (`id`, `process_id`, `task_id`, `content_id`, `user_id`, etc.) must be validated as UUIDs.
- **Field Naming:** The API expects the simplified SQL column names (camelCase for compound names, matching the frontend). No legacy field mapping needed.
- **Enums:** Always use the exact DB enum values defined in `newSchema.psql`.
- **File Uploads:** No files will be sent to the backend. Instead, a new route will be defined later to allow pre-signed S3 urls to be generated and forwarded to the frontend for direct uploads. So, there will be no routes with `multipart/form-data`, all routes accept `application/json`.

---

## 0. Auth APIs (`authAPI`)

**Base prefix: `/v1/auth`**

### `register`
- **Endpoint:** `POST /v1/auth/register`
- **Request:**
  ```json
  {
    "name": "string, required",
    "email": "string, valid email, required",
    "empId": "string, required",
    "role": "enum ['Admin' | 'Trainer' | 'Trainee'], required",
    "mobileNumber": "string, optional",
    "permissions": "string[], optional",
    "processId": "UUID[], optional",
    "password": "string, optional (temp password)"
  }
  ```
- **Responses:**
  - `201 Created` — User registered. No body.
  - `409 Conflict` — `{ message: "User with this email or Employee ID already exists" }`
  - `422 Validation Error` — Zod validation failed.

### `login`
- **Endpoint:** `POST /v1/auth/login`
- **Request:**
  ```json
  {
    "email": "string, valid email, required",
    "password": "string, required"
  }
  ```
- **Responses:**
  - `200 OK` — `{ token: "JWT string" }`
  - `401 Unauthorized` — `{ message: "Invalid email or password" }`
  - `422 Validation Error`

### `forgotPassword`
- **Endpoint:** `POST /v1/auth/forgot-password`
- **Request:**
  ```json
  { "email": "string, valid email, required" }
  ```
- **Responses:**
  - `204 No Content` — Always returns success to prevent enumeration.
  - `422 Validation Error`

### `resetPassword`
- **Endpoint:** `POST /v1/auth/reset-password`
- **Request:**
  ```json
  {
    "token": "UUID, required",
    "newPassword": "string, required",
    "confirmPassword": "string, required"
  }
  ```
  - Custom validation: `newPassword` must equal `confirmPassword`.
- **Responses:**
  - `204 No Content` — Password reset successful.
  - `400 Bad Request` — `{ message: "Invalid or expired reset token" }`
  - `422 Validation Error`

---

## 1. Process APIs (`processAPI`)

**Base prefix: `/v1/process`**

### `create`
- **Endpoint:** `POST /v1/process/create`
- **Request:**
  ```json
  {
    "name": "string, required",
    "description": "string, required",
    "metaDescription": "string, optional",
    "lineOfBusiness": "string[], optional",
    "maxTrainees": "integer, required",
    "profilePicture": "string (s3Key), optional",
    "bannerImage": "string (s3Key), optional"
  }
  ```
- **Responses:**
  - `201 Created` — `{ process }` (full Process schema below)
  - `422 Validation Error`

### `update`
- **Endpoint:** `PATCH /v1/process/update/:process_id`
- **Params:** `process_id: UUID`
- **Request:** All fields from create are optional. Additional field:
  ```json
  { "status": "enum ['Active' | 'Inactive'], optional" }
  ```
- **Responses:**
  - `200 OK` — `{ process }`
  - `404 Not Found` — `{ message: "Process not found" }`

### `getAll`
- **Endpoint:** `GET /v1/process/all`
- **Responses:**
  - `200 OK` — `{ processes: Process[] }`

### `getList` (user processes)
- **Endpoint:** `GET /v1/process/user-processes/:user_id`
- **Params:** `user_id: UUID`
- **Responses:**
  - `200 OK` — `{ processes: Process[] }`

### `getById` / `getProcess`
- **Endpoint:** `GET /v1/process/:process_id`
- **Params:** `process_id: UUID`
- **Responses:**
  - `200 OK` — `{ process: Process }`
  - `404 Not Found`

### `getUsers`
- **Endpoint:** `GET /v1/process/users/:process_id`
- **Params:** `process_id: UUID`
- **Responses:**
  - `200 OK` — `{ users: MinimalUser[] }` (id, name, email, empId, role)

### `addUser`
- **Endpoint:** `POST /v1/process/users/:process_id`
- **Params:** `process_id: UUID`
- **Request:**
  ```json
  { "userIds": "UUID[], required" }
  ```
- **Responses:**
  - `201 Created`
  - `404 Not Found` — Process or user not found.

### `getAssetsCount` (process stats)
- **Endpoint:** `GET /v1/process/stats/:process_id`
- **Params:** `process_id: UUID`
- **Responses:**
  - `200 OK` — `{ contentCount, taskCount, courseCount, assignmentCount }`
  - `404 Not Found`

### `block`
- **Endpoint:** `PATCH /v1/users/block/:process_id/:user_id`
- **Params:** `process_id: UUID`, `user_id: UUID`
- **Request:**
  ```json
  { "action": "enum ['block' | 'unblock'], required" }
  ```
- **Responses:**
  - `204 No Content`
  - `404 Not Found`

**Process Response Schema:**
```json
{
  "id": "UUID",
  "name": "string",
  "description": "string",
  "metaDescription": "string | null",
  "lineOfBusiness": "string[]",
  "maxTrainees": "integer",
  "profilePicture": "URL string",
  "bannerImage": "URL string",
  "status": "enum ['Active' | 'Inactive']",
  "createdAt": "ISO datetime",
  "updatedAt": "ISO datetime"
}
```

---

## 2. Content APIs (`contentAPI`)

**Base prefix: `/v1/content`**

Enums:
- `content_type_enum`: `['Video', 'Presentation', 'PDF', 'Document', 'Spreadsheet', 'Embedded Link', 'Image']`
- `difficulty_level_enum`: `['Beginner', 'Intermediate', 'Advanced']`
- `publish_status_enum`: `['Draft', 'Published', 'Archived', 'Deleted']`
- `tag_status_enum`: `['Untagged', 'Waiting for Approval', 'Approved']`

### `create`
- **Endpoint:** `POST /v1/content/create`
- **Request:** `application/json`
  ```json
  {
    "title": "string, required",
    "type": "enum ['Video' | 'Presentation' | 'PDF' | 'Document' | 'Spreadsheet' | 'Embedded Link' | 'Image'], required",
    "difficultyLevel": "enum ['Beginner' | 'Intermediate' | 'Advanced'], required",
    "processId": "UUID, required",
    "description": "string, optional",
    "url": "string, optional (for external links)",
    "videoLength": "integer (seconds), optional",
    "duration": "integer (estimated time for learner in minutes), optional",
    "maxAttempts": "integer, default 3, optional",
    "s3Key": "string (the s3 key of the uploaded file)"
  }
  ```
- **Responses:**
  - `201 Created` — `{ content: Content }`
  - `422 Validation Error`

### `update`
- **Endpoint:** `PATCH /v1/content/update/:content_id`
- **Params:** `content_id: UUID`
- **Request:** JSON. **File changes are NOT allowed.** All fields from create are optional. Additionally:
  ```json
  { "status": "enum ['Draft' | 'Published' | 'Archived' | 'Deleted'], optional" }
  ```
- **Responses:**
  - `200 OK` — `{ content: Content }`
  - `404 Not Found`
  - `422 Validation Error`

### `getByProcess`
- **Endpoint:** `GET /v1/content/process/:process_id`
- **Params:** `process_id: UUID`
- **Query:**
  - `page?: number`
  - `limit?: number`
  - `query?: string` (search by title)
  - `type?: enum ContentType`
- **Responses:**
  - `200 OK` — `{ contents: Content[] }`

### `getById`
- **Endpoint:** `GET /v1/content/:content_id`
- **Params:** `content_id: UUID`
- **Responses:**
  - `200 OK` — `{ content: Content }`
  - `404 Not Found`

### `checkTitleAvailability`
- **Endpoint:** `GET /v1/content/check-title/:process_id`
- **Params:** `process_id: UUID`
- **Query:** `title: string`
- **Responses:**
  - `200 OK` — `{ available: boolean }`

**Content Response Schema:**
```json
{
  "id": "UUID",
  "title": "string",
  "type": "enum ContentType",
  "difficultyLevel": "enum ['Beginner' | 'Intermediate' | 'Advanced']",
  "processId": "UUID",
  "description": "string | null",
  "url": "string | null",
  "videoLength": "integer | null",
  "duration": "integer | null",
  "maxAttempts": "integer",
  "status": "enum PublishStatus",
  "tagStatus": "enum ['Untagged' | 'Waiting for Approval' | 'Approved']",
  "createdAt": "ISO datetime",
  "updatedAt": "ISO datetime",
  "tags": "Tag[] (resolved from content_tags)",
  "generatedTags": "GeneratedTag[] (resolved from generated_content_tags)"
}
```

---

## 3. Task APIs (`taskAPI`)

**Base prefix: `/v1/task`**

Enums:
- `task_type_enum`: `['Quiz', 'Simulation']`
- `passing_criteria_enum`: `['Completion', 'Passing Score']`
- `question_source_enum`: `['Inline', 'Bank', 'Mixed']`

### `create`
- **Endpoint:** `POST /v1/task/create`
- **Request:**
  ```json
  {
    "title": "string, required",
    "type": "enum ['Quiz' | 'Simulation'], required",
    "processId": "UUID, required",
    "description": "string, optional",
    "passingCriteria": "enum ['Completion' | 'Passing Score'], optional (default 'Completion')",
    "dueDate": "ISO datetime, optional",
    "maxAttempts": "integer, optional (default 3)",
    "duration": "integer (minutes), optional",
    "scoreDescription": "string, optional",
    "passingPercentage": "integer (0–100), optional",
    "maxMarks": "integer, optional",
    "questionSource": "enum ['Inline' | 'Bank' | 'Mixed'], optional (default 'Inline')",
    "questions": "UUID[] (for Bank/Mixed — references question IDs), optional",
    "inlineQuestions": "InlineQuestion[], optional"
  }
  ```
  `InlineQuestion` shape:
  ```json
  {
    "text": "string, required",
    "type": "enum ['Objective' | 'Subjective']",
    "allowMultiple": "boolean, optional (default false)",
    "correctAnswerNote": "string, optional",
    "subjectiveGuideline": "string, optional",
    "maxMarks": "integer, optional",
    "difficulty": "enum ['Beginner' | 'Intermediate' | 'Advanced']",
    "options": [
      { "text": "string", "isCorrect": "boolean" }
    ]
  }
  ```
- **Responses:**
  - `201 Created` — `{ task: Task }`

### `update`
- **Endpoint:** `PATCH /v1/task/update/:task_id`
- **Params:** `task_id: UUID`
- **Request:** Same fields as create, all optional.
- **Responses:**
  - `200 OK` — `{ task: Task }`
  - `404 Not Found`

### `getByProcess`
- **Endpoint:** `GET /v1/task/process/:process_id`
- **Params:** `process_id: UUID`
- **Query:**
  - `page?: number`
  - `limit?: number`
  - `type?: enum TaskType`
  - `status?: enum PublishStatus`
- **Responses:**
  - `200 OK` — `{ tasks: Task[] }`

### `getById`
- **Endpoint:** `GET /v1/task/:task_id`
- **Params:** `task_id: UUID`
- **Responses:**
  - `200 OK` — `{ task: Task }`
  - `404 Not Found`

### `publish`
- **Endpoint:** `PATCH /v1/task/publish/:task_id`
- **Params:** `task_id: UUID`
- **Request:** No body. Transitions `status` from `Draft` → `Published`.
- **Responses:**
  - `200 OK` — `{ task: Task }`
  - `404 Not Found`

### `checkTitleAvailability`
- **Endpoint:** `GET /v1/task/check-title/:process_id`
- **Params:** `process_id: UUID`
- **Query:** `title: string`
- **Responses:**
  - `200 OK` — `{ available: boolean }`

**Task Response Schema:**
```json
{
  "id": "UUID",
  "title": "string",
  "type": "enum ['Quiz' | 'Simulation']",
  "processId": "UUID",
  "description": "string | null",
  "passingCriteria": "enum ['Completion' | 'Passing Score']",
  "dueDate": "ISO datetime | null",
  "maxAttempts": "integer",
  "duration": "integer | null",
  "scoreDescription": "string | null",
  "passingPercentage": "integer | null",
  "maxMarks": "integer | null",
  "questionSource": "enum ['Inline' | 'Bank' | 'Mixed']",
  "status": "enum PublishStatus",
  "createdAt": "ISO datetime",
  "updatedAt": "ISO datetime"
}
```

---

## 4. Question APIs (`questionAPI`)

**Base prefix: `/v1/question`**

Enums:
- `question_type_enum`: `['Objective', 'Subjective']`
- `difficulty_level_enum`: `['Beginner', 'Intermediate', 'Advanced']`

### `create`
- **Endpoint:** `POST /v1/question/create`
- **Request:**
  ```json
  {
    "text": "string, required",
    "type": "enum ['Objective' | 'Subjective'], required",
    "processId": "UUID, required",
    "allowMultiple": "boolean, optional (default false)",
    "correctAnswerNote": "string, optional",
    "subjectiveGuideline": "string, optional",
    "maxMarks": "integer, optional",
    "difficulty": "enum ['Beginner' | 'Intermediate' | 'Advanced'], optional (default 'Intermediate')",
    "options": [
      { "text": "string, required", "isCorrect": "boolean, required" }
    ]
  }
  ```
- **Responses:**
  - `201 Created` — `{ question: Question }`
  - `422 Validation Error`

### `update`
- **Endpoint:** `PATCH /v1/question/update/:question_id`
- **Params:** `question_id: UUID`
- **Request:** All fields from create are optional. Additionally:
  ```json
  { "status": "enum ['Draft' | 'Published' | 'Archived' | 'Deleted'], optional" }
  ```
- **Responses:**
  - `200 OK` — `{ question: Question }`
  - `404 Not Found`

### `checkTitle` (text availability)
- **Endpoint:** `GET /v1/question/check-title/:process_id`
- **Params:** `process_id: UUID`
- **Query:** `title: string` (searches question text)
- **Responses:**
  - `200 OK` — `{ available: boolean }`

### `getByProcess`
- **Endpoint:** `GET /v1/question/process/:process_id`
- **Params:** `process_id: UUID`
- **Query:**
  - `page?: number`
  - `limit?: number`
  - `source?: string` (e.g., 'Bank', 'Inline')
  - `type?: enum QuestionType`
  - `status?: enum PublishStatus`
  - `difficulty?: enum DifficultyLevel`
  - `query?: string` (search by text)
- **Responses:**
  - `200 OK` — `{ questions: Question[] }`
  - `404 Not Found`

**Question Response Schema:**
```json
{
  "id": "UUID",
  "text": "string",
  "type": "enum ['Objective' | 'Subjective']",
  "processId": "UUID",
  "allowMultiple": "boolean",
  "correctAnswerNote": "string | null",
  "subjectiveGuideline": "string | null",
  "maxMarks": "integer | null",
  "difficulty": "enum ['Beginner' | 'Intermediate' | 'Advanced']",
  "status": "enum PublishStatus",
  "generatedSessionId": "UUID | null",
  "options": [
    { "id": "UUID", "text": "string", "isCorrect": "boolean", "sortOrder": "integer" }
  ],
  "createdAt": "ISO datetime",
  "updatedAt": "ISO datetime"
}
```

---

## 5. Generated Question Sessions (`generatedSessionAPI`)

**Base prefix: `/v1/generated-session`**

### `generate` / `create`
- **Endpoint:** `POST /v1/generated-session/create/:process_id`
- **Params:** `process_id: UUID`
- **Request:**
  ```json
  {
    "title": "string, optional",
    "numEasy": "integer, required",
    "numMedium": "integer, required",
    "numHard": "integer, required",
    "tags": "UUID[], optional",
    "contentIds": "UUID[], optional"
  }
  ```
- **Responses:**
  - `201 Created` — `{ session: GeneratedSession }`
  - `422 Validation Error`

### `getAllSessions`
- **Endpoint:** `GET /v1/generated-session/all/:process_id`
- **Params:** `process_id: UUID`
- **Responses:**
  - `200 OK` — `{ sessions: GeneratedSession[] }`
  - `404 Not Found`

### `bulkChangeStatusSession`
- **Endpoint:** `PATCH /v1/generated-session/:session_id`
- **Params:** `session_id: UUID`
- **Request:**
  ```json
  { "newStatus": "enum ['Pending' | 'Approved' | 'Rejected']" }
  ```
  *(Note: Status enum matches the workflow for generated questions, not publish_status.)*
- **Responses:**
  - `200 OK` — `{ session: GeneratedSession }`
  - `404 Not Found`

**GeneratedSession Response Schema:**
```json
{
  "id": "UUID",
  "processId": "UUID",
  "title": "string | null",
  "numEasy": "integer",
  "numMedium": "integer",
  "numHard": "integer",
  "tags": "UUID[]",
  "contentIds": "UUID[]",
  "questions": "UUID[]",
  "createdAt": "ISO datetime",
  "updatedAt": "ISO datetime"
}
```

---

## 6. Assignment APIs (`assignmentAPI`)

**Base prefix: `/v1/assignment`**

Enums:
- `assignment_type_enum`: `['Content', 'Task']`
- `assignment_status_enum`: `['Pending', 'In Progress', 'Completed', 'Archived', 'Deleted']`

### `create`
- **Endpoint:** `POST /v1/assignment/create`
- **Request:**
  ```json
  {
    "assigneeId": "UUID, required",
    "processId": "UUID, required",
    "type": "enum ['Content' | 'Task'], required",
    "taskId": "UUID, required if type='Task'",
    "contentId": "UUID, required if type='Content'",
    "title": "string, optional",
    "maxAttempts": "integer, optional",
    "passingScore": "integer, optional",
    "dueDate": "ISO datetime, optional"
  }
  ```
- **Responses:**
  - `201 Created` — `{ assignment: Assignment }`
  - `422 Validation Error`

### `getByUser`
- **Endpoint:** `GET /v1/assignment/user/:process_id/:user_id`
- **Params:** `process_id: UUID`, `user_id: UUID`
- **Query:**
  - `status?: enum AssignmentStatus`
  - `query?: string`
  - `page?: number`
  - `limit?: number`
- **Responses:**
  - `200 OK` — `{ assignments: Assignment[] }`
  - `404 Not Found`

### `getByProcess`
- **Endpoint:** `GET /v1/assignment/process/:process_id`
- **Params:** `process_id: UUID`
- **Responses:**
  - `200 OK` — `{ assignments: Assignment[] }`
  - `404 Not Found`

### `getById`
- **Endpoint:** `GET /v1/assignment/:assignment_id`
- **Params:** `assignment_id: UUID`
- **Responses:**
  - `200 OK` — `{ assignment: Assignment }`
  - `404 Not Found`

### `update`
- **Endpoint:** `PATCH /v1/assignment/update/:assignment_id`
- **Params:** `assignment_id: UUID`
- **Request:**
  ```json
  { "action": "enum ['start' | 'complete']" }
  ```
- **Responses:**
  - `200 OK` — `{ assignment: Assignment }`
  - `404 Not Found`

### `submit`
- **Endpoint:** `PATCH /v1/assignment/submit/:assignment_id`
- **Params:** `assignment_id: UUID`
- **Request:**
  ```json
  {
    "answers": [
      { "questionId": "UUID", "selectedOptionIds": "UUID[]", "textAnswer": "string" }
    ]
  }
  ```
- **Responses:**
  - `200 OK` — `{ assignment: Assignment }`
  - `404 Not Found`

### `assignTrainees`
- **Endpoint:** `POST /v1/assignment/assign/:assignment_id`
- **Params:** `assignment_id: UUID`
- **Request:**
  ```json
  { "traineeIds": "UUID[], required" }
  ```
- **Responses:**
  - `201 Created`
  - `404 Not Found`

**Assignment Response Schema:**
```json
{
  "id": "UUID",
  "processId": "UUID",
  "type": "enum ['Content' | 'Task']",
  "taskId": "UUID | null",
  "contentId": "UUID | null",
  "assigneeId": "UUID",
  "title": "string | null",
  "status": "enum ['Pending' | 'In Progress' | 'Completed' | 'Archived' | 'Deleted']",
  "maxAttempts": "integer | null",
  "passingScore": "integer | null",
  "dueDate": "ISO datetime | null",
  "createdAt": "ISO datetime",
  "updatedAt": "ISO datetime"
}
```

---

## 7. User APIs (`userAPI`)

**Base prefix: `/v1/user`**

### `create`
- **Endpoint:** `POST /v1/user/create`
- **Request:** Same fields as auth `register`.
- **Responses:**
  - `201 Created` — `{ user: User }`
  - `409 Conflict`

### `getByProcess`
- **Endpoint:** `GET /v1/user/process/:process_id`
- **Params:** `process_id: UUID`
- **Query:**
  - `page?: number`
  - `limit?: number`
  - `query?: string`
  - `role?: enum UserRole`
- **Responses:**
  - `200 OK` — `{ users: User[] }`
  - `404 Not Found`

### `me`
- **Endpoint:** `GET /v1/user/me/:process_id/:user_id`
- **Params:** `process_id: UUID`, `user_id: UUID`
- **Responses:**
  - `200 OK` — `{ user: User }`
  - `404 Not Found`

### `update`
- **Endpoint:** `PATCH /v1/user/update`
- **Request:** `application/json`
  ```json
  {
    "name": "string, optional",
    "email": "string, optional",
    "mobileNumber": "string, optional",
    "profilePicture": "string (s3Key), optional"
  }
  ```
- **Responses:**
  - `200 OK` — `{ user: User }`
  - `404 Not Found`

### `getRole`
- **Endpoint:** `GET /v1/user/role/:process_id/:user_id`
- **Params:** `process_id: UUID`, `user_id: UUID`
- **Responses:**
  - `200 OK` — `{ role: enum UserRole }`
  - `404 Not Found`

### `emailAvailability`
- **Endpoint:** `GET /v1/user/email`
- **Query:** `email: string`
- **Responses:**
  - `200 OK` — `{ available: boolean }`

### `empIdAvailability`
- **Endpoint:** `GET /v1/user/empid`
- **Query:** `empId: string`
- **Responses:**
  - `200 OK` — `{ available: boolean }`

**User Response Schema:**
```json
{
  "id": "UUID",
  "name": "string",
  "email": "string",
  "empId": "string",
  "role": "enum ['Admin' | 'Trainer' | 'Trainee']",
  "mobileNumber": "string | null",
  "permissions": "string[]",
  "profilePicture": "url string | null",
  "status": "enum ['Active' | 'Inactive']",
  "createdAt": "ISO datetime",
  "updatedAt": "ISO datetime"
}
```

---

## 8. Course APIs (`courseAPI`)

**Base prefix: `/v1/course`**

### `create`
- **Endpoint:** `POST /v1/course/create`
- **Request:**
  ```json
  {
    "title": "string, required",
    "description": "string, optional",
    "processId": "UUID, required",
    "thumbnail": "string, optional",
    "estimatedDuration": "integer (minutes), optional"
  }
  ```
- **Responses:**
  - `201 Created` — `{ course: Course }`
  - `422 Validation Error`

### `getAll`
- **Endpoint:** `GET /v1/course/all/:process_id`
- **Params:** `process_id: UUID`
- **Responses:**
  - `200 OK` — `{ courses: Course[] }`
  - `404 Not Found`

### `getById`
- **Endpoint:** `GET /v1/course/:course_id`
- **Params:** `course_id: UUID`
- **Responses:**
  - `200 OK` — `{ course: Course }`
  - `404 Not Found`

### `update`
- **Endpoint:** `PATCH /v1/course/update/:course_id`
- **Params:** `course_id: UUID`
- **Request:** All create fields optional. Additionally:
  ```json
  { "status": "enum ['Draft' | 'Published' | 'Archived' | 'Deleted'], optional" }
  ```
- **Responses:**
  - `200 OK` — `{ course: Course }`
  - `404 Not Found`

### `getAssigneeList`
- **Endpoint:** `GET /v1/course/assignees/:course_id`
- **Params:** `course_id: UUID`
- **Responses:**
  - `200 OK` — `{ enrollments: Enrollment[] }`
  - `404 Not Found`

### `assign`
- **Endpoint:** `POST /v1/course/assign/:course_id`
- **Params:** `course_id: UUID`
- **Request:**
  ```json
  { "assigneeIds": "UUID[], required" }
  ```
- **Responses:**
  - `201 Created`
  - `404 Not Found`

### `checkTitleAvailability`
- **Endpoint:** `GET /v1/course/check-title`
- **Query:** `query: string`
- **Responses:**
  - `200 OK` — `{ available: boolean }`

### `getMyEnrollments`
- **Endpoint:** `GET /v1/course/enrollments/:process_id/:user_id`
- **Params:** `process_id: UUID`, `user_id: UUID`
- **Responses:**
  - `200 OK` — `{ enrollments: Enrollment[] }`
  - `404 Not Found`

### `getEnrollmentById`
- **Endpoint:** `GET /v1/course/enrollment/:enrollment_id`
- **Params:** `enrollment_id: UUID`
- **Responses:**
  - `200 OK` — `{ enrollment: Enrollment }`
  - `404 Not Found`

**Course Response Schema:**
```json
{
  "id": "UUID",
  "title": "string",
  "description": "string | null",
  "processId": "UUID",
  "thumbnail": "string | null",
  "estimatedDuration": "integer | null",
  "status": "enum PublishStatus",
  "createdAt": "ISO datetime",
  "updatedAt": "ISO datetime"
}
```

**Enrollment Response Schema:**
```json
{
  "id": "UUID",
  "courseId": "UUID",
  "traineeId": "UUID",
  "processId": "UUID",
  "assignedBy": "UUID",
  "progress": "integer (0–100) | null",
  "status": "enum ['Pending' | 'Completed' | 'In Progress' | 'Failed' | 'Archived']",
  "startedAt": "ISO datetime | null",
  "completedAt": "ISO datetime | null",
  "createdAt": "ISO datetime",
  "updatedAt": "ISO datetime"
}
```

---

## 9. Tags & Content Tags (`tagsAPI` & `contentTagAPI`)

**Tag Base prefix: `/v1/tag`**
**Content Tag Base prefix: `/v1/content_tag`**

### Tags

#### `create`
- **Endpoint:** `POST /v1/tag/create`
- **Request:**
  ```json
  {
    "name": "string, required",
    "processId": "UUID, required",
    "color": "string, optional (default '#6366f1')",
    "description": "string, optional"
  }
  ```
- **Responses:**
  - `201 Created` — `{ tag: Tag }`
  - `409 Conflict` — Tag already exists in this process.
  - `422 Validation Error`

#### `getByProcess`
- **Endpoint:** `GET /v1/tag/process/:process_id`
- **Params:** `process_id: UUID`
- **Query:** `q?: string` (search by name)
- **Responses:**
  - `200 OK` — `{ tags: Tag[] }`
  - `404 Not Found`

#### `update`
- **Endpoint:** `PATCH /v1/tag/update/:id`
- **Params:** `id: UUID`
- **Request:**
  ```json
  {
    "name": "string, optional",
    "color": "string, optional",
    "description": "string, optional"
  }
  ```
- **Responses:**
  - `200 OK` — `{ tag: Tag }`
  - `404 Not Found`

**Tag Response Schema:**
```json
{
  "id": "UUID",
  "name": "string",
  "processId": "UUID",
  "color": "string",
  "description": "string | null",
  "createdAt": "ISO datetime",
  "updatedAt": "ISO datetime"
}
```

### Content Tags (AI Staging)

#### `getContentTags`
- **Endpoint:** `GET /v1/content_tag/:content_id`
- **Params:** `content_id: UUID`
- **Responses:**
  - `200 OK` — `{ tags: GeneratedTag[] }`
  - `404 Not Found`

#### `review`
- **Endpoint:** `PUT /v1/content_tag/review`
- **Request:**
  ```json
  {
    "tagIds": "UUID[], required",
    "action": "enum ['approve' | 'reject']"
  }
  ```
- **Responses:**
  - `200 OK` — `{ tags: GeneratedTag[] }`
  - `422 Validation Error`

#### `approve`
- **Endpoint:** `PATCH /v1/content_tag/approve/:content_id`
- **Params:** `content_id: UUID`
- **Responses:**
  - `200 OK` — `{ tags: Tag[] }` (standard tags, now moved from staging)
  - `404 Not Found`

**GeneratedTag Response Schema:**
```json
{
  "id": "UUID",
  "contentId": "UUID",
  "tagName": "string",
  "status": "enum ['Pending' | 'Selected' | 'Rejected']",
  "createdAt": "ISO datetime",
  "updatedAt": "ISO datetime"
}
```

---

## 10. Missing / Dashboard APIs

### Dashboard Stats
- **Endpoint:** `GET /v1/dashboard/stats`
- **Responses:**
  - `200 OK` —
    ```json
    {
      "totalUsers": "integer",
      "totalProcesses": "integer",
      "totalCourses": "integer",
      "totalAssignments": "integer"
    }
    ```

### Trainer Stats
- **Endpoint:** `GET /v1/dashboard/trainer/:process_id`
- **Params:** `process_id: UUID`
- **Responses:**
  - `200 OK` —
    ```json
    {
      "totalTrainees": "integer",
      "totalTasks": "integer",
      "pendingSubmissions": "integer",
      "completedSubmissions": "integer"
    }
    ```
  - `404 Not Found`

### Leaderboard
- **Endpoint:** `GET /v1/processes/:process_id/leaderboard`
- **Params:** `process_id: UUID`
- **Responses:**
  - `200 OK` —
    ```json
    [
      {
        "userId": "UUID",
        "name": "string",
        "score": "number",
        "rank": "integer"
      }
    ]
    ```
  - `404 Not Found`
