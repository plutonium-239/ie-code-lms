import { and, eq, isNotNull, isNull, or, sql } from "drizzle-orm";
import {
    boolean,
    check,
    foreignKey,
    integer,
    jsonb,
    numeric,
    pgTable,
    text,
    timestamp,
    unique,
    uniqueIndex,
    uuid,
    varchar,
} from "drizzle-orm/pg-core";

import { contents } from "./content_questions";
import { assignmentStatusEnum, assignmentTypeEnum, progressStatusEnum, publishStatusEnum, taskTypeEnum } from "./enums";
import { processes, users } from "./users_processes";

export const tasks = pgTable(
    "tasks",
    {
        id: uuid().defaultRandom().primaryKey().notNull(),
        title: varchar({ length: 255 }).notNull(),
        type: taskTypeEnum().notNull(),
        description: text(),
        processId: uuid("process_id").notNull(),
        dueDate: timestamp("due_date", { withTimezone: true, mode: "date" }),
        maxAttempts: integer("max_attempts").default(3),
        duration: integer(),
        passingPercentage: integer("passing_percentage"),
        maxMarks: integer("max_marks"),
        numEasy: integer("num_easy"),
        numMedium: integer("num_medium"),
        numHard: integer("num_hard"),
        status: publishStatusEnum().default("Draft").notNull(),
        createdBy: uuid("created_by").notNull(),
        updatedBy: uuid("updated_by").notNull(),
        createdAt: timestamp("created_at", { withTimezone: true, mode: "date" })
            .default(sql`CURRENT_TIMESTAMP`)
            .notNull(),
        updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" })
            .default(sql`CURRENT_TIMESTAMP`)
            .notNull(),
    },
    table => [
        foreignKey({
            columns: [table.processId],
            foreignColumns: [processes.id],
            name: "tasks_process_id_fkey",
        }).onDelete("cascade"),
        foreignKey({ columns: [table.createdBy], foreignColumns: [users.id], name: "tasks_created_by_fkey" }),
        foreignKey({ columns: [table.updatedBy], foreignColumns: [users.id], name: "tasks_updated_by_fkey" }),
        unique("tasks_process_id_title_key").on(table.title, table.processId),
    ],
);

export const courses = pgTable(
    "courses",
    {
        id: uuid().defaultRandom().primaryKey().notNull(),
        title: varchar({ length: 255 }).notNull(),
        description: text(),
        processId: uuid("process_id").notNull(),
        thumbnail: text(),
        status: publishStatusEnum().default("Draft").notNull(),
        createdBy: uuid("created_by").notNull(),
        updatedBy: uuid("updated_by").notNull(),
        createdAt: timestamp("created_at", { withTimezone: true, mode: "date" })
            .default(sql`CURRENT_TIMESTAMP`)
            .notNull(),
        updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" })
            .default(sql`CURRENT_TIMESTAMP`)
            .notNull(),
    },
    table => [
        foreignKey({
            columns: [table.processId],
            foreignColumns: [processes.id],
            name: "courses_process_id_fkey",
        }).onDelete("cascade"),
        foreignKey({ columns: [table.createdBy], foreignColumns: [users.id], name: "courses_created_by_fkey" }),
        foreignKey({ columns: [table.updatedBy], foreignColumns: [users.id], name: "courses_updated_by_fkey" }),
        unique("courses_process_id_title_key").on(table.title, table.processId),
    ],
);

export const courseModules = pgTable(
    "course_modules",
    {
        id: uuid().defaultRandom().primaryKey().notNull(),
        courseId: uuid("course_id").notNull(),
        sortOrder: integer("sort_order").notNull(),
        title: varchar({ length: 255 }).notNull(),
        description: text(),
    },
    table => [
        foreignKey({
            columns: [table.courseId],
            foreignColumns: [courses.id],
            name: "course_modules_course_id_fkey",
        }).onDelete("cascade"),
    ],
);

export const courseItems = pgTable(
    "course_items",
    {
        id: uuid().defaultRandom().primaryKey().notNull(),
        moduleId: uuid("module_id").notNull(),
        sortOrder: integer("sort_order").notNull(),
        type: assignmentTypeEnum().notNull(),
        contentId: uuid("content_id"),
        taskId: uuid("task_id"),
        isPractice: boolean("is_practice"),
        maxAttempts: integer("max_attempts").default(3).notNull(),
    },
    table => [
        foreignKey({
            columns: [table.moduleId],
            foreignColumns: [courseModules.id],
            name: "course_items_module_id_fkey",
        }).onDelete("cascade"),
        foreignKey({
            columns: [table.contentId],
            foreignColumns: [contents.id],
            name: "course_items_content_id_fkey",
        }).onDelete("set null"),
        foreignKey({ columns: [table.taskId], foreignColumns: [tasks.id], name: "course_items_task_id_fkey" }).onDelete(
            "set null",
        ),
        check(
            "chk_item_reference",
            or(
                and(
                    eq(table.type, "Content" as (typeof assignmentTypeEnum.enumValues)[number]),
                    isNotNull(table.contentId),
                    isNull(table.taskId),
                ),
                and(
                    eq(table.type, "Task" as (typeof assignmentTypeEnum.enumValues)[number]),
                    isNotNull(table.taskId),
                    isNull(table.contentId),
                ),
            )!,
        ),
        check(
            "chk_item_quiz_mode",
            or(
                and(
                    eq(table.type, "Content" as (typeof assignmentTypeEnum.enumValues)[number]),
                    isNull(table.isPractice),
                ),
                eq(table.type, "Task" as (typeof assignmentTypeEnum.enumValues)[number]),
            )!,
        ),
    ],
);

export const courseEnrollments = pgTable(
    "course_enrollments",
    {
        id: uuid().defaultRandom().primaryKey().notNull(),
        courseId: uuid("course_id").notNull(),
        traineeId: uuid("trainee_id").notNull(),
        processId: uuid("process_id").notNull(),
        createdBy: uuid("created_by").notNull(),
        updatedBy: uuid("updated_by").notNull(),
        status: assignmentStatusEnum().default("Pending").notNull(),
        dueDate: timestamp("due_date", { withTimezone: true, mode: "date" }).notNull(),
        reassignedIndex: integer("reassigned_index").default(0).notNull(),
        createdAt: timestamp("created_at", { withTimezone: true, mode: "date" })
            .default(sql`CURRENT_TIMESTAMP`)
            .notNull(),
        updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" })
            .default(sql`CURRENT_TIMESTAMP`)
            .notNull(),
    },
    table => [
        foreignKey({
            columns: [table.courseId],
            foreignColumns: [courses.id],
            name: "course_enrollments_course_id_fkey",
        }).onDelete("cascade"),
        foreignKey({
            columns: [table.traineeId],
            foreignColumns: [users.id],
            name: "course_enrollments_trainee_id_fkey",
        }).onDelete("cascade"),
        foreignKey({
            columns: [table.processId],
            foreignColumns: [processes.id],
            name: "course_enrollments_process_id_fkey",
        }).onDelete("cascade"),
        foreignKey({
            columns: [table.createdBy],
            foreignColumns: [users.id],
            name: "course_enrollments_created_by_fkey",
        }),
        foreignKey({
            columns: [table.updatedBy],
            foreignColumns: [users.id],
            name: "course_enrollments_updated_by_fkey",
        }),
        unique("course_enrollments_course_id_trainee_id_reassigned_key").on(
            table.courseId,
            table.traineeId,
            table.reassignedIndex,
        ),
    ],
);

export const enrollmentItemProgress = pgTable(
    "enrollment_item_progress",
    {
        id: uuid().defaultRandom().primaryKey().notNull(),
        enrollmentId: uuid("enrollment_id").notNull(),
        moduleId: uuid("module_id").notNull(),
        itemId: uuid("item_id").notNull(),
        type: assignmentTypeEnum().notNull(),
        status: progressStatusEnum().default("Locked").notNull(),
        marks: integer(),
        percentageScore: numeric("percentage_score", { precision: 5, scale: 2 }),
        attempt: integer().default(0).notNull(),
        qualified: boolean().default(false),
        submittedAnswers: jsonb("submitted_answers"),
        randQuestions: uuid("rand_questions").array(),
        createdAt: timestamp("created_at", { withTimezone: true, mode: "date" })
            .default(sql`CURRENT_TIMESTAMP`)
            .notNull(),
    },
    table => [
        foreignKey({
            columns: [table.enrollmentId],
            foreignColumns: [courseEnrollments.id],
            name: "enrollment_item_progress_enrollment_id_fkey",
        }).onDelete("cascade"),
        foreignKey({
            columns: [table.moduleId],
            foreignColumns: [courseModules.id],
            name: "enrollment_item_progress_module_id_fkey",
        }).onDelete("cascade"),
        foreignKey({
            columns: [table.itemId],
            foreignColumns: [courseItems.id],
            name: "enrollment_item_progress_item_id_fkey",
        }).onDelete("cascade"),
        unique("enrollment_item_progress_enrollment_id_item_id_key").on(table.enrollmentId, table.itemId),
    ],
);

export const assignments = pgTable(
    "assignments",
    {
        id: uuid().defaultRandom().primaryKey().notNull(),
        taskId: uuid("task_id"),
        contentId: uuid("content_id"),
        title: varchar({ length: 255 }),
        assigneeId: uuid("assignee_id").notNull(),
        processId: uuid("process_id").notNull(),
        type: assignmentTypeEnum().notNull(),
        status: assignmentStatusEnum().default("Pending").notNull(),
        dueDate: timestamp("due_date", { withTimezone: true, mode: "date" }).notNull(),
        maxAttempts: integer("max_attempts").default(3).notNull(),
        passingPercentage: integer("passing_percentage"),
        isPractice: boolean("is_practice"),
        reassignedIndex: integer("reassigned_index").default(0).notNull(),
        createdBy: uuid("created_by").notNull(),
        updatedBy: uuid("updated_by").notNull(),
        createdAt: timestamp("created_at", { withTimezone: true, mode: "date" })
            .default(sql`CURRENT_TIMESTAMP`)
            .notNull(),
        updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" })
            .default(sql`CURRENT_TIMESTAMP`)
            .notNull(),
    },
    table => [
        foreignKey({
            columns: [table.assigneeId],
            foreignColumns: [users.id],
            name: "assignments_assignee_id_fkey",
        }).onDelete("cascade"),
        foreignKey({ columns: [table.taskId], foreignColumns: [tasks.id], name: "assignments_task_id_fkey" }).onDelete(
            "cascade",
        ),
        foreignKey({
            columns: [table.contentId],
            foreignColumns: [contents.id],
            name: "assignments_content_id_fkey",
        }).onDelete("cascade"),
        foreignKey({
            columns: [table.processId],
            foreignColumns: [processes.id],
            name: "assignments_process_id_fkey",
        }).onDelete("cascade"),
        foreignKey({ columns: [table.createdBy], foreignColumns: [users.id], name: "assignments_created_by_fkey" }),
        foreignKey({ columns: [table.updatedBy], foreignColumns: [users.id], name: "assignments_updated_by_fkey" }),
        check(
            "chk_assignment_reference",
            or(
                and(
                    eq(table.type, "Content" as (typeof assignmentTypeEnum.enumValues)[number]),
                    isNotNull(table.contentId),
                    isNull(table.taskId),
                ),
                and(
                    eq(table.type, "Task" as (typeof assignmentTypeEnum.enumValues)[number]),
                    isNotNull(table.taskId),
                    isNull(table.contentId),
                ),
            )!,
        ),
        check(
            "chk_assignment_quiz_mode",
            or(
                and(
                    eq(table.type, "Content" as (typeof assignmentTypeEnum.enumValues)[number]),
                    isNull(table.isPractice),
                ),
                eq(table.type, "Task" as (typeof assignmentTypeEnum.enumValues)[number]),
            )!,
        ),
        uniqueIndex("assignments_task_assignee_reassigned_key")
            .on(table.taskId, table.assigneeId, table.reassignedIndex, table.isPractice)
            .where(isNotNull(table.taskId)),
        uniqueIndex("assignments_content_assignee_reassigned_key")
            .on(table.contentId, table.assigneeId, table.reassignedIndex)
            .where(isNotNull(table.contentId)),
    ],
);

export const assignmentResponses = pgTable(
    "assignment_responses",
    {
        id: uuid().defaultRandom().primaryKey().notNull(),
        assignmentId: uuid("assignment_id").notNull(),
        traineeId: uuid("trainee_id").notNull(),
        processId: uuid("process_id").notNull(),
        seen: boolean().default(false).notNull(),
        completed: boolean().default(false).notNull(),
        completionDate: timestamp("completion_date", { withTimezone: true, mode: "date" }),
        attempt: integer().default(1).notNull(),
        response: jsonb(),
        randQuestions: uuid("rand_questions").array(),
        marks: integer().notNull(),
        percentageScore: numeric("percentage_score", { precision: 5, scale: 2 }),
        passed: boolean().notNull(),
        createdAt: timestamp("created_at", { withTimezone: true, mode: "date" })
            .default(sql`CURRENT_TIMESTAMP`)
            .notNull(),
        updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" })
            .default(sql`CURRENT_TIMESTAMP`)
            .notNull(),
    },
    table => [
        foreignKey({
            columns: [table.assignmentId],
            foreignColumns: [assignments.id],
            name: "assignment_responses_assignment_id_fkey",
        }).onDelete("cascade"),
        foreignKey({
            columns: [table.traineeId],
            foreignColumns: [users.id],
            name: "assignment_responses_trainee_id_fkey",
        }).onDelete("cascade"),
        foreignKey({
            columns: [table.processId],
            foreignColumns: [processes.id],
            name: "assignment_responses_process_id_fkey",
        }).onDelete("cascade"),
    ],
);
