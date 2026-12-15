Explains how users should be managed.

# User Creation
There is no self sign-up mechanism. An admin must create an account for a user with a unique employee id. All employees do not have emails.
The frontend should display a form to create a new user account (or bulk create).
This form should call the `/auth/register` backend endpoint with the required information, which will create a new user row in the db.
Initially, the password will be set to `<empid>@IE` with all letters capitalized. The user is required to set a new password on first login, tracked by the `is_temp_password_updated` field in the db. They can do this using the password reset mechanism.

# Password Reset
An admin can reset a user's password from the user management UI of the user's process.
This hits the `/auth/forgot-password` route with the user's empId and the process id; the caller must be an Admin of that process, and the OTP is returned to them in the response.
The admin is responsible for communicating the token to the trainee.

A user can also reset their own password from the login page: the same `/auth/forgot-password` route accepts their own empId (without a process id) and emails the OTP to their registered address.
Accounts without an email cannot use this self-service path — an admin must reset it for them.

The trainee then enters their employee id, the reset token, and a new password on the frontend login page.
This hits the `/auth/reset-password` route, which confirms the token and its expiry, and resets the password.
