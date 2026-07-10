# Sign In

> Part of **Entry & universal screens**. See the [pages index](../README.md) for shared concepts.

**Purpose:** Let a person authenticate and enter the platform.

**Information shown:**
- A welcome message and the product name.
- A short instruction to sign in using an employee ID and a password.
- A field for the employee ID (what the user types is automatically shown in uppercase).
- A field for the password (masked).
- A way to reach the "forgot password" flow.
- A note explaining that first-time users should use the temporary password shared by their administrator.
- Supporting marketing/encouragement copy about team growth.

**What the user can accomplish:** Enter their credentials and sign in. If their account was created with a temporary password, they are sent to set a new password. Otherwise they proceed to choose a Process. Someone already signed in is moved straight along to Process selection.

**States & messages:**
- A progress indication while signing in.
- A welcome confirmation on success.
- An error message on failure ("invalid employee ID or password," or a specific server message).
