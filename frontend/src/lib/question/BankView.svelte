<script lang="ts">
    import { difficultyLevelValues, publishStatusValues, questionTypeValues } from "@lms/shared/enums";
    import type { ContentSchema } from "@lms/shared/spec/content.spec";
    import type { GeneratedSessionSchema } from "@lms/shared/spec/generated-session.spec";
    import type { QuestionSchema } from "@lms/shared/spec/question.spec";
    import type { TagSchema } from "@lms/shared/spec/tag.spec";
    import { Plus, Search, Sparkles } from "@lucide/svelte";
    import type { z } from "zod";

    import { client } from "@/api/api-client";
    import Button from "@/lib/components/Button.svelte";
    import ContentCombobox from "@/lib/components/ContentCombobox.svelte";
    import FilterPills from "@/lib/components/FilterPills.svelte";
    import Pagination from "@/lib/components/Pagination.svelte";
    import SearchInput from "@/lib/components/SearchInput.svelte";
    import TagCombobox from "@/lib/components/TagCombobox.svelte";
    import QuestionTable from "@/lib/question/QuestionTable.svelte";
    import { toast } from "@/lib/toast/toast.svelte";

    import TextInput from "../components/TextInput.svelte";

    type Question = z.infer<typeof QuestionSchema>;
    type QuestionType = Question["type"];
    type Difficulty = Question["difficulty"];
    type Status = Question["status"];
    type Tag = z.infer<typeof TagSchema>;
    type Content = z.infer<typeof ContentSchema>;
    type Session = z.infer<typeof GeneratedSessionSchema>;

    type Props = {
        processId: string;
        refreshKey: number;
        onEditQuestion: (q: Question) => void;
        onCreate: () => void;
        onGenerate: () => void;
    };

    let { processId, refreshKey, onEditQuestion, onCreate, onGenerate }: Props = $props();

    const PAGE_SIZE = 20;

    let items = $state<Question[]>([]);
    let loading = $state(true);
    let loadError = $state<string | null>(null);
    let actioningId = $state<string | null>(null);

    let searchValue = $state("");

    // Tag / content multi-select filters; content filtering uses generated-session contentIds (client-side, no backend equivalent)
    let filterTags = $state<Tag[]>([]);
    let filterContent = $state<Content[]>([]);
    let sessions = $state<Session[]>([]);

    const sourceFilters = [
        { value: "all", label: "All" },
        { value: "Manual", label: "Manual" },
        { value: "AI", label: "AI" },
    ] as const;
    let activeSource = $state<(typeof sourceFilters)[number]["value"]>("all");

    const typeFilters = [
        { value: "all", label: "All" },
        ...questionTypeValues.map(v => ({ value: v, label: v })),
    ] as const;
    let activeType = $state<(typeof typeFilters)[number]["value"]>("all");

    const statusFilters = [
        { value: "all", label: "All" },
        ...publishStatusValues.map(v => ({ value: v, label: v })),
    ] as const;
    let activeStatus = $state<(typeof statusFilters)[number]["value"]>("all");

    const difficultyFilters = [
        { value: "all", label: "All" },
        ...difficultyLevelValues.map(v => ({ value: v, label: v })),
    ] as const;
    let activeDifficulty = $state<(typeof difficultyFilters)[number]["value"]>("all");

    let page = $state(1);

    // Debounced search — the fetch $effect watches debouncedSearch, but the debounce itself is event-driven (onSearch)
    let debouncedSearch = $state("");
    let searchTimer: ReturnType<typeof setTimeout> | undefined;

    // Initial load + refetch on filter/page change. Sessions are loaded once (for content filtering) and refreshed alongside.
    $effect(() => {
        if (refreshKey !== undefined) void fetchQuestions();
    });

    async function fetchQuestions() {
        loading = true;
        loadError = null;
        try {
            const [questionsRes, sessionsRes] = await Promise.all([
                client.question.process.$get({
                    param: { process_id: processId },
                    query: {
                        page,
                        limit: PAGE_SIZE,
                        ...(debouncedSearch.trim() && { query: debouncedSearch.trim() }),
                        ...(activeSource !== "all" && { source: activeSource }),
                        ...(activeType !== "all" && { type: activeType as QuestionType }),
                        ...(activeStatus !== "all" && { status: activeStatus as Status }),
                        ...(activeDifficulty !== "all" && { difficulty: activeDifficulty as Difficulty }),
                        ...(filterTags.length > 0 && { tagIds: filterTags.map(t => t.id) }),
                    },
                }),
                client.generatedSession.all.$get({ param: { process_id: processId } }),
            ]);
            if (questionsRes.status === 200) items = questionsRes.data as Question[];
            else loadError = "Failed to load questions.";
            if (sessionsRes.status === 200) sessions = sessionsRes.data as Session[];
        } catch {
            loadError = "Unable to reach the server.";
        } finally {
            loading = false;
        }
    }

    // Map of generatedSessionId → set of contentIds, so questions can be filtered by the reference content of the session that produced them
    const sessionContentMap = $derived(new Map(sessions.map(s => [s.id, new Set(s.contentIds)] as const)));

    // Content filter has no backend equivalent — applied client-side on top of the server-filtered page
    const displayItems = $derived(
        filterContent.length === 0
            ? items
            : items.filter(q => {
                  if (!q.generatedSessionId) return false;
                  const ids = sessionContentMap.get(q.generatedSessionId);
                  return ids ? filterContent.some(c => ids.has(c.id)) : false;
              }),
    );

    async function changeStatus(q: Question, status: Status) {
        actioningId = q.id;
        try {
            const res = await client.question.update.$patch({ param: { question_id: q.id }, json: { status } });
            if (res.status === 200) {
                items = items.map(i => (i.id === q.id ? res.data : i));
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
                    processId,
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
                await fetchQuestions();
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
</script>

<div class="flex flex-wrap">
    <div class="flex flex-wrap items-center gap-4 mb-6 w-full">
        <TextInput
            class="max-w-60"
            value={searchValue}
            placeholder="Search by text…"
            aria-label="Search questions"
            preIcon={Search}
            oninput={v => {
                searchValue = v;
                page = 1;
                clearTimeout(searchTimer);
                searchTimer = setTimeout(() => (debouncedSearch = v), 300);
            }}
        />
        <FilterPills
            options={sourceFilters}
            active={activeSource}
            label="Source"
            ariaLabel="Filter by source"
            onselect={v => {
                activeSource = v;
                page = 1;
            }}
        />
        <FilterPills
            options={typeFilters}
            active={activeType}
            label="Type"
            ariaLabel="Filter by type"
            onselect={v => {
                activeType = v;
                page = 1;
            }}
        />
        <FilterPills
            options={statusFilters}
            active={activeStatus}
            label="Status"
            ariaLabel="Filter by status"
            onselect={v => {
                activeStatus = v;
                page = 1;
            }}
        />
        <FilterPills
            options={difficultyFilters}
            active={activeDifficulty}
            label="Difficulty"
            ariaLabel="Filter by difficulty"
            onselect={v => {
                activeDifficulty = v;
                page = 1;
            }}
        />
        <!-- </div> -->

        <!-- <div class="flex flex-wrap items-center gap-4 mb-6"> -->
        <div class="w-60">
            <TagCombobox {processId} bind:selected={filterTags} placeholder="Filter by topic…" />
        </div>
        <div class="w-60 mr-auto">
            <ContentCombobox {processId} bind:selected={filterContent} placeholder="Filter by content…" />
        </div>
        <!-- </div>

<div class="flex items-center justify-end gap-12 mb-6"> -->
        <Button variant="secondary" onclick={onGenerate}>
            <Sparkles size={18} />
            <span
                class="bg-linear-to-r from-primary via-tertiary to-primary bg-clip-text text-transparent bg-size-[200%_200%] [animation-play-state:paused] animate-slide-bg hover:[animation-play-state:running] pulsing-glow"
            >
                Generate with AI
            </span>
        </Button>
        <Button onclick={onCreate}>
            <Plus size={18} />
            Create Question
        </Button>
    </div>
</div>

{#if loading}
    <div class="bg-surface-container rounded-md p-4 animate-pulse space-y-3">
        {#each Array(6) as _}
            <div class="h-12 bg-surface-container-high rounded"></div>
        {/each}
    </div>
{:else if loadError}
    <div class="rounded-md px-5 py-4 text-sm leading-relaxed bg-error-container text-on-error-container">
        {loadError}
    </div>
{:else if displayItems.length === 0}
    <div class="bg-surface-container rounded-md p-10 text-center">
        <p class="text-sm text-on-surface-variant">
            {items.length === 0
                ? "No questions match your filters."
                : "No questions on this page match your content filter."}
        </p>
    </div>
{:else}
    <QuestionTable
        questions={displayItems}
        {actioningId}
        {onEditQuestion}
        onDuplicate={duplicate}
        onChangeStatus={changeStatus}
    />
    <Pagination {page} limit={PAGE_SIZE} total={items.length} onPageChange={(p: number) => (page = p)} />
{/if}
