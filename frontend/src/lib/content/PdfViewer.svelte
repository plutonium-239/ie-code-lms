<script lang="ts">
	import { assetUrl } from "@/utils";
	import type { PDFDocumentProxy, PDFPageProxy, PageViewport, RenderTask } from "pdfjs-dist";

	interface Props {
		s3Key: string;
		title: string;
	}

	const { s3Key, title }: Props = $props();

	// ── DOM refs ──
	let scrollEl = $state<HTMLDivElement | null>(null);
	let pageWrappers = $state<(HTMLDivElement | null)[]>([]);
	let pageCanvases = $state<(HTMLCanvasElement | null)[]>([]);

	// ── Viewer state ──
	let doc = $state<PDFDocumentProxy | null>(null);
	let numPages = $state(0);
	let currentPage = $state(1);
	let scale = $state(1);
	let fitWidth = $state(true);
	let loading = $state(false);
	let error = $state<string | null>(null);
	let ready = $state(false);

	// Active render tasks per page; cancelled + cleared before any re-render to avoid
	// the "same canvas during multiple render() operations" error.
	const pendingRenders: (RenderTask | null)[] = [];

	// Configure the worker once, then expose the library. The worker is loaded as a resolved
	// URL via Vite's ?url suffix so it bypasses the dep optimizer and isn't broken by cache bumps.
	let pdfjsPromise: Promise<typeof import("pdfjs-dist")> | null = null;
	let workerSrc: string | null = null;
	async function ensureWorker() {
		if (workerSrc) return;
		const workerModule = await import("pdfjs-dist/build/pdf.worker.min.mjs?url");
		workerSrc = workerModule.default;
	}
	function getPdfjs() {
		if (!pdfjsPromise) {
			pdfjsPromise = (async () => {
				const [pdfjs] = await Promise.all([import("pdfjs-dist"), ensureWorker()]);
				pdfjs.GlobalWorkerOptions.workerSrc = workerSrc!;
				return pdfjs;
			})();
		}
		return pdfjsPromise;
	}

	// Compute the fit-width scale for the current container.
	async function computeFitScale(d: PDFDocumentProxy): Promise<number> {
		const containerWidth = (scrollEl?.clientWidth ?? 800) - 32; // minus padding
		const firstPage = await d.getPage(1);
		const base = firstPage.getViewport({ scale: 1 });
		return Math.max(0.25, containerWidth / base.width);
	}

	// Load a PDF document and trigger the first render at fit-width scale.
	async function load(key: string) {
		loading = true;
		error = null;
		try {
			const pdfjs = await getPdfjs();
			const loaded = await pdfjs.getDocument({ url: assetUrl(key) }).promise;
			doc = loaded;
			numPages = loaded.numPages;
			pageWrappers = Array.from({ length: loaded.numPages }, () => null);
			pageCanvases = Array.from({ length: loaded.numPages }, () => null);
			pendingRenders.length = loaded.numPages;
			pendingRenders.fill(null);
			ready = true;
			scale = await computeFitScale(loaded);
			currentPage = 1;
		} catch (err) {
			error = err instanceof Error ? err.message : "Failed to load PDF.";
		} finally {
			loading = false;
		}
	}

	// Cancel all in-flight render tasks.
	function cancelAllRenders() {
		for (let i = 0; i < pendingRenders.length; i++) {
			const task = pendingRenders[i];
			if (task) {
				try {
					task.cancel();
				} catch {
					// already cancelled or finished
				}
				pendingRenders[i] = null;
			}
		}
	}

	// Render a single page to its canvas, storing the task so it can be cancelled.
	async function renderPage(pageNum: number) {
		const d = doc;
		const canvas = pageCanvases[pageNum - 1];
		if (!d || !canvas) return;
		const page: PDFPageProxy = await d.getPage(pageNum);
		const viewport: PageViewport = page.getViewport({ scale });
		canvas.width = Math.floor(viewport.width);
		canvas.height = Math.floor(viewport.height);
		const ctx = canvas.getContext("2d");
		if (!ctx) return;
		const task = page.render({ canvas, canvasContext: ctx, viewport });
		pendingRenders[pageNum - 1] = task;
		try {
			await task.promise;
		} catch (err: unknown) {
			const name = (err as { name?: string })?.name;
			if (name !== "RenderingCancelledException") throw err;
		} finally {
			pendingRenders[pageNum - 1] = null;
		}
	}

	// Re-render every page at the current scale. Cancels anything in flight first.
	async function renderAllPages() {
		if (!doc) return;
		cancelAllRenders();
		for (let p = 1; p <= numPages; p++) {
			void renderPage(p);
		}
	}

	// Load (or reload) the PDF whenever the source changes. Cleans up the previous doc.
	$effect(() => {
		const key = s3Key;
		if (!key) {
			void doc?.loadingTask.destroy();
			doc = null;
			numPages = 0;
			ready = false;
			return;
		}
		void load(key);
		return () => {
			cancelAllRenders();
			void doc?.loadingTask.destroy();
		};
	});

	// Once canvases are mounted (ready) or the scale changes, render all pages.
	$effect(() => {
		if (!ready || numPages === 0) return;
		void renderAllPages();
	});

	// Fit-width: recompute scale on container resize (debounced via rAF).
	let resizeFrame = 0;
	$effect(() => {
		if (!scrollEl || !fitWidth) return;
		const el = scrollEl;
		const ro = new ResizeObserver(() => {
			cancelAnimationFrame(resizeFrame);
			resizeFrame = requestAnimationFrame(async () => {
				if (!doc || !fitWidth) return;
				const next = await computeFitScale(doc);
				if (Math.abs(next - scale) > 0.001) scale = next;
			});
		});
		ro.observe(el);
		return () => {
			cancelAnimationFrame(resizeFrame);
			ro.disconnect();
		};
	});

	// Track the page currently in view via IntersectionObserver on page wrappers.
	$effect(() => {
		if (!ready || pageWrappers.length === 0 || !scrollEl) return;
		const root = scrollEl;
		const io = new IntersectionObserver(
			entries => {
				let best: { page: number; ratio: number } | null = null;
				for (const e of entries) {
					if (!e.isIntersecting) continue;
					const page = Number((e.target as HTMLElement).dataset.page);
					if (!best || e.intersectionRatio > best.ratio) best = { page, ratio: e.intersectionRatio };
				}
				if (best) currentPage = best.page;
			},
			{ root, threshold: [0.25, 0.5, 0.75] },
		);
		for (const el of pageWrappers) if (el) io.observe(el);
		return () => io.disconnect();
	});

	// Toolbar actions.
	function zoomIn() {
		fitWidth = false;
		scale = Math.min(3, scale + 0.25);
	}
	function zoomOut() {
		fitWidth = false;
		scale = Math.max(0.25, scale - 0.25);
	}
	async function toggleFitWidth() {
		fitWidth = !fitWidth;
		if (fitWidth && doc) scale = await computeFitScale(doc);
	}
	function goToPage(p: number) {
		const el = pageWrappers[p - 1];
		if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
	}
	function prevPage() {
		if (currentPage > 1) goToPage(currentPage - 1);
	}
	function nextPage() {
		if (currentPage < numPages) goToPage(currentPage + 1);
	}
	const scalePct = $derived(`${Math.round(scale * 100)}%`);
</script>

<div class="w-full h-full flex flex-col bg-surface-container-lowest relative">
	<!-- : PDF toolbar -->
	<div class="flex items-center justify-between gap-2 px-3 py-2 border-b border-outline-variant bg-surface-container shrink-0">
		<div class="flex items-center gap-1">
			<button type="button" class="pdf-btn" onclick={zoomOut} aria-label="Zoom out" disabled={!ready}>−</button>
			<span class="text-xs text-on-surface-variant tabular-nums w-10 text-center">{scalePct}</span>
			<button type="button" class="pdf-btn" onclick={zoomIn} aria-label="Zoom in" disabled={!ready}>+</button>
			<button
				type="button"
				class="pdf-btn ml-1"
				onclick={toggleFitWidth}
				aria-pressed={fitWidth}
				disabled={!ready}>
				Fit
			</button>
		</div>
		<div class="flex items-center gap-1">
			<button type="button" class="pdf-btn" onclick={prevPage} disabled={!ready || currentPage <= 1}>‹</button>
			<span class="text-xs text-on-surface-variant tabular-nums px-1">
				{currentPage} / {numPages}
			</span>
			<button type="button" class="pdf-btn" onclick={nextPage} disabled={!ready || currentPage >= numPages}>
				›
			</button>
		</div>
		<a href={assetUrl(s3Key)} download class="pdf-btn no-underline" aria-label="Download {title}">
			↓
		</a>
	</div>

	<div bind:this={scrollEl} class="flex-1 overflow-auto px-4 py-4">
		{#if loading}
			<div class="h-full grid place-items-center text-sm text-on-surface-variant">Loading PDF…</div>
		{:else if error}
			<div class="h-full grid place-items-center text-sm text-on-error-container text-center px-6">
				{error}
			</div>
		{:else}
			<div class="flex flex-col items-center gap-3">
				{#each Array.from({ length: numPages }) as _, i (i)}
					<div bind:this={pageWrappers[i]} data-page={i + 1} class="bg-white shadow-md">
						<canvas bind:this={pageCanvases[i]} class="block"></canvas>
					</div>
				{/each}
			</div>
		{/if}
	</div>
</div>

<style>
	.pdf-btn {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-width: 1.75rem;
		height: 1.75rem;
		padding: 0 0.4rem;
		font-size: 0.875rem;
		font-weight: 600;
		color: var(--color-on-surface, #1d1b20);
		background: transparent;
		border: 1px solid var(--color-outline-variant, #cac4d0);
		border-radius: 0.375rem;
		cursor: pointer;
		line-height: 1;
		transition: background-color 0.1s;
	}
	.pdf-btn:hover:not(:disabled) {
		background: var(--color-surface-container-high, #ece6f0);
	}
	.pdf-btn:disabled {
		opacity: 0.4;
		cursor: not-allowed;
	}
</style>