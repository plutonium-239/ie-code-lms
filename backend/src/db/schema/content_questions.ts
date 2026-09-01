import { sql } from "drizzle-orm";
import { boolean, foreignKey, integer, pgTable, text, timestamp, unique, uuid, varchar } from "drizzle-orm/pg-core";

import {
    contentTagStatusEnum,
    contentTypeEnum,
    difficultyLevelEnum,
    publishStatusEnum,
    questionTypeEnum,
    taggingStatusEnum,
    tagStatusEnum,
} from "./enums";
import { processes, users } from "./users_processes";

export const tags = pgTable(
    "tags",
    {
        id: uuid().defaultRandom().primaryKey().notNull(),
        name: varchar({ length: 255 }).notNull(),
        processId: uuid("process_id").notNull(),
        color: varchar({ length: 50 }).default("#6366f1").notNull(),
        description: varchar({ length: 500 }),
        status: tagStatusEnum().default("Published").notNull(),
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
            name: "tags_process_id_fkey",
        }).onDelete("cascade"),
        foreignKey({ columns: [table.createdBy], foreignColumns: [users.id], name: "tags_created_by_fkey" }),
        foreignKey({ columns: [table.updatedBy], foreignColumns: [users.id], name: "tags_updated_by_fkey" }),
        unique("tags_process_id_name_key").on(table.name, table.processId),
    ],
);

export const contents = pgTable(
    "contents",
    {
        id: uuid().defaultRandom().primaryKey().notNull(),
        processId: uuid("process_id").notNull(),
        title: varchar({ length: 255 }).notNull(),
        description: text(),
        type: contentTypeEnum().notNull(),
        videoLength: integer("video_length"),
        duration: integer(),
        difficultyLevel: difficultyLevelEnum("difficulty_level").notNull(),
        url: text(),
        s3Key: text("s3_key"),
        extractedTextS3Key: text("extracted_text_s3_key"),
        status: publishStatusEnum().default("Draft").notNull(),
        taggingStatus: taggingStatusEnum("tagging_status").default("Untagged").notNull(),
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
            name: "contents_process_id_fkey",
        }).onDelete("cascade"),
        foreignKey({ columns: [table.createdBy], foreignColumns: [users.id], name: "contents_created_by_fkey" }),
        foreignKey({ columns: [table.updatedBy], foreignColumns: [users.id], name: "contents_updated_by_fkey" }),
        unique("contents_process_id_title_key").on(table.processId, table.title),
    ],
);

export const generatedContentTags = pgTable(
    "generated_content_tags",
    {
        id: uuid().defaultRandom().primaryKey().notNull(),
        contentId: uuid("content_id").notNull(),
        tagName: varchar("tag_name", { length: 255 }).notNull(),
        status: contentTagStatusEnum().default("Pending").notNull(),
        createdAt: timestamp("created_at", { withTimezone: true, mode: "date" })
            .default(sql`CURRENT_TIMESTAMP`)
            .notNull(),
        updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" })
            .default(sql`CURRENT_TIMESTAMP`)
            .notNull(),
    },
    table => [
        foreignKey({
            columns: [table.contentId],
            foreignColumns: [contents.id],
            name: "generated_content_tags_content_id_fkey",
        }).onDelete("cascade"),
        unique("generated_content_tags_content_id_tag_name_key").on(table.contentId, table.tagName),
    ],
);

export const questions = pgTable(
    "questions",
    {
        id: uuid().defaultRandom().primaryKey().notNull(),
        processId: uuid("process_id").notNull(),
        text: text().notNull(),
        type: questionTypeEnum().notNull(),
        allowMultiple: boolean("allow_multiple").default(false).notNull(),
        correctAnswerNote: text("correct_answer_note"),
        subjectiveGuideline: text("subjective_guideline"),
        maxMarks: integer("max_marks").notNull(),
        difficulty: difficultyLevelEnum().default("Intermediate").notNull(),
        status: publishStatusEnum().default("Draft").notNull(),
        generatedSessionId: uuid("generated_session_id"),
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
            name: "questions_process_id_fkey",
        }).onDelete("cascade"),
        foreignKey({ columns: [table.createdBy], foreignColumns: [users.id], name: "questions_created_by_fkey" }),
        foreignKey({ columns: [table.updatedBy], foreignColumns: [users.id], name: "questions_updated_by_fkey" }),
        foreignKey({
            columns: [table.generatedSessionId],
            foreignColumns: [generatedQuestionSessions.id],
            name: "fk_qb_gen_session",
        }).onDelete("set null"),
    ],
);

export const questionOptions = pgTable(
    "question_options",
    {
        id: uuid().defaultRandom().primaryKey().notNull(),
        questionId: uuid("question_id").notNull(),
        text: text().notNull(),
        isCorrect: boolean("is_correct").notNull(),
        sortOrder: integer("sort_order").default(0).notNull(),
    },
    table => [
        foreignKey({
            columns: [table.questionId],
            foreignColumns: [questions.id],
            name: "question_options_question_id_fkey",
        }).onDelete("cascade"),
    ],
);

export const generatedQuestionSessions = pgTable(
    "generated_question_sessions",
    {
        id: uuid().defaultRandom().primaryKey().notNull(),
        title: varchar({ length: 255 }),
        processId: uuid("process_id").notNull(),
        numEasy: integer("num_easy").notNull(),
        numMedium: integer("num_medium").notNull(),
        numHard: integer("num_hard").notNull(),
        tags: uuid().array(),
        contentIds: uuid("content_ids").array(),
        questions: uuid().array(),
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
            name: "generated_question_sessions_process_id_fkey",
        }).onDelete("cascade"),
        foreignKey({
            columns: [table.createdBy],
            foreignColumns: [users.id],
            name: "generated_question_sessions_created_by_fkey",
        }),
        foreignKey({
            columns: [table.updatedBy],
            foreignColumns: [users.id],
            name: "generated_question_sessions_updated_by_fkey",
        }),
    ],
);
