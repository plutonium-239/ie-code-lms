# Assign Work

> Part of **Trainer & Admin screens**. See the [pages index](../README.md) for shared concepts.

**Purpose:** Let managers assign published content and tasks to trainees and track each trainee's progress.

**Information shown:**
- A heading.
- Summary figures: the number of assignment sets, the number of trainees reached, how many assignments are in progress, and how many are pending (with a note of how many are completed).
- For each assignment: whether it is content or a task, its title, the Process, its type and subtype, how many trainees it covers, the quiz mode (Test/Practice) where relevant, its priority, when it was assigned, its due date (emphasized when overdue), and a breakdown of how many trainees are pending, in progress, and completed.
- A count of assignments shown out of the total.
- **Creating an assignment** captures: the trainees to assign (searchable, with select-all), whether content or a task is being assigned, the specific published item, the quiz mode for a task, a due date, and a priority.
- **Editing** captures a revised due date and priority.
- **Assignment details** show the type, mode, status, and priority, a summary (title, subtype, trainee count, created and completed dates, and pending/in-progress/completed counts), and a per-trainee progress list: each trainee's name, employee ID, email, and picture; their status; their score; when they submitted; and — for a trainee whose latest attempt failed — the ability to reassign, with an attempt-number indication. For simulation or self-evaluation tasks, a review view is available.

**What the user can accomplish:** Create assignments, edit due date and priority, delete an assignment, view details, assign additional trainees, reassign a failed trainee, submit a review for review-type tasks, and search.

**Role differences:** Managers only; the edit, delete, and additional-assignment capabilities are hidden from anyone in a trainee role. Managers see per-trainee scores and pass/fail as management analytics — this is not question-level answer-key exposure.

**States & messages:** Loading indications; an empty state inviting creation; an empty state when there are no trainee records yet; and confirmations and failures for the various actions.
