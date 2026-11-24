import { onFrame } from './shared.js';

export function normalizePath(path) {
  try { path = decodeURI(path); } catch { /* Preserve malformed paths for a safe non-match. */ }
  return path.replace(/\/+$/, '') || '/';
}

export function linkTarget(href, current) {
  try {
    const target = new URL(href, current);
    return target.origin === current.origin && /^https?:$/.test(target.protocol) ? target : null;
  } catch { return null; }
}

function queryMatches(target, current) {
  for (const name of new Set(target.keys())) {
    const remaining = current.getAll(name);
    for (const value of target.getAll(name)) {
      const index = remaining.indexOf(value);
      if (index < 0) return false;
      remaining.splice(index, 1);
    }
  }
  return true;
}

// One current leaf in each navigation landmark; ancestors get visual state only.
export function currentNavigation(items, current, section = '') {
  let selected = null, best = [0, 0, 0];
  const currentPath = normalizePath(current.pathname);
  items.forEach((item, index) => {
    if (item.disabled) return;
    const target = linkTarget(item.href, current);
    if (!target || !queryMatches(target.searchParams, current.searchParams)) return;
    const path = normalizePath(target.pathname);
    const specificity = [[...target.searchParams].length, path.length];
    let rank = 0, kind = 'page';
    if (target.hash) {
      let fragment;
      try { fragment = decodeURIComponent(target.hash.slice(1)); } catch { return; }
      if (path === currentPath && fragment === section) { rank = 4; kind = 'location'; }
    } else if (path === currentPath) {
      rank = 3;
    } else if (path !== '/' && currentPath.startsWith(path + '/')) {
      rank = 2; kind = 'location';
    } else if (item.sectionFallback) {
      rank = 1; kind = 'location';
    }
    const score = [rank, ...specificity];
    const better = score.some((value, part) => value > best[part] && score.slice(0, part).every((previous, before) => previous === best[before]));
    if (rank && better) { best = score; selected = { index, kind }; }
  });
  return selected;
}

export function visibleSection(sections, marker, viewportHeight, atBottom) {
  let selected = '';
  for (const section of [...sections].sort((a, b) => a.top - b.top)) {
    if (section.top <= marker || (atBottom && section.top < viewportHeight)) selected = section.id;
  }
  return selected;
}

export function initNavigationState(doc, win) {
  const landmarks = [...doc.querySelectorAll('[data-navigation]')];
  if (!landmarks.length) return;
  const desktop = win.matchMedia('(min-width: 901px)');
  const header = doc.querySelector('.site-header');
  const newsPage = ['single', 'explore', 'archive', 'author'].some(kind => doc.body.classList.contains('kind-' + kind));
  const scopes = landmarks.map(element => ({ links: [...element.querySelectorAll('a[href]')], groups: [...element.querySelectorAll('.nav-group')] }));
  const targets = new Map();
  const initial = new URL(win.location.href);
  let closedHeaderHeight = 0;
  for (const { links } of scopes) for (const link of links) {
    const target = linkTarget(link.getAttribute('href'), initial);
    if (!target?.hash || normalizePath(target.pathname) !== normalizePath(initial.pathname)) continue;
    try { const id = decodeURIComponent(target.hash.slice(1)); const element = doc.getElementById(id); if (element) targets.set(id, element); } catch { /* Ignore malformed fragments. */ }
  }
  function update() {
    const current = new URL(win.location.href);
    if (header?.dataset.menuOpen !== 'true') closedHeaderHeight = header?.getBoundingClientRect().height || 0;
    const height = header?.dataset.sticky === 'true' ? Math.min(closedHeaderHeight, win.innerHeight * .45) : 0;
    doc.documentElement.style?.setProperty('--anchor-offset', Math.ceil(height + 24) + 'px');
    const atBottom = win.scrollY > 0 && win.scrollY + win.innerHeight >= doc.documentElement.scrollHeight - 4;
    const section = visibleSection([...targets].filter(([, el]) => el.getClientRects().length).map(([id, el]) => ({ id, top: el.getBoundingClientRect().top })), height + Math.min(100, win.innerHeight * .15), win.innerHeight, atBottom);
    for (const { links, groups } of scopes) {
      const items = links.map(link => {
        const target = linkTarget(link.getAttribute('href'), current);
        const variant = link.closest('[data-nav-variant]')?.dataset.navVariant;
        return { href: link.getAttribute('href'), disabled: variant === (desktop.matches ? 'mobile' : 'desktop'), sectionFallback: newsPage && target && normalizePath(target.pathname) === '/explore' && !target.search && !target.hash };
      });
      const selected = currentNavigation(items, current, section);
      links.forEach((link, index) => {
        const active = index === selected?.index;
        link.classList.toggle('is-current', active);
        if (active) link.setAttribute('aria-current', selected.kind); else link.removeAttribute('aria-current');
      });
      groups.forEach(group => group.classList.toggle('has-current', !!group.querySelector('a[aria-current]')));
    }
    header?.classList.toggle('is-scrolled', win.scrollY > 16);
  }
  const request = onFrame(win, update);
  for (const event of ['scroll', 'resize', 'hashchange', 'popstate', 'pageshow', 'load']) win.addEventListener(event, request, { passive: true });
  desktop.addEventListener('change', request);
  if (win.ResizeObserver) { const observer = new win.ResizeObserver(request); observer.observe(doc.querySelector('main') || doc.body); if (header) observer.observe(header); }
  const account = doc.querySelector('[data-account-room]');
  if (account && win.MutationObserver) {
    const observer = new win.MutationObserver(request);
    observer.observe(account, { attributes: true, attributeFilter: ['data-account-view'] });
  }
  update();
}
