import {
    assignmentStatusValues,
    assignmentTypeValues,
    batchStatusValues,
    contentTagStatusValues,
    contentTypeValues,
    difficultyLevelValues,
    enrollmentStatusValues,
    priorityValues,
    processStatusValues,
    progressStatusValues,
    publishStatusValues,
    questionTypeValues,
    tagStatusValues,
    taggingStatusValues,
    taskTypeValues,
    userPermissionValues,
    userRoleValues,
} from "@lms/shared/enums";
import { pgEnum } from "drizzle-orm/pg-core";

export const assignmentStatusEnum = pgEnum("assignment_status_enum", assignmentStatusValues);
export const assignmentTypeEnum = pgEnum("assignment_type_enum", assignmentTypeValues);
export const batchStatusEnum = pgEnum("batch_status_enum", batchStatusValues);
export const contentTagStatusEnum = pgEnum("content_tag_status_enum", contentTagStatusValues);
export const contentTypeEnum = pgEnum("content_type_enum", contentTypeValues);
export const difficultyLevelEnum = pgEnum("difficulty_level_enum", difficultyLevelValues);
export const enrollmentStatusEnum = pgEnum("enrollment_status_enum", enrollmentStatusValues);
export const priorityEnum = pgEnum("priority_enum", priorityValues);
export const processStatusEnum = pgEnum("process_status_enum", processStatusValues);
export const progressStatusEnum = pgEnum("progress_status_enum", progressStatusValues);
export const publishStatusEnum = pgEnum("publish_status_enum", publishStatusValues);
export const questionTypeEnum = pgEnum("question_type_enum", questionTypeValues);
export const tagStatusEnum = pgEnum("tag_status_enum", tagStatusValues);
export const taggingStatusEnum = pgEnum("tagging_status_enum", taggingStatusValues);
export const taskTypeEnum = pgEnum("task_type_enum", taskTypeValues);
export const userRoleEnum = pgEnum("user_role_enum", userRoleValues);
export const userPermissionEnum = pgEnum("user_permission_enum", userPermissionValues);
