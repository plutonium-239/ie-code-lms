# Course Builder (Create / Edit Course)

> Part of **Trainer & Admin screens**. See the [pages index](../README.md) for shared concepts.

**Purpose:** A guided, multi-step flow for managers to author or edit a course by entering its details, assembling modules and lessons from existing published material, and reviewing before saving.

**Information shown:**
- A running preview of the course being built: its title, its modules, and the lessons selected within each.
- **Course info:** a title (checked for availability), an estimated duration, a description, and topics; the Process is taken from context.
- **Modules & lessons:** for each module, its number and title; for each lesson within it, a number, whether it is content or a task, and a searchable picker limited to published content and tasks. Task lessons carry a delivery mode (Test or Practice).
- **Review:** a summary of the course (title, description, duration, module and lesson counts, topics) and each module with its lessons, their type, the selected material, and any practice-mode indication.

**What the user can accomplish:** Enter course details; add and remove modules and lessons; choose each lesson's type and its referenced published material; move between steps with validation at each; and save to create or update the course.

**Role differences:** Managers only; others are redirected away. Only published content and tasks can be chosen as lessons.

**States & messages:** A loading indication while an existing course loads; picker states (searching, no results, prompt to search); title-availability feedback; validation surfaced as messages; and load/save failure messages.

## Manager course preview

When a manager opens the [Course Player](../trainee/course-player.md), it is a read-only preview — there is no starting, submitting, or completing, sequential locking does not apply, and correct answers are shown, including the full pool of a randomized quiz. This is the one place a manager intentionally sees answer keys within the learning experience.
