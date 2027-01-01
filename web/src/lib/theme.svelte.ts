// 主题状态：自动 / 亮 / 暗。
// 首屏由 app.html 的内联脚本画出（bundle 到得晚，晚一拍就是白屏闪黑），
// 这里接管之后的切换、系统偏好跟随与 theme-color 同步。
export type ThemeChoice = 'auto' | 'light' | 'dark';
export type Theme = 'light' | 'dark';

const KEY = 'tuqie-theme';
const QUERY = '(prefers-color-scheme: dark)';

// Read once and kept: the media query is what makes 'auto' mean anything, and it
// is asked for on every render.
const dark = matchMedia(QUERY);

function isChoice(value: unknown): value is ThemeChoice {
  return value === 'auto' || value === 'light' || value === 'dark';
}

function stored(): ThemeChoice {
  try {
    const value = localStorage.getItem(KEY);
    return isChoice(value) ? value : 'auto';
  } catch {
    // A private window can refuse storage outright; the theme still has to work.
    return 'auto';
  }
}

class ThemeStore {
  /** 用户选择（含 auto），模板上的三段式按钮读它 */
  choice = $state<ThemeChoice>('auto');
  /** 实际生效的主题；canvas 重绘等「跟着主题走」的副作用读它 */
  resolved = $state<Theme>('light');

  constructor() {
    this.choice = stored();
    this.#sync();
    // 'auto' follows the system for as long as the page is open, not only as far
    // as its own load: the OS can change theme underneath it.
    dark.addEventListener('change', () => {
      if (this.choice !== 'auto') return;
      this.#sync();
    });
  }

  setChoice(next: ThemeChoice) {
    if (next === this.choice) return;
    this.choice = next;
    try {
      localStorage.setItem(KEY, next);
    } catch {
      /* it holds for this visit, which is all a refusal can cost */
    }
    this.#sync();
  }

  /**
   * Put the resolved theme on the document, which is the only thing CSS then needs.
   *
   * The browser chrome — the iOS status bar, the address bar — is not styled by the
   * page, so it takes its colour from a meta tag that has to be rewritten by hand.
   * It copies the palette's own surface rather than naming a second hex, or the two
   * would drift apart on the next colour change.
   */
  #sync() {
    const theme: Theme = this.choice === 'auto' ? (dark.matches ? 'dark' : 'light') : this.choice;
    this.resolved = theme;
    document.documentElement.dataset.theme = theme;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      const surface = getComputedStyle(document.documentElement)
        .getPropertyValue('--p-surface')
        .trim();
      if (surface) meta.setAttribute('content', surface);
    }
  }
}

export const theme = new ThemeStore();
