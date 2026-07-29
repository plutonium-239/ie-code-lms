<script lang="ts">
	import Button from "@/lib/components/Button.svelte";
	import SegmentedControl from "@/lib/components/SegmentedControl.svelte";
	import SegmentedControlOption from "@/lib/components/SegmentedControlOption.svelte";
	import TextInput from "@/lib/components/TextInput.svelte";
	import { client } from "@/api/api-client";
	import { toast } from "@/lib/toast/toast.svelte";
	import { z as zMini } from "zod/mini";
	import { untrack } from "svelte";
	import type { CourseSchema } from "@lms/shared/spec/course.spec";
	import type { ContentSchema } from "@lms/shared/spec/content.spec";
	import type { TaskSchema } from "@lms/shared/spec/task.spec";
	import type { z } from "zod";
	import { assignmentTypeValues } from "@lms/shared/enums";

	type Course = z.infer<typeof CourseSchema>;
	type Content = z.infer<typeof ContentSchema>;
	type Task = z.infer<typeof TaskSchema>;
	type ItemType = (typeof assignmentTypeValues)[number];

	// Draft structures for the builder (no IDs until saved; sortOrder derived from array index)
	type ItemDraft = {
		type: ItemType;
		contentId?: string;
		taskId?: string;
		search: string;
	};
	type ModuleDraft = {
		title: string;
		description: string;
		items: ItemDraft[];
	};

	type Props = {
		mode: "create" | "edit";
		course?: Course;
		processId: string;
		onClose: () => void;
		onSaved: () => Promise<void>;
	};

	let { mode, course, processId, onClose, onSaved }: Props = $props();

	// Builder step: 1 = details, 2 = modules, 3 = review
	let step = $state<1 | 2 | 3>(1);

	// Course-level form values
	let form = $state({
		title: "",
		description: "",
		thumbnail: "",
	});

	// Per-module drafts
	let modules = $state<ModuleDraft[]>([]);

	// Which lesson row's picker dropdown is currently open (index pair, or null)
	let pickerOpenIndex = $state<string | null>(null);

	// Per-field validity flag (synced from TextInput via bind:invalid)
	let titleInvalid = $state(false);

	let submitting = $state(false);

	// Published pools for the lesson picker
	let publishedContent = $state<Content[]>([]);
	let publishedTasks = $state<Task[]>([]);
	let pickerLoading = $state(false);

	// Per-field zod mini schema (front-end validation only)
	const titleSchema = zMini.string().check(zMini.trim(), zMini.minLength(1, "Title is required."));

	// Step 1 validity: title present
	const step1Valid = $derived(!titleInvalid);

	// Step 2 validity: each module needs a title + ≥1 lesson; each lesson needs a referenced material
	const step2Error = $derived.by(() => {
		const validModules = modules.filter(m => m.title.trim() || m.items.length > 0);
		if (validModules.length === 0) return "Add at least one module.";
		for (const m of validModules) {
			if (!m.title.trim()) return "Every module needs a title.";
			if (m.items.length === 0) return "Every module needs at least one lesson.";
			for (const it of m.items) {
				if (!selectedItemTitle(it)) return "Every lesson needs a referenced material.";
			}
		}
		return null;
	});
	const step2Valid = $derived(step2Error === null);

	// Counts for the review + preview panels
	const moduleCount = $derived(modules.filter(m => m.title.trim() || m.items.length > 0).length);
	const lessonCount = $derived(
		modules.reduce((sum, m) => sum + m.items.filter(it => selectedItemTitle(it)).length, 0),
	);

	// Resolve the display title for a lesson's currently-referenced material (null if none / mismatched type)
	function selectedItemTitle(item: ItemDraft): string | null {
		if (item.type === "Content" && item.contentId) {
			return publishedContent.find(c => c.id === item.contentId)?.title ?? null;
		}
		if (item.type === "Task" && item.taskId) {
			return publishedTasks.find(t => t.id === item.taskId)?.title ?? null;
		}
		return null;
	}

	// Picker results for a lesson's current search + type
	function pickerMatches(item: ItemDraft): { id: string; title: string }[] {
		const pool = item.type === "Content"
			? publishedContent.map(c => ({ id: c.id, title: c.title }))
			: publishedTasks.map(t => ({ id: t.id, title: t.title }));
		const q = item.search.trim().toLowerCase();
		return q ? pool.filter(p => p.title.toLowerCase().includes(q)) : pool;
	}

	async function fetchPickerData() {
		pickerLoading = true;
		try {
			const [contentRes, taskRes] = await Promise.all([
				client.content.process.$get({
					param: { process_id: processId },
					query: { status: "Published", limit: 9999 },
				}),
				client.task.process.$get({
					param: { process_id: processId },
					query: { status: "Published", limit: 9999 },
				}),
			]);
			if (contentRes.status === 200) publishedContent = contentRes.data as Content[];
			if (taskRes.status === 200) publishedTasks = taskRes.data as Task[];
		} catch {
			// Picker lists stay empty
		} finally {
			pickerLoading = false;
		}
	}

	async function checkTitleAvailability(): Promise<boolean> {
		if (!form.title.trim()) return true;
		const res = await client.course.checkTitle.$get({
			param: { process_id: processId },
			query: { query: form.title.trim() },
		});
		if (res.status === 200) return res.data.available;
		return true;
	}

	function buildModulesPayload() {
		return modules
			.filter(m => m.title.trim() || m.items.length > 0)
			.map((m, sortOrder) => ({
				title: m.title.trim(),
				description: m.description.trim() || undefined,
				sortOrder,
				items: m.items
					.filter(it => selectedItemTitle(it))
					.map((it, itemSort) => ({
						sortOrder: itemSort,
						type: it.type,
						contentId: it.type === "Content" ? it.contentId : undefined,
						taskId: it.type === "Task" ? it.taskId : undefined,
					})),
			}));
	}

	async function handleSubmit() {
		if (!step1Valid || !step2Valid) {
			step = 1;
			return;
		}
		submitting = true;
		try {
			if (mode === "create") {
				const available = await checkTitleAvailability();
				if (!available) {
					titleInvalid = true;
					step = 1;
					return;
				}
				const res = await client.course.create.$post({
					json: {
						title: form.title.trim(),
						description: form.description.trim() || undefined,
						processId,
						thumbnail: form.thumbnail.trim() || undefined,
						modules: buildModulesPayload(),
					},
				});
				if (res.status === 201) {
					toast.success({ description: "Course created." });
					onClose();
					await onSaved();
				} else {
					toast.error({ description: (res.data as { message?: string })?.message ?? "Failed to create course." });
				}
			} else {
				if (!course) return;
				const res = await client.course.update.$patch({
					param: { course_id: course.id },
					json: {
						title: form.title.trim(),
						description: form.description.trim() || undefined,
						thumbnail: form.thumbnail.trim() || undefined,
						modules: buildModulesPayload(),
					},
				});
				if (res.status === 200) {
					toast.success({ description: "Course updated." });
					onClose();
					await onSaved();
				} else if (res.status === 404) {
					toast.error({ description: "Course not found." });
				} else {
					toast.error({ description: (res.data as { message?: string })?.message ?? "Failed to update course." });
				}
			}
		} catch (err) {
			toast.error({ description: err instanceof Error ? err.message : "Unable to reach the server." });
		} finally {
			submitting = false;
		}
	}

	// Initialise from the course prop (edit) or defaults (create) on mount — parent owns the {#if}.
	untrack(() => {
		if (mode === "edit" && course) {
			form.title = course.title;
			form.description = course.description ?? "";
			form.thumbnail = course.thumbnail ?? "";
			modules = course.modules.length
				? course.modules.map(m => ({
						title: m.title,
						description: m.description ?? "",
						items: m.items.map(i => ({
							type: i.type,
							contentId: i.contentId,
							taskId: i.taskId,
							search: "",
						})),
					}))
				: [{ title: "", description: "", items: [] }];
		} else {
			modules = [{ title: "", description: "", items: [] }];
		}
	});
	void fetchPickerData();
</script>

<div
	class="fixed inset-0 z-50 bg-black/60 flex items-center justify-center px-4"
	onclick={onClose}
	onkeydown={e => { if (e.key === "Escape") onClose() }}
	role="presentation"
>
	<div
		class="w-full max-w-5xl max-h-[90vh] overflow-hidden bg-surface-container border border-outline-variant rounded-md flex flex-col"
		onclick={e => e.stopPropagation()}
		onkeydown={() => {}}
		role="dialog"
		aria-modal="true"
		aria-labelledby={mode === "create" ? "create-course-title" : "edit-course-title"}
		tabindex="-1"
	>
		<!-- : Builder header: title + step indicator -->
		<div class="flex items-center justify-between px-6 py-4 border-b border-outline-variant shrink-0">
			<div>
				<h3
					id={mode === "create" ? "create-course-title" : "edit-course-title"}
					class="font-display text-lg font-bold text-fg"
				>
					{mode === "create" ? "Create Course" : "Edit Course"}
				</h3>
				<p class="text-xs text-on-surface-variant mt-0.5">Step {step} of 3 — {step === 1 ? "details" : step === 2 ? "modules" : "review"}</p>
			</div>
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

		<div class="flex flex-1 min-h-0">
			<!-- : Builder body (current step) -->
			<div class="flex-1 overflow-y-auto p-6">
				{#if step === 2 && step2Error}
					<div
						class="mb-4 rounded-md px-4 py-3 text-xs leading-relaxed bg-error-container text-on-error-container"
						role="status"
					>
						{step2Error}
					</div>
				{/if}

				{#if step === 1}
					<!-- : Step 1 — course info -->
					<div class="space-y-4">
						<div>
							<TextInput
								id="course-title"
								label="Title"
								placeholder="e.g. Onboarding 101"
								required
								bind:value={form.title}
								schema={titleSchema}
								bind:invalid={titleInvalid} />
						</div>
						<div>
							<label for="course-description" class="block text-sm font-semibold text-on-surface-variant mb-1.5">
								Description
							</label>
							<textarea
								id="course-description"
								class="w-full text-sm font-body text-on-surface bg-surface-container-lowest border border-outline-variant rounded-md py-2.5 px-3 placeholder:text-on-surface-variant focus:outline-2 focus:outline-primary focus:border-primary transition-[border-color,box-shadow] duration-100 min-h-[80px] resize-y"
								placeholder="What this course covers"
								bind:value={form.description}></textarea>
						</div>
						<div>
							<TextInput
								id="course-thumbnail"
								label="Thumbnail URL"
								placeholder="https://…"
								bind:value={form.thumbnail} />
						</div>
					</div>
				{:else if step === 2}
					<!-- : Step 2 — modules & lessons -->
					<div class="space-y-4">
						{#each modules as m, mi (mi)}
							<div class="rounded-md border border-outline-variant p-4 bg-surface-container-low/40">
								<div class="flex items-center gap-2 mb-3">
									<span class="text-xs font-bold text-on-surface-variant w-6 text-right">{mi + 1}</span>
									<input
										class="flex-1 h-9 text-sm font-semibold text-fg bg-transparent border-b border-outline-variant focus:border-primary focus:outline-none placeholder:text-on-surface-variant"
										placeholder="Module title"
										bind:value={modules[mi].title} />
									<button
										type="button"
										class="text-on-surface-variant hover:text-primary cursor-pointer p-1 disabled:opacity-30"
										onclick={() => {
											const t = mi - 1;
											if (t >= 0) { const tmp = modules[mi]; modules[mi] = modules[t]; modules[t] = tmp; }
										}}
										disabled={mi === 0}
										aria-label="Move module up"
									>
										<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
											<polyline points="18 15 12 9 6 15" />
										</svg>
									</button>
									<button
										type="button"
										class="text-on-surface-variant hover:text-primary cursor-pointer p-1 disabled:opacity-30"
										onclick={() => {
											const t = mi + 1;
											if (t < modules.length) { const tmp = modules[mi]; modules[mi] = modules[t]; modules[t] = tmp; }
										}}
										disabled={mi === modules.length - 1}
										aria-label="Move module down"
									>
										<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
											<polyline points="6 9 12 15 18 9" />
										</svg>
									</button>
									<button
										type="button"
										class="text-on-surface-variant hover:text-error cursor-pointer p-1"
										onclick={() => {
											modules.splice(mi, 1);
											if (modules.length === 0) modules.push({ title: "", description: "", items: [] });
										}}
										aria-label="Remove module"
									>
										<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
											<path d="M18 6 6 18M6 6l12 12" />
										</svg>
									</button>
								</div>

								<!-- : Module lessons -->
								<div class="space-y-2 mb-3">
									{#each m.items as it, ii (ii)}
										{@const sel = selectedItemTitle(it)}
										{@const key = `${mi}-${ii}`}
										<div class="flex items-start gap-2">
											<span class="text-xs text-on-surface-variant w-5 text-right pt-2.5">{ii + 1}</span>
											<div class="flex-1 min-w-0">
												<div class="flex items-center gap-2">
													<SegmentedControl bind:value={it.type} ariaLabel="Lesson type">
														{#each assignmentTypeValues as t}
															<SegmentedControlOption value={t} label={t} />
														{/each}
													</SegmentedControl>
													<button
														type="button"
														class="text-on-surface-variant hover:text-primary cursor-pointer p-1 disabled:opacity-30"
														onclick={() => {
															const t = ii - 1;
															if (t >= 0) { const tmp = modules[mi].items[ii]; modules[mi].items[ii] = modules[mi].items[t]; modules[mi].items[t] = tmp; }
														}}
														disabled={ii === 0}
														aria-label="Move lesson up"
													>
														<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
															<polyline points="18 15 12 9 6 15" />
														</svg>
													</button>
													<button
														type="button"
														class="text-on-surface-variant hover:text-primary cursor-pointer p-1 disabled:opacity-30"
														onclick={() => {
															const t = ii + 1;
															if (t < modules[mi].items.length) { const tmp = modules[mi].items[ii]; modules[mi].items[ii] = modules[mi].items[t]; modules[mi].items[t] = tmp; }
														}}
														disabled={ii === m.items.length - 1}
														aria-label="Move lesson down"
													>
														<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
															<polyline points="6 9 12 15 18 9" />
														</svg>
													</button>
													<button
														type="button"
														class="text-on-surface-variant hover:text-error cursor-pointer p-1"
														onclick={() => modules[mi].items.splice(ii, 1)}
														aria-label="Remove lesson"
													>
														<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
															<path d="M18 6 6 18M6 6l12 12" />
														</svg>
													</button>
												</div>

												{#if sel}
													<button
														type="button"
														class="mt-1.5 w-full text-left text-sm text-on-surface bg-surface-container-lowest border border-outline-variant rounded-md px-3 py-2 hover:border-primary"
														onclick={() => {
															it.search = "";
															pickerOpenIndex = key;
														}}
													>
														{sel}
														<span class="text-xs text-on-surface-variant ml-2">· change</span>
													</button>
												{:else}
													<div class="relative mt-1.5">
														<input
															type="search"
															class="w-full h-9 text-sm font-body text-on-surface bg-surface-container-lowest border border-outline-variant rounded-md py-2 px-3 placeholder:text-on-surface-variant focus:outline-2 focus:outline-primary"
															placeholder={"Search published " + (it.type === "Content" ? "content" : "tasks") + "…"}
															bind:value={it.search}
															onfocus={() => (pickerOpenIndex = key)}
															onblur={() => { if (pickerOpenIndex === key) pickerOpenIndex = null; }} />
														{#if pickerOpenIndex === key}
															<div class="absolute z-10 mt-1 w-full max-h-48 overflow-y-auto bg-surface-container-lowest border border-outline-variant rounded-md shadow-lg">
																{#if pickerLoading}
																	<p class="px-3 py-2 text-xs text-on-surface-variant">Loading…</p>
																{:else if pickerMatches(it).length === 0}
																	<p class="px-3 py-2 text-xs text-on-surface-variant">No matches.</p>
																{:else}
																	{#each pickerMatches(it) as p (p.id)}
																		<button
																			type="button"
																			class="block w-full text-left px-3 py-2 text-sm text-on-surface hover:bg-surface-container-high cursor-pointer"
																			onmousedown={(e) => {
																				e.preventDefault();
																				if (it.type === "Content") it.contentId = p.id;
																				else it.taskId = p.id;
																				it.search = "";
																				pickerOpenIndex = null;
																			}}
																		>
																			{p.title}
																		</button>
																	{/each}
																{/if}
															</div>
														{/if}
													</div>
												{/if}
											</div>
										</div>
									{/each}
									<button
										type="button"
										class="text-sm text-primary hover:underline no-underline cursor-pointer"
										onclick={() => modules[mi].items.push({ type: "Content", search: "" })}
									>
										+ Add lesson
									</button>
								</div>
							</div>
						{/each}

						<Button variant="secondary" onclick={() => modules.push({ title: "", description: "", items: [] })}>+ Add module</Button>
					</div>
				{:else}
					<!-- : Step 3 — review -->
					<div class="space-y-4">
						<div class="rounded-md border border-outline-variant p-4">
							<h4 class="font-display text-base font-semibold text-fg mb-1">{form.title || "Untitled course"}</h4>
							{#if form.description}<p class="text-sm text-on-surface-variant mb-2">{form.description}</p>{/if}
							<p class="text-xs text-on-surface-variant">
								{moduleCount} module{moduleCount === 1 ? "" : "s"} · {lessonCount} lesson{lessonCount === 1 ? "" : "s"}
							</p>
						</div>
						{#each modules.filter(m => m.title.trim() || m.items.length > 0) as m, mi (mi)}
							<div class="rounded-md border border-outline-variant p-4">
								<p class="text-sm font-semibold text-fg mb-2">{mi + 1}. {m.title}</p>
								<ol class="space-y-1 ml-4">
									{#each m.items.filter(it => selectedItemTitle(it)) as it, ii (ii)}
										<li class="text-sm text-on-surface-variant">
											<span class="font-semibold text-on-surface">{ii + 1}.</span>
											[{it.type}] {selectedItemTitle(it)}
										</li>
									{/each}
								</ol>
							</div>
						{/each}
					</div>
				{/if}
			</div>

			<!-- : Running preview (always visible) -->
			<aside class="w-72 shrink-0 border-l border-outline-variant bg-surface-container-low/40 overflow-y-auto p-4 hidden lg:block">
				<p class="text-xs font-semibold uppercase tracking-wider text-on-surface-variant mb-3">Preview</p>
				<div class="rounded-md border border-outline-variant p-3 mb-4">
					<p class="font-display text-sm font-bold text-fg line-clamp-2">{form.title || "Untitled course"}</p>
					{#if form.description}
						<p class="text-xs text-on-surface-variant line-clamp-3 mt-1">{form.description}</p>
					{/if}
				</div>
				{#each modules as m, mi (mi)}
					{#if m.title.trim() || m.items.length > 0}
						<div class="mb-3">
							<p class="text-xs font-semibold text-fg truncate">{mi + 1}. {m.title || "Untitled module"}</p>
							<ul class="ml-3 mt-1 space-y-0.5">
								{#each m.items as it, ii (ii)}
									{#if selectedItemTitle(it)}
										<li class="text-xs text-on-surface-variant truncate">
											<span class="text-on-surface-variant/70">{ii + 1}.</span> {selectedItemTitle(it)}
										</li>
									{/if}
								{/each}
							</ul>
						</div>
					{/if}
				{/each}
			</aside>
		</div>

		<!-- : Footer: step nav -->
		<div class="flex items-center justify-between gap-3 px-6 py-4 border-t border-outline-variant shrink-0">
			<Button type="button" variant="ghost" onclick={() => { if (step > 1) step = (step - 1) as 1 | 2 | 3; }} disabled={step === 1}>← Back</Button>
			<div class="flex items-center gap-3">
				{#if step < 3}
					<Button
						type="button"
						onclick={() => { if (step < 3) step = (step + 1) as 1 | 2 | 3; }}
						disabled={step === 1 ? !step1Valid : !step2Valid}
					>
						Next
					</Button>
				{:else}
					<Button type="button" onclick={handleSubmit} disabled={submitting || !step1Valid || !step2Valid}>
						{submitting ? "Saving…" : mode === "create" ? "Create Course" : "Save Changes"}
					</Button>
				{/if}
			</div>
		</div>
	</div>
</div>
