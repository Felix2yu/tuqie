<script lang="ts">
  import { axisLength, positionOf, type Cut } from '../cuts';
  import type { Axis } from '../types';

  type Props = {
    src: string;
    axis: Axis;
    imageWidth: number;
    imageHeight: number;
    cuts: Cut[];
    fit: 'fill' | 'page';
    onAdd: (pos: number) => void;
    onMove: (id: string, pos: number) => void;
    /** The released position of a drag, or a typed one: the only moment a move is kept. */
    onCommit: (id: string, pos: number) => void;
    onRemove: (id: string) => void;
    onViewport?: (window: [number, number]) => void;
  };

  let {
    src,
    axis,
    imageWidth,
    imageHeight,
    cuts,
    fit,
    onAdd,
    onMove,
    onCommit,
    onRemove,
    onViewport
  }: Props = $props();

  let img = $state<HTMLImageElement | null>(null);
  let scroller = $state<HTMLDivElement | null>(null);
  let drag = $state<string | null>(null);
  // Where a line being dragged currently is; only the released position is kept.
  let dragTo: number | null = null;
  let pageBox = $state<{ w: number; h: number } | null>(null);
  let editId = $state<string | null>(null);
  let editText = $state('');
  let editInput = $state<HTMLInputElement | null>(null);
  // 键盘操作后要还焦点的手柄索引（见下方 restore 效果）
  let restoreFocus = $state<number | null>(null);

  // 编辑框出现即聚焦并全选（替代 a11y 禁用的 autofocus 属性，行为相同）
  $effect(() => {
    if (editId !== null && editInput) {
      editInput.focus();
      editInput.select();
    }
  });

  // 键盘调整/精确输入结束后把焦点还给同一条线的手柄：检测线一旦被移动会转成
  // 手动线（id 变化 → 每项 keyed 重建 → 焦点落到 body），不恢复的话后续按键全丢。
  $effect(() => {
    const idx = restoreFocus;
    if (idx === null) return;
    void cuts;
    const el = scroller?.querySelectorAll<HTMLElement>('[role="slider"]')[idx];
    if (el) {
      el.focus();
      restoreFocus = null;
    }
  });

  // A horizontal stitch is measured across the width and cut by vertical lines.
  const across = $derived(axis === 'x');
  const length = $derived(axisLength(axis, imageWidth, imageHeight));

  // The cut overlay is placed in percentages of the image box, so the box is
  // sized from the measured container rather than left to CSS: an img element
  // carries a default max-width, and letting it clamp would squash a wide
  // screenshot into a box that no longer matches the pixels it shows.
  function measure() {
    const el = img;
    const box = scroller;
    if (!el || !box) return;
    const natW = el.naturalWidth;
    const natH = el.naturalHeight;
    if (!natW || !natH) return;
    const cw = box.clientWidth;
    const ch = box.clientHeight;
    if (fit === 'page') {
      const s = Math.min(cw / natW, ch / natH);
      pageBox = { w: Math.max(1, Math.round(natW * s)), h: Math.max(1, Math.round(natH * s)) };
      return;
    }
    // Fill mode scrolls along the long side: down for a tall screenshot,
    // sideways for a wide one.
    pageBox = across
      ? { w: Math.max(1, Math.round(ch * (natW / natH))), h: ch }
      : { w: cw, h: Math.max(1, Math.round(cw * (natH / natW))) };
  }

  $effect(() => {
    // fit/across 与 img/scroller 绑定都从 measure 里读到，改动会重跑并重建观察器
    measure();
    const box = scroller;
    if (!box) return;
    const ro = new ResizeObserver(measure);
    ro.observe(box);
    return () => ro.disconnect();
  });

  function reportViewport() {
    const el = img;
    const box = scroller;
    if (!el || !box || !onViewport) return;
    const r = el.getBoundingClientRect();
    const b = box.getBoundingClientRect();
    const span = across ? r.width : r.height;
    if (span <= 0) return;
    const clamp01 = (v: number) => Math.min(Math.max(v, 0), 1);
    const start = (across ? b.left - r.left : b.top - r.top) / span;
    const end = (across ? b.right - r.left : b.bottom - r.top) / span;
    onViewport([clamp01(start), clamp01(end)]);
  }

  function posAt(clientX: number, clientY: number): number {
    const el = img;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    const span = across ? rect.width : rect.height;
    if (span <= 0) return 0;
    const ratio = (across ? clientX - rect.left : clientY - rect.top) / span;
    return Math.round(Math.min(Math.max(ratio, 0), 1) * length);
  }

  function addAtCentre() {
    const el = img;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    onAdd(posAt(rect.left + rect.width / 2, rect.top + rect.height / 2));
  }

  // The chip is a text field rather than type=number: a wheel over the stage would
  // otherwise spin the focused value, and "1200px" is a natural thing to paste.
  function commitEdit() {
    if (editId === null) return;
    const digits = editText.match(/\d+/);
    const id = editId;
    editId = null;
    if (digits) onCommit(id, Number(digits[0]));
  }

  function openEdit(id: string, pos: number) {
    editId = id;
    editText = String(pos);
  }

  // Capture can fail on a pointer the browser already released, and then a finger
  // lifted outside the strip would leave the previewed line uncommitted.
  $effect(() => {
    const id = drag;
    if (id === null) return;
    const end = () => {
      if (dragTo !== null) onCommit(id, dragTo);
      dragTo = null;
      drag = null;
    };
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
    return () => {
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
    };
  });

  // A pointer that has already been released makes setPointerCapture throw.
  function capture(e: PointerEvent) {
    try {
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    } catch {
      /* fall back to the events this element still receives */
    }
  }
</script>

<div class="relative min-h-0 flex-1 {drag !== null ? 'no-select' : ''}">
  <div class="thin-scroll h-full overflow-auto" bind:this={scroller} onscroll={reportViewport}>
    <div class={fit === 'page' ? 'flex h-full items-center justify-center' : ''}>
      <div
        class="relative"
        style={pageBox ? `width:${pageBox.w}px;height:${pageBox.h}px` : undefined}
      >
        <img
          bind:this={img}
          {src}
          alt="待拆分的长截图"
          draggable="false"
          class="block h-full w-full select-none"
          onload={() => {
            measure();
            reportViewport();
          }}
          ondblclick={(e) => onAdd(posAt(e.clientX, e.clientY))}
        />

        {#each cuts as cut, i (cut.id)}
          <div
            role="slider"
            tabindex="0"
            aria-label={`第 ${i + 1} 条切割线`}
            aria-valuemin="0"
            aria-valuemax={length}
            aria-valuenow={cut.pos}
            aria-orientation={axis === 'y' ? 'vertical' : 'horizontal'}
            class={across
              ? 'grab absolute inset-y-0 -ml-[17px] w-[34px] cursor-ew-resize'
              : 'grab absolute inset-x-0 -mt-[17px] h-[34px] cursor-ns-resize'}
            style={across
              ? `left:${positionOf(cut.pos, length)}%`
              : `top:${positionOf(cut.pos, length)}%`}
            onkeydown={(e) => {
              // 焦点在手柄自身时才响应，编辑框/按钮内的按键不劫持
              if (e.target !== e.currentTarget) return;
              const step = e.shiftKey ? 10 : 1;
              const back = axis === 'y' ? 'ArrowUp' : 'ArrowLeft';
              const fwd = axis === 'y' ? 'ArrowDown' : 'ArrowRight';
              if (e.key === back) {
                e.preventDefault();
                onCommit(cut.id, cut.pos - step);
                restoreFocus = i;
              } else if (e.key === fwd) {
                e.preventDefault();
                onCommit(cut.id, cut.pos + step);
                restoreFocus = i;
              } else if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                openEdit(cut.id, cut.pos);
              }
            }}
            onpointerdown={(e) => {
              e.preventDefault();
              capture(e);
              drag = cut.id;
              dragTo = null;
            }}
            onpointermove={(e) => {
              if (drag !== cut.id) return;
              dragTo = posAt(e.clientX, e.clientY);
              onMove(cut.id, dragTo);
            }}
            onpointerup={() => {
              if (dragTo !== null) onCommit(cut.id, dragTo);
              dragTo = null;
              drag = null;
            }}
            onpointercancel={() => {
              if (dragTo !== null) onCommit(cut.id, dragTo);
              dragTo = null;
              drag = null;
            }}
          >
            <div
              class="absolute {across
                ? 'inset-y-0 left-1/2 w-[2px] -translate-x-1/2'
                : 'inset-x-0 top-1/2 h-[2px] -translate-y-1/2'} {drag === cut.id
                ? 'bg-accent'
                : 'bg-accent/75'}"
            ></div>
            <div
              class="scrim absolute flex items-center gap-1 {across
                ? 'top-1 left-1/2 -translate-x-1/2'
                : 'top-1/2 left-1 -translate-y-1/2'}"
            >
              {#if editId === cut.id}
                <input
                  type="text"
                  inputmode="numeric"
                  bind:this={editInput}
                  bind:value={editText}
                  onblur={commitEdit}
                  onkeydown={(e) => {
                    if (e.key === 'Enter') {
                      commitEdit();
                      restoreFocus = i;
                    } else if (e.key === 'Escape') {
                      editId = null;
                      restoreFocus = i;
                    }
                  }}
                  onpointerdown={(e) => e.stopPropagation()}
                  onfocus={(e) => e.currentTarget.select()}
                  class="w-[64px] rounded bg-surface/95 px-1.5 py-0.5 text-[10px] text-accent tabular-nums outline outline-1 outline-accent"
                  aria-label={`第 ${i + 1} 条切割线的位置（像素）`}
                />
              {:else}
                <button
                  type="button"
                  title="点击输入精确位置"
                  onpointerdown={(e) => e.stopPropagation()}
                  onclick={(e) => {
                    e.stopPropagation();
                    openEdit(cut.id, cut.pos);
                  }}
                  class="rounded bg-surface/90 px-1.5 py-0.5 text-[10px] font-medium text-accent tabular-nums hover:bg-surface"
                >
                  {i + 1} · {cut.pos}px
                </button>
              {/if}
              <button
                type="button"
                aria-label="删除这条切割线"
                onpointerdown={(e) => e.stopPropagation()}
                onclick={(e) => {
                  e.stopPropagation();
                  onRemove(cut.id);
                }}
                class="grid h-6 w-6 place-content-center rounded bg-surface/90 text-xs text-danger active:bg-danger-solid/30"
              >
                ✕
              </button>
            </div>
          </div>
        {/each}
      </div>
    </div>
  </div>

  <button
    type="button"
    onclick={addAtCentre}
    class="absolute right-3 bottom-3 rounded-full border border-edge bg-surface/95 px-4 py-2 text-sm font-medium text-accent shadow-lg backdrop-blur active:scale-95"
  >
    ＋ 在画面中央添加
  </button>
</div>
