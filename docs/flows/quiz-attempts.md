# Assignment & Attempt Schema

The assignment/course-item/attempt schema is a 4-layer model. Shared metadata lives on `meta_assignments`; per-trainee state on `assignments`/`course_enrollments`; per-attempt payload on `attempts`.

## Table relationships

```
          ┌───────────────────┐
          │ meta_assignments  │
          │ (shared metadata) │
          └─────────┬─────────┘
                    │
          ┌─────────┴───────────┐
          │                     │
          ▼                     ▼
┌───────────────────┐  ┌─────────────────┐
│ assignments       │  │ course_items    │
│ (standalone)      │  │ (tree position) │
│ trainee_id        │  │ module_id       │
│ process_id        │  │ sort_order      │
│ status            │  └────────┬────────┘
│ reassigned_index  │           │
└─────────┬─────────┘           ▼
          │          ┌────────────────────┐
          │          │ course_enrollments │
          │          │ trainee_id         │
          │          │ process_id         │
          │          │ status             │
          │          │ reassigned_index   │
          │          └──────────┬─────────┘
          │                     │
          ▼                     ▼
   ┌────────────────────────────────┐
   │ attempts                       │
   │ type = Assignment | CourseItem │
   │ ------ Assignment branch ----- │
   │ assignment_id                  │
   │ ------ CourseItem branch ----- │
   │ enrollment_id + item_id        │
   │ ------- Attempt related ------ │
   │ attempt_number                 │
   │ status                         │
   │ answers (JSONB)                │
   │ rand_questions (UUID[])        │
   │ marks                          │
   │ percentage_score               │
   │ completed_at                   │
   └────────────────────────────────┘
```

## The four layers

### 1. `meta_assignments` — shared metadata
Fields: `process_id`, `type` (Content/Task), `task_id`/`content_id` (XOR), `title`, `due_date`, `max_attempts`, `passing_percentage`, `is_practice`.

Check constraints:
- `chk_meta_assignment_reference`: type↔task_id/content_id XOR.
- `chk_meta_assignment_quiz_mode`: `is_practice` null when `type='Content'`.
- `chk_meta_assignment_passing`: `passing_percentage` NOT NULL when `type='Task'`.

### 2. `assignments` / `course_enrollments` — per-trainee join
Per-trainee state: `status` (Pending → In Progress → Completed/Failed/Archived), `reassigned_index`. Both use `trainee_id`. Both denormalize `process_id` for the "list all in process" query.

### 3. `course_items` — tree position + meta link
`module_id`, `sort_order`, `meta_assignment_id` (1:1 unique). No meta fields.

### 4. `attempts` — per-attempt payload (unified)
`type` column distinguishes parent context:
- `type='Assignment'`: `assignment_id` set, `enrollment_id`/`item_id` null.
- `type='CourseItem'`: `enrollment_id` + `item_id` set, `assignment_id` null.

Fields: `attempt_number`, `status` (`In Progress`/`Completed`/`Failed`), `completed_at`, `answers` (JSONB), `rand_questions` (UUID[]), `marks`, `percentage_score`.

`status` replaces the old booleans (`seen`, `completed`, `passed`, `qualified`) and the old `progress_status_enum`. `Locked` is not stored — sequential course-item gating is computed at `/start` time by checking the previous item's attempt status.

Attempts are only created for Task-type items. Content items flip `assignment.status`/`course_enrollments.status` to Completed.

## Null semantics
- `meta_assignments.passing_percentage`: NOT NULL for Task type (DB check constraint). No `?? 0` fallback.
- `questions.max_marks`: NOT NULL. `marks += question.max_marks` unconditionally.
- `tasks.max_marks`: nullable. For Quiz it's the total denominator; for Randomized Quiz the per-attempt denominator is computed from selected questions.
- `attempts.marks`/`percentage_score`: null while In Progress, set on submit.
