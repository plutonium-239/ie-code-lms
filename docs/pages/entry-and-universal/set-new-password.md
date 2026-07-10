# Set New Password

> Part of **Entry & universal screens**. See the [pages index](../README.md) for shared concepts.

**Purpose:** Let a user choose a new password. This serves two situations: a first-time user replacing a temporary password, and a user completing a "forgot password" reset.

**Information shown:**
- A title.
- A contextual explanation that differs by situation — either "choose a new password to regain access" (forgot flow) or "your first-time login needs a new password before continuing" (first-time flow).
- Fields for the new password and its confirmation (both masked).

**What the user can accomplish:** Set a new password. In the forgot flow they are then sent to Sign In. In the first-time flow they are signed in automatically; if they belong to exactly one Process it is entered for them and they land on their dashboard, otherwise they are taken to choose a Process.

**States & messages:**
- A progress indication while saving.
- Validation messages: passwords not matching, password too short.
- Success confirmations whose wording reflects the situation (log in again / welcome in / choose your process).
- An error message on failure.
