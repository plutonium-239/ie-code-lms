# Page Documentation

This folder documents **what information appears on each frontend screen and why it is there**. Each page has its own file so it can be maintained independently over time.

These docs deliberately say nothing about how anything should look, where it should sit, or how it should be grouped. There is no implied layout, ordering, or interaction pattern. Where a page lists information, read it as "these facts are present on this screen," not as a prescription for how to arrange them.

## Shared concepts

- **Process** — the platform is multi-tenant. Every user operates inside one selected "Process" at a time (for example, the training program for a specific client or business line). Almost all data on every screen is scoped to the currently selected Process. Users can belong to more than one Process and switch between them.
- **Roles** — there are three: **Trainee** (learners), **Trainer** and **Admin** (both manage and deliver training). Trainer and Admin see almost identical management screens; where they differ it is noted. A single person's role can differ per Process.
- **Draft vs. Published** — content, questions, tasks, and courses can be in a Draft, Published, or Archived state. Trainees only ever see Published material. Managers see all states and control the transition between them.
- **Answer keys are never shown to trainees.** On any screen a trainee sees, correct answers are hidden while a quiz is in progress. After submitting, correct answers are revealed only in ungraded "Practice" mode — never in graded "Test" mode. Managers, by contrast, do see correct answers when authoring or previewing. This is a firm rule; preserve the distinction wherever quiz content appears.
- **Test vs. Practice** — a quiz can be delivered in two modes. **Test** is graded and counts; correctness of individual answers is never revealed. **Practice** is ungraded, allows unlimited attempts, and reveals which answers were right or wrong afterward.

## Structure

### `entry-and-universal/` — Entry & universal screens
Shown to everyone regardless of role, or part of getting into the platform.

- [Sign In](entry-and-universal/sign-in.md)
- [Register](entry-and-universal/register.md)
- [Forgot Password](entry-and-universal/forgot-password.md)
- [Set New Password](entry-and-universal/set-new-password.md)
- [Process Selection](entry-and-universal/process-selection.md)
- [Profile](entry-and-universal/profile.md)
- [Persistent Navigation](entry-and-universal/persistent-navigation.md)

### `trainee/` — Trainee screens

- [Dashboard](trainee/dashboard.md)
- [Courses](trainee/courses.md)
- [Course Player](trainee/course-player.md)
- [My Assignments](trainee/my-assignments.md)

### `trainer-admin/` — Trainer & Admin screens
Trainers and Admins share these management screens; role differences are noted where they exist.

- [Dashboard](trainer-admin/dashboard.md)
- [Analytics](trainer-admin/analytics.md)
- [Content Library](trainer-admin/content-library.md)
- [Question Bank](trainer-admin/question-bank.md)
- [Generated Questions Review](trainer-admin/generated-questions-review.md)
- [Tasks](trainer-admin/tasks.md)
- [Course Builder](trainer-admin/course-builder.md)
- [Assign Work](trainer-admin/assign-work.md)
- [User Management](trainer-admin/user-management.md)
- [Tags](trainer-admin/tags.md)
