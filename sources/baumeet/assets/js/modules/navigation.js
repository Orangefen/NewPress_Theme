import { focusWithoutScroll, plainClick } from './shared.js';

const focusables = root => [...root.querySelectorAll('a[href],button:not([disabled]),summary,[tabindex="0"]')].filter(element => element.getClientRects().length && !element.closest('[hidden],[inert]'));
const summaryOf = group => group.querySelector(':scope > summary');

export function initNavigation(doc, win) {
  const header = doc.querySelector('.site-header');
  const toggle = doc.querySelector('[data-menu-toggle]');
  const nav = doc.getElementById(toggle?.getAttribute('aria-controls') || 'primary-nav');
  const landmarks = [...doc.querySelectorAll('[data-navigation]')];
  const groups = landmarks.flatMap(element => [...element.querySelectorAll('.nav-group')]);
  if (!landmarks.length) return;
  const desktop = win.matchMedia('(min-width: 901px)');
  let menuOpen = false;
  const syncSummary = group => summaryOf(group)?.setAttribute('aria-expanded', String(group.open));
  const closeBranch = group => { group.open = false; syncSummary(group); group.querySelectorAll('.nav-group').forEach(child => { child.open = false; syncSummary(child); }); };
  const closeGroups = except => groups.forEach(group => { if (!except || (!group.contains(except) && !except.contains(group))) closeBranch(group); });
  const fitDropdown = group => {
    const dropdown = group.querySelector(':scope > .nav-dropdown');
    if (!dropdown || !desktop.matches || group.parentElement?.closest('.nav-group')) return;
    delete dropdown.dataset.align; delete dropdown.dataset.direction;
    let rect = dropdown.getBoundingClientRect();
    if (rect.right > win.innerWidth - 16) dropdown.dataset.align = 'end';
    if (dropdown.getBoundingClientRect().left < 16) dropdown.dataset.align = 'start';
    rect = dropdown.getBoundingClientRect();
    if (rect.bottom > win.innerHeight - 16 && group.getBoundingClientRect().top > rect.height + 16) dropdown.dataset.direction = 'up';
  };

  function setMenu(open, restoreFocus = false) {
    if (!header || !toggle || !nav) return;
    open = !!open && !desktop.matches;
    menuOpen = open;
    toggle.setAttribute('aria-expanded', String(open));
    toggle.setAttribute('aria-label', open ? '收起主导航' : '展开主导航');
    if (open) {
      header.dataset.menuOpen = 'true';
      const current = nav.querySelector('a[aria-current]');
      let ancestor = current?.closest('.nav-group');
      while (ancestor) { ancestor.open = true; ancestor = ancestor.parentElement?.closest('.nav-group'); }
      focusWithoutScroll(current?.getClientRects().length ? current : focusables(nav)[0]);
    } else {
      delete header.dataset.menuOpen;
      groups.filter(group => nav.contains(group)).forEach(closeBranch);
      if (restoreFocus) focusWithoutScroll(toggle);
    }
  }

  groups.forEach((group, index) => {
    const summary = summaryOf(group);
    const dropdown = group.querySelector(':scope > .nav-dropdown');
    if (summary && dropdown) {
      if (!dropdown.id) {
        const base = 'navigation-panel-' + (index + 1);
        let id = base;
        for (let suffix = 2; doc.getElementById(id); suffix++) id = base + '-' + suffix;
        dropdown.id = id;
      }
      summary.setAttribute('aria-controls', dropdown.id);
      syncSummary(group);
      summary.addEventListener('keydown', event => {
        if (!['ArrowDown', 'ArrowUp'].includes(event.key)) return;
        event.preventDefault(); group.open = true; closeGroups(group); syncSummary(group); fitDropdown(group);
        const options = focusables(dropdown);
        focusWithoutScroll(event.key === 'ArrowDown' ? options[0] : options.at(-1));
      });
    }
    group.addEventListener('toggle', event => {
      if (event.target !== group) return;
      if (group.open) { closeGroups(group); fitDropdown(group); } else group.querySelectorAll('.nav-group').forEach(child => { child.open = false; });
      groups.forEach(syncSummary);
    });
  });

  landmarks.forEach(landmark => landmark.addEventListener('click', event => {
    const link = event.target.closest('a[href]');
    if (!link || !plainClick(event)) return;
    const opener = link.closest('.nav-group');
    const focused = doc.activeElement;
    if (menuOpen) setMenu(false, nav?.contains(focused)); else closeGroups();
    if (opener && focused === link && !link.getClientRects().length && desktop.matches) {
      let outer = opener; while (outer.parentElement?.closest('.nav-group')) outer = outer.parentElement.closest('.nav-group');
      focusWithoutScroll(summaryOf(outer));
    }
  }));

  toggle?.addEventListener('click', () => setMenu(!menuOpen));
  doc.addEventListener('click', event => {
    if (toggle?.contains(event.target)) return;
    groups.forEach(group => { if (!group.contains(event.target)) closeBranch(group); });
    if (menuOpen && !header?.contains(event.target)) setMenu(false);
    else if (event.target.closest('[data-search-open]')) setMenu(false);
  });
  doc.addEventListener('focusin', event => {
    groups.forEach(group => { if (!group.contains(event.target)) closeBranch(group); });
    if (menuOpen && !header?.contains(event.target)) setMenu(false);
  });
  doc.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || event.defaultPrevented) return;
    const focused = doc.activeElement?.closest('.nav-group[open]');
    if (focused && groups.includes(focused)) { event.preventDefault(); closeBranch(focused); focusWithoutScroll(summaryOf(focused)); return; }
    if (menuOpen) { event.preventDefault(); setMenu(false, true); return; }
    closeGroups();
  });
  const resetForViewport = () => {
    const focused = doc.activeElement;
    const wasInNav = nav?.contains(focused);
    setMenu(false); closeGroups();
    if (wasInNav && !focused.getClientRects().length) focusWithoutScroll(desktop.matches ? header?.querySelector('.brand') : toggle);
    else if (focused === toggle && desktop.matches) focusWithoutScroll(header?.querySelector('.brand'));
  };
  desktop.addEventListener('change', resetForViewport);
  let viewportWidth = win.innerWidth;
  win.addEventListener('resize', () => {
    if (viewportWidth === win.innerWidth) return;
    viewportWidth = win.innerWidth;
    resetForViewport();
  });
  win.addEventListener('pagehide', () => { setMenu(false); closeGroups(); });
  win.addEventListener('pageshow', () => { setMenu(false); closeGroups(); });
  if (header && toggle && nav) { header.dataset.menuReady = 'true'; toggle.hidden = false; }
}
