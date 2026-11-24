(async () => {
  const story = document.querySelector('[data-story]');
  if (!story || !CSS.supports('position', 'sticky') || innerHeight < 410) return;

  const header = document.querySelector('[data-header]');
  const sections = new Map();
  for (const [key, cue] of [['specs', '继续查看规格'], ['news', '继续查看动态']]) {
    const element = document.querySelector('[data-' + key + ']');
    if (element?.id) sections.set('#' + element.id, { key, element, cue });
  }
  const experience = story.querySelector('[data-experience]');
  const stage = story.querySelector('[data-stage]');
  const windowBox = stage?.querySelector('[data-model-window]');
  const canvas = stage?.querySelector('[data-model-canvas]');
  const poster = story.querySelector('[data-model-poster]');
  const label = story.querySelector('[data-view-label]');
  const indexLabel = story.querySelector('[data-index]');
  const totalLabel = story.querySelector('[data-total]');
  const scrollCue = story.querySelector('[data-scroll-cue]');
  const chapterArea = story.querySelector('.chapters');
  const copyArea = story.querySelector('.story-copy');
  const rail = [...story.querySelectorAll('[data-rail] a')];
  const chapters = [...story.querySelectorAll('[data-chapter]')];
  const navigation = header ? [...header.querySelectorAll('[data-nav]')] : [];
  const stops = story.querySelector('[data-stops]');
  const span = chapters.length - 1;
  if (!experience || !stage || !windowBox || !poster || !stops || !chapterArea || span < 1 ||
      chapters.some(chapter => !chapter.id || !chapter.dataset.poster)) return;

  const modelSrc = story.dataset.modelSrc;
  const hasModel = Boolean(modelSrc && canvas?.getContext);
  if (story.hasAttribute('data-poster-only')) {
    // Preflight every custom image without waiting for lazy in-document
    // copies. Incomplete media keeps all chapter text and native links visible.
    const images = [...new Set(chapters.map(chapter => chapter.dataset.poster))];
    const ready = await Promise.all(images.map(src => new Promise(resolve => {
      const image = new Image();
      const finish = valid => {
        image.onload = image.onerror = null;
        resolve(valid);
      };
      image.onerror = () => finish(false);
      image.onload = async () => {
        try {
          if (image.decode) await image.decode();
          finish(true);
        } catch {
          finish(false);
        }
      };
      image.src = src;
    })));
    if (!ready.every(Boolean)) return;
  }
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
  const chapterNumber = index => String(index + 1).padStart(2, '0');
  const initialHash = location.hash;
  const anchors = new Map();
  const chapterIds = chapters.map(chapter => chapter.id);
  const markers = [];
  const events = new AbortController();
  const signal = events.signal;
  let geometry, scene, sceneRequest, reduced = motion.matches, active = -1, activeNav;
  let shown = 0, requestedFrame = 0, previousTime = 0, fit = true, needsDraw = true, lost = false, refreshLighting = false;
  let focusStep = null, observer, stopped = false;

  function contentFits() {
    if (innerHeight < 410) return false;
    const scrubbed = story.classList.contains('is-scrubbed');
    const hidden = chapters.map(chapter => chapter.hidden);
    story.classList.add('is-scrubbed');
    const layout = getComputedStyle(experience);
    const availableHeight = experience.clientHeight - parseFloat(layout.paddingTop) - parseFloat(layout.paddingBottom);
    const copyIsGridItem = copyArea && getComputedStyle(copyArea).display !== 'contents';
    let fits = true;
    for (let index = 0; index < chapters.length; index++) {
      chapters.forEach((chapter, number) => { chapter.hidden = number !== index; });
      const chapter = chapters[index];
      const content = chapter.querySelector('.chapter-content') || chapter;
      if (Math.max(chapter.offsetHeight, content.offsetHeight) > chapterArea.clientHeight + 1 ||
          (copyIsGridItem && copyArea.offsetHeight > availableHeight + 1) ||
          experience.scrollHeight > experience.clientHeight + 1 || windowBox.clientHeight < 120) {
        fits = false;
        break;
      }
    }
    chapters.forEach((chapter, number) => { chapter.hidden = hidden[number]; });
    if (!scrubbed) story.classList.remove('is-scrubbed');
    return fits;
  }

  function useStaticLayout() {
    if (stopped) return;
    const preserveStep = geometry && active >= 0 && window.scrollY >= geometry.top &&
      window.scrollY <= geometry.top + geometry.travel + geometry.viewport;
    stopped = true;
    events.abort();
    observer?.disconnect();
    cancelAnimationFrame(requestedFrame);
    requestedFrame = 0;
    if (sceneRequest) sceneRequest.onload = null;
    scene = null;
    markers.forEach(marker => marker.remove());
    chapters.forEach((chapter, number) => {
      chapter.id = chapterIds[number];
      chapter.hidden = false;
    });
    story.classList.remove('is-scrubbed');
    story.style.removeProperty('--mp-steps');
    stage.removeAttribute('data-live');
    stage.removeAttribute('data-open');
    navigation.forEach(link => link.removeAttribute('aria-current'));
    if (preserveStep) window.scrollTo({
      top: chapters[active].getBoundingClientRect().top + window.scrollY - (header?.offsetHeight || 0),
      behavior: 'instant',
    });
  }

  function refreshLayout() {
    if (stopped) return;
    if (!contentFits()) useStaticLayout(); else measure();
  }

  // Measure actual configured copy before moving any fragment identifiers.
  // Long translations and short windows retain the complete natural flow.
  if (!contentFits()) return;

  // Native fragment links still work with JS disabled. With the sticky layout,
  // the same fragments point to their physical stops along the scroll track.
  chapters.forEach((chapter, number) => {
    const marker = document.createElement('span');
    marker.id = chapter.id;
    anchors.set('#' + marker.id, number);
    chapter.removeAttribute('id');
    stops.append(marker);
    markers.push(marker);
    chapter.hidden = number !== 0;
  });
  const railSteps = rail.map(link => ({ link, step: anchors.get(link.hash) }));
  story.style.setProperty('--mp-steps', span);
  if (totalLabel) totalLabel.textContent = chapterNumber(span);
  story.classList.add('is-scrubbed');

  function setMode(live) {
    stage.toggleAttribute('data-live', live);
    if (!live && active >= 0) showPoster(active);
  }

  function showPoster(step) {
    const { poster: src, posterAlt: alt = '' } = chapters[step].dataset;
    if (poster.getAttribute('src') !== src) poster.src = src;
    if (poster.alt !== alt) poster.alt = alt;
  }

  function select(step) {
    active = step;
    const chapter = chapters[step];
    chapters.forEach((item, i) => { item.hidden = i !== step; });
    railSteps.forEach(item => item.step === step ? item.link.setAttribute('aria-current', 'step') : item.link.removeAttribute('aria-current'));
    if (indexLabel) indexLabel.textContent = chapterNumber(step);
    if (scrollCue) {
      const cue = step === span ? geometry.following[0]?.cue : hasModel ? '滚动查看结构' : '滚动查看详情';
      scrollCue.textContent = cue || '';
      const hint = scrollCue.closest('.rail-hint') || scrollCue;
      hint.hidden = !cue;
    }
    if (label) label.textContent = chapter.dataset.label || chapter.querySelector('h1,h2')?.textContent || '';
    if (!stage.hasAttribute('data-live')) showPoster(step);
  }

  function focusHeading(element) {
    const heading = element.querySelector('h1,h2');
    if (!heading) return;
    heading.tabIndex = -1;
    heading.focus({ preventScroll: true });
  }

  function measure() {
    if (stopped) return;
    const y = window.scrollY;
    const headerHeight = header?.offsetHeight || 0;
    const pageTop = element => element.getBoundingClientRect().top + y - headerHeight;
    const following = [...sections].map(([hash, section]) => ({ ...section, hash, top: pageTop(section.element) }))
      .sort((left, right) => left.top - right.top);
    geometry = {
      top: pageTop(story),
      travel: Math.max(story.offsetHeight - experience.offsetHeight, 1),
      following,
      viewport: innerHeight,
      lastScrollY: document.documentElement.scrollHeight - innerHeight,
    };
    fit = true;
    queue();
  }

  function jumpTo(hash, behavior) {
    const step = anchors.get(hash);
    const top = step === undefined ? geometry.following.find(section => section.hash === hash)?.top
      : geometry.top + step / span * geometry.travel;
    if (top !== undefined) window.scrollTo({ top, behavior });
  }

  function setNav(section) {
    if (section === activeNav) return;
    activeNav = section;
    navigation.forEach(link => link.dataset.nav === section ? link.setAttribute('aria-current', 'location') : link.removeAttribute('aria-current'));
  }

  function queue() {
    if (!stopped && !requestedFrame) requestedFrame = requestAnimationFrame(update);
  }

  function update(now) {
    requestedFrame = 0;
    if (stopped || !geometry) return;
    const y = window.scrollY;
    const target = clamp((y - geometry.top) / geometry.travel * span, 0, span);
    const lastShown = shown;
    // A short, time-based catch-up softens discrete wheel deltas without a
    // spring, so the components never overshoot or bounce on reversal.
    const seconds = previousTime ? Math.min((now - previousTime) / 1000, .06) : 0;
    const distance = target - shown;
    shown = reduced || Math.abs(distance) < .004 ? target : shown + distance * (1 - Math.exp(-seconds * 15));
    previousTime = now;
    const step = clamp(Math.floor(shown + .78), 0, span);
    const stepChanged = active !== step;
    if (stepChanged) select(step);
    if (stepChanged || lastShown !== shown || needsDraw) {
      railSteps.forEach(({ link, step }) => {
        if (step !== undefined) link.style.setProperty('--fill', clamp(shown - step, 0, 1));
      });
      if (hasModel) stage.toggleAttribute('data-open', shown > .22);
    }
    if (focusStep?.step === step) {
      if (document.activeElement === document.body || document.activeElement === focusStep.link) focusHeading(chapters[step]);
      focusStep = null;
    }

    const atEnd = y >= geometry.lastScrollY - 2;
    let nextNav = step > 0 ? 'structure' : 'overview';
    for (const { key, top } of geometry.following) {
      if (y >= top - (atEnd ? geometry.viewport * .48 : 25)) nextNav = key;
    }
    setNav(nextNav);

    if (scene && !reduced && !lost && y < geometry.top + geometry.travel + geometry.viewport && (fit || needsDraw || lastShown !== shown || stepChanged)) {
      if (refreshLighting) {
        scene.restoreLighting();
        refreshLighting = false;
      }
      if (fit) {
        scene.resize(windowBox.clientWidth, windowBox.clientHeight);
        fit = false;
      }
      scene.draw(shown, step);
      if (!stage.hasAttribute('data-live')) setMode(true);
    }
    needsDraw = false;
    if (target !== shown) queue(); else previousTime = 0;
  }

  function requestModel() {
    if (stopped || sceneRequest || reduced || !hasModel) return;
    const script = document.createElement('script');
    sceneRequest = script;
    script.src = modelSrc;
    script.onload = () => {
      if (stopped) return;
      try {
        scene = window.NewPressMyPhoneScene?.(canvas, stage);
        delete window.NewPressMyPhoneScene;
      } catch {
        // Static chapter views use the same artwork when WebGL can't start.
        setMode(false);
      }
      fit = needsDraw = true;
      queue();
    };
    document.head.append(script);
  }

  canvas?.addEventListener('webglcontextlost', event => {
    event.preventDefault();
    lost = true;
    setMode(false);
  }, { signal });
  canvas?.addEventListener('webglcontextrestored', () => {
    lost = false;
    refreshLighting = true;
    fit = needsDraw = true;
    queue();
  }, { signal });
  motion.addEventListener('change', event => {
    reduced = event.matches;
    if (reduced) setMode(false); else requestModel();
    fit = needsDraw = true;
    queue();
  }, { signal });

  // Keep normal URL fragments for shared links and browser history. Drive the
  // jump from the same measured track used by the renderer.
  const hasJump = hash => anchors.has(hash) || sections.has(hash);
  document.addEventListener('click', event => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const link = event.target.closest?.('a[href^="#"]');
    if (!link || (link.target && link.target !== '_self') || link.hasAttribute('download') || !hasJump(link.hash)) return;
    event.preventDefault();
    focusStep = null;
    if (event.detail === 0) {
      const step = anchors.get(link.hash);
      if (step !== undefined) focusStep = { step, link };
      else focusHeading(sections.get(link.hash).element);
    }
    if (location.hash !== link.hash) {
      // The fragmentless entry has no physical stop. Remember its position
      // before scrolling so Back also works after a keyboard jump.
      const state = history.state;
      if (!location.hash && (state === null || Object.getPrototypeOf(state) === Object.prototype)) {
        history.replaceState({ ...state, newPressMyPhoneScroll: window.scrollY }, '');
      }
      history.pushState(null, '', link.hash);
    }
    jumpTo(link.hash, reduced ? 'instant' : 'smooth');
    queue();
  }, { signal });
  window.addEventListener('hashchange', () => {
    focusStep = null;
    if (hasJump(location.hash)) {
      jumpTo(location.hash, 'instant');
    } else if (!location.hash && Number.isFinite(history.state?.newPressMyPhoneScroll)) {
      window.scrollTo({ top: history.state.newPressMyPhoneScroll, behavior: 'instant' });
    }
  }, { signal });

  window.addEventListener('scroll', queue, { passive: true, signal });
  window.addEventListener('resize', refreshLayout, { passive: true, signal });
  window.addEventListener('pageshow', refreshLayout, { signal });
  if (document.fonts) {
    document.fonts.addEventListener('loadingdone', refreshLayout, { signal });
    document.fonts.ready.then(refreshLayout);
  }
  if (window.ResizeObserver) {
    observer = new ResizeObserver(measure);
    observer.observe(document.body);
    observer.observe(story);
    observer.observe(experience);
    observer.observe(windowBox);
  }
  measure();
  if (hasJump(initialHash)) {
    // Map a deep link before drawing the first frame, including fresh visits.
    shown = anchors.get(initialHash) ?? span;
    jumpTo(initialHash, 'instant');
  }
  requestModel();
})();
