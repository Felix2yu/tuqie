<script lang="ts">
  import { bandLabel, type Band } from '../cuts';
  import type { Axis } from '../types';

  type Props = {
    src: string;
    axis: Axis;
    imageWidth: number;
    imageHeight: number;
    bands: Band[];
    /** Bands left out of the export, by their id; the rest are numbered without them. */
    skipped: Set<string>;
    /** The fixed thumbnail dimension: width for rows, height for columns. */
    thumbSize?: number;
    onToggleSkip: (id: string) => void;
    onPick: (band: Band) => void;
  };

  let {
    src,
    axis,
    imageWidth,
    imageHeight,
    bands,
    skipped,
    thumbSize = 92,
    onToggleSkip,
    onPick
  }: Props = $props();

  const vertical = $derived(axis !== 'x');
  // Rows are cut across the full width, so a strip's thumbnail is as wide as the
  // picture is narrow; columns get the mirror of that.
  const scale = $derived(thumbSize / (vertical ? imageWidth : imageHeight));

  // Export numbers run over the kept pieces only, so excluding one closes the gap
  // instead of leaving a hole in the sequence.
  // 普通对象而非 Map：它只在 $derived 里整只重建、不被共享修改，
  // 用 SvelteMap 反而会在派生求值期间写状态（state_unsafe_mutation）。
  const ordinals = $derived.by(() => {
    const m: Record<string, number | undefined> = {};
    let n = 0;
    for (const b of bands) if (!skipped.has(b.id)) m[b.id] = n++;
    return m;
  });

  // 每格的派生值一次算好：{@const} 在 runes 模式已废弃，且模板里重复算三遍。
  const cells = $derived(
    bands.map((b) => ({
      band: b,
      box: Math.max(14, Math.min(200, b.size * scale)),
      out: skipped.has(b.id),
      ordinal: ordinals[b.id]
    }))
  );
</script>

<div class="flex gap-2 overflow-x-auto pb-1">
  {#each cells as { band: b, box, out, ordinal } (b.id)}
    <figure class="shrink-0">
      <div class="relative">
        <button
          type="button"
          title="点击放大这一张"
          aria-label={`放大第 ${b.index + 1} 张，${bandLabel(axis, imageWidth, imageHeight, b)}`}
          onclick={() => onPick(b)}
          class="block cursor-zoom-in overflow-hidden rounded border border-line bg-sunken transition hover:border-accent focus-visible:border-accent focus-visible:outline-none {out
            ? 'opacity-30 grayscale'
            : ''}"
          style="width:{vertical ? thumbSize : box}px;height:{vertical
            ? box
            : thumbSize}px;background-image:url({src});background-size:{imageWidth *
            scale}px {imageHeight * scale}px;background-position:{vertical
            ? `0 -${b.from * scale}px`
            : `-${b.from * scale}px 0`}"
        ></button>
        <button
          type="button"
          aria-pressed={out}
          title={out ? '这张重新计入导出' : '导出时跳过这一张'}
          onclick={() => onToggleSkip(b.id)}
          class="scrim absolute top-1 right-1 grid h-5 w-5 place-content-center rounded text-[11px] {out
            ? 'bg-danger-solid/80 text-on-danger'
            : 'bg-surface/85 text-muted hover:text-ink'}"
        >
          {out ? '↺' : '−'}
        </button>
      </div>
      <figcaption
        class="mt-1 text-center text-[10px] tabular-nums {out ? 'text-danger' : 'text-muted'}"
      >
        {out ? '跳过' : `${(ordinal ?? 0) + 1} · `}{bandLabel(axis, imageWidth, imageHeight, b)}
      </figcaption>
    </figure>
  {/each}
</div>
