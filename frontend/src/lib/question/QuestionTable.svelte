<script lang="ts">
	import StatusBadge from "@/lib/components/StatusBadge.svelte";
	import type { QuestionSchema } from "@lms/shared/spec/question.spec";
	import type { z } from "zod";
	import { publishStatusValues } from "@lms/shared/enums";

	type Question = z.infer<typeof QuestionSchema>;
	type Status = (typeof publishStatusValues)[number];

	type Props = {
		questions: Question[];
		actioningId?: string | null | undefined;
		onEditQuestion: (q: Question) => void;
		onDuplicate: (q: Question) => void;
		onChangeStatus: (q: Question, status: Status) => void;
	};

	let { questions, actioningId, onEditQuestion, onDuplicate, onChangeStatus }: Props = $props();

	// Expand state is internal — only one row previews at a time, and it resets when this component unmounts
	let expandedId = $state<string | null>(null);

	const DIFFICULTY_STYLES: Record<string, string> = {
		Beginner: "bg-primary-container text-on-primary-container",
		Intermediate: "bg-tertiary-container text-on-tertiary-container",
		Advanced: "bg-error-container text-on-error-container",
	};

	function statusValue(s: string): "completed" | "in-progress" | "overdue" | "pending" {
		if (s === "Published") return "completed";
		if (s === "Draft") return "in-progress";
		if (s === "Archived") return "overdue";
		return "pending";
	}

	function isAI(q: Question): boolean {
		return q.generatedSessionId !== null;
	}

	function correctOptions(q: Question): string {
		return q.options.filter(o => o.isCorrect).map(o => o.text).join(", ");
	}

	function toggleExpand(id: string) {
		expandedId = expandedId === id ? null : id;
	}
</script>

<div class="bg-surface-container border border-outline-variant rounded-md overflow-x-auto">
	<table class="w-full text-sm">
		<thead>
			<tr class="text-left text-xs uppercase tracking-wider text-on-surface-variant border-b border-outline-variant">
				<th class="py-3 px-4 font-semibold w-10"></th>
				<th class="py-3 px-4 font-semibold">Question</th>
				<th class="py-3 px-4 font-semibold">Type</th>
				<th class="py-3 px-4 font-semibold">Difficulty</th>
				<th class="py-3 px-4 font-semibold">Marks</th>
				<th class="py-3 px-4 font-semibold">State</th>
				<th class="py-3 px-4 font-semibold text-right">Actions</th>
			</tr>
		</thead>
		<tbody>
			{#each questions as q (q.id)}
				<tr class="border-b border-outline-variant last:border-b-0 hover:bg-surface-container-high/50 transition-colors">
					<td class="py-3 px-4 align-top">
						<button
							type="button"
							class="text-on-surface-variant hover:text-primary cursor-pointer"
							onclick={() => toggleExpand(q.id)}
							aria-label={expandedId === q.id ? "Collapse" : "Preview"}
						>
							<svg
								width="16"
								height="16"
								viewBox="0 0 24 24"
								fill="none"
								stroke="currentColor"
								stroke-width="2"
								class="transition-transform {expandedId === q.id ? 'rotate-90' : ''}"
							>
								<polyline points="9 18 15 12 9 6" />
							</svg>
						</button>
					</td>
					<td class="py-3 px-4 align-top max-w-md">
						<div class="flex items-start gap-2">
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
					<td class="py-3 px-4 align-top text-on-surface-variant">{q.type}</td>
					<td class="py-3 px-4 align-top">
						<span class="text-xs font-semibold px-2 py-0.5 rounded-full {DIFFICULTY_STYLES[q.difficulty] ?? ""}">
							{q.difficulty}
						</span>
					</td>
					<td class="py-3 px-4 align-top text-on-surface-variant">{q.maxMarks ?? "—"}</td>
					<td class="py-3 px-4 align-top">
						<StatusBadge status={statusValue(q.status)} label={q.status} />
					</td>
					<td class="py-3 px-4 align-top">
						<div class="flex items-center justify-end gap-1">
							<button
								type="button"
								class="text-on-surface-variant hover:text-primary cursor-pointer p-1.5 rounded"
								onclick={() => onEditQuestion(q)}
								aria-label="Edit question"
								disabled={actioningId === q.id}
							>
								<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
									<path d="M12 20h9" />
									<path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4Z" />
								</svg>
							</button>
							<button
								type="button"
								class="text-on-surface-variant hover:text-tertiary cursor-pointer p-1.5 rounded"
								onclick={() => onDuplicate(q)}
								aria-label="Duplicate question"
								disabled={actioningId === q.id}
							>
								<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
									<rect x="9" y="9" width="13" height="13" rx="2" />
									<path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
								</svg>
							</button>
							{#if q.status !== "Published"}
								<button
									type="button"
									class="text-on-surface-variant hover:text-primary cursor-pointer p-1.5 rounded disabled:opacity-40"
									onclick={() => onChangeStatus(q, "Published")}
									aria-label="Publish question"
									disabled={actioningId === q.id}
								>
									<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
										<polyline points="5 12 10 17 19 7" />
									</svg>
								</button>
							{/if}
							{#if q.status !== "Archived"}
								<button
									type="button"
									class="text-on-surface-variant hover:text-error cursor-pointer p-1.5 rounded disabled:opacity-40"
									onclick={() => onChangeStatus(q, "Archived")}
									aria-label="Archive question"
									disabled={actioningId === q.id}
								>
									<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
										<path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2m3 0v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" />
									</svg>
								</button>
							{/if}
						</div>
					</td>
				</tr>
				{#if expandedId === q.id}
					<tr class="bg-surface-container-low/60">
						<td></td>
						<td colspan="6" class="py-4 px-4">
							<div class="space-y-3">
								<div>
									<p class="text-xs font-semibold uppercase tracking-wider text-on-surface-variant mb-1">Question</p>
									<p class="text-sm text-on-surface whitespace-pre-wrap">{q.text}</p>
								</div>
								{#if q.type === "Objective" && q.options.length > 0}
									<div>
										<p class="text-xs font-semibold uppercase tracking-wider text-on-surface-variant mb-1.5">Options</p>
										<ul class="space-y-1">
											{#each q.options as opt}
												<li class="flex items-center gap-2 text-sm">
													<span class="w-4 h-4 rounded-full border flex items-center justify-center {opt.isCorrect ? 'bg-primary border-primary' : 'border-outline-variant'}">
														{#if opt.isCorrect}
															<svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="3">
																<polyline points="20 6 9 17 4 12" />
															</svg>
														{/if}
													</span>
													<span class={opt.isCorrect ? "text-fg font-medium" : "text-on-surface-variant"}>{opt.text}</span>
												</li>
											{/each}
										</ul>
									</div>
									{#if correctOptions(q)}
										<p class="text-xs text-on-surface-variant">
											<span class="font-semibold">Correct answer:</span> {correctOptions(q)}
										</p>
									{/if}
								{:else if q.type === "Subjective"}
									<p class="text-xs text-on-surface-variant">
										<span class="font-semibold">Type:</span> Subjective — graded against the guideline.
									</p>
								{/if}
								{#if q.correctAnswerNote}
									<p class="text-xs text-on-surface-variant">
										<span class="font-semibold">Note:</span> {q.correctAnswerNote}
									</p>
								{/if}
								{#if q.subjectiveGuideline}
									<p class="text-xs text-on-surface-variant">
										<span class="font-semibold">Guideline:</span> {q.subjectiveGuideline}
									</p>
								{/if}
								<div class="flex flex-wrap items-center gap-3 text-xs text-on-surface-variant pt-1">
									<span>{isAI(q) ? "AI-generated" : "Manually created"}</span>
									<span>·</span>
									<span>Updated {new Date(q.updatedAt).toLocaleDateString()}</span>
								</div>
							</div>
						</td>
					</tr>
				{/if}
			{/each}
		</tbody>
	</table>
</div>
