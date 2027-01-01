<script lang="ts">
  import { analyze as analyzeFile, fetchMaxUpload, sliceUrl, zipCount } from '../lib/api';
  import Controls from '../lib/components/Controls.svelte';
  import Dropzone from '../lib/components/Dropzone.svelte';
  import Lightbox from '../lib/components/Lightbox.svelte';
  import PiecesGrid from '../lib/components/PiecesGrid.svelte';
  import Rail from '../lib/components/Rail.svelte';
  import Stage from '../lib/components/Stage.svelte';
  import ThemeToggle from '../lib/components/ThemeToggle.svelte';
  import {
    MIN_PIECE_PX,
    applyMove,
    axisLength,
    bandLabel,
    bandsFromCuts,
    clampCut,
    extFor,
    namePad,
    normalizeCuts,
    pieceName,
    resolveCuts,
    sanitizePrefix,
    splitCuts,
    stemOf,
    type Band,
    type Cut,
    type Naming,
    type SplitMode
  } from '../lib/cuts';
  import {
    canShareFiles,
    downloadBlob,
    isIOS,
    renderPieces,
    sharePieces,
    zipPieces
  } from '../lib/export';
  import type { Analysis, Settings } from '../lib/types';

  type Status = { tone: 'ok' | 'warn' | 'err'; text: string };

  // Cuts snapped onto real padding score >= .55; a bare content jump needs the
  // picture itself to change before it clears this line. Everything weaker stays
  // behind the sensitivity slider.
  const DEFAULT_THRESHOLD = 0.45;

  let analysis = $state<Analysis | null>(null);
  let uploading = $state(false);
  // uploading only takes effect on the next render, and a triple drop happens
  // inside one tick: this lock is what actually keeps a second upload from starting.
  let uploadingLock = false;
  let uploadError = $state<string | null>(null);

  // The installed copy opens with no network at all, and the page is the only part
  // of it that works without the server. Say which half is missing instead of
  // letting the drop zone offer a thing that cannot happen.
  let online = $state(true);
  $effect(() => {
    const watch = () => (online = navigator.onLine);
    window.addEventListener('online', watch);
    window.addEventListener('offline', watch);
    return () => {
      window.removeEventListener('online', watch);
      window.removeEventListener('offline', watch);
    };
  });

  // How big an upload this particular instance takes. Asked, not assumed, so the
  // drop zone can say the number that is actually in force; asked again when the
  // network comes back, since the first try may have been the offline one.
  let maxUpload = $state<number | null>(null);
  $effect(() => {
    void online;
    let live = true;
    void fetchMaxUpload().then((n) => {
      if (live) maxUpload = n;
    });
    return () => {
      live = false;
    };
  });

  let threshold = $state(DEFAULT_THRESHOLD);
  let removed = $state<string[]>([]);
  let manual = $state<Cut[]>([]);
  // Where a line being dragged currently is. Only the released position becomes a
  // cut: banning every pixel the pointer passed over is how lines went missing.
  let drag = $state<{ id: string; pos: number } | null>(null);
  let splitMode = $state<SplitMode>('count');
  let splitValue = $state(4);
  let skipped = $state<string[]>([]);
  let naming = $state<Naming>({ prefix: '', start: 1 });
  let fit = $state<'fill' | 'page'>('fill');
  let settings = $state<Settings>({ format: 'jpeg', quality: 90 });
  let viewport = $state<[number, number]>([0, 1]);

  let busy = $state<string | null>(null);
  // Disabling a button waits for the next render, so a double click in the same
  // tick would start two exports; this lock answers before the state gets a say.
  let running = false;
  let status = $state<Status | null>(null);
  // The id of the piece the lightbox is showing, not a snapshot of it: the crop,
  // the number and the name are read from the live list every render.
  let zoomId = $state<string | null>(null);
  let lineSeq = 0;

  const shareAvailable = canShareFiles();
  // Every cut position, band and drag is measured along the stitch direction.
  const length = $derived(
    analysis ? axisLength(analysis.axis, analysis.width, analysis.height) : 0
  );

  const baseCuts = $derived.by(() =>
    analysis ? resolveCuts(analysis.candidates, threshold, removed, manual, length) : []
  );
  const cuts = $derived.by(() => {
    const dragging = drag;
    if (!dragging) return baseCuts;
    const i = baseCuts.findIndex((c) => c.id === dragging.id);
    if (i < 0) return baseCuts;
    const next = [...baseCuts];
    next[i] = {
      ...next[i],
      pos: clampCut(
        dragging.pos,
        baseCuts.map((c) => c.pos),
        i,
        length
      )
    };
    return next;
  });
  const bands = $derived(bandsFromCuts(cuts, length));
  const skipSet = $derived(new Set(skipped));
  // Export numbering runs over the kept pieces, so dropping one closes the gap.
  const exported = $derived(bands.filter((b) => !skipSet.has(b.id)));
  const ordinals = $derived.by(() => {
    // 普通对象而非 Map：$derived 内整只重建、不被共享修改，
    // SvelteMap 会在派生求值期间写状态（state_unsafe_mutation）。
    const m: Record<string, number | undefined> = {};
    let n = 0;
    for (const b of exported) m[b.id] = n++;
    return m;
  });
  const ordinalOf = (band: Band) => ordinals[band.id] ?? 0;
  const zoomBand = $derived(zoomId === null ? null : (bands.find((b) => b.id === zoomId) ?? null));
  const keptCount = $derived(
    analysis && threshold < 1 ? analysis.candidates.filter((c) => c.score >= threshold).length : 0
  );

  function onViewport(win: [number, number]) {
    const q = (v: number) => Math.round(v * 100) / 100;
    const [a, b] = viewport;
    if (q(a) === q(win[0]) && q(b) === q(win[1])) return;
    viewport = win;
  }

  function reset() {
    analysis = null;
    threshold = DEFAULT_THRESHOLD;
    removed = [];
    manual = [];
    skipped = [];
    drag = null;
    status = null;
    uploadError = null;
    zoomId = null;
  }

  async function handleFile(file: File) {
    if (uploadingLock) return;
    uploadingLock = true;
    uploading = true;
    uploadError = null;
    try {
      const res = await analyzeFile(file);
      analysis = res;
      // A wide strip of photos is read side to side, so show all of its height
      // rather than stretching it across the viewport.
      fit = res.axis === 'x' ? 'page' : 'fill';
      threshold = DEFAULT_THRESHOLD;
      viewport = [0, 1];
      removed = [];
      manual = [];
      skipped = [];
      drag = null;
      // The uploaded file's own name is the sensible starting prefix.
      naming = { prefix: stemOf(res.filename), start: 1 };
      status = null;
    } catch (err) {
      uploadError = (err as Error).message;
    } finally {
      uploadingLock = false;
      uploading = false;
    }
  }

  function addCut(pos: number) {
    if (!analysis) return;
    if (cuts.some((c) => Math.abs(c.pos - pos) < MIN_PIECE_PX)) return;
    manual = normalizeCuts([...manual, { id: `m${++lineSeq}`, pos }], length);
    status = null;
  }

  const moveCut = (id: string, pos: number) => (drag = { id, pos });

  function commitCut(id: string, pos: number) {
    drag = null;
    const moved = applyMove(baseCuts, id, pos, length, manual, removed, `m${++lineSeq}`);
    if (!moved) return;
    manual = moved.manual;
    removed = moved.removed;
  }

  function removeCut(id: string) {
    if (id.startsWith('m')) {
      manual = manual.filter((c) => c.id !== id);
      return;
    }
    removed = removed.includes(id) ? removed : [...removed, id];
  }

  // A regular grid is what the user asked for, so it replaces the detected lines
  // rather than mixing with them: the threshold goes to its top position, which
  // now means "no detected line", and the grid lines become the only cuts.
  function applySplit() {
    if (!analysis) return;
    const next = splitCuts(splitMode, splitValue, length);
    if (next.length === 0) {
      status = { tone: 'warn', text: '这个数值在这张图上分不出切片' };
      return;
    }
    threshold = 1;
    removed = [];
    manual = next.map((pos) => ({ id: `m${++lineSeq}`, pos }));
    drag = null;
    status = {
      tone: 'ok',
      text:
        splitMode === 'count'
          ? `已按 ${splitValue} 等分重排 · ${next.length + 1} 张`
          : `已按每段 ${splitValue}px 重排 · ${next.length + 1} 张`
    };
  }

  const toggleSkip = (id: string) =>
    (skipped = skipped.includes(id) ? skipped.filter((v) => v !== id) : [...skipped, id]);

  async function exportPieces(): Promise<void> {
    if (!analysis) return;
    const total = exported.length;
    if (shareAvailable) {
      const pieces = await renderPieces(
        analysis.id,
        analysis.axis,
        exported,
        naming,
        settings.format,
        settings.quality,
        (done, t) => (busy = `正在生成第 ${done}/${t} 张…`)
      );
      busy = '请在分享面板中选择「存储图像」…';
      const outcome = await sharePieces(pieces, analysis.taken);
      if (outcome === 'shared') status = { tone: 'ok', text: `已交给系统，${total} 张已存入相册` };
      else if (outcome === 'cancelled') status = { tone: 'warn', text: '已取消分享' };
      else status = { tone: 'err', text: '分享失败，请改用 ZIP 下载' };
      return;
    }
    const pieces = await renderPieces(
      analysis.id,
      analysis.axis,
      exported,
      naming,
      settings.format,
      settings.quality,
      (done, t) => (busy = `正在生成第 ${done}/${t} 张…`)
    );
    pieces.forEach((piece) => downloadBlob(piece.blob, piece.name));
    status = { tone: 'ok', text: `已下载 ${total} 张到本地` };
  }

  async function onSaveToPhotos() {
    if (running) return;
    running = true;
    busy = '正在准备…';
    status = null;
    try {
      await exportPieces();
    } catch (err) {
      status = { tone: 'err', text: (err as Error).message };
    } finally {
      running = false;
      busy = null;
    }
  }

  async function onDownloadZip() {
    if (!analysis || running) return;
    running = true;
    busy = '正在打包 ZIP…';
    status = null;
    try {
      const blob = await zipPieces(
        analysis.id,
        analysis.axis,
        cuts.map((c) => c.pos),
        bands.reduce<number[]>((acc, b, i) => (skipSet.has(b.id) ? [...acc, i] : acc), []),
        naming,
        settings.format,
        settings.quality
      );
      const prefix = sanitizePrefix(naming.prefix) || stemOf(analysis.filename);
      downloadBlob(blob, `${prefix}-slices.zip`);
      const asked = exported.length;
      const got = await zipCount(blob);
      if (got === null) {
        status = {
          tone: 'warn',
          text: `ZIP 已下载，但读不到它的目录，可能不完整（应有 ${asked} 张）`
        };
      } else if (got < asked) {
        status = { tone: 'warn', text: `ZIP 里是 ${got} 张，另有 ${asked - got} 张没能生成` };
      } else {
        const left = bands.length - asked;
        status = {
          tone: 'ok',
          text: `ZIP 已下载，共 ${got} 张${left ? `（跳过 ${left} 张）` : ''}`
        };
      }
    } catch (err) {
      status = { tone: 'err', text: (err as Error).message };
    } finally {
      busy = null;
    }
  }
</script>

{#if !analysis}
  <Dropzone
    busy={uploading}
    error={uploadError}
    offline={!online}
    {maxUpload}
    onFile={handleFile}
  />
{:else}
  <div class="flex h-full flex-col">
    <header class="safe-top flex items-center gap-3 border-b border-line bg-surface px-3 py-2">
      <span class="text-sm font-semibold text-ink">图切</span>
      <span class="min-w-0 flex-1 truncate text-xs text-muted">
        {analysis.filename} · {analysis.width}×{analysis.height} · {exported.length} 张{exported.length <
        bands.length
          ? `（跳过 ${bands.length - exported.length}）`
          : ''}
      </span>
      <ThemeToggle />
      <button
        type="button"
        onclick={reset}
        class="rounded-lg border border-edge bg-sunken px-3 py-1.5 text-xs text-ink active:scale-95"
      >
        换一张
      </button>
    </header>

    <main class="flex min-h-0 flex-1 flex-col md:flex-row">
      <!-- A horizontal stitch is navigated by a strip under the picture instead
           of beside it, so the rail follows the cut direction. -->
      <div class="flex min-h-0 flex-1 {analysis.axis === 'x' ? 'flex-col' : ''}">
        <Stage
          src={analysis.url}
          axis={analysis.axis}
          imageWidth={analysis.width}
          imageHeight={analysis.height}
          {cuts}
          {fit}
          onAdd={addCut}
          onMove={moveCut}
          onCommit={commitCut}
          onRemove={removeCut}
          {onViewport}
        />
        <Rail
          axis={analysis.axis}
          {length}
          signal={analysis.signal}
          {cuts}
          candidates={analysis.candidates}
          {viewport}
          onAdd={addCut}
          onMove={moveCut}
          onCommit={commitCut}
        />
      </div>

      <aside
        class="thin-scroll safe-bottom flex max-h-[48vh] shrink-0 flex-col gap-4 overflow-y-auto border-t border-line bg-surface p-3 md:max-h-none md:w-[360px] md:border-t-0 md:border-l"
      >
        <Controls
          {analysis}
          axis={analysis.axis}
          {length}
          pieceCount={exported.length}
          {threshold}
          {keptCount}
          candidateCount={analysis.candidates.length}
          {splitMode}
          {splitValue}
          {naming}
          {fit}
          {settings}
          {busy}
          {status}
          {shareAvailable}
          onThreshold={(v) => (threshold = v)}
          onSplitMode={(m) => (splitMode = m)}
          onSplitValue={(v) => (splitValue = v)}
          onApplySplit={applySplit}
          onNaming={(n) => (naming = n)}
          onFit={(f) => (fit = f)}
          onAcceptAll={() => {
            removed = [];
            manual = [];
            threshold = 0;
          }}
          onClearAll={() => {
            removed = [];
            manual = [];
            threshold = 1;
          }}
          onSettings={(s) => (settings = s)}
          onSaveToPhotos={() => void onSaveToPhotos()}
          onDownloadZip={() => void onDownloadZip()}
        />
        <div>
          <div class="mb-2 text-xs text-muted">切片预览</div>
          <PiecesGrid
            src={analysis.url}
            axis={analysis.axis}
            imageWidth={analysis.width}
            imageHeight={analysis.height}
            {bands}
            skipped={skipSet}
            onToggleSkip={toggleSkip}
            onPick={(b) => (zoomId = b.id)}
          />
        </div>
        {#if zoomBand}
          <Lightbox
            src={sliceUrl(
              analysis.id,
              analysis.axis,
              zoomBand.from,
              zoomBand.to,
              zoomBand.index,
              settings.format,
              settings.quality
            )}
            name={pieceName(
              naming,
              ordinalOf(zoomBand),
              extFor(settings.format),
              namePad(naming.start, exported.length)
            )}
            label={`${ordinalOf(zoomBand) + 1} · ${bandLabel(analysis.axis, analysis.width, analysis.height, zoomBand)}`}
            onClose={() => (zoomId = null)}
          />
        {/if}
        {#if isIOS() && !shareAvailable}
          <p class="text-xs text-warn">
            此浏览器不支持把图片直接写入相册，请用 Safari 打开后重试。
          </p>
        {/if}
      </aside>
    </main>
  </div>
{/if}
