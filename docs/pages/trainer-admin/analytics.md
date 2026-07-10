# Analytics

> Part of **Trainer & Admin screens**. See the [pages index](../README.md) for shared concepts.

**Purpose:** Let managers analyze quiz and task performance, either across the whole cohort or drilled into a single trainee.

**Information shown:**

*Two views are available — one covering the whole Process, one covering a single selected trainee.*

**Process-wide view:**
- Overall progress: the share of trainees who are on track or ahead, with counts of those On Track, Ahead, and Behind.
- The average quiz score across all graded quizzes.
- The number of recently active trainees.
- Average completion of non-quiz materials.
- A topic performance map: a per-topic score across the cohort's most-used topics.
- Task bottlenecks: the tasks with the highest failure rates, each with its title, average time taken, average score, and failure rate.
- A detailed attempt history across all trainees.

**Single-trainee view:**
- The trainee's identity (picture, name, employee ID), their overall completion, their standing (Ahead / On Track / Behind), and their average score across graded tasks compared against the Process average.
- A topic performance map for that trainee, with callouts for their lowest- and highest-scoring quizzes.
- Their attempt history over time: how many test vs. practice attempts they made per task, and how their scores trended across dates.
- A detailed attempt history for that trainee.

**The detailed attempt history** shows, per attempt: whether it belonged to a course or an assignment, whether it was a Test or Practice attempt, the task title, (in the Process-wide view) which trainee it was, the attempt number, the most relevant topics, the date, the score against the passing score, whether it was above or below the task's average, and the task's average score.

**What the user can accomplish:** Switch between the Process-wide and single-trainee views, choose which trainee to inspect, and filter the attempt history by mode (Test/Practice), by context (course/assignment), by task, and by topic. Selecting a topic opens its history — a score trend and the associated tasks. The filters recompute the derived views.

**Role differences:** This is a management screen for inspecting the cohort and individual trainees.

**States & messages:** A message when no Process is selected; loading indications; empty states for no selected trainee, no topic data, no bottleneck data, and no matching attempts.
