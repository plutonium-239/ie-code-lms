export const assignmentStatusValues = ["Pending", "In Progress", "Completed", "Archived", "Deleted"] as const;
export const assignmentTypeValues = ["Content", "Task"] as const;
export const batchStatusValues = ["Active", "Inactive", "Cancelled"] as const;
export const contentTagStatusValues = ["Pending", "Selected", "Rejected"] as const;
export const contentTypeValues = [
    "Video",
    "Presentation",
    "PDF",
    "Document",
    "Spreadsheet",
    "Embedded Link",
    "Image",
] as const;
export const difficultyLevelValues = ["Beginner", "Intermediate", "Advanced"] as const;
export const enrollmentStatusValues = ["Pending", "Completed", "In Progress", "Failed", "Archived"] as const;
export const priorityValues = ["Low", "Medium", "High"] as const;
export const processStatusValues = ["Active", "Inactive"] as const;
export const progressStatusValues = ["Locked", "Pending", "In Progress", "Completed", "Failed"] as const;
export const publishStatusValues = ["Draft", "Published", "Archived", "Deleted"] as const;
export const questionTypeValues = ["Objective", "Subjective"] as const;
export const tagStatusValues = ["Published", "Deleted"] as const;
export const taggingStatusValues = ["Untagged", "Waiting for Approval", "Approved"] as const;
export const taskTypeValues = ["Quiz", "Simulation", "Randomized Quiz"] as const;
export const userRoleValues = ["Admin", "Trainer", "Trainee"] as const;
export const userPermissionValues = ["Add Users", "Assign Tasks", "Review Tasks", "Add Content", "All"] as const;

// # NON-DB
export const uploadUseCaseValues = [
    "course-content",
    "process-banner",
    "process-profile-picture",
    "user-profile-picture",
] as const;
