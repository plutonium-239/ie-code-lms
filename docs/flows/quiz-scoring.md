# Objective Quiz Scoring

This document details HOW all objective quiz tasks will be scored, whether they are part of courses or assignments.
Subjective quiz tasks are not being used yet.

You will start out with a `course_item_id` (and `enrollment_id`) or an `assignment_id`, and a JSON `submitted_response`.

`submitted_response` schema:
```json
[
	{
		"question_id": "uuid",
		"selected_option_ids": ["uuid", "uuid"],
	},
]
```

This does not include any non-grading related checks like attempt > max attempts etc.

### Data Prep
For a course item:
1. Assert that `meta_assignment.type == 'Task'` (the course item's linked meta_assignment)
2. Get `meta_assignment.task_id`
3. Get `enrollment.trainee_id`

For an assignment:
1. Assert that `meta_assignment.type == 'Task'` (the assignment's linked meta_assignment)
2. Get `meta_assignment.task_id` and `meta_assignment.passing_percentage`
3. Get `assignment.trainee_id`

Now that you have a `task_id`:
1. Get the details of the task, in particular:
	- `task.type` (must be `'Quiz'` or `'Randomized Quiz'`)
	- `task.max_marks`
2. Get all questions from `task_questions` by querying with `task_id` and joining with `questions`/`question_options`
3. `questions.max_marks` is NOT NULL — every question has a mark value.

### Grading
The response is expected to be in `sort_order` (matching the order of questions in the task).

Maintain a variable `marks`.
Iterate over all questions and perform this:
1. Check if `question_id` == `question.id` (to confirm sort ordering)
2. Collect the set of `option.id` values where `option.isCorrect == true` — call this `correct_ids`.
3. Collect the set of `selected_option_ids` from the answer — call this `selected_ids`.
4. The answer is correct if `selected_ids == correct_ids` (same set, no partial credit).
5. If the answer is correct, add `question.max_marks` to `marks`. No null check needed — `max_marks` is always present.

After evaluating all questions, you can find:
1. `max_marks`: for `Quiz` tasks, use `task.max_marks`. For `Randomized Quiz` tasks, compute the sum of the selected questions' `max_marks` (since it varies per attempt based on `rand_questions`).
2. `percentage_score` = `100 * marks / max_marks`.
3. `status` = `'Completed'` if `percentage_score >= passing_percentage`, else `'Failed'`.
   - `passing_percentage` comes from `meta_assignments` and is NOT NULL for Task type (enforced by DB check constraint `chk_meta_assignment_passing`).
   - No `?? 0` fallback needed — the database guarantees a value for Task-type meta_assignments.
