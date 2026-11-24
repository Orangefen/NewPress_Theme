export function initFeedView(doc, win) {
  const requested = new URL(win.location.href).searchParams.get('view');
  doc.querySelectorAll('[data-feed-default-view]').forEach(feed => {
    const view = ['list', 'grid'].includes(requested) ? requested : feed.dataset.feedDefaultView === 'list' ? 'list' : 'grid';
    feed.dataset.feedView = view;
    feed.querySelectorAll('[data-feed-view-controls]').forEach(controls => { controls.hidden = false; });
    feed.querySelectorAll('[data-feed-view-link]').forEach(link => {
      let selected = false;
      try {
        const target = new URL(link.getAttribute('href'), win.location.href);
        selected = target.origin === win.location.origin && target.searchParams.get('view') === view;
      } catch { /* A malformed destination must not block the other controls. */ }
      if (selected) link.setAttribute('aria-current', 'page'); else link.removeAttribute('aria-current');
    });
  });
}
