<script lang="ts">
	import SearchInput from "@/lib/components/SearchInput.svelte";
	import FilterPills from "@/lib/components/FilterPills.svelte";
	import Button from "@/lib/components/Button.svelte";
	import QuestionTable from "@/lib/question/QuestionTable.svelte";
	import { client } from "@/api/api-client";
	import { toast } from "@/lib/toast/toast.svelte";
	import type { QuestionSchema } from "@lms/shared/spec/question.spec";
	import type { number, z } from "zod";
	import { difficultyLevelValues, publishStatusValues, questionTypeValues } from "@lms/shared/enums";
    import { Plus, Sparkle, Sparkles } from "@lucide/svelte";

	type Question = z.infer<typeof QuestionSchema>;
	type QuestionType = (typeof questionTypeValues)[number];
	type Difficulty = (typeof difficultyLevelValues)[number];
	type Status = (typeof publishStatusValues)[number];

	type Props = {
		processId: string;
		refreshKey: number;
		onEditQuestion: (q: Question) => void;
		onCreate: () => void;
		onGenerate: () => void;
	};

	let { processId, refreshKey, onEditQuestion, onCreate, onGenerate }: Props = $props();

	let items = $state<Question[]>([]);
	let loading = $state(true);
	let loadError = $state<string | null>(null);
	let actioningId = $state<string | null>(null);

	let searchValue = $state("");

	const sourceFilters = [
		{ value: "all", label: "All" },
		{ value: "Manual", label: "Manual" },
		{ value: "AI", label: "AI" },
	] as const;
	let activeSource = $state<typeof sourceFilters[number]["value"]>("all");

	const typeFilters = [{ value: "all", label: "All" }, ...questionTypeValues.map(v => ({ value: v, label: v }))] as const;
	let activeType = $state<typeof typeFilters[number]["value"]>("all");

	const statusFilters = [{ value: "all", label: "All" }, ...publishStatusValues.map(v => ({ value: v, label: v }))] as const;
	let activeStatus = $state<typeof statusFilters[number]["value"]>("all");

	const difficultyFilters = [
		{ value: "all", label: "All" },
		...difficultyLevelValues.map(v => ({ value: v, label: v })),
	] as const;
	let activeDifficulty = $state<typeof difficultyFilters[number]["value"]>("all");

	// Initial load, and refetch when the parent bumps refreshKey (e.g. after an edit/duplicate)
	$effect(() => {
		refreshKey;
		void fetchQuestions();
	});

	async function fetchQuestions() {
		loading = true;
		loadError = null;
		try {
			const res = await client.question.process.$get({
				param: { process_id: processId },
				query: { limit: 9999 },
			});
			if (res.status === 200) items = res.data as Question[];
			else loadError = "Failed to load questions.";
		} catch {
			loadError = "Unable to reach the server.";
		} finally {
			loading = false;
		}
	}

	const filtered = $derived(
		items.filter(q => {
			if (activeSource === "Manual" && q.generatedSessionId !== null) return false;
			if (activeSource === "AI" && q.generatedSessionId === null) return false;
			if (activeType !== "all" && q.type !== (activeType as QuestionType)) return false;
			if (activeStatus !== "all" && q.status !== (activeStatus as Status)) return false;
			if (activeDifficulty !== "all" && q.difficulty !== (activeDifficulty as Difficulty)) return false;
			if (searchValue.trim()) {
				return q.text.toLowerCase().includes(searchValue.toLowerCase());
			}
			return true;
		}),
	);

	async function changeStatus(q: Question, status: Status) {
		actioningId = q.id;
		try {
			const res = await client.question.update.$patch({
				param: { question_id: q.id },
				json: { status },
			});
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
				items = [res.data, ...items];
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

<div class="flex flex-wrap items-center gap-4 mb-6">
	<SearchInput
		value={searchValue}
		placeholder="Search by text…"
		ariaLabel="Search questions"
		oninput={v => (searchValue = v)} />
	<FilterPills
		options={sourceFilters}
		active={activeSource}
		label="Source"
		ariaLabel="Filter by source"
		onselect={v => (activeSource = v)} />
	<FilterPills
		options={typeFilters}
		active={activeType}
		label="Type"
		ariaLabel="Filter by type"
		onselect={v => (activeType = v)} />
	<FilterPills
		options={statusFilters}
		active={activeStatus}
		label="Status"
		ariaLabel="Filter by status"
		onselect={v => (activeStatus = v)} />
	<FilterPills
		options={difficultyFilters}
		active={activeDifficulty}
		label="Difficulty"
		ariaLabel="Filter by difficulty"
		onselect={v => (activeDifficulty = v)} />
</div>

<div class="flex items-center justify-between mb-6">
	<p class="text-xs text-on-surface-variant">
		Showing {filtered.length} of {items.length} questions
	</p>
	<div class="flex items-center gap-3">
		<Button variant="secondary" onclick={onGenerate}>
			<Sparkles size={18} />
			<span class="bg-linear-to-r from-primary via-tertiary to-primary bg-clip-text text-transparent bg-size-[200%_200%] [animation-play-state:paused] animate-slide-bg hover:[animation-play-state:running] pulsing-glow">
				Generate with AI
			</span>
		</Button>
		<Button onclick={onCreate}>
			<Plus size={18}/>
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
{:else if filtered.length === 0}
	<div class="bg-surface-container rounded-md p-10 text-center">
		<p class="text-sm text-on-surface-variant">
			{items.length === 0
				? "No questions yet. Create one or generate a set with AI to get started."
				: "No questions match your filters."}
		</p>
	</div>
{:else}
	<QuestionTable
		questions={filtered}
		{actioningId}
		{onEditQuestion}
		onDuplicate={duplicate}
		onChangeStatus={changeStatus} />
{/if}
