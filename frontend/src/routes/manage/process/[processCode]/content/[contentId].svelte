<script lang="ts">
	import PageHeader from "@/lib/components/PageHeader.svelte";
	import StatusBadge from "@/lib/components/StatusBadge.svelte";
	import Button from "@/lib/components/Button.svelte";
	import TagDisplay from "@/lib/components/TagDisplay.svelte";
	import ContentForm from "@/lib/content/ContentForm.svelte";
	import ContentViewer from "@/lib/content/ContentViewer.svelte";
	import { getProcessContext } from "@/lib/process/ProcessContext.svelte";
	import { client } from "@/api/api-client";
	import { route, p } from "@/stores/router";
	import { toast } from "@/lib/toast/toast.svelte";
	import type { ContentSchema } from "@lms/shared/spec/content.spec";
	import type { GeneratedTagSchema } from "@lms/shared/spec/tag.spec";
	import type { z } from "zod";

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
			if (res.status === 200) generatedTags = res.data;
		} catch {
			// Non-critical — the preview just shows no tags.
		}
	}

	// Counts of generated tags per review status, shown in the review summary
	const tagCounts = $derived({
		pending: generatedTags.filter(t => t.status === "Pending").length,
		selected: generatedTags.filter(t => t.status === "Selected").length,
		rejected: generatedTags.filter(t => t.status === "Rejected").length,
	});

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

	function statusValue(s: string): "completed" | "in-progress" | "overdue" | "pending" {
		if (s === "Published") return "completed";
		if (s === "Draft") return "in-progress";
		if (s === "Archived") return "overdue";
		return "pending";
	}

	function formatDuration(mins?: number | null): string {
		if (!mins) return "—";
		if (mins < 60) return `${mins} min`;
		const h = Math.floor(mins / 60);
		const m = mins % 60;
		return m ? `${h}h ${m}m` : `${h}h`;
	}

	// Approve or reject a single generated tag via the API; merges the returned updated tag back into the list
	async function handleReview(tagId: string, action: "approve" | "reject") {
		reviewing = true;
		try {
			const res = await client.tag.contentGenerated.review.$put({
				json: { decisions: [{ tagId, action }] },
			});
			if (res.status === 200) {
				const updated = res.data;
				generatedTags = generatedTags.map(t => updated.find(u => u.id === t.id) ?? t);
				toast.success({ description: action === "approve" ? "Tag approved." : "Tag rejected." });
			} else {
				toast.error({ description: "Failed to review tag." });
			}
		} catch {
			toast.error({ description: "Unable to reach the server." });
		} finally {
			reviewing = false;
		}
	}

	// Finalize the reviewed tags (commit Selected ones to the content) and reload the content
	async function handleAcceptTags() {
		reviewing = true;
		try {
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
	const backHref = $derived(
		p("/manage/process/:processCode/content", { params: { processCode: process.code } }),
	);

	// Whether the AI tag-review UI should be shown (Draft content that's been tagged)
	const showTopicReview = $derived(
		!!content &&
			content.status === "Draft" &&
			content.taggingStatus !== "Untagged",
	);
</script>

<svelte:head>
	<title>{content ? content.title : "Content"} — {process.name}</title>
</svelte:head>

<div class="px-8 py-10 flex flex-col flex-nowrap h-full w-full">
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

		<div class="bg-surface-container rounded-md p-4 mb-8 grid grid-cols-[1fr_0fr_1fr] divide-x gap-2 divide-on-surface-variant">
			<div>
				<h1 class="font-display text-4xl font-extrabold tracking-[-0.03em] leading-[1.05] text-primary mb-4">{content.title}</h1>
				<h2 class="font-display text-base text-fg mb-3">{content.description ?? "No description provided."}</h2>
			</div>

			<!-- : status/difficulty/tags -->
			<div class="items-center px-4 grid grid-cols-[0fr_0fr] whitespace-nowrap gap-x-8 gap-y-3">
				<span>Status: </span>
				<StatusBadge status={statusValue(content.status)} label={content.status} />

				<span>Difficulty: </span>
				<span class="text-sm font-semibold px-2 py-0.5 rounded-full {DIFFICULTY_STYLES[content.difficultyLevel] ?? ""}">
					{content.difficultyLevel}
				</span>

				<span>Content Type: </span>
				<span class="text-sm text-tertiary">{content.type}</span>
				<!-- <span class="text-sm text-on-surface-variant">·</span> -->

				<span>Est. duration: </span>
				<span class="text-sm text-on-surface-variant">{formatDuration(content.duration)}</span>
				{#if content.tags.length > 0}
					<div class="flex flex-wrap items-center gap-2 mb-8">
						<span class="text-sm font-bold uppercase tracking-wider text-on-surface-variant mr-1">Tags:</span>
						<TagDisplay tags={content.tags} size="md" />
					</div>
				{/if}
			</div>

			<!-- : Publish readiness + action -->
			{#if content.status === "Draft"}
				<div class="bg-surface-container px-4 rounded-md sticky bottom-2 flex items-center justify-between">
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
					<div class="flex flex-col items-center gap-3">
						<Button variant="secondary" onclick={() => (showEditForm = true)}>Edit</Button>
						<Button onclick={handlePublish} disabled={!readyToPublish || publishing}>
							{publishing ? "Publishing…" : "Publish"}
						</Button>
					</div>
				</div>
			{:else}
				<div class="flex justify-end mb-8">
					<Button variant="secondary" onclick={() => (showEditForm = true)}>Edit</Button>
				</div>
			{/if}
		</div>


		<!-- : Content viewer fills available vertical space; tall viewport keeps the material readable without opening a new tab -->
		<div class="grow rounded-md overflow-hidden border border-outline">
			<ContentViewer {content} />
		</div>

		{#if showTopicReview}
			<!-- AI-suggested topics review -->
			<div class="bg-surface-container rounded-md p-6 mb-8">
				<div class="flex items-center justify-between mb-4">
					<h2 class="font-display text-base font-semibold text-fg">AI-Suggested Topics</h2>
					<div class="flex items-center gap-3 text-xs text-on-surface-variant">
						<span class="flex items-center gap-1">
							<span class="w-2 h-2 rounded-full bg-tertiary"></span>
							{tagCounts.selected} accepted
						</span>
						<span class="flex items-center gap-1">
							<span class="w-2 h-2 rounded-full bg-error"></span>
							{tagCounts.rejected} rejected
						</span>
						<span class="flex items-center gap-1">
							<span class="w-2 h-2 rounded-full bg-surface-container-highest"></span>
							{tagCounts.pending} pending
						</span>
					</div>
				</div>

				{#if generatedTags.length === 0}
					<p class="text-sm text-on-surface-variant">
						No AI-suggested topics available for this content.
					</p>
				{:else}
					<div class="flex flex-wrap gap-2 mb-4">
						{#each generatedTags as tag (tag.id)}
							<div
								class="inline-flex items-center gap-2 text-xs font-medium px-2.5 py-1 rounded-full border border-outline-variant
								{tag.status === 'Selected'
									? 'bg-tertiary-container text-on-tertiary-container'
									: tag.status === 'Rejected'
										? 'bg-error-container text-on-error-container opacity-70'
										: 'bg-surface-container-high text-on-surface-variant'}"
							>
								{tag.name}
								{#if tag.status === "Pending"}
									<button
										type="button"
										class="text-on-surface-variant hover:text-tertiary cursor-pointer"
										onclick={() => handleReview(tag.id, "approve")}
										disabled={reviewing}
										aria-label="Approve {tag.name}"
									>
										<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
											<polyline points="20 6 9 17 4 12" />
										</svg>
									</button>
									<button
										type="button"
										class="text-on-surface-variant hover:text-error cursor-pointer"
										onclick={() => handleReview(tag.id, "reject")}
										disabled={reviewing}
										aria-label="Reject {tag.name}"
									>
										<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
											<path d="M18 6 6 18M6 6l12 12" />
										</svg>
									</button>
								{/if}
							</div>
						{/each}
					</div>

					{#if tagCounts.selected > 0 && content.taggingStatus !== "Approved"}
						<Button variant="secondary" onclick={handleAcceptTags} disabled={reviewing}>
							{reviewing ? "Finalizing…" : "Finalize selected tags"}
						</Button>
					{/if}
				{/if}
			</div>
		{/if}

		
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
		onSaved={async () => { await fetchContent(); }} />
{/if}
