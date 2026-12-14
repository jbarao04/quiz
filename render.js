// Turns question text into safe HTML: inline $...$ and display $$...$$ math via
// KaTeX (vendored, loaded as a classic script that defines window.katex), plus a
// tiny bit of Markdown: **bold**, *italic*, `code`. Write \$ for a literal dollar.

const esc = (s) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

function inlineMarkdown(text) {
  return esc(text)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\*([^*\s][^*]*)\*/g, '<em>$1</em>')
    .replace(/\n/g, '<br>');
}

function math(tex, displayMode) {
  const k = globalThis.katex;
  if (!k) return `<code>${esc(tex)}</code>`;
  try {
    return k.renderToString(tex, { displayMode, throwOnError: false, output: 'htmlAndMathml' });
  } catch {
    return `<code>${esc(tex)}</code>`;
  }
}

export function renderRich(src = '') {
  const DOLLAR = '\u0000';
  const s = String(src).replace(/\\\$/g, DOLLAR);
  const re = /\$\$([\s\S]+?)\$\$|\$([^$\n]+?)\$/g;
  let out = '', last = 0, m;
  while ((m = re.exec(s))) {
    out += inlineMarkdown(s.slice(last, m.index));
    out += m[1] != null ? math(m[1].trim(), true) : math(m[2], false);
    last = re.lastIndex;
  }
  out += inlineMarkdown(s.slice(last));
  return out.split(DOLLAR).join('$');
}
