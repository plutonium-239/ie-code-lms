# Course Player

> Part of **Trainee screens** (with a manager preview mode). See the [pages index](../README.md) for shared concepts.

**Purpose:** The learning experience where a trainee works through a course's modules and items in order — consuming content, taking quizzes, and tracking their way to completion.

**Information shown:**
- The course title, its module count, and its total item count.
- Overall progress: a proportional breakdown of Completed / In Progress / Not Started items with counts, the completion percentage, and items-done-of-total.
- Each module: its number, title, description, and its own progress indication.
- Each item within a module: its title, whether it is completed, active, or still locked, and a summary line noting its quiz mode and/or duration.
- **For content items:** the content itself (video, document, presentation, or linked page), with its title, type, and duration; a fallback way to open it separately if it cannot be embedded.
- **For quizzes:** the quiz's duration, passing score, number of allowed attempts, and question count. Each question shows its number, text, marks, and answer options, with a hint when more than one answer may be selected. A Practice quiz is clearly marked as ungraded with unlimited attempts.
- **After submitting a quiz:** the score, whether it was passed, and remaining attempts; the trainee can review their own submitted answers. In Practice mode, each question additionally shows which answers were correct and which of the trainee's choices were wrong. When no attempts remain, a message explains this, shows the final score, and directs the trainee to contact their trainer.
- **For randomized quizzes:** the number of easy/medium/hard questions drawn per attempt, attempts used and remaining, and the last score; results show the score, pass/fail, remaining attempts, and a per-question breakdown.
- **A completion screen** when the course is finished: a congratulatory summary with the course title, module count, and items completed.

**What the user can accomplish:** Move through the curriculum (respecting the requirement to finish an item before the next unlocks where the course is sequential), consume content, start and submit quizzes, retake or practice again where allowed, mark applicable items complete, and finish the course. In-progress quiz answers are saved automatically.

**Role differences:** For trainees this is the full interactive experience, and answer keys are hidden throughout — correct answers appear only in Practice review after submitting. Managers instead see a read-only preview: no starting, submitting, or completing, no sequential locking, and — because this is a preview — correct answers are shown, including the full pool of a randomized quiz. (See the manager course preview note under [Course Builder](../trainer-admin/course-builder.md).)

**States & messages:**
- Loading indications for the course and individual items.
- A "course not found" message on failure.
- Messages for content without a viewable source, for a module or course with no items yet, and a prompt to select an item to begin.
- Messages when trying to advance before completing a required item, and confirmations for submitting, passing/not passing, and completing.
