<script lang="ts">
    import type { QuestionSchema } from "@lms/shared/spec/question.spec";
    import { Sparkles, Vault, Warehouse } from "@lucide/svelte";
    import { onMount } from "svelte";
    import type { z } from "zod";

    import Button from "@/lib/components/Button.svelte";
    import PageHeader from "@/lib/components/PageHeader.svelte";
    import { getProcessContext } from "@/lib/process/ProcessContext.svelte";
    import AIGenerateForm from "@/lib/question/AIGenerateForm.svelte";
    import AIGenerationsView from "@/lib/question/AIGenerationsView.svelte";
    import BankView from "@/lib/question/BankView.svelte";
    import QuestionForm from "@/lib/question/QuestionForm.svelte";

    type Question = z.infer<typeof QuestionSchema>;

    const ctx = getProcessContext();
    const process = $derived(ctx.process()!);

    type Tab = "bank" | "ai";
    let activeTab = $derived(readHash());

    // Shared modal state. The QuestionForm (create/edit) and AIGenerateForm live here so both tabs can use them; refreshKey bumps after any save so the active view refetches.
    let showCreateForm = $state(false);
    let editingQuestion = $state<Question | null>(null);
    let showAIForm = $state(false);
    let refreshKey = $state(0);

    function readHash(): Tab {
        return window.location.hash === "#ai" ? "ai" : "bank";
    }

    // Sync the active tab with the URL hash on mount + whenever it changes (back/forward, direct links)
    onMount(() => {
        const onHashChange = () => {
            activeTab = readHash();
        };
        window.addEventListener("hashchange", onHashChange);
        return () => window.removeEventListener("hashchange", onHashChange);
    });

    function setTab(tab: Tab) {
        window.location.hash = tab === "bank" ? "" : tab;
    }

    // Bump refreshKey so whichever view is mounted (and remounted on tab switch) refetches after a save
    async function onSaved() {
        refreshKey++;
    }
</script>

<svelte:head>
    <title>Question Bank — {process.name}</title>
</svelte:head>

<div class="px-8 py-10">
    <PageHeader
        title="Question Bank"
        subtitle="Author, AI-generate, and manage the pool of questions for {process.name}. Drafts stay hidden from trainees until published."
        divider={false}
    />

    <!-- : Tab switch -->
    <div class="flex items-center justify-center gap-16 mb-8 border-b border-outline-variant">
        <button
            type="button"
            class="px-8 py-2 text-lg font-semibold inline-flex justify-center items-center gap-1 cursor-pointer transition-[color,border-color] -mb-px border-b-2 {activeTab ===
            'bank'
                ? 'border-primary text-primary'
                : 'border-transparent text-on-surface-variant hover:text-on-surface'}"
            onclick={() => setTab("bank")}
        >
            <Warehouse size="24" />
            Question Bank
        </button>
        <button
            type="button"
            class="px-8 py-2 text-lg font-semibold inline-flex justify-center items-center gap-1 cursor-pointer transition-[color,border-color] -mb-px border-b-2 {activeTab ===
            'ai'
                ? 'border-primary text-primary'
                : 'border-transparent text-on-surface-variant hover:text-on-surface'}"
            onclick={() => setTab("ai")}
        >
            <Sparkles size="24" />
            AI Generations
        </button>
    </div>

    {#if activeTab === "bank"}
        <BankView
            processId={process.id}
            {refreshKey}
            onEditQuestion={q => (editingQuestion = q)}
            onCreate={() => (showCreateForm = true)}
            onGenerate={() => (showAIForm = true)}
        />
    {:else}
        <AIGenerationsView
            processId={process.id}
            processCode={process.code}
            {refreshKey}
            onGenerate={() => (showAIForm = true)}
        />
    {/if}
</div>

{#if showCreateForm}
    <QuestionForm mode="create" processId={process.id} onClose={() => (showCreateForm = false)} {onSaved} />
{/if}

{#if editingQuestion}
    <QuestionForm
        mode="edit"
        question={editingQuestion}
        processId={process.id}
        onClose={() => (editingQuestion = null)}
        {onSaved}
    />
{/if}

{#if showAIForm}
    <AIGenerateForm processId={process.id} onClose={() => (showAIForm = false)} {onSaved} />
{/if}
