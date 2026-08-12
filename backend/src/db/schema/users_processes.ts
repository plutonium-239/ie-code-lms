import { sql } from "drizzle-orm";
import {
    boolean,
    date,
    foreignKey,
    integer,
    pgTable,
    text,
    timestamp,
    unique,
    uuid,
    varchar,
} from "drizzle-orm/pg-core";

import { batchStatusEnum, processStatusEnum } from "./enums";
import { userPermissionEnum } from "./enums";

export const users = pgTable(
    "users",
    {
        id: uuid().defaultRandom().primaryKey().notNull(),
        name: varchar({ length: 255 }).notNull(),
        email: varchar({ length: 255 }),
        mobileNumber: varchar("mobile_number", { length: 20 }),
        profilePicture: text("profile_picture"),
        professionalBio: text("professional_bio"),
        password: text().notNull(),
        empId: varchar("emp_id", { length: 100 }).notNull(),
        permissions: userPermissionEnum().array(),
        isVerified: boolean("is_verified").default(false).notNull(),
        online: boolean().default(false),
        isTempPasswordUpdated: boolean("is_temp_password_updated").default(false).notNull(),
        passwordResetToken: text("password_reset_token"),
        passwordResetTokenExpiry: timestamp("password_reset_token_expiry", { withTimezone: true, mode: "date" }),
        createdBy: uuid("created_by").notNull(),
        createdAt: timestamp("created_at", { withTimezone: true, mode: "date" })
            .default(sql`CURRENT_TIMESTAMP`)
            .notNull(),
    },
    table => [
        foreignKey({ columns: [table.createdBy], foreignColumns: [table.id], name: "users_created_by_fkey" }),
        unique("users_email_key").on(table.email),
        unique("users_emp_id_key").on(table.empId),
    ],
);

export const processes = pgTable(
    "processes",
    {
        id: uuid().defaultRandom().primaryKey().notNull(),
        name: varchar({ length: 255 }).notNull(),
        code: varchar({ length: 50 }).notNull(),
        metaDescription: text("meta_description"),
        profilePicture: text("profile_picture"),
        bannerImage: text("banner_image"),
        description: text(),
        lineOfBusiness: text("line_of_business").array(),
        status: processStatusEnum().default("Active").notNull(),
        maxTrainees: integer("max_trainees"),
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
        foreignKey({ columns: [table.createdBy], foreignColumns: [users.id], name: "processes_created_by_fkey" }),
        foreignKey({ columns: [table.updatedBy], foreignColumns: [users.id], name: "processes_updated_by_fkey" }),
        unique("processes_code_key").on(table.code),
    ],
);

export const batches = pgTable(
    "batches",
    {
        id: uuid().defaultRandom().primaryKey().notNull(),
        name: varchar({ length: 255 }).notNull(),
        processId: uuid("process_id").notNull(),
        startDate: date("start_date", { mode: "string" }),
        status: batchStatusEnum().notNull(),
        createdBy: uuid("created_by").notNull(),
        createdAt: timestamp("created_at", { withTimezone: true, mode: "date" })
            .default(sql`CURRENT_TIMESTAMP`)
            .notNull(),
    },
    table => [
        foreignKey({
            columns: [table.processId],
            foreignColumns: [processes.id],
            name: "batches_process_id_fkey",
        }).onDelete("cascade"),
        foreignKey({ columns: [table.createdBy], foreignColumns: [users.id], name: "batches_created_by_fkey" }),
    ],
);
