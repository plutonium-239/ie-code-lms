<script lang="ts">
    import type { ContentSchema } from "@lms/shared/spec/content.spec";
    import type { TagSchema } from "@lms/shared/spec/tag.spec";
    import { Check } from "@lucide/svelte";
    import { untrack } from "svelte";
    import { fade } from "svelte/transition";
    import type { z } from "zod";
    import { z as zMini } from "zod/mini";

    import { client } from "@/api/api-client";
    import Button from "@/lib/components/Button.svelte";
    import TextInput from "@/lib/components/TextInput.svelte";
    import { toast } from "@/lib/toast/toast.svelte";

    import TagCombobox from "../components/TagCombobox.svelte";

    type Content = z.infer<typeof ContentSchema>;
    type Tag = z.infer<typeof TagSchema>;

    type Props = { processId: string; onClose: () => void; onSaved: () => Promise<void> };

    let { processId, onClose, onSaved }: Props = $props();

    // Form input fields. `tags` and `content` hold the available options loaded from the API to scope the AI generation.
    let form = $state({ title: "", numEasy: "0", numMedium: "0", numHard: "0", tags: [] as Tag[] });
    let formContentIds = $state<string[]>([]);

    // Per-field validity flags, synced from TextInput via bind:invalid
    let invalid = $state({ numEasy: false, numMedium: false, numHard: false });

    let submitting = $state(false);
    let tags = $state<Tag[]>([]);
    let content = $state<Content[]>([]);
    let loadingOptions = $state(false);

    // Pseudo-feedback phases cycled while the generation request is in flight; durations are rough guesses of relative weight, the last phase holds until the server responds
    const phases = [
        { label: "Fetching reference files", duration: 1800 },
        { label: "Reading & understanding content", duration: 2600 },
        { label: "Contextualizing to your topics", duration: 1200 },
        { label: "Formulating questions", duration: 4000 },
        { label: "Calibrating difficulty", duration: 2200 },
        { label: "Final review", duration: Infinity },
    ];
    let phaseIndex = $state(0);

    // Timer-driven phase ticker; restarts from phase 0 on each submission and parks on the last phase
    $effect(() => {
        if (!submitting) return;
        phaseIndex = 0;
        let cancelled = false;
        let timeout: ReturnType<typeof setTimeout>;
        const advance = (i: number) => {
            if (cancelled || i >= phases.length - 1) return;
            timeout = setTimeout(() => {
                phaseIndex = i + 1;
                advance(i + 1);
            }, phases[i].duration);
        };
        advance(0);
        return () => {
            cancelled = true;
            clearTimeout(timeout);
        };
    });

    // Per-field zod mini schemas (non-negative integers; empty allowed since defaults to 0)
    const countSchema = zMini
        .string()
        .check(zMini.refine(v => !v || (!isNaN(Number(v)) && Number(v) >= 0), "Enter 0 or more."));

    // Cross-field: at least one question requested
    const compositionValid = $derived(
        Number(form.numEasy || 0) + Number(form.numMedium || 0) + Number(form.numHard || 0) > 0,
    );

    // Submit gate
    const formValid = $derived(!invalid.numEasy && !invalid.numMedium && !invalid.numHard && compositionValid);

    // Sum of requested easy + medium + hard question counts, shown as a live counter
    const totalRequested = $derived(
        Number(form.numEasy || 0) + Number(form.numMedium || 0) + Number(form.numHard || 0),
    );

    // Load tags and published content for this process in parallel to populate the scoping selectors; failure is non-critical (selectors just stay empty)
    async function fetchOptions() {
        loadingOptions = true;
        try {
            const contentRes = await client.content.process.$get({ param: { process_id: processId }, query: {} });
            if (contentRes.status === 200) {
                content = (contentRes.data as Content[]).filter(c => c.status === "Published");
            }
        } catch {
            // Non-critical — fields just stay empty.
        } finally {
            loadingOptions = false;
        }
    }

    // Submit the AI generation request to the generated-session API; on success closes the modal and triggers the parent's onSaved callback
    async function handleSubmit(e: SubmitEvent) {
        e.preventDefault();
        if (!formValid) return;
        submitting = true;
        try {
            const res = await client.generatedSession.create.$post({
                param: { process_id: processId },
                json: {
                    title: form.title.trim() || null,
                    numEasy: Number(form.numEasy),
                    numMedium: Number(form.numMedium),
                    numHard: Number(form.numHard),
                    tags: form.tags.length ? form.tags.map(t => t.id) : undefined,
                    contentIds: formContentIds.length ? formContentIds : undefined,
                },
            });
            if (res.status === 201) {
                toast.success({ description: "AI questions generated." });
                onClose();
                await onSaved();
            } else {
                toast.error({
                    description: (res.data as { message?: string })?.message ?? "Failed to generate questions.",
                });
            }
        } catch (err) {
            toast.error({ description: err instanceof Error ? err.message : "Unable to reach the server." });
        } finally {
            submitting = false;
        }
    }

    // On mount: load scoping options. Parent owns the {#if} so initial form state is just the defaults above.
    untrack(() => {
        void fetchOptions();
    });
</script>

<div
    class="fixed inset-0 z-50 bg-black/60 flex items-center justify-center px-4"
    onclick={onClose}
    onkeydown={e => {
        if (e.key === "Escape") onClose();
    }}
    role="presentation"
>
    <div
        class={[
            "w-full max-w-xl max-h-[88vh] overflow-y-auto bg-surface-container border border-outline-variant rounded-md",
            submitting ? "p-0" : "p-6",
        ]}
        onclick={e => e.stopPropagation()}
        onkeydown={() => {}}
        role="dialog"
        aria-modal="true"
        aria-labelledby="ai-generate-title"
        tabindex="-1"
    >
        {#if submitting}
            <!-- : Aurora generation view: ambient drifting blobs behind a phase checklist -->
            <div
                class="relative overflow-hidden min-h-104 flex flex-col justify-center px-8 py-10 bg-surface-container-low"
                transition:fade={{ duration: 300 }}
            >
                <div
                    class="absolute -top-24 -left-20 size-88 rounded-full bg-primary opacity-20 blur-2xl will-change-transform motion-reduce:animate-none animate-[aurora-drift-1_7s_ease-in-out_infinite_alternate]"
                ></div>
                <div
                    class="absolute -bottom-32 -right-24 size-88 rounded-full bg-secondary opacity-20 blur-2xl will-change-transform motion-reduce:animate-none animate-[aurora-drift-2_9s_ease-in-out_infinite_alternate]"
                ></div>
                <div
                    class="absolute top-[10%] left-[50%] size-64 rounded-full bg-primary-fixed-dim opacity-15 blur-2xl will-change-transform motion-reduce:animate-none animate-[aurora-drift-3_6s_ease-in-out_infinite_alternate]"
                ></div>

                <div class="relative z-10">
                    <h3 class="font-display text-lg font-bold text-fg text-center mb-1">Generating your questions</h3>
                    <p class="text-xs text-on-surface-variant text-center mb-8">This usually takes under a minute.</p>

                    <ul class="relative space-y-3 max-w-xs mx-auto">
                        {#each phases as phase, i (phase.label)}
                            <li
                                class={[
                                    "relative flex items-center gap-3 text-sm transition-colors duration-500",
                                    i < phaseIndex
                                        ? "text-on-surface-variant"
                                        : i === phaseIndex
                                          ? "text-fg font-semibold"
                                          : "text-on-surface-variant/40",
                                ]}
                            >
                                {#if i < phases.length - 1}
                                    <span
                                        class={[
                                            "absolute left-[9.5px] top-4 h-5 w-px transition-colors duration-500",
                                            i < phaseIndex ? "bg-primary/50" : "bg-outline-variant/50",
                                        ]}
                                    ></span>
                                {/if}
                                <span class="relative flex h-5 w-5 items-center justify-center">
                                    {#if i < phaseIndex}
                                        <div class="text-primary ml-0.5 mb-0.5" in:fade={{ duration: 300 }}>
                                            <Check size={18} />
                                        </div>
                                    {:else if i === phaseIndex}
                                        <span
                                            class="h-2 w-2 rounded-full bg-primary motion-reduce:animate-none animate-[aurora-dot-pulse_1.4s_ease-in-out_infinite]"
                                        ></span>
                                    {:else}
                                        <span class="h-2 w-2 rounded-full border border-outline-variant"></span>
                                    {/if}
                                </span>
                                <span>
                                    {phase.label}{#if i === phaseIndex}<span
                                            class="motion-reduce:after:animate-none after:content-[''] after:animate-[phase-ellipsis_1.4s_steps(4,end)_infinite]"
                                        ></span>{/if}
                                </span>
                            </li>
                        {/each}
                    </ul>
                </div>
            </div>
        {:else}
            <div class="flex items-center justify-between mb-6">
                <h3 id="ai-generate-title" class="font-display text-lg font-bold text-fg">
                    Generate Questions with AI
                </h3>
                <button
                    class="text-on-surface-variant hover:text-fg cursor-pointer"
                    onclick={onClose}
                    aria-label="Close"
                >
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                        <path d="M18 6 6 18M6 6l12 12" />
                    </svg>
                </button>
            </div>

            <form class="space-y-4" onsubmit={handleSubmit}>
                <div>
                    <TextInput
                        id="ai-title"
                        label="Session Title"
                        placeholder="e.g. Onboarding Recap"
                        bind:value={form.title}
                    />
                </div>

                <div>
                    <span class="block text-sm font-semibold text-on-surface-variant mb-2">How many to generate?</span>
                    <div class="grid grid-cols-3 gap-3">
                        <div>
                            <TextInput
                                id="ai-easy"
                                type="number"
                                label="Easy"
                                bind:value={form.numEasy}
                                schema={countSchema}
                                bind:invalid={invalid.numEasy}
                            />
                        </div>
                        <div>
                            <TextInput
                                id="ai-medium"
                                type="number"
                                label="Medium"
                                bind:value={form.numMedium}
                                schema={countSchema}
                                bind:invalid={invalid.numMedium}
                            />
                        </div>
                        <div>
                            <TextInput
                                id="ai-hard"
                                type="number"
                                label="Hard"
                                bind:value={form.numHard}
                                schema={countSchema}
                                bind:invalid={invalid.numHard}
                            />
                        </div>
                    </div>
                    {#if !compositionValid}
                        <p class="text-xs text-error mt-1.5">Generate at least one question.</p>
                    {/if}
                    <p class="text-xs text-on-surface-variant mt-2">
                        {totalRequested} question{totalRequested === 1 ? "" : "s"} will be created as drafts.
                    </p>
                </div>

                <div>
                    <span class="block text-sm font-semibold text-on-surface-variant mb-2">Topics (optional)</span>
                    <TagCombobox {processId} bind:selected={form.tags} />
                </div>

                <div>
                    <span class="block text-sm font-semibold text-on-surface-variant mb-2"
                        >Reference content (optional)</span
                    >
                    {#if loadingOptions}
                        <div class="h-16 bg-surface-container-high rounded animate-pulse"></div>
                    {:else if content.length === 0}
                        <p class="text-xs text-on-surface-variant">No published content to reference.</p>
                    {:else}
                        <div
                            class="max-h-40 overflow-y-auto border border-outline-variant rounded-md divide-y divide-outline-variant"
                        >
                            {#each content as item (item.id)}
                                <label
                                    class="flex items-center gap-2 px-3 py-2 cursor-pointer hover:bg-surface-container-high"
                                >
                                    <input
                                        type="checkbox"
                                        class="accent-primary"
                                        checked={formContentIds.includes(item.id)}
                                        onchange={() => {
                                            const i = formContentIds.indexOf(item.id);
                                            if (i === -1) formContentIds.push(item.id);
                                            else formContentIds.splice(i, 1);
                                        }}
                                    />
                                    <span class="text-sm text-on-surface truncate">{item.title}</span>
                                </label>
                            {/each}
                        </div>
                    {/if}
                </div>

                <div class="flex justify-end gap-3 pt-2">
                    <Button type="button" variant="ghost" onclick={onClose}>Cancel</Button>
                    <Button type="submit" disabled={submitting || !formValid}>
                        {submitting ? "Generating…" : "Generate"}
                    </Button>
                </div>
            </form>
        {/if}
    </div>
</div>

<style>
    @keyframes -global-aurora-drift-1 {
        from {
            transform: translate(0, 0) scale(1);
        }
        to {
            transform: translate(5rem, 4rem) scale(1.3);
        }
    }

    @keyframes -global-aurora-drift-2 {
        from {
            transform: translate(0, 0) scale(1.1);
        }
        to {
            transform: translate(-6rem, -4rem) scale(0.85);
        }
    }

    @keyframes -global-aurora-drift-3 {
        from {
            transform: translate(0, 0) scale(0.9) rotate(0deg);
        }
        to {
            transform: translate(4rem, -3rem) scale(1.1) rotate(45deg);
        }
    }

    @keyframes -global-aurora-dot-pulse {
        0%,
        100% {
            transform: scale(1);
            opacity: 1;
        }
        50% {
            transform: scale(1.6);
            opacity: 0.5;
        }
    }

    @keyframes -global-phase-ellipsis {
        0% {
            content: "";
        }
        25% {
            content: ".";
        }
        50% {
            content: "..";
        }
        75% {
            content: "...";
        }
    }
</style>
