import { captureException, flush } from "@sentry/bun";

import env from "../config/env.ts";

type AutoTagRequest = {
    id: string;
    title: string;
    content_type: string;
    s3_key: string;
    available_tags: string[];
    description?: string | null;
    category?: string | null;
    content_url?: string | null;
    extracted_text?: string | null;
};

type QuestionOption = { option: string; is_correct: boolean };

type GeneratedQuestion = {
    question_type: string;
    question: string;
    options?: QuestionOption[] | null;
    difficulty: string;
    tags?: string[];
    content_reference?: string[];
    correct_answer_note: string;
};

type GenerateQuestionsRequest = {
    process_id: string;
    tags?: string[] | null;
    content_ids?: string[] | null;
    num_easy?: number;
    num_medium?: number;
    num_hard?: number;
};

type GenerateQuestionsResponse = { questions: GeneratedQuestion[] };

export async function autoTagContent(payload: AutoTagRequest): Promise<void> {
    const res = await fetch(`${env.AI_SERVICE_URL}/auto-tag`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
    });
    if (!res.ok) {
        throw new Error(`[AI] auto-tag failed for content ${payload.id}: ${res.status} ${await res.text()}`);
    }
}

export function autoTagContentAsync(payload: AutoTagRequest): void {
    autoTagContent(payload).catch(err => {
        console.error("[AI] auto-tag error:", err);
        // can reject after the response is sent, so the 5xx flush never runs
        captureException(err);
        void flush(2000);
    });
}

export async function generateQuestions(payload: GenerateQuestionsRequest): Promise<GenerateQuestionsResponse> {
    const res = await fetch(`${env.AI_SERVICE_URL}/generate-questions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
    });
    if (!res.ok) {
        const body = await res.text();
        throw new Error(`AI service returned ${res.status}: ${body}`);
    }
    return res.json() as Promise<GenerateQuestionsResponse>;
}

export type { AutoTagRequest, GeneratedQuestion, GenerateQuestionsRequest, GenerateQuestionsResponse, QuestionOption };
