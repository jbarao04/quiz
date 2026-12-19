// Tiny router: screens register a show function; go() swaps screens, using a
// view transition when the browser has one and motion is allowed.
// Must not import screens (they import this).

const screens = {};
const leaveHooks = {};
let screen = 'today';

// leave: optional cleanup run when go() moves away from this screen.
export const register = (name, showFn, { leave } = {}) => {
  screens[name] = showFn;
  if (leave) leaveHooks[name] = leave;
};
export const current = () => screen;
// Called by ui.render() so `current()` always names the screen on display.
export const setCurrent = (name) => { screen = name; };

// dir: 'push' | 'pop' | 'tab' | undefined, exposed to CSS as html[data-nav]
// for the length of the transition only (later direct renders must not inherit it).
let navSeq = 0;
export function go(name, { dir } = {}) {
  const show = screens[name] || screens.today;
  if (name !== screen) leaveHooks[screen]?.();
  const root = document.documentElement;
  const seq = ++navSeq;
  if (document.startViewTransition && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    if (dir) root.dataset.nav = dir; else delete root.dataset.nav;
    const vt = document.startViewTransition(() => show());
    // A newer navigation skips this transition; that is not an error.
    vt.ready.catch(() => {});
    vt.finished.catch(() => {}).finally(() => { if (seq === navSeq) delete root.dataset.nav; });
  } else {
    delete root.dataset.nav;
    show();
  }
}

export const rerender = () => (screens[screen] || screens.today)();
