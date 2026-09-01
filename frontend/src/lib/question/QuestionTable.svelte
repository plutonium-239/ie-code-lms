<script lang="ts">
    import { publishStatusValues } from "@lms/shared/enums";
    import type { GeneratedSessionSchema } from "@lms/shared/spec/generated-session.spec";
    import type { QuestionSchema } from "@lms/shared/spec/question.spec";
    import {
        Check,
        CheckCheck,
        ChevronRight,
        ChevronsRight,
        Copy,
        PenLine,
        Plane,
        Rocket,
        Send,
        Sparkles,
        Star,
        StarHalf,
        Stars,
        Trash,
        type LucideIcon,
    } from "@lucide/svelte";
    import { p } from "sv-router/generated";
    import { untrack } from "svelte";
    import type { z } from "zod";

    import { client } from "@/api/api-client";
    import StatusBadge from "@/lib/components/StatusBadge.svelte";
    import { statusValue } from "@/utils";

    import Button from "../components/Button.svelte";
    import SlidingDisplay from "../components/SlidingDisplay.svelte";
    import TagDisplay from "../components/TagDisplay.svelte";
    import Tooltip from "../components/Tooltip.svelte";
    import { getProcessContext } from "../process/ProcessContext.svelte";

    type Question = z.infer<typeof QuestionSchema>;
    type Status = (typeof publishStatusValues)[number];

    const ctx = getProcessContext();
    const process = $derived(ctx.process()!);

    type Props = {
        questions: Question[];
        actioningId?: string | null | undefined;
        onEditQuestion: (q: Question) => void;
        onDuplicate: (q: Question) => void;
        onChangeStatus: (q: Question, status: Status) => void;
    };

    let { questions, actioningId, onEditQuestion, onDuplicate, onChangeStatus }: Props = $props();

    // Expand state is internal — only one row previews at a time, and it resets when this component unmounts
    // let expandedId = $state<string | null>(null);
    // initially map all question ids to false
    let expandedIdMap = $state<Record<string, boolean>>(
        Object.fromEntries(untrack(() => questions).map(q => [q.id, false])),
    );

    const DIFFICULTY_STYLES: Record<Question["difficulty"], string> = {
        Beginner: "bg-success-container text-on-success-container",
        Intermediate: "bg-warning-container text-on-warning-container",
        Advanced: "bg-error-container text-on-error-container",
    };
    const DIFFICULTY_ICONS: Record<Question["difficulty"], LucideIcon> = {
        Beginner: Send,
        Intermediate: Plane,
        Advanced: Rocket,
    };

    function isAI(q: Question): boolean {
        return q.generatedSessionId !== null;
    }

    type Session = z.infer<typeof GeneratedSessionSchema>;
    let sessions = $state<Session[]>([]);

    async function fetchAllSessions() {
        const sessionsRes = await client.generatedSession.all.$get({ param: { process_id: process.id } });
        if (sessionsRes.status === 200) sessions = sessionsRes.data as Session[];
    }
    fetchAllSessions();
</script>

<div class="bg-surface-container border-y border-outline-variant overflow-x-auto">
    <table class="w-full text-sm">
        <thead>
            <tr
                class="text-left text-xs uppercase tracking-wider text-on-surface-variant border-b border-outline-variant"
            >
                <th class="py-3 px-3 font-semibold w-5"></th>
                <th class="py-3 px-3 font-semibold">Question</th>
                <th class="py-3 px-3 font-semibold">Type</th>
                <th class="py-3 px-3 font-semibold">Difficulty</th>
                <th class="py-3 px-3 font-semibold">Marks</th>
                <th class="py-3 px-3 font-semibold">State</th>
                <th class="py-3 px-3 font-semibold text-right">Actions</th>
            </tr>
        </thead>
        <tbody>
            {#each questions as q (q.id)}
                {@const Icon = DIFFICULTY_ICONS[q.difficulty]}
                <tr
                    class="border-b border-outline-variant nth-last-[2]:border-b-0 transition-colors cursor-pointer group z-0 hover:bg-surface-container-highest duration-75"
                    onclick={() => {
                        expandedIdMap[q.id] = !expandedIdMap[q.id];
                    }}
                >
                    <td class="py-3 pl-3 align-center">
                        <Tooltip tooltipText={expandedIdMap[q.id] ? "Collapse" : "Preview"} position="left">
                            <ChevronRight
                                size="20"
                                class="{expandedIdMap[q.id]
                                    ? 'text-tertiary rotate-90'
                                    : 'text-on-surface-variant'} group-hover:text-tertiary transition-transform"
                            />
                        </Tooltip>
                    </td>
                    <td class="py-3 px-4 align-center max-w-xl">
                        <div class="flex items-center gap-2">
                            {#if isAI(q)}
                                <span
                                    class="shrink-0 inline-flex items-center text-[10px] font-bold uppercase tracking-wide px-1.5 py-0.5 rounded-full bg-secondary-container text-on-secondary-container"
                                >
                                    AI
                                </span>
                            {/if}
                            <span class="text-on-surface line-clamp-2">{q.text}</span>
                        </div>
                    </td>
                    <td class="py-3 px-4 align-center font-mono text-on-surface-variant w-10"
                        >{q.type.slice(0, 3).toUpperCase()}</td
                    >
                    <td class="py-3 px-4 w-10">
                        <!-- <span class="text-xs font-semibold px-2 py-0.5 rounded-full inline-flex items-center gap-1 {DIFFICULTY_STYLES[q.difficulty]}">
							<Icon size=14 fill="currentColor" fill-opacity={0} />
							{q.difficulty}
						</span> -->
                        <div class="flex flex-nowrap gap-0.5 justify-center align-middle h-full">
                            <div class="rounded-xs {DIFFICULTY_STYLES[q.difficulty]} w-3 h-1"></div>
                            <div
                                class="rounded-xs {DIFFICULTY_STYLES[q.difficulty]} w-3 h-1 {q.difficulty === 'Beginner'
                                    ? 'bg-primary/25!'
                                    : ''}"
                            ></div>
                            <div
                                class="rounded-xs {DIFFICULTY_STYLES[q.difficulty]} w-3 h-1 {q.difficulty !== 'Advanced'
                                    ? 'bg-primary/25!'
                                    : ''}"
                            ></div>
                        </div>
                    </td>
                    <td class="py-3 px-4 align-center text-on-surface-variant w-10">{q.maxMarks ?? "—"}</td>
                    <td class="py-3 px-4 align-center w-20">
                        <StatusBadge status={statusValue(q.status)} label={q.status} />
                    </td>
                    <td class="py-3 px-4 align-center max-w-60 z-10">
                        <div class="flex items-center justify-end gap-1">
                            <Tooltip tooltipText="Edit" position="top">
                                <Button
                                    variant="ghost"
                                    class="hover:text-primary p-1.5!"
                                    onclick={() => onEditQuestion(q)}
                                    disabled={actioningId === q.id}
                                    aria-label="Edit question"
                                >
                                    <PenLine size="16" />
                                </Button>
                            </Tooltip>
                            <Tooltip tooltipText="Duplicate" position="top">
                                <Button
                                    variant="ghost"
                                    class="hover:text-tertiary p-1.5!"
                                    onclick={() => onDuplicate(q)}
                                    aria-label="Duplicate question"
                                    disabled={actioningId === q.id}
                                >
                                    <Copy size="16" />
                                </Button>
                            </Tooltip>
                            {#if q.status !== "Published"}
                                <Tooltip tooltipText="Publish" position="top">
                                    <Button
                                        variant="ghost"
                                        class="hover:text-success p-1.5! disabled:opacity-40"
                                        onclick={() => onChangeStatus(q, "Published")}
                                        aria-label="Publish question"
                                        disabled={actioningId === q.id}
                                    >
                                        <CheckCheck size="16" />
                                    </Button>
                                </Tooltip>
                            {/if}
                            {#if q.status !== "Archived"}
                                <Tooltip tooltipText="Archive" position="top">
                                    <Button
                                        variant="ghost"
                                        class="hover:text-error p-1.5! disabled:opacity-40"
                                        onclick={() => onChangeStatus(q, "Archived")}
                                        aria-label="Archive question"
                                        disabled={actioningId === q.id}
                                    >
                                        <Trash size="16" />
                                    </Button>
                                </Tooltip>
                            {/if}
                        </div>
                    </td>
                </tr>
                <tr class="bg-surface-container-high">
                    <td></td>
                    <td colspan="6">
                        <SlidingDisplay orientation="vertical" expanded={expandedIdMap[q.id]}>
                            {@render questionDetail(q)}
                        </SlidingDisplay>
                    </td>
                </tr>
            {/each}
        </tbody>
    </table>
</div>

<!-- : Question Detail snippet (defined separately to avoid 10 level indentation) -->
{#snippet questionDetail(q: Question)}
    {#snippet smallcapsHeader(text: string)}
        <p class="text-sm font-semibold [font-variant:small-caps] tracking-wider text-fg-on-surface mb-1.5">{text}</p>
    {/snippet}

    <div class="py-4 px-4 grid grid-cols-2 gap-3">
        <div class="col-span-2">
            <!-- <p class="text-sm font-semibold uppercase tracking-wider text-on-surface-variant mb-1">Question</p> -->
            {@render smallcapsHeader("Question")}
            <p class="text-base text-on-surface whitespace-pre-wrap">{q.text}</p>
        </div>
        {#if q.type === "Objective"}
            <div>
                <!-- <p class="text-sm font-semibold uppercase tracking-wider text-on-surface-variant mb-1.5">Options</p> -->
                {@render smallcapsHeader("Options")}
                <ul class="space-y-1">
                    {#each q.options as opt}
                        <li class="flex items-center gap-2 text-sm">
                            <span
                                class="shrink-0 w-4 h-4 rounded-full border flex items-center justify-center {opt.isCorrect
                                    ? 'bg-primary border-primary'
                                    : 'border-outline'}"
                            >
                                {#if opt.isCorrect}
                                    <Check strokeWidth="3" class="mt-px text-on-primary" />
                                {/if}
                            </span>
                            <span class={opt.isCorrect ? "text-primary font-semibold" : "text-fg"}>{opt.text}</span>
                        </li>
                    {/each}
                </ul>
            </div>
        {:else if q.type === "Subjective"}
            <p class="text-sm text-on-surface-variant">
                <!-- <span class="font-semibold">Type:</span> -->
                {@render smallcapsHeader("Type")}
                Subjective — graded against the guideline.
            </p>
            {#if q.subjectiveGuideline}
                <p class="text-sm text-on-surface-variant">
                    <!-- <span class="font-semibold">Guideline:</span> -->
                    {@render smallcapsHeader("Guideline")}
                    {q.subjectiveGuideline}
                </p>
            {/if}
        {/if}
        <div class="col-start-2 col-end-2 grid grid-cols-subgrid gap-4">
            {#if q.correctAnswerNote}
                <p class="text-sm text-on-surface-variant">
                    <!-- <span class="font-semibold text-fg">Note:</span> -->
                    {@render smallcapsHeader("Note")}
                    {q.correctAnswerNote}
                </p>
            {/if}
        </div>
        {#if q.tags.length > 0}
            <div class="col-span-2">
                <TagDisplay tags={q.tags} />
            </div>
        {/if}
        <div class="col-span-2 flex flex-wrap items-center gap-3 text-xs text-on-surface-variant pt-1">
            {#if isAI(q)}
                {@const session = sessions.find(s => s.id === q.generatedSessionId)}
                <Sparkles size="16" class="text-primary" />
                <span
                    class="bg-linear-to-r from-primary via-tertiary to-primary bg-clip-text text-transparent bg-size-[200%_200%] animate-slide-bg"
                    >AI-generated</span
                >
                in
                <a
                    href={p("/manage/process/:processCode/questions/session/:sessionId", {
                        params: { processCode: process.code, sessionId: q.generatedSessionId! },
                    })}
                    class="text-tertiary hover:text-primary"
                >
                    {session?.title ?? "Generation Session " + session?.id.slice(0, 8)}
                </a>
            {:else}
                <span>Manually created</span>
            {/if}
            •
            <span>Updated {new Date(q.updatedAt).toLocaleDateString()}</span>
        </div>
    </div>
{/snippet}
