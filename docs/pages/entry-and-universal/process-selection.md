# Process Selection

> Part of **Entry & universal screens**. See the [pages index](../README.md) for shared concepts.

**Purpose:** A post-sign-in landing place where a user chooses which Process to enter, and where Admins can create or edit Processes.

**Information shown:**
- A personalized welcome using the user's name, with a tagline and description that differ by role.
- The role the user is signed in as.
- A short statement of what the user can do here (create/continue, or choose from what's assigned), differing by role.
- Three summary figures: the number of Processes available to them, their role/access, and their general flow (create-or-continue vs. join-and-learn).
- For each Process available to them: its name, an identifier, the user's role within that Process, a description (or a note that none was provided), the lines of business it covers (a few shown with an overflow indicator for the rest), who created it, when it was created, and associated imagery.
- A personal menu showing the user's name, role, and email, with ways to reach their profile or sign out.

**What the user can accomplish:**
- Choose a Process to enter, which takes them to that Process's dashboard.
- Reach their profile or sign out.
- (Admin only) Create a new Process, or edit an existing one. Creating/editing captures: a Process name (checked for availability as typed), a short meta description, a longer description, one or more lines of business, and a maximum number of trainees.

**Role differences:** Only Admins can create or edit Processes and see the related prompts. Trainers and Trainees can only choose from Processes assigned to them. The welcome copy and the "flow" summary are worded differently per role.

**States & messages:**
- A loading indication while Processes are fetched.
- An empty state when the user has no Processes — worded to invite creation (Admin) or to explain none have been assigned yet (others).
- Live availability feedback on a new Process name.
- Validation messages: name required, name unavailable, wait for the check, at least one line of business, and a minimum trainee count.
- A note when a line of business has already been added.
- Success and failure confirmations for creating or updating a Process.
