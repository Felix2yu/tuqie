<script lang="ts">
  type Props = {
    /** The slice itself, not a crop of the upload: what this shows is what gets saved. */
    src: string;
    name: string;
    label: string;
    onClose: () => void;
  };

  let { src, name, label, onClose }: Props = $props();

  let actual = $state(false);
  let natural = $state<[number, number] | null>(null);
  // HEIC and JXL are written out for the photo library, not for a browser: Chrome
  // refuses both. The file is still there to save, so say that instead of showing
  // a broken image.
  let undecodable = $state(false);
  let box = $state<HTMLDivElement | null>(null);

  $effect(() => {
    // src 变了就是另一张切片，上一张的解码失败结论不作数
    void src;
    undecodable = false;
  });

  $effect(() => {
    const opener = document.activeElement as HTMLElement | null;
    const scrollLock = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    box?.focus();
    // onClose 只在按键回调里读（调用时取最新值），effect 本体不读它，
    // 否则父组件每次渲染都会把滚动锁与焦点重做一遍。
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = scrollLock;
      opener?.focus();
    };
  });
</script>

<div
  bind:this={box}
  role="dialog"
  aria-modal="true"
  aria-label={`放大查看 ${label}`}
  tabindex="-1"
  class="scrim fixed inset-0 z-50 flex flex-col bg-canvas/95 outline-none"
>
  <div
    class="safe-top flex shrink-0 items-center gap-2 border-b border-line px-3 py-2 text-xs text-muted"
  >
    <span class="tabular-nums">{label}</span>
    <button
      type="button"
      disabled={!natural}
      onclick={() => (actual = !actual)}
      class="rounded border border-edge px-2 py-1 text-muted hover:border-edge-hi disabled:opacity-40"
    >
      {actual ? '适应屏幕' : `100%${natural ? ` · ${natural[0]}×${natural[1]}` : ''}`}
    </button>
    <!-- 下载目标是 /api/slice 的二进制地址，不是 Kit 路由，不走 resolve() -->
    <!-- eslint-disable svelte/no-navigation-without-resolve -->
    <a
      href={src}
      download={name}
      class="rounded border border-edge px-2 py-1 text-muted hover:border-edge-hi"
    >
      另存
    </a>
    <!-- eslint-enable svelte/no-navigation-without-resolve -->
    <button
      type="button"
      onclick={onClose}
      class="ml-auto rounded border border-edge px-2 py-1 text-muted hover:border-edge-hi"
    >
      关闭
    </button>
  </div>
  <!-- 背景点击关闭：键盘等价路径是 Esc 与右上角「关闭」按钮 -->
  <div role="presentation" onclick={onClose} class="min-h-0 flex-1 overflow-auto">
    {#if undecodable}
      <p class="m-auto max-w-sm px-4 pt-24 text-center text-sm text-muted">
        浏览器画不出 {name.slice(name.lastIndexOf('.') + 1).toUpperCase()}
        ，用「另存」拿到这一张。
      </p>
    {:else}
      <button
        type="button"
        class="m-auto block cursor-zoom-in border-0 bg-transparent p-0"
        aria-label="切换100%与适应屏幕"
        onclick={(e) => {
          e.stopPropagation();
          actual = !actual;
        }}
      >
        <img
          {src}
          alt={label}
          onerror={() => (undecodable = true)}
          onload={(e) => {
            const img = e.currentTarget as HTMLImageElement;
            natural = [img.naturalWidth, img.naturalHeight];
          }}
          class="block select-none"
          style={actual && natural
            ? `width:${natural[0]}px;height:${natural[1]}px;max-width:none;max-height:none`
            : 'max-width:100%;max-height:100%'}
        />
      </button>
    {/if}
  </div>
</div>
