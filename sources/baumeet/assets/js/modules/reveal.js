export function initReveal(doc, win, motion) {
  const root = doc.documentElement;
  const elements = [...doc.querySelectorAll('[data-reveal]')];
  if (!elements.length) return;
  const showAll = () => {
    elements.forEach(element => element.classList.add('is-visible'));
    delete root.dataset.motionReady;
  };
  if (!motion.allowed() || typeof win.IntersectionObserver !== 'function') { showAll(); return; }
  let observer;
  try {
    observer = new win.IntersectionObserver(entries => {
      entries.forEach(entry => {
        if (!entry.isIntersecting) return;
        entry.target.classList.add('is-visible');
        observer.unobserve(entry.target);
      });
    }, { threshold: 0.08, rootMargin: '0px 0px 24px 0px' });
    elements.forEach(element => {
      if (element.getBoundingClientRect().top < win.innerHeight * 0.96) element.classList.add('is-visible');
      else observer.observe(element);
    });
    root.dataset.motionReady = 'true';
    motion.media.addEventListener('change', () => {
      if (motion.media.matches) { observer.disconnect(); showAll(); }
    });
  } catch {
    observer?.disconnect();
    showAll();
  }
}
