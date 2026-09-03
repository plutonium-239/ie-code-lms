import registrationEmailTemplate from "@lms/shared/registration-email.template.html" with { type: "text" };
import { captureException, flush } from "@sentry/bun";
import nodemailer from "nodemailer";

import env from "../config/env.ts";

const transporter = nodemailer.createTransport({
    // host: env.SMTP_HOST,
    // port: env.SMTP_PORT,
    service: "gmail",
    secure: env.SMTP_PORT === 465,
    auth: { user: env.SMTP_EMAIL_USER, pass: env.SMTP_EMAIL_PASSWORD },
});

export async function sendMail(to: string, subject: string, html: string) {
    await transporter.sendMail({ from: env.SMTP_EMAIL_USER, to, subject, html });
}

export async function sendRegistrationMail(name: string, to: string, temporaryPassword: string) {
    try {
        const html = registrationEmailTemplate
            .replace("{{name}}", name)
            .replace("{{email}}", to)
            .replace("{{temporaryPassword}}", temporaryPassword)
            .replace("{{loginUrl}}", "/");
        await sendMail(to, "Welcome to LMS", html);
    } catch (err) {
        console.error("[EMAIL] Failed to send welcome email:", err);
        // request still returns 2xx, so the 5xx flush never runs for it
        captureException(err);
        void flush(2000);
    }
}
