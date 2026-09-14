import type { TagObject } from "openapi3-ts/oas31";

export const APITags = {
    // Primary — one per spec file / mount prefix
    Auth: { name: "Auth", description: "Authentication and password management" },
    Users: { name: "Users", description: "User profiles and availability lookups" },
    Processes: { name: "Processes", description: "Training processes and their admin operations" },
    Content: { name: "Content", description: "Content items (videos, documents) within a process" },
    Tasks: { name: "Tasks", description: "Tasks (quizzes, assignments) within a process" },
    Courses: { name: "Courses", description: "Course CRUD and module structure" },
    Questions: { name: "Questions", description: "Question bank CRUD within a process" },
    Assignments: { name: "Assignments", description: "Assigning and submitting tasks and content to trainees" },
    Tags: { name: "Tags", description: "Tag management for content" },
    GeneratedSessions: { name: "Generated Sessions", description: "AI-generated question sessions" },
    Dashboard: { name: "Dashboard", description: "Aggregated dashboard statistics" },
    Analytics: {
        name: "Analytics",
        description: "Process and trainee analytics: summary, bottlenecks, attempts, and pacing",
    },
    Assets: {
        name: "Assets",
        description: "S3 interface: Uploads through presigned URLs and downloads after checking access",
    },
    // Leaderboard: "Leaderboard",

    // Secondary — cross-cutting concerns
    Enrollments: { name: "Enrollments", description: "Course enrollment and progress tracking" },
    Batches: { name: "Batches", description: "Batch creation and user enrollment into processes" },
    AITagging: { name: "AI Tagging", description: "AI-generated staging tag review and acceptance" },
    Stats: { name: "Stats", description: "Count and aggregation endpoints" },
} as const satisfies Record<string, TagObject>;
