<script lang="ts">
  import { theme, type ThemeChoice } from '../theme.svelte';

  const CHOICES: { id: ThemeChoice; label: string; hint: string }[] = [
    { id: 'auto', label: '自动', hint: '跟随系统的亮暗设置' },
    { id: 'light', label: '亮', hint: '一直用亮色' },
    { id: 'dark', label: '暗', hint: '一直用暗色' }
  ];
</script>

<div
  role="radiogroup"
  aria-label="主题"
  class="flex shrink-0 overflow-hidden rounded-lg border border-edge bg-sunken text-xs"
>
  {#each CHOICES as c (c.id)}
    <button
      type="button"
      role="radio"
      aria-checked={theme.choice === c.id}
      title={c.hint}
      onclick={() => theme.setChoice(c.id)}
      class="px-2 py-1.5 {theme.choice === c.id
        ? 'bg-accent text-on-accent'
        : 'text-muted hover:text-ink'}"
    >
      {c.label}
    </button>
  {/each}
</div>
