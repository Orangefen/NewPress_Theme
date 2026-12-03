const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const { buildSync } = require('esbuild');

const entry = path.join(__dirname, '../../sources/baumeet/assets/js/baumeet.source.js');
const source = buildSync({ entryPoints:[entry], bundle:true, write:false, format:'iife' }).outputFiles[0].text;
function loadModule(name) {
  const code = buildSync({ entryPoints:[path.join(path.dirname(entry), 'modules', name + '.js')], bundle:true, write:false, format:'cjs' }).outputFiles[0].text;
  const module = { exports:{} }; vm.runInNewContext(code, { module, exports:module.exports, URL, Uint8Array }); return module.exports;
}
const navigation = loadModule('navigation');
const navigationState = loadModule('navigation-state');
const reading = loadModule('reading');
const commands = loadModule('module-commands');
const feedView = loadModule('feed-view');

class Element {
  constructor(props = {}) {
    this.dataset = {};
    this.attributes = new Map();
    this.listeners = new Map();
    this.selectors = new Map();
    this.classes = new Set();
    this.classList = { add: name => this.classes.add(name), remove: name => this.classes.delete(name), contains: name => this.classes.has(name), toggle: (name, state) => { if (state === undefined) state = !this.classes.has(name); state ? this.classes.add(name) : this.classes.delete(name); } };
    this.children = [];
    this.parentElement = null;
    this.open = false;
    this.hidden = false;
    this.isConnected = true;
    this.textContent = '';
    this.rect = { left: 0, top: 0, right: 600, bottom: 400, height: 400 };
    Object.assign(this, props);
  }
  setAttribute(name, value) { this.attributes.set(name, String(value)); }
  getAttribute(name) { return this.attributes.get(name) ?? null; }
  hasAttribute(name) { return this.attributes.has(name); }
  removeAttribute(name) { this.attributes.delete(name); }
  addEventListener(name, callback) { if (!this.listeners.has(name)) this.listeners.set(name, []); this.listeners.get(name).push(callback); }
  emit(name, props = {}) {
    const event = { target: this, button: 0, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, ...props };
    for (const callback of this.listeners.get(name) || []) callback(event);
    return event;
  }
  querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
  querySelectorAll(selector) {
    if (this.selectors.has(selector)) return this.selectors.get(selector);
    const all = this.children.flatMap(child => child instanceof Element ? [child, ...child.querySelectorAll('*')] : []);
    if (selector === '*') return all;
    if (selector === '.nav-group') return all.filter(child => child.group);
    if (selector === ':scope > summary') return this.children.filter(child => child.summary);
    if (selector === ':scope > .nav-dropdown') return this.children.filter(child => child.dropdown);
    if (selector === 'a[href]') return all.filter(child => child.hasAttribute('href'));
    if (selector === 'a[aria-current]') return all.filter(child => child.hasAttribute('href') && child.hasAttribute('aria-current'));
    if (selector.startsWith('a[href],button')) return all.filter(child => child.focusable || child.summary || child.hasAttribute('href'));
    if (selector === 'h2,h3') return all.filter(child => ['H2', 'H3'].includes(child.tagName));
    return [];
  }
  bind(selector, ...elements) { this.selectors.set(selector, elements); return this; }
  closest(selector) {
    for (let element = this; element; element = element.parentElement) {
      if (selector === '.nav-group' && element.group || selector === '.nav-group[open]' && element.group && element.open || selector === 'a[href]' && element.hasAttribute('href') || selector === '[data-nav-variant]' && element.dataset.navVariant || selector === '[hidden],[inert]' && (element.hidden || element.inert) || selector === '[hidden],[data-toc-ignore]' && element.hidden || selector === '[data-search-open]' && element.searchOpener) return element;
    }
    return null;
  }
  append(...elements) { elements.forEach(element => { if (element instanceof Element) { element.parentElement = this; element.doc ||= this.doc; } this.children.push(element); }); }
  contains(element) { return element === this || this.children.some(child => child instanceof Element && child.contains(element)); }
  focus() { this.focused = true; if (this.doc) this.doc.activeElement = this; }
  getBoundingClientRect() { return this.rect; }
  getClientRects() {
    for (let node = this; node; node = node.parentElement) {
      if (node.hidden || (node.parentElement?.group && !node.parentElement.open && !node.summary)) return [];
      const desktop = node.doc?.desktopMedia;
      if (desktop && (node.dataset.navVariant === 'mobile' && desktop.matches || node.dataset.navVariant === 'desktop' && !desktop.matches)) return [];
      if (node.nav && desktop && !desktop.matches && node.parentElement?.dataset.menuReady && !node.parentElement.dataset.menuOpen) return [];
    }
    return [this.rect];
  }
}

function fixture({ reduced = false, motion = 'on' } = {}) {
  const document = new Element();
  document.documentElement = new Element({ dataset: { motion } });
  document.body = new Element();
  document.ids = new Map();
  document.getElementById = id => document.ids.get(id) || null;
  const media = new Element({ matches: reduced });
  const desktop = new Element({ matches: false });
  const timers = new Map();
  let timer = 0;
  const window = new Element({
    innerHeight: 800,
    innerWidth: 390,
    scrollY: 0,
    location: { href:'https://baumeet.test/', origin:'https://baumeet.test', pathname:'/', search:'' },
    matchMedia: query => query.includes('prefers-reduced-motion') ? media : desktop,
    setTimeout: callback => { timers.set(++timer, callback); return timer; },
    clearTimeout: id => timers.delete(id),
    requestAnimationFrame: callback => callback(),
  });
  return { document, window, media, desktop, timers, start() { vm.runInNewContext(source, { document, window, URL, IntersectionObserver: window.IntersectionObserver }); } };
}

function addLab(f) {
  const lab = new Element();
  const board = new Element({ dataset: { composition: 'balance' } });
  const title = new Element();
  const description = new Element();
  const shuffle = new Element();
  const buttons = ['balance', 'rhythm', 'play', 'bad-state'].map(composition => new Element({ dataset: { composition } }));
  lab.bind('[data-artboard]', board).bind('button[data-composition]', ...buttons).bind('[data-composition-title]', title).bind('[data-composition-description]', description).bind('[data-shuffle]', shuffle);
  f.document.bind('.composition-lab', lab);
  return { lab, board, title, description, shuffle, buttons };
}

test('BauMeet composition controls cycle accessible states and ignore unsupported choices', () => {
  const f = fixture();
  const { lab, board, title, description, shuffle, buttons } = addLab(f);
  f.start();
  assert.equal(lab.dataset.labReady, 'true');
  assert.equal(buttons[0].getAttribute('aria-pressed'), 'true');
  buttons[1].emit('click');
  assert.equal(board.dataset.composition, 'rhythm');
  assert.match(title.textContent, /节奏/);
  assert.match(description.textContent, /节奏/);
  assert.match(board.getAttribute('aria-label'), /节奏.*节奏/);
  assert.equal(buttons[0].getAttribute('aria-pressed'), 'false');
  assert.equal(buttons[1].getAttribute('aria-pressed'), 'true');
  buttons[3].emit('click');
  assert.equal(board.dataset.composition, 'rhythm');
  shuffle.emit('click');
  assert.equal(board.dataset.composition, 'play');
  shuffle.emit('click');
  assert.equal(board.dataset.composition, 'balance');
});

test('BauMeet honors both the operating system and site motion preferences', () => {
  for (const preference of [{ reduced: true }, { motion: 'off' }]) {
    const f = fixture(preference);
    const lab = addLab(f);
    const reveal = new Element();
    f.document.bind('[data-reveal]', reveal);
    f.start();
    lab.buttons[2].emit('click');
    assert.equal(lab.board.dataset.composition, 'play');
    assert.equal(lab.board.classList.contains('is-changing'), false);
    assert.equal(reveal.classList.contains('is-visible'), true);
    assert.equal(f.document.documentElement.dataset.motionReady, undefined);
  }
});

function navigationFixture(desktop = false) {
  const f = fixture(); f.desktop.matches = desktop; f.document.desktopMedia = f.desktop;
  const node = props => new Element({ doc:f.document, ...props });
  const header=node(), toggle=node({hidden:true,focusable:true}), nav=node({nav:true}), brand=node({focusable:true});
  const first=node({group:true}), firstSummary=node({summary:true}), firstPanel=node({dropdown:true});
  const nested=node({group:true}), nestedSummary=node({summary:true}), nestedPanel=node({dropdown:true});
  const second=node({group:true}), secondSummary=node({summary:true}), secondPanel=node({dropdown:true});
  const link=node({focusable:true}); link.setAttribute('href','/#about');
  nestedPanel.append(link); nested.append(nestedSummary,nestedPanel); firstPanel.append(nested); first.append(firstSummary,firstPanel);
  second.append(secondSummary,secondPanel); nav.append(first,second); header.append(brand,nav,toggle);
  header.bind('.brand',brand); f.document.bind('.site-header',header).bind('[data-menu-toggle]',toggle).bind('[data-navigation]',nav);
  toggle.setAttribute('aria-controls','primary-nav'); f.document.ids.set('primary-nav',nav);
  navigation.initNavigation(f.document,f.window);
  return {...f,node,header,toggle,nav,brand,first,firstSummary,firstPanel,nested,nestedSummary,nestedPanel,second,secondSummary,link};
}

test('BauMeet mobile navigation closes without swallowing native links and resets on viewport changes', () => {
  const f=navigationFixture();
  assert.equal(f.header.dataset.menuReady,'true'); assert.equal(f.toggle.hidden,false);
  f.toggle.emit('click'); assert.equal(f.toggle.getAttribute('aria-expanded'),'true');
  f.nav.emit('click',{target:f.firstSummary}); assert.equal(f.header.dataset.menuOpen,'true');
  f.nav.emit('click',{target:f.link,ctrlKey:true}); assert.equal(f.header.dataset.menuOpen,'true');
  f.nav.emit('click',{target:f.link}); assert.equal(f.header.dataset.menuOpen,undefined);
  f.toggle.emit('click'); f.document.emit('keydown',{key:'Escape'});
  assert.equal(f.toggle.getAttribute('aria-expanded'),'false'); assert.equal(f.document.activeElement,f.toggle);
  f.toggle.emit('click'); f.document.emit('click',{target:f.node()}); assert.equal(f.header.dataset.menuOpen,undefined);
  f.toggle.emit('click'); f.first.open=true; f.window.innerWidth=430; f.window.emit('resize');
  assert.equal(f.header.dataset.menuOpen,undefined); assert.equal(f.first.open,false);
  f.toggle.emit('click'); f.first.open=true; f.nested.open=true; f.desktop.matches=true; f.desktop.emit('change');
  assert.equal(f.header.dataset.menuOpen,undefined); assert.equal(f.first.open,false); assert.equal(f.nested.open,false);
});

test('BauMeet disclosures keep one branch open, close on focus/outside, and Escape returns one level', () => {
  const f=navigationFixture(true);
  f.first.open=true; f.first.emit('toggle'); f.nested.open=true; f.nested.emit('toggle');
  assert.equal(f.first.open,true); assert.equal(f.nested.open,true);
  f.second.open=true; f.second.emit('toggle');
  assert.equal(f.first.open,false); assert.equal(f.nested.open,false); assert.equal(f.second.open,true);
  f.first.open=true; f.first.emit('toggle'); f.nested.open=true; f.nested.emit('toggle'); f.link.focus();
  f.document.emit('keydown',{key:'Escape'});
  assert.equal(f.nested.open,false); assert.equal(f.first.open,true); assert.equal(f.document.activeElement,f.nestedSummary);
  f.document.emit('keydown',{key:'Escape'}); assert.equal(f.first.open,false); assert.equal(f.document.activeElement,f.firstSummary);
  f.first.open=true; f.first.emit('toggle'); f.document.emit('focusin',{target:f.secondSummary}); assert.equal(f.first.open,false);
  f.second.open=true; f.second.emit('toggle'); f.document.emit('click',{target:f.node()}); assert.equal(f.second.open,false);
  f.first.open=true; f.first.emit('toggle'); f.nested.open=true; f.nested.emit('toggle');
  f.first.open=false; f.first.emit('toggle'); assert.equal(f.nested.open,false); assert.equal(f.nestedSummary.getAttribute('aria-expanded'),'false');
});

test('BauMeet search preserves link fallbacks, supports the native dialog and restores focus', () => {
  const f = fixture();
  const opener = new Element();
  const dialog = new Element({ open: false });
  const input = new Element();
  const close = new Element();
  dialog.showModal = () => { dialog.open = true; };
  dialog.close = () => { dialog.open = false; dialog.emit('close'); };
  dialog.bind('[data-search-close]', close);
  f.document.bind('[data-search-open]', opener);
  f.document.ids.set('site-search', dialog);
  f.document.ids.set('search-query', input);
  f.start();
  assert.equal(opener.emit('click', { ctrlKey: true }).defaultPrevented, false);
  assert.equal(dialog.open, false);
  assert.equal(opener.emit('click').defaultPrevented, true);
  assert.equal(dialog.open, true);
  assert.equal(input.focused, true);
  dialog.emit('click', { clientX: 50, clientY: 50 });
  assert.equal(dialog.open, true);
  dialog.emit('click', { clientX: 700, clientY: 500 });
  assert.equal(dialog.open, false);
  assert.equal(opener.focused, true);
  dialog.showModal = () => { throw new Error('Unavailable dialog'); };
  assert.equal(opener.emit('click').defaultPrevented, false);
});

test('BauMeet comment replies retain the native form, reject invalid IDs and cancel cleanly', () => {
  const f = fixture();
  const form = new Element();
  const parent = new Element({ value: '0' });
  const content = new Element();
  const context = new Element({ hidden: true });
  const label = new Element();
  const cancel = new Element();
  const reply = new Element({ hidden: true, dataset: { commentReply: '12', replyAuthor: '<Reader>' } });
  const badReply = new Element({ hidden: true, dataset: { commentReply: '-2', replyAuthor: 'Invalid' } });
  form.bind('[name="parent_id"]', parent).bind('[name="content"]', content).bind('[data-reply-context]', context).bind('[data-reply-label]', label).bind('[data-reply-cancel]', cancel);
  f.document.ids.set('comment-form', form);
  f.document.bind('[data-comment-reply]', reply, badReply);
  f.start();
  assert.equal(reply.hidden, false);
  reply.emit('click');
  assert.equal(parent.value, '12');
  assert.equal(context.hidden, false);
  assert.equal(label.textContent, '回复 <Reader>');
  assert.equal(content.focused, true);
  assert.equal(reply.getAttribute('aria-pressed'), 'true');
  badReply.emit('click');
  assert.equal(parent.value, '12');
  cancel.emit('click');
  assert.equal(parent.value, '0');
  assert.equal(context.hidden, true);
  assert.equal(reply.getAttribute('aria-pressed'), 'false');
});

test('BauMeet reading progress clamps to the article and still initializes without other components', () => {
  const f = fixture();
  const progress = new Element();
  const article = new Element({ rect: { top: -600, height: 2000 } });
  progress.hidden = true;
  f.document.bind('[data-reading-progress]', progress).bind('[data-reading-content]', article);
  f.start();
  assert.equal(progress.hidden, false);
  assert.equal(progress.value, 50);
  article.rect.top = -3000;
  f.window.emit('scroll');
  assert.equal(progress.value, 100);
  article.rect.top = 100;
  f.window.emit('scroll');
  assert.equal(progress.value, 0);
});

test('BauMeet keeps reading progress hidden when its article hook is missing', () => {
  const f = fixture();
  const progress = new Element({ hidden: true });
  f.document.bind('[data-reading-progress]', progress);
  f.start();
  assert.equal(progress.hidden, true);
});

test('BauMeet restores reply context after a server validation response, including off-page parents', () => {
  for (const replyID of ['12', '19']) {
    const f = fixture();
    const form = new Element();
    const parent = new Element({ value: replyID });
    const content = new Element();
    const context = new Element({ hidden: true });
    const label = new Element();
    const cancel = new Element();
    const reply = new Element({ hidden: true, dataset: { commentReply: '12', replyAuthor: '读者' } });
    form.bind('[name="parent_id"]', parent).bind('[name="content"]', content).bind('[data-reply-context]', context).bind('[data-reply-label]', label).bind('[data-reply-cancel]', cancel);
    f.document.ids.set('comment-form', form);
    f.document.bind('[data-comment-reply]', reply);
    f.start();
    assert.equal(context.hidden, false);
    assert.equal(label.textContent, replyID === '12' ? '回复 读者' : '正在回复评论 #19');
    assert.equal(reply.getAttribute('aria-pressed'), replyID === '12' ? 'true' : null);
    assert.equal(content.focused, undefined);
    cancel.emit('click');
    assert.equal(parent.value, '0');
    assert.equal(context.hidden, true);
  }
});

const current = href => new URL(href, 'https://baumeet.test');
const select = (links, href, section = '') => navigationState.currentNavigation(links.map(link => typeof link === 'string' ? {href:link} : link), current(href), section);

test('BauMeet selects exactly one precise destination across queries, fragments and route ancestry', () => {
  const links=['/', '/explore/', '/explore/?category=design', '/explore/?category=design&tag=a&tag=a', '/#about'];
  assert.equal(select(links, '/explore/?category=design&page=2').index,2);
  assert.equal(select(links, '/explore/?category=design&tag=a').index,2, 'duplicate filter values need duplicate matches');
  assert.equal(select(links, '/explore/?category=design&tag=a&tag=a').index,3);
  assert.equal(select(links, '/#about', 'about').index,4);
  assert.equal(select(links, '/#about').index,0, 'home wins again when scrolled above the anchor');
  assert.equal(select(['/community', '/community/art', '/community/art/topics/1'], '/community/art/topics/1').index,2);
  assert.equal(select(['/community/art'], '/community/artist'),null);
  assert.equal(select(['/explore/', {href:'/explore/',sectionFallback:true}], '/posts/story').index,1);
  assert.equal(select(['https://evil.test/', 'javascript:alert(1)', '/#%XX'], '/'),null);
  assert.equal(select([{href:'/',disabled:true},'/'], '/').index,1);
});

test('BauMeet scroll tracking selects the last reached section and the short final section at page bottom', () => {
  const sections=[{id:'about',top:-100},{id:'lab',top:80},{id:'last',top:600}];
  assert.equal(navigationState.visibleSection(sections,100,800,false),'lab');
  assert.equal(navigationState.visibleSection(sections,100,800,true),'last');
  assert.equal(navigationState.visibleSection([{id:'about',top:400}],100,800,false),'');
});

test('BauMeet updates one visible navigation leaf and all parent indicators together', () => {
  const f=fixture(); f.desktop.matches=true; f.document.desktopMedia=f.desktop;
  const node=props=>new Element({doc:f.document,...props});
  const header=node(),nav=node(),desktop=node({dataset:{navVariant:'desktop'}}),mobile=node({dataset:{navVariant:'mobile'}}),group=node({group:true});
  const anchorOffsets=new Map();f.document.documentElement.style={setProperty:(name,value)=>anchorOffsets.set(name,value)};
  header.dataset.sticky='true';header.rect.height=89;
  const home=node(),aboutLink=node(),mobileHome=node(),mobileAbout=node(),about=node({id:'about',rect:{top:600,height:400}});
  home.setAttribute('href','/');aboutLink.setAttribute('href','/#about');mobileHome.setAttribute('href','/');mobileAbout.setAttribute('href','/#about');
  group.append(aboutLink);desktop.append(home,group);mobile.append(mobileHome,mobileAbout);nav.append(desktop,mobile);header.append(nav);
  f.document.bind('[data-navigation]',nav).bind('.site-header',header);f.document.ids.set('about',about);f.document.documentElement.scrollHeight=2500;
  navigationState.initNavigationState(f.document,f.window);
  assert.equal(anchorOffsets.get('--anchor-offset'),'113px');
  assert.equal(home.getAttribute('aria-current'),'page');assert.equal(mobileHome.getAttribute('aria-current'),null);
  about.rect.top=20;f.window.scrollY=700;f.window.emit('scroll');
  assert.equal(home.getAttribute('aria-current'),null);assert.equal(aboutLink.getAttribute('aria-current'),'location');assert.equal(group.classList.contains('has-current'),true);
  f.desktop.matches=false;f.desktop.emit('change');
  assert.equal(aboutLink.getAttribute('aria-current'),null);assert.equal(mobileAbout.getAttribute('aria-current'),'location');assert.equal(group.classList.contains('has-current'),false);
  assert.equal(nav.querySelectorAll('a[aria-current]').length,1);
  header.dataset.menuOpen='true';header.rect.height=700;f.window.emit('scroll');
  assert.equal(anchorOffsets.get('--anchor-offset'),'113px','Expanded mobile menu must not corrupt the article anchor offset');
  delete header.dataset.menuOpen;header.rect.height=100;f.window.emit('resize');
  assert.equal(anchorOffsets.get('--anchor-offset'),'124px','Closed header height changes must update native anchor placement');
});

test('BauMeet observes account view changes so navigation follows history updates without a page event', () => {
  const f=fixture(),node=props=>new Element({doc:f.document,...props});
  const nav=node(),account=node({dataset:{accountView:'wallet'}});
  const links=['/account/','/account/?view=wallet','/account/?view=profile'].map(href=>{const link=node();link.setAttribute('href',href);return link;});
  nav.append(...links);f.document.bind('[data-navigation]',nav).bind('[data-account-room]',account);
  f.window.location.href='https://baumeet.test/account/?view=wallet';
  const observations=[];let observerCallback;
  f.window.MutationObserver=class {
    constructor(callback){observerCallback=callback;}
    observe(target,options){observations.push({target,options});}
  };
  navigationState.initNavigationState(f.document,f.window);
  assert.equal(observations.length,1);assert.equal(observations[0].target,account);
  assert.equal(observations[0].options.attributes,true);
  assert.deepEqual(Array.from(observations[0].options.attributeFilter),['data-account-view']);
  assert.equal(links[1].getAttribute('aria-current'),'page');
  f.window.location.href='https://baumeet.test/account/?view=profile';
  account.dataset.accountView='profile';observerCallback([{target:account,type:'attributes',attributeName:'data-account-view'}]);
  assert.equal(links[1].getAttribute('aria-current'),null);
  assert.equal(links[2].getAttribute('aria-current'),'page');
  assert.equal(nav.querySelectorAll('a[aria-current]').length,1);
  f.window.location.href='https://baumeet.test/account/';
  account.dataset.accountView='bookmark';observerCallback([{target:account,type:'attributes',attributeName:'data-account-view'}]);
  assert.equal(links[0].getAttribute('aria-current'),'page');
  assert.equal(links[2].getAttribute('aria-current'),null);
});

test('BauMeet reading IDs are stable, safe and unique; TOC follows headings without rewriting the article', () => {
  const f=fixture(),node=props=>new Element({doc:f.document,...props});
  const article=node(),toc=node({hidden:true}),list=node();toc.bind('[data-toc-list]',list);
  const headings=[node({tagName:'H2',textContent:'你好，世界',rect:{top:-10,height:30}}),node({tagName:'H3',textContent:'你好，世界',rect:{top:300,height:30}}),node({tagName:'H2',textContent:'Already linked',id:'existing',rect:{top:600,height:30}})];
  article.append(...headings);f.document.bind('[data-reading-content]',article).bind('[data-article-toc]',toc);
  f.document.getElementById=id=>headings.find(heading=>heading.id===id)||null;
  f.document.createElement=tag=>node({tagName:tag.toUpperCase()});f.document.documentElement.scrollHeight=3000;
  reading.initArticleContents(f.document,f.window);
  assert.equal(toc.hidden,false);assert.equal(toc.open,false);
  assert.equal(headings[0].id,'section-你好-世界');assert.equal(headings[1].id,'section-你好-世界-2');assert.equal(headings[2].id,'existing');
  const links=list.children.map(item=>item.children[0]);
  assert.equal(links[0].getAttribute('aria-current'),'location');assert.equal(links[0].textContent,'你好，世界');
  headings[1].rect.top=20;f.window.emit('scroll');
  assert.equal(links[0].getAttribute('aria-current'),null);assert.equal(links[1].getAttribute('aria-current'),'location');
  assert.equal(reading.readingPercentage(88,2000,800,88),0);assert.equal(reading.readingPercentage(-3000,2000,800),100);
  assert.equal(reading.headingSlug(' !!! ',3),'section-4');
});

test('BauMeet feed view follows a valid URL preference while keeping native links and configured defaults', () => {
  for (const [query, configured, expected] of [['?view=list','grid','list'],['?view=grid','list','grid'],['?view=unknown','list','list'],['','grid','grid']]) {
    const f=fixture(),feed=new Element({dataset:{feedDefaultView:configured}}),controls=new Element({hidden:true});
    const links=['/explore/?view=list','/explore/?view=grid','https://elsewhere.test/?view='+expected,'http://['].map(href=>{const link=new Element();link.setAttribute('href',href);return link;});
    feed.bind('[data-feed-view-controls]',controls).bind('[data-feed-view-link]',...links);
    f.document.bind('[data-feed-default-view]',feed);f.window.location.href='https://baumeet.test/explore/'+query;
    feedView.initFeedView(f.document,f.window);
    assert.equal(feed.dataset.feedView,expected);assert.equal(controls.hidden,false);
    assert.equal(links[expected==='list'?0:1].getAttribute('aria-current'),'page');
    assert.equal(links.filter(link=>link.hasAttribute('aria-current')).length,1);
    assert.equal(links[0].getAttribute('href'),'/explore/?view=list');
  }
});

test('BauMeet public module bridge limits endpoints, commands and typed fields', () => {
  assert.equal(commands.moduleEndpoint('circles','/api/v1/community/circles/design',current('/')).slug,'design');
  for(const href of ['https://evil.test/api/v1/feedback/main','/api/v1/feedback/main?bad=1','/api/v1/feedback/main/extra','javascript:alert(1)']) assert.equal(commands.moduleEndpoint('feedback',href,current('/')),null);
  const command=commands.moduleCommand('feedback','vote',[['item_id','12'],['enabled','false'],['unapproved','value']],4);
  assert.equal(command.item_id,12);assert.equal(command.enabled,false);assert.equal(command.unapproved,undefined);
  assert.throws(()=>commands.moduleCommand('feedback','delete',[['item_id','12']],4));
  assert.throws(()=>commands.moduleCommand('circles','reply',[['topic_id','9007199254740993']],4));
  assert.throws(()=>commands.moduleCommand('feedback','submit',[['title','A'],['title','B']],4));
  assert.throws(()=>commands.moduleCommand('feedback','reply',[],4));
});

test('BauMeet public module bridge verifies write receipts before selecting a local destination', () => {
  const cmd={action:'reply',version:4,item_id:12};
  const result={slug:'main',version:5,item_id:12,reply_id:3,reply_page:2};
  assert.equal(commands.resultDestination('feedback',cmd,result,'main',current('/feedback/main/')),'/feedback/main/items/12?page=2#feedback-reply-3');
  assert.throws(()=>commands.resultDestination('feedback',cmd,{...result,slug:'other'},'main',current('/')));
  assert.throws(()=>commands.resultDestination('feedback',cmd,{...result,item_id:13},'main',current('/')));
  assert.throws(()=>commands.resultDestination('feedback',cmd,{...result,reply_page:0},'main',current('/')));
  assert.throws(()=>commands.resultDestination('feedback',{action:'vote',item_id:12},{slug:'main',version:5,item_id:12,vote_count:2},'main',current('/')));
  assert.throws(()=>commands.resultDestination('feedback',{action:'vote',item_id:12},{slug:'main',version:5,item_id:13,vote_count:2,voted:true},'main',current('/')));
});

test('BauMeet API submission prevents double writes, retains input after failure and reuses its request key', async () => {
  const f=fixture(),root=new Element({dataset:{module:'feedback',api:'/api/v1/feedback/main',csrf:'csrf-token',version:'4',userId:'1',verificationRequired:'true'}});
  const form=new Element({dataset:{moduleCommand:'submit'}}),fields=new Element({disabled:true}),status=new Element(),control=new Element({disabled:false,value:'My original input'});
  form.reportValidity=()=>true;form.bind('[data-module-fields]',fields).bind('[data-module-status]',status);
  root.bind('form[data-module-command]',form).bind('button,input,textarea,select',control);f.document.bind('[data-module]',root);
  f.window.FormData=class { constructor(){return [['title','My original input'],['body','Useful details'],['kind','suggestion']];} };
  let keys=0,verificationCalls=0;f.window.crypto={randomUUID:()=> 'request-key-number-'+ ++keys};
  f.window.BauMeetVerification={getToken:async()=>{verificationCalls++;return 'verified-token';}};
  f.window.AbortController=AbortController;
  const requests=[];let respond;
  f.window.fetch=async(url,options)=>{requests.push({url,options,body:JSON.parse(options.body)});if(requests.length===1)return await new Promise(resolve=>{respond=resolve;});return {ok:true,json:async()=>({slug:'main',version:5,item_id:8})};};
  let destination;f.window.location.assign=href=>{destination=href;};
  commands.initModuleCommands(f.document,f.window);
  assert.equal(fields.disabled,false);assert.equal(root.dataset.moduleReady,'true');
  const submit=()=>form.listeners.get('submit')[0]({preventDefault(){}});
  const first=submit();await new Promise(resolve=>setImmediate(resolve));await submit();
  assert.equal(requests.length,1);assert.equal(control.disabled,true);
  respond({ok:false,status:503,json:async()=>({error:{message:'Temporary failure'}})});await first;
  assert.equal(control.value,'My original input');assert.equal(control.disabled,false);assert.equal(root.dataset.version,'4');assert.equal(destination,undefined);
  await submit();
  assert.equal(requests.length,2);assert.equal(requests[0].body.key,requests[1].body.key);assert.equal(keys,1);
  assert.equal(requests[1].body.verification_token,'verified-token');assert.equal(requests[1].options.headers['X-CSRF-Token'],'csrf-token');
  assert.equal(requests[1].options.credentials,'same-origin');assert.equal(verificationCalls,2);assert.equal(destination,'/feedback/main/items/8');
  assert.equal(control.disabled,false);assert.equal(root.dataset.version,'5');
});

test('BauMeet API bridge does not unlock guest or cross-origin forms', () => {
  for (const config of [{userId:'0',api:'/api/v1/feedback/main'},{userId:'1',api:'https://evil.test/api/v1/feedback/main'}]) {
    const f=fixture(),root=new Element({dataset:{module:'feedback',csrf:'token',version:'4',...config}}),form=new Element({dataset:{moduleCommand:'submit'}}),fields=new Element({disabled:true});
    form.bind('[data-module-fields]',fields);root.bind('form[data-module-command]',form);f.document.bind('[data-module]',root);f.window.fetch=()=>{};f.window.crypto={};
    commands.initModuleCommands(f.document,f.window);assert.equal(fields.disabled,true);assert.equal(root.dataset.moduleReady,undefined);
  }
});

function moduleLifecycleFixture({ verification = false } = {}) {
  const f = fixture();
  const root = new Element({ dataset: { module: 'feedback', api: '/api/v1/feedback/main', csrf: 'csrf-token', version: '4', userId: '1', verificationRequired: String(verification) } });
  const form = new Element({ dataset: { moduleCommand: 'submit' } });
  const status = new Element(), control = new Element({ disabled: false, value: 'My original input' });
  const locked = new Element({ disabled: true });
  form.reportValidity = () => true;
  form.bind('[data-module-status]', status);
  root.bind('form[data-module-command]', form).bind('button,input,textarea,select', control, locked);
  f.document.bind('[data-module]', root);
  f.window.FormData = class { constructor() { return [['title', control.value], ['body', 'Useful details'], ['kind', 'suggestion']]; } };
  let keyCount = 0;
  f.window.crypto = { randomUUID: () => 'lifecycle-request-' + ++keyCount };
  f.window.AbortController = AbortController;
  const requests = [], destinations = [], cancelled = [];
  f.window.fetch = async (url, options) => {
    const request = { url, options, body: JSON.parse(options.body) };
    requests.push(request);
    return new Promise((resolve, reject) => Object.assign(request, { resolve, reject }));
  };
  f.window.BauMeetVerification = { getToken: async () => 'verified-token', cancel: owner => cancelled.push(owner) };
  f.window.location.assign = target => destinations.push(target);
  commands.initModuleCommands(f.document, f.window);
  return { ...f, root, form, status, control, locked, requests, destinations, cancelled,
    submit: () => form.listeners.get('submit')[0]({ preventDefault() {} }),
    respond: (index, version = 5) => requests[index].resolve({ ok: true, json: async () => ({ slug: 'main', version, item_id: 8 }) }),
  };
}

test('BauMeet stops a delayed verification after leaving and restores the original controls', async () => {
  const f = moduleLifecycleFixture({ verification: true });
  let verify;
  f.window.BauMeetVerification.getToken = () => new Promise(resolve => { verify = resolve; });
  const pending = f.submit();
  f.window.emit('pagehide', { persisted: true });
  assert.equal(f.control.disabled, false);
  assert.equal(f.locked.disabled, true);
  assert.equal(f.root.hasAttribute('aria-busy'), false);
  assert.deepEqual(f.cancelled, [f.form]);
  verify('late-proof');
  await pending;
  assert.equal(f.requests.length, 0);
  assert.equal(f.control.value, 'My original input');
  await f.submit();
  assert.equal(f.requests.length, 0, 'a suspended document cannot start another submission');
  f.window.emit('pageshow', { persisted: true });
  assert.match(f.status.textContent, /输入已保留/);
  f.window.BauMeetVerification.getToken = async () => 'fresh-proof';
  const retry = f.submit(); await new Promise(setImmediate);
  assert.equal(f.requests[0].body.key, 'lifecycle-request-1');
  f.respond(0); await retry;
  assert.deepEqual(f.destinations, ['/feedback/main/items/8']);
});

test('BauMeet ignores late success or errors after leaving, including while reading a response body', async t => {
  for (const phase of ['response', 'body', 'failure']) await t.test(phase, async () => {
    const f = moduleLifecycleFixture();
    const pending = f.submit();
    let body;
    if (phase === 'body') {
      f.requests[0].resolve({ ok: true, json: () => new Promise(resolve => { body = resolve; }) });
      await new Promise(setImmediate);
    }
    f.window.emit('pagehide', { persisted: true });
    const notice = f.status.textContent;
    assert.equal(f.requests[0].options.signal.aborted, true);
    if (phase === 'body') body({ slug: 'main', version: 5, item_id: 8 });
    else if (phase === 'failure') f.requests[0].reject(new Error('late network failure'));
    else f.respond(0);
    await pending;
    assert.equal(f.status.textContent, notice);
    assert.equal(f.root.dataset.version, '4');
    assert.deepEqual(f.destinations, []);
    assert.equal(f.control.value, 'My original input');
  });
});

test('BauMeet retries an uncertain submission after pageshow with the same key and rejects old completions', async () => {
  const f = moduleLifecycleFixture();
  const first = f.submit();
  f.window.emit('pagehide', { persisted: true });
  f.window.emit('pageshow', { persisted: true });
  assert.match(f.status.textContent, /结果尚未确认/);
  const retry = f.submit();
  assert.equal(f.requests.length, 2);
  assert.equal(f.requests[0].body.key, f.requests[1].body.key);
  f.respond(0); await first;
  assert.deepEqual(f.destinations, []);
  assert.equal(f.root.dataset.version, '4');
  assert.equal(f.control.disabled, true, 'the old finally block cannot unlock a new request');
  assert.equal(f.root.getAttribute('aria-busy'), 'true');
  f.respond(1); await retry;
  assert.deepEqual(f.destinations, ['/feedback/main/items/8']);
  assert.equal(f.control.disabled, false);
  assert.equal(f.locked.disabled, true);
  assert.equal(f.root.dataset.version, '5');
});

test('BauMeet reflects a saved vote without discarding an unsaved reply or forcing a reload', async () => {
  const f=fixture(),root=new Element({dataset:{module:'feedback',api:'/api/v1/feedback/main',csrf:'csrf-token',version:'4',userId:'1'}});
  const reply=new Element({dataset:{moduleCommand:'reply'}}),vote=new Element({dataset:{moduleCommand:'vote'}}),status=new Element(),total=new Element({textContent:'2'});
  const replyFields=new Element({disabled:true}),voteFields=new Element({disabled:true}),draft=new Element({disabled:false,value:'Unsaved reply'}),enabled=new Element({disabled:false,value:'true'}),button=new Element({disabled:false});
  reply.bind('[data-module-fields]',replyFields);vote.bind('[data-module-fields]',voteFields).bind('[data-module-status]',status).bind('[name="enabled"]',enabled).bind('button[type="submit"]',button);vote.reportValidity=()=>true;
  root.bind('form[data-module-command]',reply,vote).bind('button,input,textarea,select',draft,enabled,button).bind('.feedback-vote-total b',total);f.document.bind('[data-module]',root);
  f.window.FormData=class {constructor(){return [['item_id','12'],['enabled',enabled.value]];}};
  f.window.crypto={randomUUID:()=> 'saved-vote-request-key'};f.window.AbortController=AbortController;
  f.window.fetch=async()=>({ok:true,json:async()=>({slug:'main',version:5,item_id:12,vote_count:3,voted:true})});
  let destination;f.window.location.assign=href=>{destination=href;};f.document.createElement=()=>new Element();
  commands.initModuleCommands(f.document,f.window);reply.emit('input');await vote.listeners.get('submit')[0]({preventDefault(){}});
  assert.equal(draft.value,'Unsaved reply');assert.equal(destination,undefined);assert.equal(enabled.value,'false');
  assert.equal(button.getAttribute('aria-pressed'),'true');assert.equal(button.textContent,'取消支持');assert.equal(total.textContent,'3');
  assert.equal(root.dataset.version,'5');assert.equal(button.disabled,false);assert.match(status.textContent,/其他表单/);
  assert.equal(status.children.at(-1).textContent,'查看最新内容');
});
