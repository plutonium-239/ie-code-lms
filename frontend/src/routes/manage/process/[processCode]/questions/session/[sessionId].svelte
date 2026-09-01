<script lang="ts">
    import { publishStatusValues } from "@lms/shared/enums";
    import type { ContentSchema } from "@lms/shared/spec/content.spec";
    import type { GeneratedSessionSchema } from "@lms/shared/spec/generated-session.spec";
    import type { QuestionSchema } from "@lms/shared/spec/question.spec";
    import type { TagSchema } from "@lms/shared/spec/tag.spec";
    import type { z } from "zod";

    import { client } from "@/api/api-client";
    import Button from "@/lib/components/Button.svelte";
    import PageHeader from "@/lib/components/PageHeader.svelte";
    import StatusBadge from "@/lib/components/StatusBadge.svelte";
    import { getProcessContext } from "@/lib/process/ProcessContext.svelte";
    import QuestionForm from "@/lib/question/QuestionForm.svelte";
    import QuestionTable from "@/lib/question/QuestionTable.svelte";
    import { toast } from "@/lib/toast/toast.svelte";
    import { route, p } from "@/stores/router";
    import { statusValue, type BadgeStatus } from "@/utils";

    type Session = z.infer<typeof GeneratedSessionSchema>;
    type Question = z.infer<typeof QuestionSchema>;
    type Tag = z.infer<typeof TagSchema>;
    type Content = z.infer<typeof ContentSchema>;
    type Status = (typeof publishStatusValues)[number];

    const ctx = getProcessContext();
    const process = $derived(ctx.process()!);
    const sessionId = $derived(route.params.sessionId ?? "");

    let session = $state<Session | null>(null);
    let questions = $state<Question[]>([]);
    let tags = $state<Tag[]>([]);
    let content = $state<Content[]>([]);
    let loading = $state(true);
    let loadError = $state<string | null>(null);
    let actioningId = $state<string | null>(null);
    let bulkActioning = $state(false);
    let editingQuestion = $state<Question | null>(null);

    $effect(() => {
        if (!sessionId) return;
        void fetchSession();
    });

    // Find the session in the all-sessions list (no get-by-id endpoint), then load its questions + the tags/content maps for resolving names in the metadata
    async function fetchSession() {
        loading = true;
        loadError = null;
        try {
            const [sessionsRes, questionsRes, tagsRes, contentRes] = await Promise.all([
                client.generatedSession.all.$get({ param: { process_id: process.id } }),
                client.question.process.$get({
                    param: { process_id: process.id },
                    query: { source: "AI", limit: 9999 },
                }),
                client.tag.process.$get({ param: { process_id: process.id }, query: {} }),
                client.content.process.$get({ param: { process_id: process.id }, query: {} }),
            ]);
            if (sessionsRes.status === 200) {
                session = (sessionsRes.data as Session[]).find(s => s.id === sessionId) ?? null;
            }
            if (questionsRes.status === 200) {
                questions = (questionsRes.data as Question[]).filter(q => q.generatedSessionId === sessionId);
            }
            if (tagsRes.status === 200) tags = tagsRes.data as Tag[];
            if (contentRes.status === 200) content = contentRes.data as Content[];
            if (!session) loadError = "Session not found.";
        } catch {
            loadError = "Unable to reach the server.";
        } finally {
            loading = false;
        }
    }

    function sessionState(qs: Question[]): { label: string; status: BadgeStatus } {
        if (qs.length === 0) return { label: "Empty", status: "pending" };
        const statuses = new Set(qs.map(q => q.status));
        if (statuses.size === 1) {
            const s = [...statuses][0];
            return { label: s, status: statusValue(s) };
        }
        return { label: "Mixed", status: "in-progress" };
    }

    function tagName(id: string): string {
        return tags.find(t => t.id === id)?.name ?? "—";
    }

    function contentTitle(id: string): string {
        return content.find(c => c.id === id)?.title ?? "—";
    }

    // Bulk publish/archive all questions in this session via the generated-session bulk endpoint
    async function bulkChange(newStatus: "Published" | "Archived" | "Draft") {
        if (!session) return;
        bulkActioning = true;
        try {
            const res = await client.generatedSession.$patch({
                param: { session_id: session.id },
                json: { newStatus },
            });
            if (res.status === 200) {
                questions = questions.map(q => ({ ...q, status: newStatus }));
                toast.success({ description: `Session questions ${newStatus.toLowerCase()}.` });
            } else if (res.status === 404) {
                toast.error({ description: "Session not found." });
            } else {
                toast.error({ description: "Failed to update session." });
            }
        } catch {
            toast.error({ description: "Unable to reach the server." });
        } finally {
            bulkActioning = false;
        }
    }

    async function changeStatus(q: Question, status: Status) {
        actioningId = q.id;
        try {
            const res = await client.question.update.$patch({ param: { question_id: q.id }, json: { status } });
            if (res.status === 200) {
                questions = questions.map(i => (i.id === q.id ? res.data : i));
                toast.success({ description: `Question ${status.toLowerCase()}.` });
            } else if (res.status === 404) {
                toast.error({ description: "Question not found." });
            } else {
                toast.error({ description: "Failed to update question." });
            }
        } catch {
            toast.error({ description: "Unable to reach the server." });
        } finally {
            actioningId = null;
        }
    }

    async function duplicate(q: Question) {
        actioningId = q.id;
        try {
            const res = await client.question.create.$post({
                json: {
                    text: `${q.text} (copy)`,
                    type: q.type,
                    processId: process.id,
                    allowMultiple: q.allowMultiple,
                    difficulty: q.difficulty,
                    correctAnswerNote: q.correctAnswerNote ?? null,
                    subjectiveGuideline: q.subjectiveGuideline ?? null,
                    maxMarks: q.maxMarks ?? null,
                    options:
                        q.type === "Objective"
                            ? q.options.map(o => ({ text: o.text, isCorrect: o.isCorrect }))
                            : undefined,
                },
            });
            if (res.status === 201) {
                questions = [res.data, ...questions];
                toast.success({ description: "Question duplicated." });
            } else {
                toast.error({ description: "Failed to duplicate question." });
            }
        } catch {
            toast.error({ description: "Unable to reach the server." });
        } finally {
            actioningId = null;
        }
    }

    const backHref = $derived(
        p("/manage/process/:processCode/questions", { params: { processCode: process.code } }) + "#ai",
    );
    const sessionStatus = $derived(sessionState(questions));
</script>

<svelte:head>
    <title>{session ? (session.title ?? "AI Session") : "AI Session"} — {process.name}</title>
</svelte:head>

<div class="px-8 py-10">
    <a href={backHref} class="text-sm text-primary hover:underline no-underline mb-6 inline-block">
        ← Back to AI Generations
    </a>

    {#if loading}
        <div class="bg-surface-container rounded-md p-8 animate-pulse space-y-4">
            <div class="h-8 bg-surface-container-high rounded w-1/2"></div>
            <div class="h-4 bg-surface-container-high rounded w-1/3"></div>
            <div class="h-32 bg-surface-container-high rounded"></div>
        </div>
    {:else if loadError}
        <div class="rounded-md px-5 py-4 text-sm leading-relaxed bg-error-container text-on-error-container">
            {loadError}
        </div>
    {:else if session}
        <PageHeader
            title={session.title ?? new Date(session.createdAt).toLocaleString()}
            subtitle="Review the AI-generated questions in this session. Publish or archive them in bulk, or edit individual questions."
        />

        <!-- : Session metadata + state + bulk actions -->
        <div class="bg-surface-container border border-outline-variant rounded-md p-5 mb-8">
            <div class="flex flex-wrap items-start justify-between gap-4 mb-4">
                <div class="grid grid-cols-2 md:grid-cols-4 gap-4 text-xs flex-1">
                    <div>
                        <p class="font-semibold uppercase tracking-wider text-on-surface-variant mb-1">Generated</p>
                        <p class="text-on-surface">{new Date(session.createdAt).toLocaleString()}</p>
                    </div>
                    <div>
                        <p class="font-semibold uppercase tracking-wider text-on-surface-variant mb-1">Questions</p>
                        <p class="text-on-surface">{questions.length}</p>
                    </div>
                    {#if session.tags.length}
                        <div>
                            <p class="font-semibold uppercase tracking-wider text-on-surface-variant mb-1">Topics</p>
                            <p class="text-on-surface">{session.tags.map((id: string) => tagName(id)).join(", ")}</p>
                        </div>
                    {/if}
                    {#if session.contentIds.length}
                        <div>
                            <p class="font-semibold uppercase tracking-wider text-on-surface-variant mb-1">
                                References
                            </p>
                            <p class="text-on-surface">
                                {session.contentIds.map((id: string) => contentTitle(id)).join(", ")}
                            </p>
                        </div>
                    {/if}
                </div>
                <StatusBadge status={sessionStatus.status} label={sessionStatus.label} />
            </div>

            <div class="flex flex-wrap items-center gap-3 pt-4 border-t border-outline-variant">
                <span class="text-xs text-on-surface-variant">
                    <span class="text-primary">{session.numEasy}</span> easy ·
                    <span class="text-tertiary">{session.numMedium}</span> medium ·
                    <span class="text-error">{session.numHard}</span> hard
                </span>
                <div class="ml-auto flex items-center gap-2">
                    <Button
                        variant="ghost"
                        onclick={() => bulkChange("Published")}
                        disabled={bulkActioning || sessionStatus.status === "completed"}
                    >
                        Publish all
                    </Button>
                    <Button
                        variant="ghost"
                        onclick={() => bulkChange("Archived")}
                        disabled={bulkActioning || sessionStatus.status === "overdue"}
                    >
                        Archive all
                    </Button>
                </div>
            </div>
        </div>

        {#if questions.length === 0}
            <div class="bg-surface-container rounded-md p-10 text-center">
                <p class="text-sm text-on-surface-variant">No questions were created in this session.</p>
            </div>
        {:else}
            <QuestionTable
                {questions}
                {actioningId}
                onEditQuestion={q => (editingQuestion = q)}
                onDuplicate={duplicate}
                onChangeStatus={changeStatus}
            />
        {/if}
    {/if}
</div>

{#if editingQuestion}
    <QuestionForm
        mode="edit"
        question={editingQuestion}
        processId={process.id}
        onClose={() => (editingQuestion = null)}
        onSaved={async () => {
            await fetchSession();
        }}
    />
{/if}
