const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const vm = require('node:vm');
const { buildSync } = require('esbuild');
const source = buildSync({ entryPoints: [path.join(__dirname, '../../sources/baumeet/assets/js/modules/engagement.js')], bundle: true, write: false, format: 'cjs' }).outputFiles[0].text;
const moduleScope = { exports: {} };
vm.runInNewContext(source, { module: moduleScope, exports: moduleScope.exports });
const { initEngagement } = moduleScope.exports;

class Element {
  constructor(dataset = {}) { this.dataset = dataset; this.listeners = {}; this.attributes = {}; this.hidden = true; this.textContent = ''; this.label = {}; }
  addEventListener(type, handler) { this.listeners[type] = handler; }
  setAttribute(name, value) { this.attributes[name] = String(value); }
  querySelector() { return this.label; }
  click() { return this.listeners.click(); }
}
function fixture(identity = { id: 2, authenticated: true, csrf_token: 'fixture' }) {
  const buttons = ['bookmark', 'like', 'follow'].map((action, index) => new Element({ engagementAction: action, targetId: index === 2 ? '1' : '7' }));
  const status = new Element(), login = new Element(), group = new Element();
  group.querySelectorAll = () => buttons;
  group.querySelector = name => name.includes('status') ? status : login;
  const doc = new Element(); doc.hidden = false; doc.querySelectorAll = () => [group];
  const win = new Element();
  const state = { identity, requests: [], data: { bookmark: [{ target_id: 7, active: false, collection: '设计' }], like: [{ target_id: 7, active: false }], follow: [{ target_id: 1, active: false }] } };
  let listener;
  const client = {
    subscribe(fn) { listener = fn; },
    async getSession() { if (state.sessionBlock) await state.sessionBlock; listener(state.identity); return state.identity; },
    async request(url, options = {}) {
      state.requests.push({ url, ...options });
      if (options.method === 'POST') {
        if (state.block) await state.block;
        if (state.failure) throw new Error('网络连接失败');
        state.data[options.body.kind][0].active = options.body.active;
        return { ok: true };
      }
      if (state.readBlock) await state.readBlock;
      return JSON.parse(JSON.stringify(state.data));
    },
    cancel() {},
  };
  win.NewPressClient = { create: () => client };
  const app = initEngagement(doc, win);
  return { ...state, state, buttons, status, login, app, doc, win, writes: () => state.requests.filter(item => item.method === 'POST') };
}

test('content controls save and cancel account bookmarks while preserving their folder', async () => {
  const f = fixture(); await f.app.ready;
  await f.buttons[0].click();
  assert.equal(f.writes().length, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(f.writes()[0].body)), { kind: 'bookmark', target_id: 7, active: true, collection: '设计' });
  assert.equal(f.buttons[0].attributes['aria-pressed'], 'true');
  await f.buttons[0].click();
  assert.equal(f.writes()[1].body.active, false);
  assert.equal(f.buttons[0].label.textContent, '收藏');
});

test('guest interactions offer login without submitting an account write', async () => {
  const f = fixture({ authenticated: false }); await f.app.ready;
  await f.buttons[0].click();
  assert.equal(f.writes().length, 0);
  assert.equal(f.login.hidden, false);
  assert.match(f.status.textContent, /登录/);
});

test('a changed account must choose the action again before writing', async () => {
  const f = fixture(); await f.app.ready;
  f.state.identity = { id: 3, authenticated: true, csrf_token: 'changed' };
  await f.buttons[1].click();
  assert.equal(f.writes().length, 0);
  assert.match(f.status.textContent, /账号已变化/);
});

test('failed writes keep the prior selection and can be retried', async () => {
  const f = fixture(); await f.app.ready;
  f.state.failure = true;
  await f.buttons[1].click();
  assert.equal(f.buttons[1].attributes['aria-pressed'], 'false');
  assert.equal(f.buttons[1].disabled, false);
  assert.equal(f.status.dataset.error, 'true');
  f.state.failure = false;
  await f.buttons[1].click();
  assert.equal(f.buttons[1].attributes['aria-pressed'], 'true');
});

test('pending writes suppress repeated clicks and self-follow is disabled', async () => {
  const f = fixture(); await f.app.ready;
  let release;
  f.state.block = new Promise(resolve => { release = resolve; });
  const first = f.buttons[0].click();
  await f.buttons[0].click();
  await f.buttons[1].click();
  release(); await first;
  assert.equal(f.writes().length, 1);
  const own = fixture({ id: 1, authenticated: true }); await own.app.ready;
  assert.equal(own.buttons[2].disabled, true);
  await own.buttons[2].click();
  assert.equal(own.writes().length, 0);
});

test('returning to the page refreshes selections changed from the account page', async () => {
  const f = fixture(); await f.app.ready;
  f.state.data.bookmark[0].active = true;
  await f.app.refresh();
  assert.equal(f.buttons[0].attributes['aria-pressed'], 'true');
  f.state.identity = { authenticated: false };
  await f.app.refresh();
  assert.equal(f.buttons[0].attributes['aria-pressed'], 'false');
});

test('leaving during session or state loading stops the pending action before it writes', async () => {
  for (const phase of ['sessionBlock', 'readBlock']) {
    const f = fixture(); await f.app.ready;
    let release;
    f.state[phase] = new Promise(resolve => { release = resolve; });
    const pending = f.buttons[0].click();
    await new Promise(setImmediate);
    f.win.listeners.pagehide();
    release(); await pending;
    assert.equal(f.writes().length, 0, phase);
    f.state[phase] = null;
    f.state.data.bookmark[0].active = true;
    await f.win.listeners.pageshow({ persisted: true });
    assert.equal(f.buttons[0].attributes['aria-pressed'], 'true', phase);
    assert.equal(f.buttons[0].disabled, false, phase);
  }
});

test('a response from before leaving cannot replace a restored page selection', async () => {
  const f = fixture(); await f.app.ready;
  let release;
  f.state.block = new Promise(resolve => { release = resolve; });
  const pending = f.buttons[0].click();
  await new Promise(setImmediate);
  assert.equal(f.writes().length, 1);
  f.win.listeners.pagehide();
  await f.win.listeners.pageshow({ persisted: true });
  assert.equal(f.buttons[0].attributes['aria-pressed'], 'false');
  release(); await pending;
  assert.equal(f.buttons[0].attributes['aria-pressed'], 'false');
  assert.equal(f.status.textContent, '');
  assert.equal(f.buttons[0].disabled, false);
});
