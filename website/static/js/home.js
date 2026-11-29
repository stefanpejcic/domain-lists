// Homepage behaviour, taken from golubmail.com's main.js (same author): menu, screenshot-style
// slider with autoplay, and the big number that counts up while the charts scroll past.

const root = document.documentElement;

// theme: same storage ("theme") and attributes (data-theme / data-mode) as the rest of domain-lists
function setTheme(value) {
  try {
    if (value === 'system') localStorage.removeItem('theme');
    else localStorage.setItem('theme', value);
  } catch {}
  if (value === 'system') delete root.dataset.theme;
  else root.dataset.theme = value;
  window.applyTheme && window.applyTheme();
  for (const b of document.querySelectorAll('.themes button')) b.setAttribute('aria-checked', String(b.dataset.value === value));
}
for (const b of document.querySelectorAll('.themes button')) b.addEventListener('click', () => setTheme(b.dataset.value));
setTheme(root.dataset.theme || 'system');

// small screens fold the navigation into a menu
const menu = document.querySelector('.menu-btn');
const nav = document.getElementById('nav');
menu?.addEventListener('click', () => {
  const open = nav.classList.toggle('open');
  menu.setAttribute('aria-expanded', String(open));
});

// home page data slider: tabs, arrows and a slow autoplay. Hovering pauses it and leaving resumes it,
// also after picking a screenshot by hand, which starts the wait for the next one again
const slider = document.querySelector('[data-slider]');
if (slider) {
  const slides = [...slider.querySelectorAll('[data-slide]')];
  const tabs = [...slider.querySelectorAll('[data-go]')];
  const every = 6000;
  let current = 0;
  let timer = 0;
  let left = every;
  let since = 0;
  let auto = !matchMedia('(prefers-reduced-motion: reduce)').matches;
  let paused = false;

  const run = () => {
    clearTimeout(timer);
    if (!auto || paused) return;
    since = performance.now();
    timer = setTimeout(() => show(current + 1, true), left);
  };
  const show = (i, next) => {
    current = (i + slides.length) % slides.length;
    slides.forEach((s, n) => (s.hidden = n !== current));
    tabs.forEach((t, n) => t.setAttribute('aria-selected', String(n === current)));
    if (!next || !auto) return;
    // restart the line that fills up under the open tab
    left = every;
    slider.classList.remove('playing');
    void slider.offsetWidth;
    slider.classList.add('playing');
    run();
  };
  // a screenshot picked by hand gets the full time before the slider moves on
  const pick = (i) => show(i, true);
  const pause = () => {
    if (!auto || paused) return;
    paused = true;
    clearTimeout(timer);
    left = Math.max(0, left - (performance.now() - since));
    slider.classList.add('paused');
  };
  const resume = () => {
    if (!auto || !paused) return;
    paused = false;
    slider.classList.remove('paused');
    run();
  };

  for (const t of tabs) t.addEventListener('click', () => pick(Number(t.dataset.go)));
  for (const b of slider.querySelectorAll('[data-step]')) b.addEventListener('click', () => pick(current + Number(b.dataset.step)));
  slider.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      pick(current + (e.key === 'ArrowRight' ? 1 : -1));
    }
  });
  // a horizontal swipe on the screenshot moves to the next or previous one; vertical moves still scroll the page
  const area = slider.querySelector('.slides');
  let startX = null;
  let startY = 0;
  area.style.touchAction = 'pan-y';
  area.addEventListener('pointerdown', (e) => {
    startX = e.clientX;
    startY = e.clientY;
  });
  area.addEventListener('pointerup', (e) => {
    if (startX === null) return;
    const dx = e.clientX - startX;
    const dy = e.clientY - startY;
    startX = null;
    if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) {
      pick(current + (dx < 0 ? 1 : -1));
    }
  });
  area.addEventListener('pointercancel', () => (startX = null));
  area.addEventListener('dragstart', (e) => e.preventDefault());
  if (auto) {
    slider.addEventListener('pointerenter', (e) => e.pointerType === 'mouse' && pause());
    slider.addEventListener('pointerleave', (e) => e.pointerType === 'mouse' && resume());
    slider.addEventListener('focusin', pause);
    slider.addEventListener('focusout', (e) => !slider.contains(e.relatedTarget) && resume());
    slider.classList.add('playing');
    run();
  }
}


// home benchmark: while the charts scroll past, the big number counts up to the figure of the chart in view
// (the first chart shows what the section opens with, so it does not animate)
// and the heading beside it changes to match
{
  const bench = document.querySelector('.b-bench');
  const big = bench?.querySelector('[data-big]');
  const figures = bench ? [...bench.querySelectorAll('figure[data-big]')] : [];
  if (bench && big && figures.length) {
    const box = big.closest('.b-big');
    const suffix = box.querySelector('[data-suffix]');
    const say = bench.querySelector('[data-say]');
    const still = matchMedia('(prefers-reduced-motion: reduce)');
    const wide = matchMedia('(min-width: 901px)');
    let current = -1;
    let counting = 0;

    const count = (to) => {
      cancelAnimationFrame(counting);
      if (still.matches) {
        big.textContent = to;
        return;
      }
      const start = performance.now();
      const step = (now) => {
        const t = Math.min(1, (now - start) / 700);
        big.textContent = Math.round(to * (1 - Math.pow(1 - t, 3)));
        if (t < 1) counting = requestAnimationFrame(step);
      };
      counting = requestAnimationFrame(step);
      box.classList.remove('grow');
      void box.offsetWidth;
      box.classList.add('grow');
    };

    const show = (i) => {
      if (i === current) return;
      // the first chart matches what the section opens with, so reaching it changes nothing
      if (current === -1 && i === 0) return;
      const quiet = i === 0;
      current = i;
      const f = figures[i];
      figures.forEach((g) => g.classList.toggle('on', g === f));
      bench.classList.add('live');
      if (quiet) big.textContent = f.dataset.big;
      else count(Number(f.dataset.big));
      const swap = () => {
        suffix.textContent = f.dataset.suffix;
        say.replaceChildren(f.querySelector('template').content.cloneNode(true));
        say.classList.remove('out');
        say.classList.toggle('in', !quiet);
      };
      if (still.matches || quiet) return swap();
      say.classList.remove('in');
      say.classList.add('out');
      setTimeout(swap, 200);
    };

    // the chart nearest to the upper middle of the window is the one being read
    let queued = false;
    const pick = () => {
      queued = false;
      if (!wide.matches) return;
      const r = bench.getBoundingClientRect();
      if (r.bottom < 0 || r.top > innerHeight) return;
      const line = innerHeight * 0.45;
      let best = 0;
      let dist = Infinity;
      figures.forEach((f, i) => {
        const b = f.getBoundingClientRect();
        const d = Math.abs(b.top + b.height / 2 - line);
        if (d < dist) {
          dist = d;
          best = i;
        }
      });
      if (current !== -1 || r.top < innerHeight * 0.6) show(best);
    };
    addEventListener('scroll', () => {
      if (!queued) {
        queued = true;
        requestAnimationFrame(pick);
      }
    }, { passive: true });

    // on narrow screens the text is not beside the charts, so it stays as it is
  }
}
