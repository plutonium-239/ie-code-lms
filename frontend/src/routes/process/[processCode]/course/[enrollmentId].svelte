<script lang="ts">
	import Button from "@/lib/components/Button.svelte";
	import { getProcessContext } from "@/lib/process/ProcessContext.svelte";
	import { client } from "@/api/api-client";
	import { getAuth } from "@/stores/auth.svelte";
	import { navigate, p, route, searchParams } from "@/stores/router";
	import type {
	    CourseSchema,
	    enrollmentProgressResponseSchema,
	    EnrollmentItemProgressSchema,
	    EnrollmentSchema,
	    ItemSchema,
	    ModuleSchema,
	} from "@lms/shared/spec/course.spec";
	import type { z } from "zod";

	type ItemProgress = z.infer<typeof EnrollmentItemProgressSchema>;
	type Item = z.infer<typeof ItemSchema> & { progress?: ItemProgress | null };
	type Module = z.infer<typeof ModuleSchema> & { items: Item[] };
	type Enrollment = z.infer<typeof EnrollmentSchema>;
	type Course = z.infer<typeof CourseSchema>;
	type ProgressResponse = z.infer<typeof enrollmentProgressResponseSchema>;

	const auth = getAuth();
	const ctx = getProcessContext();
	const process = $derived(ctx.process()!);
	const enrollmentId = route.params.enrollmentId!;

	// Course + progress data. `activeItemId` tracks the currently-selected item; `expandedModules` tracks which module accordions are open. `starting`/`submitting`/`actionError`/`completionMessage` reflect item action state.
	let course = $state<Course | null>(null);
	let progressData = $state<ProgressResponse | null>(null);
	let activeItemId = $state<string | null>(null);
	let loading = $state(true);
	let loadError = $state<string | null>(null);
	let expandedModules = $state<Set<string>>(new Set());
	let starting = $state(false);
	let submitting = $state(false);
	let actionError = $state<string | null>(null);
	let completionMessage = $state<string | null>(null);

	// Initial course + progress load on mount
	$effect(() => {
		void fetchData();
	});

	// Fetch enrollment progress and course details in parallel, then auto-select and auto-expand the first item
	async function fetchData() {
		loading = true;
		loadError = null;
		try {
			const [progressRes, enrollmentInfo] = await Promise.all([
				client.course.progress.$get({ param: { enrollment_id: enrollmentId } }),
				getEnrollmentCourse(),
			]);

			if (progressRes.status === 200) {
				progressData = progressRes.data as ProgressResponse;
			}

			course = enrollmentInfo;

			// Auto-select first available item
			if (progressData && progressData.modules.length > 0) {
				const firstModule = progressData.modules[0];
				expandedModules.add(firstModule.id);
				expandedModules = new Set(expandedModules);
				const firstItem = firstModule.items[0];
				if (firstItem) activeItemId = firstItem.id;
			}
		} catch {
			loadError = "Failed to load course.";
		} finally {
			loading = false;
		}
	}

	// Resolve the Course entity for this enrollment: lazily fetch progress if missing, then read courseId from it and fetch the course record
	async function getEnrollmentCourse(): Promise<Course | null> {
		if (!progressData) {
			const progressRes = await client.course.progress.$get({
				param: { enrollment_id: enrollmentId },
			});
			if (progressRes.status === 200) {
				progressData = progressRes.data as ProgressResponse;
			}
		}
		const courseId = progressData?.enrollment.courseId;
		if (!courseId) return null;
		const res = await client.course.$get({ param: { course_id: courseId } });
		return res.status === 200 ? (res.data as Course) : null;
	}

	// The item currently selected in the sidebar player, resolved from the flat item list
	const activeItem = $derived(
		progressData?.modules
			.flatMap(m => m.items)
			.find(i => i.id === activeItemId) ?? null,
	);

	// Expand/collapse a module accordion; reassigns the Set to trigger reactivity
	function toggleModule(id: string) {
		if (expandedModules.has(id)) {
			expandedModules.delete(id);
		} else {
			expandedModules.add(id);
		}
		expandedModules = new Set(expandedModules);
	}

	// Progress status for an item, falling back to "Locked" when no progress record exists yet
	function itemStatus(item: Item): string {
		return item.progress?.status ?? "Locked";
	}

	// Whether an item is locked (has no progress and can't be started yet)
	function isLocked(item: Item): boolean {
		return itemStatus(item) === "Locked";
	}

	// Start an item via the progress API, then reload to reflect the new In Progress state
	async function startItem(item: Item) {
		if (isLocked(item) || starting) return;
		starting = true;
		actionError = null;
		try {
			const res = await client.course.progress.start.$patch({
				param: { enrollment_id: enrollmentId, item_id: item.id },
			});
			if (res.status === 200) {
				await fetchData();
			} else if (res.status === 422) {
				actionError = (res.data as { message: string })?.message ?? "Cannot start this item.";
			}
		} catch {
			actionError = "Unable to reach the server.";
		} finally {
			starting = false;
		}
	}

	// Submit an item for completion via the progress API, then reload and surface a success message
	async function submitItem(item: Item) {
		if (submitting) return;
		submitting = true;
		actionError = null;
		try {
			const res = await client.course.progress.submit.$patch({
				param: { enrollment_id: enrollmentId, item_id: item.id },
				json: {},
			});
			if (res.status === 200) {
				await fetchData();
				completionMessage = "Item completed successfully.";
			} else if (res.status === 422) {
				actionError = (res.data as { message: string })?.message ?? "Cannot submit this item.";
			}
		} catch {
			actionError = "Unable to reach the server.";
		} finally {
			submitting = false;
		}
	}

	// Overall progress stats
	const allItems = $derived(progressData?.modules.flatMap(m => m.items) ?? []);
	const totalItems = $derived(allItems.length);
	const completedItems = $derived(allItems.filter(i => itemStatus(i) === "Completed").length);
	const inProgressItems = $derived(allItems.filter(i => itemStatus(i) === "In Progress").length);
	const notStartedItems = $derived(totalItems - completedItems - inProgressItems);
	const completionPct = $derived(totalItems > 0 ? Math.round((completedItems / totalItems) * 100) : 0);

	const isCourseComplete = $derived(totalItems > 0 && completedItems === totalItems);

	function formatDuration(min?: number): string {
		if (!min) return "";
		if (min < 60) return `${min} min`;
		return `${Math.floor(min / 60)}h ${min % 60}m`;
	}
</script>

<div class="flex h-screen">
	<!-- Left: module/item sidebar (within the player, separate from persistent nav) -->
	<aside class="w-[300px] shrink-0 bg-surface-dim border-r border-outline-variant overflow-y-auto">
		<div class="px-5 py-5 border-b border-outline-variant">
			<h2 class="font-display text-base font-bold text-fg truncate">{course?.title ?? "Course"}</h2>
			<p class="text-xs text-on-surface-variant mt-1">
				{course?.modules.length ?? 0} modules · {totalItems} items
			</p>
		</div>

		<!-- Overall progress -->
		<div class="px-5 py-4 border-b border-outline-variant">
			<div class="flex items-center justify-between mb-2">
				<span class="text-xs font-semibold text-on-surface-variant">Progress</span>
				<span class="text-xs font-semibold text-fg">{completionPct}%</span>
			</div>
			<div class="flex h-1.5 rounded-full overflow-hidden bg-surface-container-high">
				<div class="h-full bg-primary" style="width: {completionPct}%"></div>
			</div>
			<p class="text-xs text-on-surface-variant mt-1.5">{completedItems} of {totalItems} items completed</p>
		</div>

		<!-- Modules -->
		<div class="py-2">
			{#each progressData?.modules ?? [] as mod}
				<div class="mb-1">
					<button
						class="w-full flex items-center justify-between px-4 py-2.5 text-left hover:bg-surface-container cursor-pointer transition-colors"
						onclick={() => toggleModule(mod.id)}
					>
						<div class="min-w-0">
							<p class="text-sm font-semibold text-fg truncate">
								{mod.sortOrder}. {mod.title}
							</p>
							<p class="text-xs text-on-surface-variant">
								{mod.items.filter(i => itemStatus(i) === "Completed").length}/{mod.items.length} done
							</p>
						</div>
						<svg
							class="w-4 h-4 text-on-surface-variant transition-transform {expandedModules.has(mod.id)
								? "rotate-90"
								: ""}"
							viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
							<path d="m9 18 6-6-6-6" />
						</svg>
					</button>

					{#if expandedModules.has(mod.id)}
						<div class="pb-1">
							{#each mod.items as item}
								<button
									class="w-full flex items-center gap-2.5 px-4 py-2 text-left text-sm hover:bg-surface-container cursor-pointer transition-colors {activeItemId ===
									item.id
										? "bg-surface-container text-fg"
										: "text-on-surface-variant"}"
									onclick={() => !isLocked(item) && (activeItemId = item.id)}
									disabled={isLocked(item)}
								>
									{#if itemStatus(item) === "Completed"}
										<svg class="w-4 h-4 text-primary shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
											<path d="M20 6 9 17l-5-5" />
										</svg>
									{:else if itemStatus(item) === "In Progress"}
										<div class="w-4 h-4 rounded-full border-2 border-tertiary shrink-0"></div>
									{:else if isLocked(item)}
										<svg class="w-4 h-4 text-outline shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
											<rect x="5" y="11" width="14" height="10" rx="2" />
											<path d="M8 11V7a4 4 0 0 1 8 0v4" />
										</svg>
									{:else}
										<div class="w-4 h-4 rounded-full border-2 border-outline-variant shrink-0"></div>
									{/if}
									<span class="truncate">{item.type}</span>
								</button>
							{/each}
						</div>
					{/if}
				</div>
			{/each}
		</div>
	</aside>

	<!-- Right: active item content -->
	<div class="flex-1 overflow-y-auto">
		<div class="px-8 py-10">
			{#if loading}
				<div class="animate-pulse">
					<div class="h-6 bg-surface-container-high rounded w-1/3 mb-4"></div>
					<div class="h-4 bg-surface-container-high rounded w-1/2 mb-8"></div>
					<div class="h-32 bg-surface-container-high rounded mb-4"></div>
				</div>
			{:else if loadError}
				<div class="rounded-md px-5 py-4 text-sm leading-relaxed bg-error-container text-on-error-container">
					{loadError}
				</div>
			{:else if isCourseComplete}
				<!-- Completion screen -->
				<div class="text-center py-20">
					<div class="w-16 h-16 mx-auto bg-primary rounded-full grid place-items-center mb-6">
						<svg class="w-8 h-8 text-on-primary" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
							<path d="M20 6 9 17l-5-5" />
						</svg>
					</div>
					<h2 class="font-display text-2xl font-extrabold text-fg mb-3">Course Complete!</h2>
					<p class="text-sm text-on-surface-variant mb-6">
						You've completed all {totalItems} items across {course?.modules.length ?? 0} modules in "{course?.title}".
					</p>
					<a
						href={p("/process/:processCode/courses", { params: { processCode: process.code } })}
						class="text-sm text-primary hover:underline no-underline"
					>
						Back to Courses
					</a>
				</div>
			{:else if !activeItem}
				<div class="text-center py-20">
					<p class="text-sm text-on-surface-variant">Select an item from the curriculum to begin.</p>
				</div>
			{:else}
				<!-- Item header -->
				<div class="mb-6">
					<h2 class="font-display text-xl font-bold text-fg mb-2">
						{activeItem.type === "Content" ? "Content" : "Quiz"}
					</h2>
					{#if actionError}
						<div class="rounded-md px-5 py-3 text-sm leading-relaxed bg-error-container text-on-error-container mb-4" role="alert">
							{actionError}
						</div>
					{/if}
					{#if completionMessage}
						<div class="rounded-md px-5 py-3 text-sm leading-relaxed bg-primary-container text-on-primary-container mb-4" role="status">
							{completionMessage}
						</div>
					{/if}
				</div>

				{#if isLocked(activeItem)}
					<div class="bg-surface-container rounded-md p-8 text-center">
						<svg class="w-10 h-10 mx-auto text-outline mb-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
							<rect x="5" y="11" width="14" height="10" rx="2" />
							<path d="M8 11V7a4 4 0 0 1 8 0v4" />
						</svg>
						<p class="text-sm text-on-surface-variant">
							This item is locked. Complete the previous item to unlock it.
						</p>
					</div>
				{:else if activeItem.type === "Content"}
					<!-- Content item -->
					<div class="bg-surface-container rounded-md p-6">
						<p class="text-sm text-on-surface-variant mb-4">
							Content ID: {activeItem.contentId}
						</p>
						<p class="text-sm text-on-surface-variant mb-6">
							Content details will be loaded here once the content fetch endpoint is available.
						</p>

						{#if itemStatus(activeItem) === "In Progress"}
							<Button onclick={() => submitItem(activeItem)} disabled={submitting}>
								{submitting ? "Marking complete…" : "Mark as Complete"}
							</Button>
						{:else if itemStatus(activeItem) === "Pending" || itemStatus(activeItem) === "Completed"}
							{#if itemStatus(activeItem) !== "Completed"}
								<Button onclick={() => startItem(activeItem)} disabled={starting}>
									{starting ? "Starting…" : "Start"}
								</Button>
							{:else}
								<p class="text-sm text-primary font-semibold">Completed ✓</p>
							{/if}
						{/if}
					</div>
				{:else}
					<!-- Quiz item -->
					<div class="bg-surface-container rounded-md p-6">
						<p class="text-sm text-on-surface-variant mb-4">
							Quiz details will be loaded here once the question fetch endpoint is available.
						</p>
						<p class="text-xs text-on-surface-variant mb-6">
							Task ID: {activeItem.taskId}
						</p>

						{#if itemStatus(activeItem) === "Pending"}
							<Button onclick={() => startItem(activeItem)} disabled={starting}>
								{starting ? "Starting…" : "Start Quiz"}
							</Button>
						{:else if itemStatus(activeItem) === "In Progress"}
							<p class="text-sm text-on-surface-variant mb-4">Quiz in progress.</p>
							<Button onclick={() => submitItem(activeItem)} disabled={submitting}>
								{submitting ? "Submitting…" : "Submit Quiz"}
							</Button>
						{:else if itemStatus(activeItem) === "Completed"}
							{#if activeItem.progress}
								<div class="mb-4">
									<p class="text-sm text-fg font-semibold mb-1">
										Score: {activeItem.progress.percentageScore ?? 0}%
									</p>
									<p class="text-sm text-on-surface-variant">
										{activeItem.progress.qualified ? "Passed" : "Failed"} · Attempt {activeItem.progress.attempt}
									</p>
								</div>
							{/if}
						{:else if itemStatus(activeItem) === "Failed"}
							<p class="text-sm text-error mb-4">Quiz not passed.</p>
							<Button onclick={() => startItem(activeItem)} disabled={starting}>
								{starting ? "Starting…" : "Retake Quiz"}
							</Button>
						{/if}
					</div>
				{/if}
			{/if}
		</div>
	</div>
</div>
