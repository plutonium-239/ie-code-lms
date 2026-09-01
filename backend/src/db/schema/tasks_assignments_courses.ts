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
    uuid,
    varchar,
} from "drizzle-orm/pg-core";

import { contents } from "./content_questions";
import {
    assignmentStatusEnum,
    assignmentTypeEnum,
    attemptStatusEnum,
    attemptTypeEnum,
    publishStatusEnum,
    taskTypeEnum,
} from "./enums";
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

export const metaAssignments = pgTable(
    "meta_assignments",
    {
        id: uuid().defaultRandom().primaryKey().notNull(),
        processId: uuid("process_id").notNull(),
        type: assignmentTypeEnum().notNull(),
        taskId: uuid("task_id"),
        contentId: uuid("content_id"),
        title: varchar({ length: 255 }),
        dueDate: timestamp("due_date", { withTimezone: true, mode: "date" }).notNull(),
        maxAttempts: integer("max_attempts").default(3).notNull(),
        passingPercentage: integer("passing_percentage"),
        isPractice: boolean("is_practice"),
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
            name: "meta_assignments_process_id_fkey",
        }).onDelete("cascade"),
        foreignKey({
            columns: [table.taskId],
            foreignColumns: [tasks.id],
            name: "meta_assignments_task_id_fkey",
        }).onDelete("cascade"),
        foreignKey({
            columns: [table.contentId],
            foreignColumns: [contents.id],
            name: "meta_assignments_content_id_fkey",
        }).onDelete("cascade"),
        foreignKey({
            columns: [table.createdBy],
            foreignColumns: [users.id],
            name: "meta_assignments_created_by_fkey",
        }),
        foreignKey({
            columns: [table.updatedBy],
            foreignColumns: [users.id],
            name: "meta_assignments_updated_by_fkey",
        }),
        check(
            "chk_meta_assignment_reference",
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
            "chk_meta_assignment_quiz_mode",
            or(
                and(
                    eq(table.type, "Content" as (typeof assignmentTypeEnum.enumValues)[number]),
                    isNull(table.isPractice),
                ),
                eq(table.type, "Task" as (typeof assignmentTypeEnum.enumValues)[number]),
            )!,
        ),
        check(
            "chk_meta_assignment_passing",
            or(
                and(
                    eq(table.type, "Task" as (typeof assignmentTypeEnum.enumValues)[number]),
                    isNotNull(table.passingPercentage),
                ),
                eq(table.type, "Content" as (typeof assignmentTypeEnum.enumValues)[number]),
            )!,
        ),
    ],
);

export const courseItems = pgTable(
    "course_items",
    {
        id: uuid().defaultRandom().primaryKey().notNull(),
        moduleId: uuid("module_id").notNull(),
        sortOrder: integer("sort_order").notNull(),
        metaAssignmentId: uuid("meta_assignment_id").notNull(),
    },
    table => [
        foreignKey({
            columns: [table.moduleId],
            foreignColumns: [courseModules.id],
            name: "course_items_module_id_fkey",
        }).onDelete("cascade"),
        foreignKey({
            columns: [table.metaAssignmentId],
            foreignColumns: [metaAssignments.id],
            name: "course_items_meta_assignment_id_fkey",
        }).onDelete("cascade"),
        unique("course_items_meta_assignment_id_key").on(table.metaAssignmentId),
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

export const assignments = pgTable(
    "assignments",
    {
        id: uuid().defaultRandom().primaryKey().notNull(),
        metaAssignmentId: uuid("meta_assignment_id").notNull(),
        traineeId: uuid("trainee_id").notNull(),
        processId: uuid("process_id").notNull(),
        status: assignmentStatusEnum().default("Pending").notNull(),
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
            columns: [table.metaAssignmentId],
            foreignColumns: [metaAssignments.id],
            name: "assignments_meta_assignment_id_fkey",
        }).onDelete("cascade"),
        foreignKey({
            columns: [table.traineeId],
            foreignColumns: [users.id],
            name: "assignments_trainee_id_fkey",
        }).onDelete("cascade"),
        foreignKey({
            columns: [table.processId],
            foreignColumns: [processes.id],
            name: "assignments_process_id_fkey",
        }).onDelete("cascade"),
        foreignKey({ columns: [table.createdBy], foreignColumns: [users.id], name: "assignments_created_by_fkey" }),
        foreignKey({ columns: [table.updatedBy], foreignColumns: [users.id], name: "assignments_updated_by_fkey" }),
        unique("assignments_meta_assignment_id_trainee_id_reassigned_index_key").on(
            table.metaAssignmentId,
            table.traineeId,
            table.reassignedIndex,
        ),
    ],
);

export const attempts = pgTable(
    "attempts",
    {
        id: uuid().defaultRandom().primaryKey().notNull(),
        attemptNumber: integer("attempt_number").notNull(),
        status: attemptStatusEnum().default("In Progress").notNull(),
        type: attemptTypeEnum().notNull(),
        assignmentId: uuid("assignment_id"),
        enrollmentId: uuid("enrollment_id"),
        itemId: uuid("item_id"),
        completedAt: timestamp("completed_at", { withTimezone: true, mode: "date" }),
        answers: jsonb(),
        randQuestions: uuid("rand_questions").array(),
        marks: integer(),
        percentageScore: numeric("percentage_score", { precision: 5, scale: 2 }),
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
            name: "attempts_assignment_id_fkey",
        }).onDelete("cascade"),
        foreignKey({
            columns: [table.enrollmentId],
            foreignColumns: [courseEnrollments.id],
            name: "attempts_enrollment_id_fkey",
        }).onDelete("cascade"),
        foreignKey({
            columns: [table.itemId],
            foreignColumns: [courseItems.id],
            name: "attempts_item_id_fkey",
        }).onDelete("cascade"),
        check(
            "chk_attempt_parent",
            or(
                and(
                    eq(table.type, "Assignment" as (typeof attemptTypeEnum.enumValues)[number]),
                    isNotNull(table.assignmentId),
                    isNull(table.enrollmentId),
                    isNull(table.itemId),
                ),
                and(
                    eq(table.type, "CourseItem" as (typeof attemptTypeEnum.enumValues)[number]),
                    isNotNull(table.enrollmentId),
                    isNotNull(table.itemId),
                    isNull(table.assignmentId),
                ),
            )!,
        ),
    ],
);
