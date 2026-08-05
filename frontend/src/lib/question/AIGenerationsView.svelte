<script lang="ts">
	import StatusBadge from "@/lib/components/StatusBadge.svelte";
	import Button from "@/lib/components/Button.svelte";
	import { client } from "@/api/api-client";
	import { toast } from "@/lib/toast/toast.svelte";
	import { p } from "@/stores/router";
	import type { GeneratedSessionSchema } from "@lms/shared/spec/generated-session.spec";
	import type { QuestionSchema } from "@lms/shared/spec/question.spec";
	import type { z } from "zod";
    import { Sparkles } from "@lucide/svelte";

	type Session = z.infer<typeof GeneratedSessionSchema>;
	type Question = z.infer<typeof QuestionSchema>;

	type Props = {
		processId: string;
		processCode: string;
		refreshKey: number;
		onGenerate: () => void;
	};

	let { processId, processCode, refreshKey, onGenerate }: Props = $props();

	let sessions = $state<Session[]>([]);
	let aiQuestions = $state<Question[]>([]);
	let loading = $state(true);
	let loadError = $state<string | null>(null);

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
					query: { source: "Inline", limit: 9999 },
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

	function statusValue(s: string): "completed" | "in-progress" | "overdue" | "pending" {
		if (s === "Published") return "completed";
		if (s === "Draft") return "in-progress";
		if (s === "Archived") return "overdue";
		return "pending";
	}

	// Summary state derived from the statuses of the questions in this session
	function sessionState(qs: Question[]): { label: string; status: "completed" | "in-progress" | "overdue" | "pending" } {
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

<div class="flex items-center justify-end mb-6">
	<Button variant="secondary" onclick={onGenerate}>
		<Sparkles size={18} />
		<span class="bg-linear-to-r from-primary via-tertiary to-primary bg-clip-text text-transparent bg-size-[200%_200%] [animation-play-state:paused] animate-slide-bg hover:[animation-play-state:running] pulsing-glow">
			Generate with AI
		</span>
	</Button>
</div>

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
	<div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
		{#each sessions as session (session.id)}
			{@const qs = questionsFor(session)}
			{@const state = sessionState(qs)}
			<a
				href={sessionHref(session)}
				class="group bg-surface-container rounded-md p-5 border border-outline-variant hover:border-primary transition-colors no-underline flex flex-col"
			>
				<div class="flex items-start justify-between gap-3 mb-3">
					<h3 class="font-display text-sm font-semibold text-fg group-hover:text-primary transition-colors line-clamp-2">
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

				<div class="flex flex-wrap items-center gap-3 text-xs text-on-surface-variant mt-auto pt-3 border-t border-outline-variant">
					{#if session.tags.length}
						<span>{session.tags.length} topic{session.tags.length === 1 ? "" : "s"}</span>
					{:else}
						<span>No topics</span>
					{/if}
					<span>·</span>
					{#if session.contentIds.length}
						<span>{session.contentIds.length} reference{session.contentIds.length === 1 ? "" : "s"}</span>
					{:else}
						<span>No references</span>
					{/if}
					<span>·</span>
					<span>{new Date(session.createdAt).toLocaleDateString()}</span>
				</div>
			</a>
		{/each}
	</div>
{/if}
