<script lang="ts">
	import { onMount } from "svelte";
	import { ArrowRight } from "phosphor-svelte";

	export interface Slide {
		title: string;
		pitch: string;
		href: string;
		cta: string;
		/** Path without extension: `<image>.webp` (2x) and `<image>-1400.webp` (1x). */
		image: string;
		alt: string;
	}

	/**
	 * Product shots with tabs. The active tab's line fills, then the next slide
	 * shows. Hover or focus pauses it; choosing a tab stops it for good.
	 * Reduced motion: no auto-advance, no fade.
	 */
	let { slides }: { slides: Slide[] } = $props();

	let active = $state(0);
	let hovered = $state(false);
	let focused = $state(false);
	let stopped = $state(false);
	// The line starts after hydration, so a slow load can't end it unheard.
	let mounted = $state(false);
	const paused = $derived(hovered || focused);
	const slide = $derived(slides[active]);
	const tabs: HTMLButtonElement[] = [];

	onMount(() => (mounted = true));

	const next = () => (active = (active + 1) % slides.length);

	function choose(i: number) {
		active = i;
		stopped = true;
	}

	function onkeydown(e: KeyboardEvent) {
		const last = slides.length - 1;
		const keys: Record<string, number> = {
			ArrowRight: active === last ? 0 : active + 1,
			ArrowLeft: active === 0 ? last : active - 1,
			Home: 0,
			End: last,
		};
		const to = keys[e.key];
		if (to === undefined) return;
		e.preventDefault();
		choose(to);
		tabs[to]?.focus();
	}
</script>

<div
	class="relative mx-auto mt-8 max-w-6xl px-4 sm:px-6"
	role="region"
	aria-roledescription="carousel"
	aria-label="Product tour"
	onmouseenter={() => (hovered = true)}
	onmouseleave={() => (hovered = false)}
	onfocusin={() => (focused = true)}
	onfocusout={(e) => {
		if (!e.currentTarget.contains(e.relatedTarget as Node | null)) focused = false;
	}}
>
	<div class="mb-3 flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
		<div class="no-scrollbar flex gap-1 overflow-x-auto" role="tablist" aria-label="Features" tabindex="-1" {onkeydown}>
			{#each slides as s, i (s.title)}
				<button
					bind:this={tabs[i]}
					type="button"
					role="tab"
					id="product-tab-{i}"
					aria-selected={i === active}
					aria-controls="product-panel"
					tabindex={i === active ? 0 : -1}
					onclick={() => choose(i)}
					class="relative shrink-0 px-3 pt-1.5 pb-2 text-sm whitespace-nowrap transition-colors {i === active
						? 'text-foreground'
						: 'text-muted-foreground hover:text-foreground'}"
				>
					{s.title}
					<span class="absolute inset-x-3 bottom-0 h-px bg-border"></span>
					{#if i === active && mounted && !stopped}
						<span class="progress absolute bottom-0 left-3 h-px bg-primary" class:paused onanimationend={next}></span>
					{:else if i === active}
						<span class="absolute inset-x-3 bottom-0 h-px bg-primary"></span>
					{/if}
				</button>
			{/each}
		</div>
		<p class="flex items-center gap-3 text-sm text-muted-foreground">
			<span class="hidden sm:inline">{slide.pitch}</span>
			<a href={slide.href} class="inline-flex shrink-0 items-center gap-1 text-foreground hover:text-primary">
				{slide.cta}
				<ArrowRight size={14} />
			</a>
		</p>
	</div>
	<p class="mb-3 text-sm text-muted-foreground sm:hidden">{slide.pitch}</p>

	<div id="product-panel" role="tabpanel" aria-labelledby="product-tab-{active}">
		<a
			href={slide.href}
			class="product-shot group grid overflow-hidden rounded-xl border border-border-strong bg-card p-1.5"
			aria-label={slide.cta}
		>
			{#each slides as s, i (s.title)}
				<img
					src="{s.image}.webp"
					srcset="{s.image}-1400.webp 1400w, {s.image}.webp 2782w"
					sizes="(min-width: 1152px) 1092px, calc(100vw - 2rem)"
					width="2782"
					height="1562"
					alt={s.alt}
					aria-hidden={i !== active}
					loading={i === 0 ? "eager" : "lazy"}
					class="shot col-start-1 row-start-1 block aspect-[16/9] w-full rounded-md object-cover object-top {i ===
					active
						? 'opacity-100'
						: 'opacity-0'}"
				/>
			{/each}
		</a>
	</div>
</div>

<style>
	.shot {
		transition: opacity 0.5s ease;
	}
	.progress {
		right: 0.75rem;
		transform-origin: left;
		animation: fill 7s linear forwards;
	}
	.progress.paused {
		animation-play-state: paused;
	}
	@keyframes fill {
		from {
			transform: scaleX(0);
		}
		to {
			transform: scaleX(1);
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.shot {
			transition: none;
		}
		.progress {
			animation: none;
			transform: scaleX(1);
		}
	}

	.product-shot {
		box-shadow:
			0 0 0 1px color-mix(in srgb, var(--foreground) 3%, transparent),
			0 30px 80px -20px rgb(0 0 0 / 0.5);
		mask-image: linear-gradient(to bottom, black 85%, transparent);
		transition: border-color 0.2s ease;
	}
	.product-shot:hover {
		border-color: color-mix(in srgb, var(--foreground) 20%, transparent);
	}
	:global(:root:not(.dark)) .product-shot {
		box-shadow: 0 30px 80px -30px rgb(0 0 0 / 0.18);
	}
</style>
