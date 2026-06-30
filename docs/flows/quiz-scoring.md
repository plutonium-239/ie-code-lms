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
1. Assert that `course_item.type == 'Task'`
2. Get `course_item.task_id` and `course_item.module_id`
3. Get `enrollment.trainee_id`

For an assignment:
1. Assert that `assignment.type == 'Task'`
2. Get `assignment.{task_id,passing_percentage,assignee_id}`

Now that you have a `task_id`:
1. Get the details of the task, in particular:
	- `passing_percentage` nullable
	- `max_marks`
	- `task_type`
2. Assert that `task_type == 'Quiz'`
3. Get all questions from `task_questions` by querying with `task_id` and joining with `questions`/`question_options`

### Grading
The response is expected to be in `sort_order` (matching the order of questions in the task).

Maintain a variable `marks`.
Iterate over all questions and perform this:
1. Check if `question_id` == `question.id` (to confirm sort ordering)
2. Collect the set of `option.id` values where `option.isCorrect == true` — call this `correct_ids`.
3. Collect the set of `selected_option_ids` from the answer — call this `selected_ids`.
4. The answer is correct if `selected_ids == correct_ids` (same set, no partial credit).
5. If the answer is correct, add `question.max_marks` to `marks`

After evaluating all questions, you can find:
1. `percentage_score` = `100*marks/task.max_marks`.
2. `qualified` = `percentage_score >= passing_percentage`
