<script lang="ts">
    import type { ContentSchema } from "@lms/shared/spec/content.spec";
    import type { GeneratedTagSchema } from "@lms/shared/spec/tag.spec";
    import { Check, CheckCheck, ChevronDown, Fullscreen, Pencil, Sparkles, X } from "@lucide/svelte";
    import type { z } from "zod";

    import { client } from "@/api/api-client";
    import Button from "@/lib/components/Button.svelte";
    import PageHeader from "@/lib/components/PageHeader.svelte";
    import SlidingDisplay from "@/lib/components/SlidingDisplay.svelte";
    import StatusBadge from "@/lib/components/StatusBadge.svelte";
    import TagDisplay from "@/lib/components/TagDisplay.svelte";
    import ContentForm from "@/lib/content/ContentForm.svelte";
    import ContentViewer from "@/lib/content/ContentViewer.svelte";
    import { getProcessContext } from "@/lib/process/ProcessContext.svelte";
    import { toast } from "@/lib/toast/toast.svelte";
    import { route, p } from "@/stores/router";
    import { statusValue } from "@/utils";

    type Content = z.infer<typeof ContentSchema>;
    type GeneratedTag = z.infer<typeof GeneratedTagSchema>;

    const ctx = getProcessContext();
    const process = $derived(ctx.process()!);
    const contentId = $derived(route.params.contentId ?? "");

    // Loaded content record + its AI-generated tag suggestions (if any). `reviewing`/`publishing` flag the respective action-in-progress states for the buttons.
    let content = $state<Content | null>(null);
    let generatedTags = $state<GeneratedTag[]>([]);
    let loading = $state(true);
    let loadError = $state<string | null>(null);
    let reviewing = $state(false);
    let publishing = $state(false);
    let showEditForm = $state(false);
    let fullscreenContent = $state(false);

    // Fetch content when the route param changes
    $effect(() => {
        if (!contentId) return;
        void fetchContent();
    });

    // Load the content record; if it has been AI-tagged, also load the generated tag suggestions for review
    async function fetchContent() {
        loading = true;
        loadError = null;
        try {
            const res = await client.content.$get({ param: { content_id: contentId } });
            if (res.status === 200) {
                content = res.data;
                if (content && content.taggingStatus !== "Untagged") {
                    await fetchGeneratedTags();
                }
            } else {
                loadError = "Failed to load content.";
            }
        } catch {
            loadError = "Unable to reach the server.";
        } finally {
            loading = false;
        }
    }

    // Load AI-generated tag suggestions for this content; failure is non-critical (review UI just shows none)
    async function fetchGeneratedTags() {
        try {
            const res = await client.tag.contentGenerated.$get({ param: { content_id: contentId } });
            if (res.status === 200) {
                generatedTags = res.data;
                tagDecisions = Object.fromEntries(res.data.map(t => [t.id, t.status !== "Rejected"]));
                reselecting = false;
            }
        } catch {
            // Non-critical — the preview just shows no tags.
        }
    }

    // Local review decision per generated tag (true = accepted). Pending tags count as accepted by default; toggles are applied to the API in one batch on finalize.
    let tagDecisions = $state<Record<string, boolean>>({});
    let reviewOpen = $state(true);
    // Set when the user clicks Re-select on already-finalized tags, showing the finalize action again
    let reselecting = $state(false);

    // Counts of accepted/rejected tags from the local decisions, shown in the review summary
    const acceptedCount = $derived(generatedTags.filter(t => tagDecisions[t.id] ?? true).length);
    const rejectedCount = $derived(generatedTags.length - acceptedCount);

    // Whether the content is publish-eligible: a Draft with at least one Selected tag and not still waiting on AI tagging approval
    const readyToPublish = $derived(
        !!content &&
            content.status === "Draft" &&
            content.taggingStatus !== "Untagged" &&
            content.taggingStatus !== "Waiting for Approval" &&
            generatedTags.some(t => t.status === "Selected"),
    );

    const DIFFICULTY_STYLES: Record<string, string> = {
        Beginner: "bg-primary-container text-on-primary-container",
        Intermediate: "bg-tertiary-container text-on-tertiary-container",
        Advanced: "bg-error-container text-on-error-container",
    };

    function formatDuration(mins?: number | null): string {
        if (!mins) return "—";
        if (mins < 60) return `${mins} min`;
        const h = Math.floor(mins / 60);
        const m = mins % 60;
        return m ? `${h}h ${m}m` : `${h}h`;
    }

    // Send any changed decisions as one batch review, then finalize (commit Selected tags to the content) and reload
    async function handleFinalize() {
        reviewing = true;
        try {
            const decisions = generatedTags
                .filter(t => (tagDecisions[t.id] ?? true) !== (t.status === "Selected"))
                .map(t => ({
                    tagId: t.id,
                    action: (tagDecisions[t.id] ?? true) ? ("approve" as const) : ("reject" as const),
                }));
            if (decisions.length > 0) {
                const res = await client.tag.contentGenerated.review.$put({ json: { decisions } });
                if (res.status !== 200) {
                    toast.error({ description: "Failed to review tags." });
                    return;
                }
                generatedTags = res.data;
            }
            const res = await client.tag.contentGenerated.accept.$patch({ param: { content_id: contentId } });
            if (res.status === 200) {
                toast.success({ description: "Tags finalized." });
                await fetchContent();
            } else {
                toast.error({ description: "Failed to finalize tags." });
            }
        } catch {
            toast.error({ description: "Unable to reach the server." });
        } finally {
            reviewing = false;
        }
    }

    // Publish the content (flip status to Published) via the API
    async function handlePublish() {
        if (!content) return;
        publishing = true;
        try {
            const res = await client.content.update.$patch({
                param: { content_id: content.id },
                json: { status: "Published" },
            });
            if (res.status === 200) {
                content = res.data;
                toast.success({ description: "Content published." });
            } else {
                toast.error({ description: "Failed to publish content." });
            }
        } catch {
            toast.error({ description: "Unable to reach the server." });
        } finally {
            publishing = false;
        }
    }

    // URL back to the content library for this process
    const backHref = $derived(p("/manage/process/:processCode/content", { params: { processCode: process.code } }));

    // Whether the AI tag-review UI should be shown (Draft content that's been tagged)
    const showTopicReview = $derived(!!content && content.status === "Draft" && content.taggingStatus !== "Untagged");
</script>

<svelte:head>
    <title>{content ? content.title : "Content"} — {process.name}</title>
</svelte:head>

<div class="px-8 py-10 flex flex-col flex-nowrap h-full w-full gap-4">
    <!-- <a href={backHref} class="text-sm text-primary hover:underline no-underline mb-6 inline-block">
		← Back to Content Library
	</a> -->

    {#if loading}
        <div class="bg-surface-container rounded-md p-8 animate-pulse">
            <div class="h-8 bg-surface-container-high rounded w-1/2 mb-4"></div>
            <div class="h-4 bg-surface-container-high rounded w-1/3 mb-8"></div>
            <div class="h-4 bg-surface-container-high rounded w-full mb-2"></div>
            <div class="h-4 bg-surface-container-high rounded w-3/4 mb-2"></div>
            <div class="h-4 bg-surface-container-high rounded w-2/3"></div>
        </div>
    {:else if loadError}
        <div class="rounded-md px-5 py-4 text-sm leading-relaxed bg-error-container text-on-error-container">
            {loadError}
        </div>
    {:else if content}
        <!-- <PageHeader title={content.title} subtitle={content.description ?? "No description provided."} divider={false} /> -->

        <div class="flex flex-wrap gap-2">
            <div class="grow bg-surface-container rounded-md p-4">
                <h1 class="font-display text-4xl font-extrabold tracking-[-0.03em] leading-[1.05] text-primary mb-4">
                    {content.title}
                </h1>
                <h2 class="font-display text-base text-fg mb-3">{content.description ?? "No description provided."}</h2>
            </div>

            <!-- : status/difficulty/tags -->
            <div
                class="grow bg-surface-container rounded-md p-4 items-center px-4 grid grid-cols-[0fr_1fr] whitespace-nowrap gap-x-8 gap-y-3"
            >
                <span class="text-on-surface-variant">Status: </span>
                <StatusBadge status={statusValue(content.status)} label={content.status} />

                <span class="text-on-surface-variant">Difficulty: </span>
                <span
                    class="text-sm w-fit font-semibold px-2 py-0.5 rounded-full {DIFFICULTY_STYLES[
                        content.difficultyLevel
                    ] ?? ''}"
                >
                    {content.difficultyLevel}
                </span>

                <span class="text-on-surface-variant">Content Type: </span>
                <span class="text-tertiary">{content.type}</span>
                <!-- <span class="text-sm text-on-surface-variant">·</span> -->

                <span class="text-on-surface-variant">Est. duration: </span>
                <span class="text-sm text-on-surface">{formatDuration(content.duration)}</span>
            </div>

            <!-- : Publish readiness + action -->
            {#if content.status === "Draft"}
                <div class="grow bg-surface-container rounded-md p-4 sticky bottom-2 flex items-center justify-between">
                    <div>
                        <h2 class="font-display text-xl font-semibold text-fg mb-1">Publish</h2>
                        <p class="text-sm text-on-surface-variant">
                            {#if readyToPublish}
                                This content is ready to publish.
                            {:else if content.taggingStatus === "Untagged"}
                                Waiting for AI topic suggestions before publishing.
                            {:else if content.taggingStatus === "Waiting for Approval"}
                                Review the AI-suggested topics before publishing.
                            {:else}
                                Finalize the selected topics before publishing.
                            {/if}
                        </p>
                    </div>
                    <div class="grid items-center gap-3">
                        <Button variant="secondary" onclick={() => (showEditForm = true)}
                            ><Pencil size={18} /> Edit</Button
                        >
                        <Button onclick={handlePublish} disabled={!readyToPublish || publishing}>
                            <CheckCheck size="18" />
                            {publishing ? "Publishing…" : "Publish"}
                        </Button>
                    </div>
                </div>
            {:else}
                <div class="bg-surface-container rounded-md p-4 flex items-center">
                    <Button variant="secondary" onclick={() => (showEditForm = true)} class="h-full text-lg"
                        ><Pencil size={18} /> Edit</Button
                    >
                </div>
            {/if}
        </div>

        {#if content.tags.length > 0}
            <div class="bg-surface-container rounded-md p-4 flex items-center gap-2">
                <span>Tags:</span>
                <TagDisplay tags={content.tags} size="md" />
            </div>
        {/if}

        {#if showTopicReview}
            <!-- : AI-suggested tags review: tags start accepted; clicking a tag toggles its state locally, finalize commits the batch -->
            <div class="bg-surface-container rounded-md p-6">
                <button
                    type="button"
                    class="flex w-full items-center justify-between cursor-pointer"
                    onclick={() => (reviewOpen = !reviewOpen)}
                    aria-expanded={reviewOpen}
                >
                    <h2 class="font-display text-base font-semibold text-fg inline-flex items-baseline gap-4">
                        Suggested Tags <Sparkles size="18" />
                    </h2>
                    <div class="flex items-center gap-3 text-xs text-on-surface-variant">
                        <span class="flex items-center gap-1">
                            <span class="w-2 h-2 rounded-full bg-tertiary"></span>
                            {acceptedCount} accepted
                        </span>
                        <span class="flex items-center gap-1">
                            <span class="w-2 h-2 rounded-full bg-error"></span>
                            {rejectedCount} rejected
                        </span>
                        <ChevronDown size={16} class="transition-transform {reviewOpen ? '' : '-rotate-90'}" />
                    </div>
                </button>

                <SlidingDisplay expanded={reviewOpen} orientation="vertical">
                    {#if generatedTags.length === 0}
                        <p class="text-sm text-on-surface-variant mt-4">
                            No Suggested Tags available for this content.
                        </p>
                    {:else}
                        <div class="flex flex-wrap justify-center gap-2 my-4">
                            {#each generatedTags as tag (tag.id)}
                                {@const accepted = tagDecisions[tag.id] ?? true}
                                <button
                                    type="button"
                                    class="inline-flex items-center gap-1.5 text-xs font-medium px-2.5 py-1 rounded-full border cursor-pointer transition-colors
									{accepted
                                        ? 'bg-tertiary-container text-on-tertiary-container border-transparent'
                                        : 'bg-error-container text-on-error-container border-transparent opacity-70'}"
                                    onclick={() => {
                                        tagDecisions[tag.id] = !(tagDecisions[tag.id] ?? true);
                                    }}
                                    disabled={reviewing}
                                    aria-pressed={accepted}
                                    aria-label="{accepted ? 'Reject' : 'Accept'} {tag.name}"
                                >
                                    {tag.name}
                                    {#if accepted}
                                        <Check size={12} />
                                    {:else}
                                        <X size={12} />
                                    {/if}
                                </button>
                            {/each}
                        </div>

                        <div class="flex items-center gap-3">
                            <span class="text-sm text-error mr-auto">
                                {#if acceptedCount > 5}
                                    Select at most 5 tags.
                                {/if}
                            </span>
                            {#if content.taggingStatus === "Approved" && !reselecting}
                                <Button variant="secondary" onclick={() => (reselecting = true)}>Re-select</Button>
                            {:else}
                                <Button
                                    variant="primary"
                                    onclick={handleFinalize}
                                    disabled={reviewing || acceptedCount > 5}
                                >
                                    {reviewing ? "Finalizing…" : "Finalize tags"}
                                </Button>
                            {/if}
                        </div>
                    {/if}
                </SlidingDisplay>
            </div>
        {/if}

        <!-- : Content viewer fills available vertical space; tall viewport keeps the material readable without opening a new tab -->
        <div
            class="flex flex-col bg-surface-container overflow-hidden transition-all [interpolate-size:allow-keywords] [view-transition-name:fullscreen-viewer] {fullscreenContent
                ? 'fixed inset-0 w-screen h-screen p-0 gap-2'
                : 'grow min-h-2/3 rounded-md gap-4 p-4'}"
        >
            <div class="text-lg flex items-center justify-between {fullscreenContent && 'px-4 pt-2'}">
                <h2>Content Viewer</h2>
                <span class="text-primary font-semibold">{content.title}</span>
                <Button
                    variant="primary"
                    type="button"
                    disabled={false}
                    onclick={() => {
                        if (!document.startViewTransition) {
                            fullscreenContent = !fullscreenContent;
                            return;
                        }
                        document.startViewTransition(() => {
                            fullscreenContent = !fullscreenContent;
                        });
                    }}
                >
                    <Fullscreen />
                    {fullscreenContent ? "Close fullscreen view" : "Open in fullscreen"}
                </Button>
            </div>
            <div class="border border-outline grow">
                <ContentViewer {content} />
            </div>
        </div>
    {:else}
        <div class="bg-surface-container rounded-md p-10 text-center">
            <p class="text-sm text-on-surface-variant">Content not found.</p>
        </div>
    {/if}
</div>

{#if showEditForm}
    <ContentForm
        mode="edit"
        content={content ?? undefined}
        processId={process.id}
        onClose={() => (showEditForm = false)}
        onSaved={async () => {
            await fetchContent();
        }}
    />
{/if}
