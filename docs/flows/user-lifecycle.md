Explains how users should be managed.

# User Creation
There is no self sign-up mechanism. An admin must create an account for a user with a unique employee id. All employees do not have emails.
The frontend should display a form to create a new user account (or bulk create).
This form should call the `/auth/register` backend endpoint with the required information, which will create a new user row in the db.
Initially, the password will be set to `<empid>@IE` with all letters capitalized. The user is required to set a new password on first login, tracked by the `is_temp_password_updated` field in the db. They can do this using the password reset mechanism.

# Password Reset
Since we are unable to use email to send a private reset token, only an admin will be able to reset a user's password. 
The frontend should present a simple "Forgot Password" button in a user management UI to do this. 
This button should hit the `/auth/forgot-password` route, which generates a password reset token (a 4 digit OTP) and sends it back.
The admin will be presented with this and is responsible for communicating this to the trainee. 

The trainee will then click on a "Reset Password" button on the frontend login page, which opens a form where they can do this in two steps:
1. first enter their employee id
2. enter the reset token and new password

This should hit the `/auth/reset-password` route, which confirms the token and its expiry, and resets the password.
