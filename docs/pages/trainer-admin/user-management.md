# User Management

> Part of **Trainer & Admin screens**. See the [pages index](../README.md) for shared concepts.

**Purpose:** Let Admins manage the people in a Process — creating, assigning, bulk-importing, and blocking or unblocking users. Trainers have a read-only view.

**Information shown:**
- A search over names and emails.
- Summary counts of Admins, Trainers, and Trainees.
- Users grouped by role, each showing: their picture or initials with a status indicator, their name, whether they are verified, their email, their employee ID, their status (active or blocked), and their role. Administrators are marked as protected and cannot be blocked.
- **Adding a user** captures: the role, full name, email (with availability check), employee ID (with availability check), and an optional mobile number.
- **Assigning an existing user** shows searchable results (name, email) to select and add to the Process.
- **Bulk import** accepts a spreadsheet file and reports a summary (total, created, failed) with a few row-level error details.
- A notice for Trainers explaining they can view users only.

**What the user can accomplish:** Search users; and — for Admins — create a user, assign an existing user to the Process, bulk-import users, and block or unblock users.

**Role differences:** Trainers see a read-only view with the create/assign/import capabilities hidden. Admins have the full set. Administrators cannot be blocked by anyone.

**States & messages:** Loading indications; empty states (search-aware); inline availability feedback for email and employee ID; validation for required fields and formats; and confirmations and failures for the various actions.
