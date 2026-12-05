<script lang="ts">
	import { ArrowRight } from "phosphor-svelte";

	export interface Slide {
		title: string;
		pitch: string;
		href: string;
		cta: string;
		image: string;
		alt: string;
	}

	/**
	 * Product shots with tabs. The active tab's line fills, then the next slide
	 * shows; hover or focus pauses it. Reduced motion: no auto-advance, no fade.
	 */
	let { slides }: { slides: Slide[] } = $props();

	let active = $state(0);
	let paused = $state(false);
	const slide = $derived(slides[active]);

	const next = () => (active = (active + 1) % slides.length);
</script>

<div
	class="relative mx-auto mt-8 max-w-6xl px-4 sm:px-6"
	role="region"
	aria-roledescription="carousel"
	aria-label="Product tour"
	onmouseenter={() => (paused = true)}
	onmouseleave={() => (paused = false)}
	onfocusin={() => (paused = true)}
	onfocusout={() => (paused = false)}
>
	<div class="mb-3 flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
		<div class="no-scrollbar flex gap-1 overflow-x-auto" role="tablist" aria-label="Features">
			{#each slides as s, i (s.title)}
				<button
					type="button"
					role="tab"
					aria-selected={i === active}
					onclick={() => (active = i)}
					class="relative px-3 pt-1.5 pb-2 text-sm transition-colors {i === active
						? 'text-foreground'
						: 'text-muted-foreground hover:text-foreground'}"
				>
					{s.title}
					<span class="absolute inset-x-3 bottom-0 h-px bg-border"></span>
					{#if i === active}
						<span class="progress absolute bottom-0 left-3 h-px bg-primary" class:paused onanimationend={next}></span>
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

	<a
		href={slide.href}
		class="product-shot group grid overflow-hidden rounded-xl border border-border-strong bg-card p-1.5"
		aria-label={slide.cta}
	>
		{#each slides as s, i (s.title)}
			<img
				src={s.image}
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
