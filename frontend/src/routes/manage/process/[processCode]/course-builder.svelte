<script lang="ts">
	import PageHeader from "@/lib/components/PageHeader.svelte";
	import StatusBadge from "@/lib/components/StatusBadge.svelte";
	import Button from "@/lib/components/Button.svelte";
	import CourseBuilderForm from "@/lib/course/CourseBuilderForm.svelte";
	import { getProcessContext } from "@/lib/process/ProcessContext.svelte";
	import { client } from "@/api/api-client";
	import { toast } from "@/lib/toast/toast.svelte";
	import type { CourseSchema } from "@lms/shared/spec/course.spec";
	import type { z } from "zod";

	type Course = z.infer<typeof CourseSchema>;

	const ctx = getProcessContext();
	const process = $derived(ctx.process()!);

	let items = $state<Course[]>([]);
	let loading = $state(true);
	let loadError = $state<string | null>(null);
	let actioningId = $state<string | null>(null);

	let showCreateForm = $state(false);
	let editingCourse = $state<Course | null>(null);

	$effect(() => {
		void fetchCourses();
	});

	async function fetchCourses() {
		loading = true;
		loadError = null;
		try {
			const res = await client.course.all.$get({ param: { process_id: process.id } });
			if (res.status === 200) items = res.data as Course[];
			else loadError = "Failed to load courses.";
		} catch {
			loadError = "Unable to reach the server.";
		} finally {
			loading = false;
		}
	}

	function statusValue(s: string): "completed" | "in-progress" | "overdue" | "pending" {
		if (s === "Published") return "completed";
		if (s === "Draft") return "in-progress";
		if (s === "Archived") return "overdue";
		return "pending";
	}

	function lessonCount(c: Course): number {
		return c.modules.reduce((sum, m) => sum + m.items.length, 0);
	}

	async function changeStatus(c: Course, status: "Published" | "Archived" | "Draft") {
		actioningId = c.id;
		try {
			const res = await client.course.update.$patch({
				param: { course_id: c.id },
				json: { status },
			});
			if (res.status === 200) {
				items = items.map(i => (i.id === c.id ? res.data : i));
				toast.success({ description: `Course ${status.toLowerCase()}.` });
			} else if (res.status === 404) {
				toast.error({ description: "Course not found." });
			} else {
				toast.error({ description: "Failed to update course." });
			}
		} catch {
			toast.error({ description: "Unable to reach the server." });
		} finally {
			actioningId = null;
		}
	}

	async function duplicate(c: Course) {
		actioningId = c.id;
		try {
			const res = await client.course.create.$post({
				json: {
					title: `${c.title} (copy)`,
					description: c.description,
					processId: process.id,
					thumbnail: c.thumbnail,
					modules: c.modules.map((m, sortOrder) => ({
						title: m.title,
						description: m.description,
						sortOrder,
						items: m.items.map((it, itemSort) => ({
							sortOrder: itemSort,
							type: it.type,
							contentId: it.contentId,
							taskId: it.taskId,
						})),
					})),
				},
			});
			if (res.status === 201) {
				items = [res.data, ...items];
				toast.success({ description: "Course duplicated." });
			} else {
				toast.error({ description: "Failed to duplicate course." });
			}
		} catch {
			toast.error({ description: "Unable to reach the server." });
		} finally {
			actioningId = null;
		}
	}
</script>

<svelte:head>
	<title>Course Builder — {process.name}</title>
</svelte:head>

<div class="px-8 py-10">
	<PageHeader
		title="Course Builder"
		subtitle="Assemble courses from modules and lessons for {process.name}. Drafts stay hidden from trainees until published." />

	<div class="flex items-center justify-between mb-6">
		<p class="text-xs text-on-surface-variant">{items.length} course{items.length === 1 ? "" : "s"}</p>
		<Button onclick={() => (showCreateForm = true)}>Create Course</Button>
	</div>

	{#if loading}
		<div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
			{#each Array(3) as _}
				<div class="h-28 bg-surface-container rounded-md animate-pulse"></div>
			{/each}
		</div>
	{:else if loadError}
		<div class="rounded-md px-5 py-4 text-sm leading-relaxed bg-error-container text-on-error-container">
			{loadError}
		</div>
	{:else if items.length === 0}
		<div class="bg-surface-container rounded-md p-10 text-center">
			<p class="text-sm text-on-surface-variant">
				No courses yet. Build your first course to assemble modules and lessons.
			</p>
		</div>
	{:else}
		<div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
			{#each items as c (c.id)}
				<div class="bg-surface-container border border-outline-variant rounded-md p-5 flex flex-col">
					<div class="flex items-start justify-between gap-3 mb-3">
						<h3 class="font-display text-sm font-semibold text-fg truncate">{c.title}</h3>
						<StatusBadge status={statusValue(c.status)} label={c.status} />
					</div>
					<p class="text-sm text-on-surface-variant line-clamp-2 mb-3 flex-1">
						{c.description ?? "No description."}
					</p>
					<div class="flex items-center gap-3 text-xs text-on-surface-variant mb-4">
						<span>{c.modules.length} module{c.modules.length === 1 ? "" : "s"}</span>
						<span>·</span>
						<span>{lessonCount(c)} lesson{lessonCount(c) === 1 ? "" : "s"}</span>
					</div>
					<div class="flex items-center gap-2 pt-3 border-t border-outline-variant">
						<Button variant="secondary" onclick={() => (editingCourse = c)}>Edit</Button>
						<button
							type="button"
							class="ml-auto text-on-surface-variant hover:text-tertiary cursor-pointer p-1.5 rounded disabled:opacity-40"
							onclick={() => duplicate(c)}
							aria-label="Duplicate course"
							disabled={actioningId === c.id}
						>
							<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
								<rect x="9" y="9" width="13" height="13" rx="2" />
								<path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
							</svg>
						</button>
						{#if c.status !== "Published"}
							<button
								type="button"
								class="text-on-surface-variant hover:text-primary cursor-pointer p-1.5 rounded disabled:opacity-40"
								onclick={() => changeStatus(c, "Published")}
								aria-label="Publish course"
								disabled={actioningId === c.id}
							>
								<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
									<polyline points="5 12 10 17 19 7" />
								</svg>
							</button>
						{/if}
						{#if c.status !== "Archived"}
							<button
								type="button"
								class="text-on-surface-variant hover:text-error cursor-pointer p-1.5 rounded disabled:opacity-40"
								onclick={() => changeStatus(c, "Archived")}
								aria-label="Archive course"
								disabled={actioningId === c.id}
							>
								<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
									<path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2m3 0v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" />
								</svg>
							</button>
						{/if}
					</div>
				</div>
			{/each}
		</div>
	{/if}
</div>

{#if showCreateForm}
	<CourseBuilderForm
		mode="create"
		processId={process.id}
		onClose={() => (showCreateForm = false)}
		onSaved={async () => { await fetchCourses(); }} />
{/if}

{#if editingCourse}
	<CourseBuilderForm
		mode="edit"
		course={editingCourse}
		processId={process.id}
		onClose={() => (editingCourse = null)}
		onSaved={async () => { await fetchCourses(); }} />
{/if}
