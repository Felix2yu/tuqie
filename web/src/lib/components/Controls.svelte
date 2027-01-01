<script lang="ts">
  import {
    MIN_PIECE_PX,
    extFor,
    namePad,
    pieceName,
    splitCuts,
    splitFloor,
    stemOf,
    type Naming,
    type SplitMode
  } from '../cuts';
  import type { Analysis, Axis, Format, Settings } from '../types';

  type Props = {
    analysis: Analysis;
    axis: Axis;
    length: number;
    pieceCount: number;
    threshold: number;
    keptCount: number;
    candidateCount: number;
    splitMode: SplitMode;
    splitValue: number;
    naming: Naming;
    fit: 'fill' | 'page';
    settings: Settings;
    busy: string | null;
    status: { tone: 'ok' | 'warn' | 'err'; text: string } | null;
    shareAvailable: boolean;
    onThreshold: (v: number) => void;
    onSplitMode: (m: SplitMode) => void;
    onSplitValue: (v: number) => void;
    onApplySplit: () => void;
    onNaming: (n: Naming) => void;
    onFit: (f: 'fill' | 'page') => void;
    onAcceptAll: () => void;
    onClearAll: () => void;
    onSettings: (s: Settings) => void;
    onSaveToPhotos: () => void;
    onDownloadZip: () => void;
  };

  let {
    analysis,
    axis,
    length,
    pieceCount,
    threshold,
    keptCount,
    candidateCount,
    splitMode,
    splitValue,
    naming,
    fit,
    settings,
    busy,
    status,
    shareAvailable,
    onThreshold,
    onSplitMode,
    onSplitValue,
    onApplySplit,
    onNaming,
    onFit,
    onAcceptAll,
    onClearAll,
    onSettings,
    onSaveToPhotos,
    onDownloadZip
  }: Props = $props();

  const TONE = {
    ok: 'text-accent',
    warn: 'text-warn',
    err: 'text-danger'
  } as const;

  const MODES: SplitMode[] = ['count', 'length'];
  const FORMATS: Format[] = ['jpeg', 'png', 'heic', 'avif', 'jxl'];

  // PNG is the one output without a lossy knob; the other four share the slider.
  const lossy = $derived(settings.format !== 'png');
  // What a container costs the receiver is not obvious from its name, so the two
  // that give something up say so where they are picked.
  const formatNote = $derived(
    settings.format === 'jxl'
      ? 'JXL：Chrome 里不预览，另存后交给支持它的应用'
      : settings.format === 'heic'
        ? 'HEIC：浏览器不预览，能直接进相册'
        : ''
  );
  // The share sheet is the only way onto a phone's photo roll. Everywhere else a
  // single zip beats N downloads, which no browser starts without asking first.
  const primary = $derived(
    shareAvailable
      ? {
          text: `存入相册 · ${pieceCount} 张`,
          title: '导出时在分享面板里选「存储图像」',
          run: onSaveToPhotos
        }
      : {
          text: `下载 ZIP · ${pieceCount} 张`,
          title: '打包成一个 zip 下载',
          run: onDownloadZip
        }
  );
  const secondary = $derived(
    shareAvailable
      ? { text: 'ZIP', title: '打包成一个 zip 下载', run: onDownloadZip }
      : {
          text: '逐张',
          title: '一张一个文件地下载，浏览器可能会先问你是否允许',
          run: onSaveToPhotos
        }
  );

  // A chat screenshot with no seams still wants splitting, so the regular grid is
  // offered in px terms and shows what it will actually produce.
  const floor = $derived(splitFloor(splitMode));
  const grid = $derived(splitCuts(splitMode, splitValue, length));
  const canSplit = $derived(splitValue >= floor && grid.length > 0);
  const ext = $derived(extFor(settings.format));
  const pad = $derived(namePad(naming.start, pieceCount));
  const splitMax = $derived(
    splitMode === 'count'
      ? Math.max(floor, Math.floor(length / MIN_PIECE_PX))
      : Math.max(floor, length)
  );
</script>

<div class="flex flex-col gap-3">
  <div class="flex items-center gap-3">
    <span class="w-12 shrink-0 text-xs text-muted">灵敏度</span>
    <input
      type="range"
      min="0"
      max="100"
      value={Math.round(threshold * 100)}
      oninput={(e) => onThreshold(Number(e.currentTarget.value) / 100)}
      class="min-w-0 flex-1"
      aria-label="识别阈值"
    />
    <span class="w-16 shrink-0 text-right text-xs text-muted tabular-nums">
      {keptCount}/{candidateCount} 条
    </span>
  </div>

  <div class="flex items-center gap-2">
    <button
      type="button"
      onclick={onAcceptAll}
      class="flex-1 rounded-lg border border-edge bg-sunken px-2 py-2 text-xs text-ink active:scale-[0.98]"
    >
      接受全部识别
    </button>
    <button
      type="button"
      onclick={onClearAll}
      class="flex-1 rounded-lg border border-edge bg-sunken px-2 py-2 text-xs text-ink active:scale-[0.98]"
    >
      清空切割线
    </button>
    <button
      type="button"
      onclick={() => onFit(fit === 'fill' ? 'page' : 'fill')}
      class="flex-1 rounded-lg border border-edge bg-sunken px-2 py-2 text-xs text-ink active:scale-[0.98]"
    >
      {fit === 'fill' ? '看整图' : axis === 'x' ? '按高度' : '按宽度'}
    </button>
  </div>

  <div class="flex items-center gap-2">
    <span class="w-12 shrink-0 text-xs text-muted">切分</span>
    <div class="flex overflow-hidden rounded-lg border border-edge">
      {#each MODES as m (m)}
        <button
          type="button"
          onclick={() => onSplitMode(m)}
          class="px-2 py-1.5 text-xs {splitMode === m
            ? 'bg-accent text-on-accent'
            : 'bg-sunken text-muted'}"
        >
          {m === 'count' ? '等分' : '定长'}
        </button>
      {/each}
    </div>
    <input
      type="number"
      min={floor}
      max={splitMax}
      step="1"
      value={splitValue}
      oninput={(e) => onSplitValue(Number(e.currentTarget.value))}
      onkeydown={(e) => {
        if (e.key === 'Enter' && canSplit) onApplySplit();
      }}
      class="w-16 shrink-0 rounded-lg border border-edge bg-sunken px-2 py-1.5 text-xs text-ink tabular-nums outline-none focus:border-accent"
      aria-label={splitMode === 'count' ? '等分份数' : '每段长度（像素）'}
    />
    <span class="shrink-0 text-xs text-muted">{splitMode === 'count' ? '份' : 'px'}</span>
    <button
      type="button"
      onclick={onApplySplit}
      disabled={!canSplit}
      title={canSplit
        ? '按这个数值重排切割线，会替换当前的识别结果'
        : `至少 ${floor}${splitMode === 'count' ? ' 份' : 'px'}，且这张图要分得出至少两张`}
      class="min-w-0 flex-1 rounded-lg border border-edge bg-sunken px-2 py-2 text-xs text-ink active:scale-[0.98] disabled:opacity-40"
    >
      {canSplit ? `应用 · ${grid.length + 1} 张` : '数值无效'}
    </button>
  </div>

  <!-- The names are what ends up in the album, so the pattern is shown rather
       than left to be guessed. -->
  <div class="flex items-center gap-2">
    <span class="w-12 shrink-0 text-xs text-muted">命名</span>
    <input
      type="text"
      value={naming.prefix}
      placeholder={stemOf(analysis.filename)}
      oninput={(e) => onNaming({ ...naming, prefix: e.currentTarget.value })}
      class="min-w-0 flex-1 rounded-lg border border-edge bg-sunken px-2 py-1.5 text-xs text-ink outline-none focus:border-accent"
      aria-label="文件名前缀"
    />
    <span class="shrink-0 text-xs text-muted">从</span>
    <input
      type="number"
      min="0"
      max="9999"
      step="1"
      value={naming.start}
      oninput={(e) =>
        onNaming({ ...naming, start: Math.max(0, Math.floor(Number(e.currentTarget.value) || 0)) })}
      class="w-14 shrink-0 rounded-lg border border-edge bg-sunken px-2 py-1.5 text-xs text-ink tabular-nums outline-none focus:border-accent"
      aria-label="起始编号"
    />
    <span class="shrink-0 text-xs text-muted">号起</span>
  </div>
  <p class="-mt-1 truncate text-[10px] text-muted tabular-nums">
    {#if pieceCount > 0}
      导出 {pieceName(naming, 0, ext, pad)}{pieceCount > 1
        ? ` … ${pieceName(naming, pieceCount - 1, ext, pad)}`
        : ''}
    {:else}
      所有切片都被排除了
    {/if}
  </p>

  <div class="flex flex-wrap items-center gap-3">
    <span class="w-12 shrink-0 text-xs text-muted">格式</span>
    <div class="flex shrink-0 overflow-hidden rounded-lg border border-edge">
      {#each FORMATS as f (f)}
        <button
          type="button"
          onclick={() => onSettings({ ...settings, format: f })}
          class="px-3 py-1.5 text-xs {settings.format === f
            ? 'bg-accent text-on-accent'
            : 'bg-sunken text-muted'}"
        >
          {f.toUpperCase()}
        </button>
      {/each}
    </div>
    {#if lossy}
      <input
        type="range"
        min="60"
        max="100"
        value={settings.quality}
        oninput={(e) => onSettings({ ...settings, quality: Number(e.currentTarget.value) })}
        class="min-w-[10rem] flex-1"
        aria-label="画质"
      />
      <span class="w-8 shrink-0 text-right text-xs text-muted tabular-nums">
        {settings.quality}
      </span>
    {:else}
      <span class="flex-1 text-right text-xs text-muted">PNG 无损</span>
    {/if}
    {#if formatNote}
      <span class="-mt-1 w-full text-[10px] text-muted">{formatNote}</span>
    {/if}
  </div>

  <div class="flex items-center gap-2">
    <button
      type="button"
      disabled={busy !== null || pieceCount < 1}
      onclick={primary.run}
      title={primary.title}
      class="flex-1 rounded-lg bg-accent px-3 py-2.5 text-sm font-semibold text-on-accent active:scale-[0.98] disabled:opacity-40"
    >
      {primary.text}
    </button>
    <button
      type="button"
      disabled={busy !== null || pieceCount < 1}
      onclick={secondary.run}
      title={secondary.title}
      class="rounded-lg border border-edge bg-sunken px-3 py-2.5 text-sm text-ink active:scale-[0.98] disabled:opacity-40"
    >
      {secondary.text}
    </button>
  </div>

  {#if busy}
    <p class="text-xs text-accent">{busy}</p>
  {:else if status}
    <p class="text-xs {TONE[status.tone]}">{status.text}</p>
  {:else}
    <p class="text-xs text-muted">
      {analysis.width}×{analysis.height} · {axis === 'x' ? '竖向切线' : '横向切线'} · 拖动青线调整，点编号输入精确位置，✕
      删除，强度条上点一下加一条
    </p>
  {/if}
</div>
