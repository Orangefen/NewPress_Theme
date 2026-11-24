import { onFrame } from './shared.js';
import { visibleSection } from './navigation-state.js';

const readingBody = doc => doc.querySelector('[data-reading-content]') || doc.querySelector('.reading-content') || doc.querySelector('[data-reading-article]');
const stickyHeight = (doc, win) => { const header = doc.querySelector('.site-header[data-sticky=true]'); return header ? Math.min(header.getBoundingClientRect().height, win.innerHeight * .45) : 0; };

export function readingPercentage(top, height, viewport, offset = 0) {
  const distance = Math.max(0, height - viewport + offset);
  return Math.round(distance > 0 ? Math.min(100, Math.max(0, (offset - top) / distance * 100)) : top <= offset ? 100 : 0);
}

export function initReadingProgress(doc, win) {
  const progress = doc.querySelector('[data-reading-progress]');
  const article = readingBody(doc);
  if (!progress || !article) return;
  const update = () => {
    const rect = article.getBoundingClientRect();
    const value = readingPercentage(rect.top, rect.height, win.innerHeight, stickyHeight(doc, win));
    progress.value = value;
    progress.setAttribute('aria-valuenow', String(value));
  };
  const request = onFrame(win, update);
  for (const event of ['scroll', 'resize', 'load', 'pageshow']) win.addEventListener(event, request, { passive: true });
  if (win.ResizeObserver) { const observer = new win.ResizeObserver(request); observer.observe(article); }
  update();
  progress.hidden = false;
}

export function headingSlug(text, index) {
  const slug = text.normalize('NFKC').trim().toLowerCase().replace(/[^\p{L}\p{N}_-]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 64);
  return 'section-' + (slug || index + 1);
}

export function initArticleContents(doc, win) {
  const toc = doc.querySelector('[data-article-toc]');
  const list = toc?.querySelector('[data-toc-list]');
  const article = readingBody(doc);
  if (!toc || !list || !article) return;
  const headings = [...article.querySelectorAll('h2,h3')].filter(heading => heading.textContent.trim() && !heading.closest('[hidden],[data-toc-ignore]'));
  if (!headings.length) { toc.hidden = true; return; }
  const used = new Set();
  const links = [];
  headings.forEach((heading, index) => {
    let id = heading.id;
    if (!id || used.has(id) || doc.getElementById(id) !== heading) {
      const base = headingSlug(heading.textContent, index);
      id = base;
      for (let suffix = 2; used.has(id) || doc.getElementById(id); suffix++) id = base + '-' + suffix;
      heading.id = id;
    }
    used.add(id);
    if (!heading.hasAttribute('tabindex')) heading.setAttribute('tabindex', '-1');
    const item = doc.createElement('li');
    item.className = heading.tagName === 'H3' ? 'toc-level-3' : 'toc-level-2';
    const link = doc.createElement('a');
    link.href = '#' + encodeURIComponent(id);
    link.textContent = heading.textContent.trim();
    item.append(link); list.append(item); links.push(link);
  });
  const update = () => {
    const sections = headings.map(heading => ({ id: heading.id, top: heading.getBoundingClientRect().top }));
    const atBottom = win.scrollY > 0 && win.scrollY + win.innerHeight >= doc.documentElement.scrollHeight - 4;
    const selected = visibleSection(sections, stickyHeight(doc, win) + 36, win.innerHeight, atBottom) || headings[0].id;
    links.forEach((link, index) => { if (headings[index].id === selected) link.setAttribute('aria-current', 'location'); else link.removeAttribute('aria-current'); });
  };
  const request = onFrame(win, update);
  for (const event of ['scroll', 'resize', 'hashchange', 'load', 'pageshow']) win.addEventListener(event, request, { passive: true });
  if (win.ResizeObserver) { const observer = new win.ResizeObserver(request); observer.observe(article); }
  toc.hidden = false;
  update();
}
