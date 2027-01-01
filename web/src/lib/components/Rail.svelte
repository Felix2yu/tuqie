<script lang="ts">
  import { type Cut } from '../cuts';
  import { theme } from '../theme.svelte';
  import type { Axis, Candidate, Signal } from '../types';

  type Props = {
    axis: Axis;
    /** How far cut positions run: height for a vertical stitch, width for a horizontal one. */
    length: number;
    signal: Signal;
    cuts: Cut[];
    candidates: Candidate[];
    viewport: [number, number];
    onAdd: (pos: number) => void;
    onMove: (id: string, pos: number) => void;
    onCommit: (id: string, pos: number) => void;
  };

  let { axis, length, signal, cuts, candidates, viewport, onAdd, onMove, onCommit }: Props =
    $props();

  const HIT_PX = 12;

  /**
   * The strip is painted into a canvas, where no class name reaches, so the colours
   * are read back off the document: the palette stays the one place a theme is
   * written down, and a redraw picks up whichever theme is showing.
   */
  function palette() {
    const s = getComputedStyle(document.documentElement);
    const triple = (name: string) => s.getPropertyValue(name).trim();
    return {
      quiet: triple('--p-rail-quiet'),
      signal: triple('--p-rail-signal'),
      hidden: triple('--p-rail-hidden'),
      cut: triple('--p-rail-cut'),
      label: triple('--p-rail-label')
    };
  }

  let box = $state<HTMLDivElement | null>(null);
  let canvas = $state<HTMLCanvasElement | null>(null);
  let drag = $state<string | null>(null);
  // Released position only; the id is what identifies the line under a drag.
  let dragTo: number | null = null;

  // The profile runs along the strip's long side: down for rows, across for columns.
  const along = $derived(axis === 'x');

  $effect(() => {
    const el = box;
    const cv = canvas;
    if (!el || !cv) return;
    // 这些就是重绘的全部触发源：尺寸、信号、切割线、视口窗口、主题
    void along;
    void length;
    void signal;
    void cuts;
    void candidates;
    void viewport;
    void theme.resolved;

    const draw = () => {
      const dpr = window.devicePixelRatio || 1;
      const w = el.clientWidth;
      const h = el.clientHeight;
      if (w === 0 || h === 0) return;
      cv.width = Math.round(w * dpr);
      cv.height = Math.round(h * dpr);
      cv.style.width = `${w}px`;
      cv.style.height = `${h}px`;
      const ctx = cv.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      const col = palette();

      const lines = signal.lines || 1;
      const span = along ? w : h;
      const across = along ? h : w;
      const cell = span / lines;
      const inView = (i: number) => {
        const t = i / lines;
        return t >= viewport[0] - 0.01 && t <= viewport[1] + 0.01;
      };
      for (let i = 0; i < lines; i++) {
        const p = i * cell;
        const flat = signal.flat[i] ?? 0;
        ctx.fillStyle = `rgba(${col.quiet},${0.035 + flat * 0.075})`;
        if (along) ctx.fillRect(p, 0, cell + 1, h);
        else ctx.fillRect(0, p, w, cell + 1);
        const diff = signal.diff[i] ?? 0;
        const len = Math.max(1, diff * (across - 8));
        ctx.fillStyle = `rgba(${col.signal},${inView(i) ? 0.9 : 0.45})`;
        if (along) ctx.fillRect(p, 4, Math.max(1, cell), len);
        else ctx.fillRect(4, p, len, Math.max(1, cell));
      }

      // Lines the threshold currently hides, so the user can see what they gave up.
      ctx.fillStyle = `rgba(${col.hidden},0.55)`;
      const taken = new Set(cuts.map((c) => c.pos));
      for (const c of candidates) {
        if (taken.has(c.pos)) continue;
        const p = (c.pos / length) * span;
        if (along) ctx.fillRect(p - 0.5, 0, 1, h);
        else ctx.fillRect(0, p - 0.5, w, 1);
      }

      cuts.forEach((cut, i) => {
        const p = (cut.pos / length) * span;
        ctx.fillStyle = `rgb(${col.cut})`;
        if (along) {
          ctx.fillRect(p - 1, 0, 2, h);
          ctx.beginPath();
          ctx.moveTo(p - 4, h);
          ctx.lineTo(p + 4, h);
          ctx.lineTo(p, h - 5);
          ctx.closePath();
          ctx.fill();
        } else {
          ctx.fillRect(0, p - 1, w, 2);
          ctx.beginPath();
          ctx.moveTo(w, p - 4);
          ctx.lineTo(w, p + 4);
          ctx.lineTo(w - 5, p);
          ctx.closePath();
          ctx.fill();
        }
        ctx.font = '9px ui-sans-serif, system-ui';
        ctx.fillStyle = `rgb(${col.label})`;
        ctx.fillText(String(i + 1), along ? p + 2 : 2, along ? 10 : p + 3);
      });
    };

    draw();
    const ro = new ResizeObserver(draw);
    ro.observe(el);
    return () => ro.disconnect();
  });

  function posAt(clientX: number, clientY: number): number {
    const el = box;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    const span = along ? rect.width : rect.height;
    if (span <= 0) return 0;
    const ratio = Math.min(
      Math.max((along ? clientX - rect.left : clientY - rect.top) / span, 0),
      1
    );
    return Math.round(ratio * length);
  }

  // The line's own id, not its index: the list can change under a drag, and an
  // index would then grab a different line.
  function nearestCut(pos: number): string | null {
    const el = box;
    const boxPx = (along ? el?.clientWidth : el?.clientHeight) || 1;
    const tolerance = (HIT_PX / boxPx) * length;
    let best: string | null = null;
    let bestGap = Infinity;
    for (const c of cuts) {
      const gap = Math.abs(c.pos - pos);
      if (gap < tolerance && gap < bestGap) {
        bestGap = gap;
        best = c.id;
      }
    }
    return best;
  }

  function endDrag() {
    const id = drag;
    if (id !== null && dragTo !== null) onCommit(id, dragTo);
    dragTo = null;
    drag = null;
  }

  // Capture can fail on a pointer the browser already released, and then a finger
  // lifted outside the rail would leave the previewed line uncommitted.
  $effect(() => {
    const id = drag;
    if (id === null) return;
    const end = () => endDrag();
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
    return () => {
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
    };
  });
</script>

<!-- 指针手势条（点击加线、拖动移线）：键盘等价操作由「＋在画面中央添加」按钮
       与切割线编号的精确输入框提供，此处不再重复实现 -->
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  bind:this={box}
  class={along
    ? 'grab relative h-14 w-full shrink-0 border-t border-line bg-surface'
    : 'grab relative w-14 shrink-0 border-l border-line bg-surface md:w-16'}
  onpointerdown={(e) => {
    e.preventDefault();
    try {
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    } catch {
      /* a pointer released mid-tap makes capture throw; the tap still counts */
    }
    const pos = posAt(e.clientX, e.clientY);
    const hit = nearestCut(pos);
    if (hit !== null) {
      drag = hit;
      dragTo = null;
    } else {
      onAdd(pos);
    }
  }}
  onpointermove={(e) => {
    if (drag === null) return;
    dragTo = posAt(e.clientX, e.clientY);
    onMove(drag, dragTo);
  }}
  onpointerup={endDrag}
  onpointercancel={endDrag}
>
  <canvas bind:this={canvas} class="block h-full w-full"></canvas>
  <span
    class={along
      ? 'pointer-events-none absolute inset-y-0 right-1 flex items-center text-[9px] tracking-wider text-muted'
      : 'pointer-events-none absolute inset-x-0 bottom-0 text-center text-[9px] tracking-wider text-muted'}
  >
    强度
  </span>
</div>
