# Tasks

> Part of **Trainer & Admin screens**. See the [pages index](../README.md) for shared concepts.

**Purpose:** A manager surface to build, edit, publish, archive, and duplicate assessment tasks (quizzes and randomized quizzes) for the Process.

**Information shown:**
- A heading and an explanation that draft tasks stay hidden from trainees until published.
- For each task: an indication of its type (quiz, randomized quiz, and — shown as forthcoming — simulation and self-evaluation), its state, its title, a description, its duration, its passing score, and either a randomized breakdown (how many easy/medium/hard per attempt drawn from a pool of a given size) or a plain question count.
- A count of tasks shown out of the total.
- **The task builder** captures, in two stages:
  - Metadata: title (checked for availability), task type, priority, qualifying criteria, duration, maximum attempts, passing score (when relevant), a description, whether the task is mandatory, and — for a randomized quiz — how many easy/medium/hard questions each attempt should contain.
  - Question selection: a pool of published bank questions (each shown with its number, difficulty, marks, text, and options) and AI-generated sessions (each with a difficulty breakdown, topics, source content, and published-question count); a running list of selected questions with a difficulty breakdown; and, for a randomized quiz, an indication of whether the pool is large enough to cover all attempts at each difficulty.
- **A task preview** shows the task's type, priority, duration, qualifying criteria, and passing score, followed by its questions — with the correct option indicated (this is manager-facing).

**What the user can accomplish:** Create, edit, duplicate, archive, publish, and preview tasks; search and filter by state and type; and, in the builder, select questions from the bank or whole AI sessions, create or edit an inline question, reorder or remove selected questions, and configure the randomized composition.

**Role differences:** Managers only. A trainee reaching this area sees an access message directing them to their assignments. Correct answers are shown here because it is manager-facing; the platform reconstructs them for editing precisely because they are stripped from trainee-facing data elsewhere.

**States & messages:** Loading indications; empty and access-denied states; a retryable "temporarily unavailable" state; and validation messages (title required/available, questions required, randomized pools must be objective bank questions, at least one question per attempt, and a warning when a pool cannot cover all attempts).
