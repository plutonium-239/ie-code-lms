import { sql } from "drizzle-orm";
import { boolean, foreignKey, integer, pgTable, primaryKey, timestamp, uuid } from "drizzle-orm/pg-core";

import { contents, questions, tags } from "./content_questions";
import { userRoleEnum } from "./enums";
import { courses, tasks } from "./tasks_assignments_courses";
import { batches, processes, users } from "./users_processes";

export const userProcesses = pgTable(
    "user_processes",
    {
        userId: uuid("user_id").notNull(),
        processId: uuid("process_id").notNull(),
        isBlocked: boolean("is_blocked").default(false).notNull(),
        role: userRoleEnum().default("Trainee").notNull(),
        batchId: uuid("batch_id"),
        createdBy: uuid("created_by").notNull(),
        updatedBy: uuid("updated_by").notNull(),
        createdAt: timestamp("created_at", { withTimezone: true, mode: "string" })
            .default(sql`CURRENT_TIMESTAMP`)
            .notNull(),
        updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" })
            .default(sql`CURRENT_TIMESTAMP`)
            .notNull(),
    },
    table => [
        foreignKey({
            columns: [table.userId],
            foreignColumns: [users.id],
            name: "user_processes_user_id_fkey",
        }).onDelete("cascade"),
        foreignKey({
            columns: [table.processId],
            foreignColumns: [processes.id],
            name: "user_processes_process_id_fkey",
        }).onDelete("cascade"),
        foreignKey({
            columns: [table.batchId],
            foreignColumns: [batches.id],
            name: "user_processes_batch_id_fkey",
        }).onDelete("set null"),
        foreignKey({ columns: [table.createdBy], foreignColumns: [users.id], name: "user_processes_created_by_fkey" }),
        foreignKey({ columns: [table.updatedBy], foreignColumns: [users.id], name: "user_processes_updated_by_fkey" }),
        primaryKey({ columns: [table.userId, table.processId], name: "user_processes_pkey" }),
    ],
);

export const contentTags = pgTable(
    "content_tags",
    { contentId: uuid("content_id").notNull(), tagId: uuid("tag_id").notNull() },
    table => [
        foreignKey({
            columns: [table.contentId],
            foreignColumns: [contents.id],
            name: "content_tags_content_id_fkey",
        }).onDelete("cascade"),
        foreignKey({ columns: [table.tagId], foreignColumns: [tags.id], name: "content_tags_tag_id_fkey" }).onDelete(
            "cascade",
        ),
        primaryKey({ columns: [table.contentId, table.tagId], name: "content_tags_pkey" }),
    ],
);

export const questionTags = pgTable(
    "question_tags",
    { questionId: uuid("question_id").notNull(), tagId: uuid("tag_id").notNull() },
    table => [
        foreignKey({
            columns: [table.questionId],
            foreignColumns: [questions.id],
            name: "question_tags_question_id_fkey",
        }).onDelete("cascade"),
        foreignKey({ columns: [table.tagId], foreignColumns: [tags.id], name: "question_tags_tag_id_fkey" }).onDelete(
            "cascade",
        ),
        primaryKey({ columns: [table.questionId, table.tagId], name: "question_tags_pkey" }),
    ],
);

export const questionContentReferences = pgTable(
    "question_content_references",
    { questionId: uuid("question_id").notNull(), contentId: uuid("content_id").notNull() },
    table => [
        foreignKey({
            columns: [table.questionId],
            foreignColumns: [questions.id],
            name: "question_content_references_question_id_fkey",
        }).onDelete("cascade"),
        foreignKey({
            columns: [table.contentId],
            foreignColumns: [contents.id],
            name: "question_content_references_content_id_fkey",
        }).onDelete("cascade"),
        primaryKey({ columns: [table.questionId, table.contentId], name: "question_content_references_pkey" }),
    ],
);

export const courseTags = pgTable(
    "course_tags",
    { courseId: uuid("course_id").notNull(), tagId: uuid("tag_id").notNull() },
    table => [
        foreignKey({
            columns: [table.courseId],
            foreignColumns: [courses.id],
            name: "course_tags_course_id_fkey",
        }).onDelete("cascade"),
        foreignKey({ columns: [table.tagId], foreignColumns: [tags.id], name: "course_tags_tag_id_fkey" }).onDelete(
            "cascade",
        ),
        primaryKey({ columns: [table.courseId, table.tagId], name: "course_tags_pkey" }),
    ],
);

export const taskQuestions = pgTable(
    "task_questions",
    {
        taskId: uuid("task_id").notNull(),
        questionId: uuid("question_id").notNull(),
        sortOrder: integer("sort_order").notNull(),
    },
    table => [
        foreignKey({
            columns: [table.taskId],
            foreignColumns: [tasks.id],
            name: "task_questions_task_id_fkey",
        }).onDelete("cascade"),
        foreignKey({
            columns: [table.questionId],
            foreignColumns: [questions.id],
            name: "task_questions_question_id_fkey",
        }).onDelete("cascade"),
        primaryKey({ columns: [table.taskId, table.questionId], name: "task_questions_pkey" }),
    ],
);
