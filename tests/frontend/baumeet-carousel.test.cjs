const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { buildSync } = require('esbuild');

const themeRoot = path.resolve(__dirname, '../../sources/baumeet');
const compile = name => buildSync({ entryPoints: [path.join(themeRoot, 'assets/js/modules', name + '.js')], bundle: true, write: false, format: 'cjs' }).outputFiles[0].text;
const carouselCode = compile('carousel');
const sharedCode = compile('shared');
function load(code, globals = {}) {
  const module = { exports: {} };
  vm.runInNewContext(code, { module, exports: module.exports, ...globals });
  return module.exports;
}

class Element {
  constructor({ tagName = 'DIV', classes = [], dataset = {}, hidden = false } = {}) {
    this.tagName = tagName;
    this.dataset = { ...dataset };
    this.hidden = hidden;
    this.attributes = new Map();
    this.listeners = new Map();
    this.children = [];
    this.parentElement = null;
    this.textContent = '';
    this.offsetWidth = 640;
    this.classes = new Set(classes);
    this.classList = {
      add: name => this.classes.add(name),
      remove: name => this.classes.delete(name),
      contains: name => this.classes.has(name),
    };
  }
  addEventListener(type, callback, options) {
    if (!this.listeners.has(type)) this.listeners.set(type, []);
    this.listeners.get(type).push({ callback, once: Boolean(options?.once) });
  }
  emit(type, properties = {}) {
    const event = {
      target: this, relatedTarget: null, key: '', pointerType: 'mouse', clientX: 0, clientY: 0,
      altKey: false, ctrlKey: false, metaKey: false, defaultPrevented: false,
      preventDefault() { this.defaultPrevented = true; },
      stopPropagation() { this.stopped = true; },
      ...properties,
    };
    for (const listener of [...(this.listeners.get(type) || [])]) {
      if (listener.once) this.listeners.set(type, this.listeners.get(type).filter(item => item !== listener));
      listener.callback(event);
    }
    return event;
  }
  getAttribute(name) {
    if (this.attributes.has(name)) return this.attributes.get(name);
    if (name.startsWith('data-')) {
      const key = name.slice(5).replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
      return this.dataset[key] === undefined ? null : String(this.dataset[key]);
    }
    return null;
  }
  setAttribute(name, value) { this.attributes.set(name, String(value)); }
  removeAttribute(name) { this.attributes.delete(name); }
  matches(selector) {
    return selector.split(',').some(part => {
      const attributes = [...part.matchAll(/\[([^=\]]+)(?:=["']?([^"'\]]+)["']?)?\]/g)];
      for (const [, name, value] of attributes) {
        if (this.getAttribute(name) === null || (value !== undefined && this.getAttribute(name) !== value)) return false;
      }
      const base = part.replace(/\[[^\]]*\]/g, '').trim();
      const tag = base.match(/^[A-Za-z][\w-]*/)?.[0];
      if (tag && this.tagName !== tag.toUpperCase()) return false;
      return [...base.matchAll(/\.([\w-]+)/g)].every(([, name]) => this.classes.has(name));
    });
  }
  querySelectorAll(selector) {
    return this.children.flatMap(child => [child, ...child.querySelectorAll(selector)]).filter(child => child.matches(selector));
  }
  querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
  append(...children) { children.forEach(child => { child.parentElement = this; child.doc = this.doc; this.children.push(child); }); }
  contains(element) { return this === element || this.children.some(child => child.contains(element)); }
  closest(selector) { for (let item = this; item; item = item.parentElement) if (item.matches(selector)) return item; return null; }
  focus() { const doc = this.doc || this.parentElement?.doc; if (doc) doc.activeElement = this; }
}

function fixture({ reduced = false, motion = 'on', saveData = false, observer = true } = {}) {
  let time = 0;
  let timerID = 0;
  const timers = new Map();
  const observers = [];
  const doc = new Element({ tagName: '#DOCUMENT' });
  doc.doc = doc;
  doc.hidden = false;
  doc.documentElement = new Element({ dataset: { motion } });
  const media = new Element();
  media.matches = reduced;
  const win = {
    navigator: { connection: { saveData } },
    matchMedia: () => media,
    setTimeout(callback, delay) { timers.set(++timerID, { callback, delay, due: time + delay }); return timerID; },
    clearTimeout(id) { timers.delete(id); },
  };
  if (observer) win.IntersectionObserver = class {
    constructor(callback) { this.callback = callback; this.targets = new Set(); observers.push(this); }
    observe(target) { this.targets.add(target); }
  };
  const { createMotion } = load(sharedCode);
  const { initCarousel } = load(carouselCode, { Date: { now: () => time } });
  return {
    doc, win, media, timers,
    start() { initCarousel(doc, win, createMotion(doc, win)); },
    visible(target, isIntersecting) { observers.filter(item => item.targets.has(target)).forEach(item => item.callback([{ target, isIntersecting }])); },
    reduced(value) { media.matches = value; media.emit('change'); },
    hidden(value) { doc.hidden = value; doc.emit('visibilitychange'); },
    focus(root, target) { doc.activeElement = target; root.emit('focusin', { target }); },
    blur(root, relatedTarget = null) { doc.activeElement = relatedTarget; root.emit('focusout', { relatedTarget }); },
    autoTimers() { return [...timers.values()].filter(timer => timer.delay >= 2000).length; },
    advance(milliseconds) {
      const until = time + milliseconds;
      let guard = 0;
      while (true) {
        const pending = [...timers.entries()].filter(([, timer]) => timer.due <= until).sort((a, b) => a[1].due - b[1].due)[0];
        if (!pending) break;
        assert.ok(++guard < 1000, 'timer loop did not settle');
        time = pending[1].due;
        timers.delete(pending[0]);
        pending[1].callback();
      }
      time = until;
    },
  };
}

function addCarousel(f, { count = 3, autoplay = true } = {}) {
  const root = new Element({ dataset: { carousel: '', carouselAutoplay: String(autoplay), carouselInterval: '2', carouselAutohide: 'false' } });
  const track = new Element({ dataset: { carouselTrack: '' } });
  const slides = Array.from({ length: count }, () => new Element({ tagName: 'ARTICLE', dataset: { carouselSlide: '' } }));
  const links = slides.map(() => new Element({ tagName: 'A' }));
  links.forEach((link, index) => link.setAttribute('href', '/slide/' + (index + 1)));
  slides.forEach((slide, index) => slide.append(links[index]));
  track.append(...slides);
  const controls = new Element({ hidden: true, dataset: { carouselControls: '' } });
  const previous = new Element({ tagName: 'BUTTON', dataset: { carouselPrev: '' } });
  const next = new Element({ tagName: 'BUTTON', dataset: { carouselNext: '' } });
  const status = new Element({ dataset: { carouselStatus: '' } });
  const pause = new Element({ tagName: 'BUTTON', hidden: true, dataset: { carouselPause: '' } });
  controls.append(previous, status, next, pause);
  root.append(track, controls);
  f.doc.append(root);
  for (const element of [root, track, ...slides, ...links, controls, previous, next, status, pause]) element.doc = f.doc;
  return { root, track, slides, links, link: links[0], controls, previous, next, status, pause };
}

function addBackground(f, { type = 'video', autoResolve = true } = {}) {
  const root = new Element({ classes: ['home-search-banner', 'home-search-' + type], dataset: { backgroundMotion: 'true' } });
  const button = new Element({ tagName: 'BUTTON', hidden: true, dataset: { backgroundPause: '' } });
  let video;
  if (type === 'video') {
    video = new Element({ tagName: 'VIDEO', classes: ['home-search-video'] });
    video.requests = [];
    video.paused = true;
    video.pauseCalls = 0;
    video.pause = () => { video.paused = true; video.pauseCalls += 1; };
    video.play = () => {
      video.paused = false;
      const request = {};
      const promise = new Promise((resolve, reject) => { request.resolve = resolve; request.reject = reject; });
      video.requests.push(request);
      if (autoResolve) request.resolve();
      return promise;
    };
    root.append(video);
  }
  root.append(button);
  f.doc.append(root);
  return { root, button, video };
}

const settle = () => new Promise(resolve => setImmediate(resolve));
const visibleSlide = carousel => carousel.slides.findIndex(slide => !slide.hidden);

test('BauMeet carousel keeps every slide and static search backgrounds available without JavaScript', () => {
  const template = fs.readFileSync(path.join(themeRoot, 'templates/partials/home-blocks.html'), 'utf8');
  const carousel = template.split('{{define "home-carousel"}}')[1].split('{{define "home-search"}}')[0];
  assert.doesNotMatch(carousel.match(/<article[^>]+data-carousel-slide[^>]*>/)[0], /\bhidden\b/);
  assert.match(carousel, /data-carousel-controls hidden/);
  const video = template.match(/<video\s[^>]+>/)[0];
  assert.doesNotMatch(video, /\bautoplay\b/);
  assert.match(video, /preload="none"/);
  const css = fs.readFileSync(path.join(themeRoot, 'assets/css/modules/home-layout.css'), 'utf8');
  assert.match(css, /\.home-carousel-track\{display:grid/);
  assert.match(css, /\[data-background-motion=true\]\{[^}]*animation-play-state:paused/);
  assert.match(css, /\[data-background-playing=true\]\{animation-play-state:running/);
});

test('BauMeet carousel hides unnecessary controls and never schedules a single or empty slide', () => {
  for (const count of [0, 1]) {
    const f = fixture();
    const carousel = addCarousel(f, { count });
    f.start();
    f.visible(carousel.root, true);
    assert.equal(carousel.controls.hidden, true);
    assert.equal(carousel.pause.hidden, true);
    assert.equal(f.autoTimers(), 0);
    f.advance(10000);
    if (count) assert.equal(carousel.status.textContent, '1 / 1');
  }
});

test('BauMeet manual carousel wraps and ignores arrows typed into inputs or with modifiers', () => {
  const f = fixture();
  const c = addCarousel(f, { autoplay: false });
  f.start();
  assert.equal(c.controls.hidden, false);
  assert.equal(c.pause.hidden, true);
  assert.equal(visibleSlide(c), 0);
  c.previous.emit('click');
  assert.equal(visibleSlide(c), 2);
  assert.equal(c.status.textContent, '3 / 3');
  c.next.emit('click');
  assert.equal(visibleSlide(c), 0);
  assert.equal(c.root.emit('keydown', { key: 'ArrowRight', target: c.next }).defaultPrevented, true);
  assert.equal(visibleSlide(c), 1);
  c.root.emit('keydown', { key: 'ArrowLeft', ctrlKey: true });
  c.root.emit('keydown', { key: 'ArrowLeft', target: new Element({ tagName: 'INPUT' }) });
  assert.equal(visibleSlide(c), 1);
  assert.equal(f.autoTimers(), 0);
});

test('BauMeet keyboard carousel navigation moves focus out of the newly hidden slide', () => {
  const f = fixture();
  const c = addCarousel(f, { autoplay: false });
  f.start();
  f.focus(c.root, c.links[0]);
  c.root.emit('keydown', { key: 'ArrowRight', target: c.links[0] });
  assert.equal(visibleSlide(c), 1);
  assert.equal(f.doc.activeElement, c.links[1]);
  assert.equal(c.slides[1].contains(f.doc.activeElement), true);
  assert.equal(c.slides[0].hidden, true);
});

test('BauMeet filter Escape ignores handled events and focus outside the open filter', () => {
  const f = fixture();
  const panel = new Element({ classes: ['filter-panel'] });
  const summary = new Element({ tagName: 'SUMMARY' });
  const field = new Element({ tagName: 'INPUT' });
  panel.append(summary, field);
  f.doc.append(panel);
  f.start();
  panel.open = true;
  f.doc.activeElement = new Element();
  f.doc.emit('keydown', { key: 'Escape', defaultPrevented: true });
  assert.equal(panel.open, true);
  assert.notEqual(f.doc.activeElement, summary);
  f.doc.activeElement = field;
  f.doc.emit('keydown', { key: 'Escape', defaultPrevented: true });
  assert.equal(panel.open, true);
  assert.equal(f.doc.activeElement, field);
  const close = f.doc.emit('keydown', { key: 'Escape' });
  assert.equal(close.defaultPrevented, true);
  assert.equal(panel.open, false);
  assert.equal(f.doc.activeElement, summary);
});

test('BauMeet carousel timers advance silently and stop while hovered, offscreen or in a hidden tab', () => {
  const f = fixture();
  const c = addCarousel(f);
  f.start();
  f.visible(c.root, true);
  assert.equal(f.autoTimers(), 1);
  f.advance(1999);
  assert.equal(visibleSlide(c), 0);
  f.advance(1);
  assert.equal(visibleSlide(c), 1);
  assert.equal(c.status.getAttribute('aria-live'), 'off');
  assert.equal(f.autoTimers(), 1);
  c.root.emit('pointerenter');
  f.advance(6000);
  assert.equal(visibleSlide(c), 1);
  assert.equal(f.autoTimers(), 0);
  c.root.emit('pointerleave');
  f.visible(c.root, false);
  f.hidden(true);
  f.hidden(false);
  assert.equal(f.autoTimers(), 0);
  f.visible(c.root, true);
  assert.equal(f.autoTimers(), 1);
  f.advance(2000);
  assert.equal(visibleSlide(c), 2);
});

test('BauMeet focus stops autoplay until explicit play and play works with its button still focused', () => {
  const f = fixture();
  const c = addCarousel(f);
  f.start();
  f.visible(c.root, true);
  f.focus(c.root, c.link);
  assert.equal(f.autoTimers(), 0);
  assert.equal(c.pause.textContent, '播放轮播');
  f.blur(c.root);
  f.advance(6000);
  assert.equal(visibleSlide(c), 0);
  assert.equal(f.autoTimers(), 0);
  f.focus(c.root, c.pause);
  c.pause.emit('click');
  assert.equal(c.pause.textContent, '暂停轮播');
  assert.equal(f.autoTimers(), 1);
  f.advance(2000);
  assert.equal(visibleSlide(c), 1);
  f.blur(c.root, c.link);
  f.focus(c.root, c.link);
  assert.equal(f.autoTimers(), 0);
  assert.equal(c.pause.textContent, '播放轮播');
});

test('BauMeet pointer pause clicks preserve intent and cancelled gestures cannot change slides', () => {
  const f = fixture();
  const c = addCarousel(f);
  f.start();
  c.root.emit('pointerenter');
  c.pause.emit('pointerdown');
  f.focus(c.root, c.pause);
  c.pause.emit('pointerup');
  c.pause.emit('click');
  f.advance(0);
  assert.equal(c.pause.textContent, '播放轮播');
  c.pause.emit('pointerdown');
  c.pause.emit('pointerup');
  c.pause.emit('click');
  f.advance(0);
  assert.equal(c.pause.textContent, '暂停轮播');
  assert.equal(f.autoTimers(), 1);
  c.track.emit('pointerdown', { pointerType: 'touch', clientX: 200 });
  c.track.emit('pointercancel');
  c.track.emit('pointerup', { pointerType: 'touch', clientX: 10 });
  assert.equal(visibleSlide(c), 0);
  c.track.emit('pointerdown', { pointerType: 'touch', clientX: 200 });
  c.track.emit('pointerup', { pointerType: 'touch', clientX: 10 });
  assert.equal(visibleSlide(c), 1);
  assert.equal(c.track.emit('click').defaultPrevented, true);
  f.advance(501);
  assert.equal(c.track.emit('click').defaultPrevented, false);
});

test('BauMeet cancelled or incomplete pause clicks still stop autoplay when the control gained focus', () => {
  for (const finish of ['cancel', 'button-release-without-click', 'outside-release']) {
    const f = fixture();
    const c = addCarousel(f);
    f.start();
    c.root.emit('pointerenter');
    c.pause.emit('pointerdown');
    f.focus(c.root, c.pause);
    if (finish === 'cancel') c.pause.emit('pointercancel');
    if (finish === 'button-release-without-click') c.pause.emit('pointerup');
    if (finish === 'outside-release') f.doc.emit('pointerup', { target: new Element() });
    f.advance(0);
    c.root.emit('pointerleave');
    assert.equal(f.autoTimers(), 0, finish);
    f.advance(6000);
    assert.equal(visibleSlide(c), 0, finish);
    assert.equal(c.pause.textContent, '播放轮播', finish);
  }
});

test('BauMeet motion preferences stop timers but preserve manual navigation and user pause', () => {
  for (const options of [{ reduced: true }, { motion: 'off' }]) {
    const f = fixture(options);
    const c = addCarousel(f);
    f.start();
    f.visible(c.root, true);
    assert.equal(f.autoTimers(), 0);
    assert.equal(c.pause.hidden, true);
    c.next.emit('click');
    assert.equal(visibleSlide(c), 1);
    assert.equal(c.slides[1].classList.contains('is-entering'), false);
  }
  const f = fixture();
  const c = addCarousel(f);
  f.start();
  f.visible(c.root, true);
  c.pause.emit('click');
  f.reduced(true);
  f.reduced(false);
  f.hidden(true);
  f.hidden(false);
  assert.equal(f.autoTimers(), 0);
  assert.equal(c.pause.textContent, '播放轮播');
});

test('BauMeet Save-Data defaults to static carousel and video while allowing explicit playback', async () => {
  const f = fixture({ saveData: true });
  const c = addCarousel(f);
  const background = addBackground(f);
  f.start();
  f.visible(c.root, true);
  f.visible(background.root, true);
  assert.equal(f.autoTimers(), 0);
  assert.equal(background.video.requests.length, 0);
  assert.equal(c.pause.textContent, '播放轮播');
  assert.equal(background.button.textContent, '播放背景');
  c.pause.emit('click');
  background.button.emit('click');
  await settle();
  assert.equal(f.autoTimers(), 1);
  assert.equal(background.video.requests.length, 1);
  assert.equal(background.video.dataset.playing, 'true');
});

test('BauMeet background video pauses for visibility and live motion changes and retains user pause', async () => {
  const f = fixture();
  const b = addBackground(f);
  f.start();
  assert.equal(b.video.requests.length, 0);
  f.visible(b.root, true);
  await settle();
  assert.equal(b.video.dataset.playing, 'true');
  f.hidden(true);
  assert.equal(b.video.paused, true);
  assert.equal(b.video.dataset.playing, undefined);
  f.hidden(false);
  await settle();
  assert.equal(b.video.dataset.playing, 'true');
  f.reduced(true);
  assert.equal(b.video.paused, true);
  assert.equal(b.button.hidden, true);
  f.reduced(false);
  await settle();
  b.button.emit('click');
  const requests = b.video.requests.length;
  f.hidden(true);
  f.hidden(false);
  f.reduced(true);
  f.reduced(false);
  await settle();
  assert.equal(b.video.requests.length, requests);
  assert.equal(b.video.paused, true);
  assert.equal(b.root.dataset.backgroundPlaying, 'false');
  assert.equal(b.button.textContent, '播放背景');
});

test('BauMeet reduced or disabled motion never starts a background video', async () => {
  for (const options of [{ reduced: true }, { motion: 'off' }]) {
    const f = fixture(options);
    const b = addBackground(f);
    f.start();
    f.visible(b.root, true);
    await settle();
    assert.equal(b.video.requests.length, 0);
    assert.equal(b.video.paused, true);
    assert.equal(b.video.dataset.playing, undefined);
    assert.equal(b.root.dataset.backgroundPlaying, 'false');
    assert.equal(b.button.hidden, true);
  }
});

test('BauMeet gradient motion is static until visible and respects pause without IntersectionObserver too', () => {
  for (const observer of [true, false]) {
    const f = fixture({ observer });
    const b = addBackground(f, { type: 'gradient' });
    f.start();
    if (observer) {
      assert.equal(b.root.dataset.backgroundPlaying, 'false');
      f.visible(b.root, true);
    }
    assert.equal(b.root.dataset.backgroundPlaying, 'true');
    b.button.emit('click');
    assert.equal(b.root.dataset.backgroundPlaying, 'false');
    f.hidden(true);
    f.hidden(false);
    assert.equal(b.root.dataset.backgroundPlaying, 'false');
  }
});

test('BauMeet a late video result cannot restart a paused background or overwrite a newer play', async () => {
  const f = fixture();
  const b = addBackground(f, { autoResolve: false });
  f.start();
  f.visible(b.root, true);
  const first = b.video.requests[0];
  b.button.emit('click');
  first.resolve();
  await settle();
  assert.equal(b.video.paused, true);
  assert.equal(b.video.dataset.playing, undefined);
  b.button.emit('click');
  const second = b.video.requests[1];
  b.button.emit('click');
  b.button.emit('click');
  const third = b.video.requests[2];
  third.resolve();
  await settle();
  second.reject(new Error('earlier play was aborted'));
  await settle();
  assert.equal(b.root.dataset.backgroundPlaying, 'true');
  assert.equal(b.video.dataset.playing, 'true');
  assert.equal(b.button.textContent, '暂停背景');
});

test('BauMeet rejected video playback restores a static background and exposes an honest retry control', async () => {
  const f = fixture();
  const b = addBackground(f, { autoResolve: false });
  f.start();
  f.visible(b.root, true);
  b.video.requests[0].reject(new Error('playback blocked'));
  await settle();
  assert.equal(b.video.paused, true);
  assert.equal(b.video.dataset.playing, undefined);
  assert.equal(b.root.dataset.backgroundPlaying, 'false');
  assert.equal(b.button.textContent, '播放背景');
  b.button.emit('click');
  b.video.requests[1].resolve();
  await settle();
  assert.equal(b.video.dataset.playing, 'true');
  assert.equal(b.button.textContent, '暂停背景');
});
