const split = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

/** Rotate whole graphemes, not UTF-16 units. A background tab always shows the full name. */
export function displayTabTitle(title: string) {
  const units = Array.from(split.segment(title), s => s.segment);
  const width = units.reduce((n, s) => n + (/\p{Script=Han}|\p{Script=Hangul}|\p{Script=Hiragana}|\p{Script=Katakana}|\p{Extended_Pictographic}/u.test(s) ? 2 : 1), 0);
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const ring = [...units, ' ', '·', ' '];
  let timer: number | undefined;
  function reset() {
    clearInterval(timer);
    document.title = title;
  }
  function sync() {
    reset();
    if (width <= 24 || document.hidden || !document.hasFocus() || reduced.matches) return;
    let start = 0;
    timer = window.setInterval(() => {
      start = (start + 1) % ring.length;
      document.title = ring.slice(start).concat(ring.slice(0, start)).join('');
    }, 350);
  }
  window.addEventListener('focus', sync);
  window.addEventListener('blur', reset);
  document.addEventListener('visibilitychange', sync);
  reduced.addEventListener('change', sync);
  sync();
  return () => {
    reset();
    window.removeEventListener('focus', sync);
    window.removeEventListener('blur', reset);
    document.removeEventListener('visibilitychange', sync);
    reduced.removeEventListener('change', sync);
  };
}
