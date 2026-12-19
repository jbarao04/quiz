// Tiny router: screens register a show function; go() swaps screens, using a
// view transition when the browser has one and motion is allowed.
// Must not import screens (they import this).

const screens = {};
let screen = 'home';

export const register = (name, showFn) => { screens[name] = showFn; };
export const current = () => screen;
// Called by ui.render() so `current()` always names the screen on display.
export const setCurrent = (name) => { screen = name; };

// dir: 'push' | 'pop' | 'tab' | undefined, exposed to CSS as html[data-nav].
export function go(name, { dir } = {}) {
  const show = screens[name] || screens.home;
  document.documentElement.dataset.nav = dir || '';
  if (document.startViewTransition && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    const vt = document.startViewTransition(() => show());
    // A newer navigation skips this transition; that is not an error.
    vt.ready.catch(() => {});
    vt.finished.catch(() => {});
  } else {
    show();
  }
}

export const rerender = () => (screens[screen] || screens.home)();
