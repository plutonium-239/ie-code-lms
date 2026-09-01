<script lang="ts">
    import type { ContentSchema } from "@lms/shared/spec/content.spec";
    import type { GeneratedSessionSchema } from "@lms/shared/spec/generated-session.spec";
    import type { QuestionSchema } from "@lms/shared/spec/question.spec";
    import type { TagSchema } from "@lms/shared/spec/tag.spec";
    import { Sparkles } from "@lucide/svelte";
    import type { z } from "zod";

    import { client } from "@/api/api-client";
    import Button from "@/lib/components/Button.svelte";
    import ContentCombobox from "@/lib/components/ContentCombobox.svelte";
    import Pagination from "@/lib/components/Pagination.svelte";
    import StatusBadge from "@/lib/components/StatusBadge.svelte";
    import TagCombobox from "@/lib/components/TagCombobox.svelte";
    import { p } from "@/stores/router";
    import { statusValue, type BadgeStatus } from "@/utils";

    type Session = z.infer<typeof GeneratedSessionSchema>;
    type Question = z.infer<typeof QuestionSchema>;
    type Tag = z.infer<typeof TagSchema>;
    type Content = z.infer<typeof ContentSchema>;

    type Props = { processId: string; processCode: string; refreshKey: number; onGenerate: () => void };

    let { processId, processCode, refreshKey, onGenerate }: Props = $props();

    const PAGE_SIZE = 20;

    let sessions = $state<Session[]>([]);
    let aiQuestions = $state<Question[]>([]);
    let loading = $state(true);
    let loadError = $state<string | null>(null);

    // Filter state for scoping the session grid by tag / content / text (all client-side — session list route has no query params)
    let filterTags = $state<Tag[]>([]);
    let filterContent = $state<Content[]>([]);
    let searchValue = $state("");

    let page = $state(1);

    // Debounced search — the fetch $effect watches debouncedSearch, but the debounce itself is event-driven (onSearch)
    let debouncedSearch = $state("");
    let searchTimer: ReturnType<typeof setTimeout> | undefined;

    // Initial load, and refetch when the parent bumps refreshKey (e.g. after a new session is generated)
    $effect(() => {
        refreshKey;
        void fetchAll();
    });

    async function fetchAll() {
        loading = true;
        loadError = null;
        try {
            const [sessionsRes, questionsRes] = await Promise.all([
                client.generatedSession.all.$get({ param: { process_id: processId } }),
                client.question.process.$get({
                    param: { process_id: processId },
                    query: { source: "AI", page, limit: PAGE_SIZE },
                }),
            ]);
            if (sessionsRes.status === 200) sessions = sessionsRes.data as Session[];
            if (questionsRes.status === 200) aiQuestions = questionsRes.data as Question[];
        } catch {
            loadError = "Unable to reach the server.";
        } finally {
            loading = false;
        }
    }

    function questionsFor(session: Session): Question[] {
        return aiQuestions.filter(q => q.generatedSessionId === session.id);
    }

    // Sessions filtered by selected tags, selected reference content, and a text search on the title; newest first (all client-side)
    const filteredSessions = $derived(
        sessions
            .filter(s => {
                if (filterTags.length > 0) {
                    const tagIds = new Set(s.tags);
                    if (!filterTags.some(t => tagIds.has(t.id))) return false;
                }
                if (filterContent.length > 0) {
                    const ids = new Set(s.contentIds);
                    if (!filterContent.some(c => ids.has(c.id))) return false;
                }
                if (debouncedSearch.trim()) {
                    const title = s.title ?? "";
                    if (!title.toLowerCase().includes(debouncedSearch.toLowerCase().trim())) return false;
                }
                return true;
            })
            .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    );

    // Summary state derived from the statuses of the questions in this session
    function sessionState(qs: Question[]): { label: string; status: BadgeStatus } {
        if (qs.length === 0) return { label: "Empty", status: "pending" };
        const statuses = new Set(qs.map(q => q.status));
        if (statuses.size === 1) {
            const s = [...statuses][0];
            return { label: s, status: statusValue(s) };
        }
        return { label: "Mixed", status: "in-progress" };
    }

    function sessionHref(session: Session): string {
        return p("/manage/process/:processCode/questions/session/:sessionId", {
            params: { processCode, sessionId: session.id },
        });
    }
</script>

{#if loading}
    <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {#each Array(3) as _}
            <div class="h-32 bg-surface-container rounded-md animate-pulse"></div>
        {/each}
    </div>
{:else if loadError}
    <div class="rounded-md px-5 py-4 text-sm leading-relaxed bg-error-container text-on-error-container">
        {loadError}
    </div>
{:else if sessions.length === 0}
    <div class="bg-surface-container rounded-md p-10 text-center">
        <p class="text-sm text-on-surface-variant">
            No AI-generated sessions yet. Generate a set to review and publish questions in bulk.
        </p>
    </div>
{:else}
    <!-- : Filter row — scope the session grid by topic, reference content, or title text -->
    <div class="flex flex-wrap items-center gap-4 mb-6">
        <div class="w-72">
            <TagCombobox {processId} bind:selected={filterTags} placeholder="Filter by topic…" />
        </div>
        <div class="w-72">
            <ContentCombobox {processId} bind:selected={filterContent} placeholder="Filter by content…" />
        </div>
        <input
            type="search"
            placeholder="Search by title…"
            aria-label="Search sessions"
            class="w-64 h-9 text-sm font-body text-on-surface bg-surface-container-lowest border border-outline-variant rounded-md py-2 px-3 placeholder:text-on-surface-variant focus:outline-2 focus:outline-primary"
            value={searchValue}
            oninput={e => {
                const v = (e.target as HTMLInputElement).value;
                searchValue = v;
                clearTimeout(searchTimer);
                searchTimer = setTimeout(() => (debouncedSearch = v), 300);
            }}
        />
    </div>
    <div class="flex items-center justify-between mb-6">
        <p class="text-xs text-on-surface-variant">
            Showing {filteredSessions.length} of {sessions.length} session{sessions.length === 1 ? "" : "s"}, sorted by
            time of creation.
        </p>
        <Button variant="secondary" onclick={onGenerate}>
            <Sparkles size={18} />
            <span
                class="bg-linear-to-r from-primary via-tertiary to-primary bg-clip-text text-transparent bg-size-[200%_200%] [animation-play-state:paused] animate-slide-bg hover:[animation-play-state:running] pulsing-glow"
            >
                Generate with AI
            </span>
        </Button>
    </div>

    {#if filteredSessions.length === 0}
        <div class="bg-surface-container rounded-md p-10 text-center">
            <p class="text-sm text-on-surface-variant">No sessions match your filters.</p>
        </div>
    {:else}
        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {#each filteredSessions as session (session.id)}
                {@const qs = questionsFor(session)}
                {@const state = sessionState(qs)}
                <a
                    href={sessionHref(session)}
                    class="group bg-surface-container rounded-md p-5 border border-outline-variant hover:border-primary transition-colors no-underline flex flex-col"
                >
                    <div class="flex items-start justify-between gap-3 mb-3">
                        <h3
                            class="font-display text-sm font-semibold text-fg group-hover:text-primary transition-colors line-clamp-2"
                        >
                            {session.title ?? new Date(session.createdAt).toLocaleString()}
                        </h3>
                        <StatusBadge status={state.status} label={state.label} />
                    </div>

                    <div class="flex flex-wrap items-center gap-2 text-xs text-on-surface-variant mb-4">
                        <span>{qs.length} question{qs.length === 1 ? "" : "s"}</span>
                        <span>·</span>
                        <span class="text-primary">{session.numEasy} easy</span>
                        <span class="text-tertiary">{session.numMedium} medium</span>
                        <span class="text-error">{session.numHard} hard</span>
                    </div>

                    <div
                        class="flex flex-wrap items-center gap-3 text-xs text-on-surface-variant mt-auto pt-3 border-t border-outline-variant"
                    >
                        {#if session.tags.length}
                            <span>{session.tags.length} topic{session.tags.length === 1 ? "" : "s"}</span>
                        {:else}
                            <span>No topics</span>
                        {/if}
                        <span>·</span>
                        {#if session.contentIds.length}
                            <span
                                >{session.contentIds.length} reference{session.contentIds.length === 1 ? "" : "s"}</span
                            >
                        {:else}
                            <span>No references</span>
                        {/if}
                        <span>·</span>
                        <span>{new Date(session.createdAt).toLocaleDateString()}</span>
                    </div>
                </a>
            {/each}
        </div>
        <Pagination {page} limit={PAGE_SIZE} total={aiQuestions.length} onPageChange={(p: number) => (page = p)} />
    {/if}
{/if}
