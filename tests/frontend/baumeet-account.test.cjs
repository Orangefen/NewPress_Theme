const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { buildSync } = require('esbuild');

const themeRoot = path.resolve(__dirname, '../../sources/baumeet');
const read = name => fs.readFileSync(path.join(themeRoot, name), 'utf8');
const manifest = JSON.parse(read('theme.json'));
const base = read('templates/base.html');
const account = read('templates/account.html');
const scripts = [
  'chunnel-scroll', 'chunnel-time', 'chunnel', 'chunnel-emoji', 'newpress-client',
  'chunnel-interactions', 'chunnel-engagement', 'chunnel-account-nav',
  'chunnel-notifications', 'chunnel-currency-shared', 'chunnel-wallet',
  'chunnel-progression-shared', 'chunnel-progression-badges', 'chunnel-progression', 'chunnel-account', 'chunnel-account-import',
];

function templateSources(directory) {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
    const filename = path.join(directory, entry.name);
    return entry.isDirectory() ? templateSources(filename) : entry.name.endsWith('.html') ? [fs.readFileSync(filename, 'utf8')] : [];
  }).join('\n');
}

test('BauMeet owns the account page while its shared client assets stay scoped and ordered', () => {
  assert.equal(manifest.templates.account, 'account.html');
  assert.ok(base.includes('data-site-timezone="{{.Site.Timezone}}"'), 'shared dynamic dates must use the site timezone');
  assert.match(base, /\{\{if or \(eq \.Kind "account"\) \(eq \.Kind "account-access"\)\}\}<link rel="stylesheet" href="\{\{asset "css\/account\.css"\}\}">/);
  const block = base.match(/\{\{if eq \.Kind "account"\}\}\s*<script[\s\S]*?src="\/core-assets\/js\/chunnel-account-import\.js" defer><\/script>\s*\{\{end\}\}/)?.[0];
  assert.ok(block, 'shared account client scripts require a page-scoped block');
  const actual = [...block.matchAll(/<script src="\/core-assets\/js\/([^"/]+)\.js" defer><\/script>/g)].map(match => match[1]);
  assert.deepEqual(actual.filter(name => name !== 'chunnel-verification'), scripts);
  assert.match(block, /\{\{if and \.VerificationEnabled \(not \.IsPreview\)\}\}<script src="\/core-assets\/js\/chunnel-verification\.js" defer><\/script>\{\{end\}\}/);
  assert.ok(actual.indexOf('chunnel-verification') > actual.indexOf('chunnel-time'));
  assert.ok(actual.indexOf('chunnel-verification') < actual.indexOf('chunnel'));
  for (const script of scripts) {
    assert.equal(block.split('src="/core-assets/js/' + script + '.js"').length - 1, 1, script + ': duplicate dependency');
  }
  assert.doesNotMatch(base, /href="\/core-assets\/css\/chunnel(?:\.min)?\.css/);
});

test('BauMeet account templates supply the authenticated library and shared account panels', () => {
  const source = templateSources(path.join(themeRoot, 'templates'));
  for (const name of ['account-icon-sprite', 'account-icon', 'account-notification-settings', 'account-wallet', 'account-progression', 'account-interaction-hub']) {
    assert.ok(source.includes('{{define "' + name + '"'), name + ': missing template definition');
  }
  assert.match(account, /\{\{if \.Account\.Authenticated\}\}/);
  assert.match(account, /data-account-user="\{\{\.Account\.ID\}\}"/);
  assert.match(account, /data-account-can-write="\{\{\.Account\.CanWrite\}\}"/);
  assert.match(account, /href="\/account\/access\/"/);
  for (const marker of [
    'data-library-list', 'data-library-search', 'data-library-status', 'data-library-pagination',
    'data-profile-form', 'data-avatar-form', 'data-account-import',
    'data-collection-dialog', 'data-collection-form', 'data-account-nav-toggle',
    'data-notification-settings', 'data-notification-settings-form',
    'data-currency-wallet', 'data-wallet-transfer', 'data-wallet-confirm',
    'data-progression-panel', 'data-progression-dialog', 'data-emoji-popover',
  ]) assert.ok(source.includes(marker), marker + ': missing shared client hook');
  for (const tab of ['bookmark', 'posts', 'like', 'feed', 'follow', 'notifications', 'wallet', 'progression', 'profile', 'import']) {
    assert.equal(account.split('data-library-tab="' + tab + '"').length - 1, 1, tab + ': missing or duplicate account tab');
  }
  for (const id of ['notification-drawer', 'message-drawer', 'account-login-modal', 'account-register-modal', 'interaction-info', 'saved-drawer', 'interaction-confirm']) {
    assert.ok(source.includes('id="' + id + '"'), id + ': missing interaction container');
  }
  for (const field of ['username', 'display_name', 'bio', 'locale', 'remove_avatar', 'version']) {
    assert.ok(account.includes('name="' + field + '"'), field + ': profile request field missing');
  }
  assert.doesNotMatch(source, /\.ThemeValues|\.Site\.ThemeVersion/);
});

test('BauMeet account stylesheet has a maintained source and covers selected and hidden states', () => {
  const entry = path.join(themeRoot, 'assets/css/account.source.css');
  const module = path.join(themeRoot, 'assets/css/modules/account.css');
  const seen = new Set();
  function stylesheet(filename) {
    if (seen.has(filename)) return '';
    seen.add(filename);
    const source = fs.readFileSync(filename, 'utf8');
    return source + [...source.matchAll(/@import\s+['"]([^'"]+)['"]/g)].map(match => stylesheet(path.resolve(path.dirname(filename), match[1]))).join('\n');
  }
  const source = fs.existsSync(entry) ? stylesheet(entry) : fs.existsSync(module) ? stylesheet(module) : '';
  assert.ok(source, 'account styles need an editable source entry or module');
  assert.ok(fs.existsSync(path.join(themeRoot, 'assets/css/account.css')), 'the account stylesheet referenced by base must be generated');
  if (fs.existsSync(module) && !fs.existsSync(entry)) {
    assert.match(read('assets/css/baumeet.source.css'), /@import\s+['"][^'"]*account\.css['"]/);
  }
  assert.match(source, /\.account-room|\.account-page/);
  assert.match(source, /\.account-navigation|\.account-nav/);
  assert.match(source, /aria-pressed\s*=\s*["']?true/);
  const combinedSource = stylesheet(path.join(themeRoot, 'assets/css/baumeet.source.css')) + source;
  assert.match(combinedSource, /\[hidden\]\s*\{[^{}]*\bdisplay\s*:\s*none\s*!important\b/, 'shared styles must keep native hidden panels collapsed');
  for (const [, selector, declarations] of source.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (!selector.includes('[hidden]') || selector.includes(':not([hidden])')) continue;
    const display = declarations.match(/(?:^|;)\s*display\s*:\s*([^;]+)/)?.[1];
    if (display) assert.match(display, /^none(?:\s*!important)?\s*$/, selector + ': account styles override hidden visibility');
  }
  assert.match(source, /@media[^{}]*max-width/);
});

test('BauMeet account access page and dialogs expose the shared registration flows', () => {
  const access = read('templates/account-access.html');
  const hub = read('templates/partials/account-interaction-hub.html');
  const auth = read('templates/partials/auth.html');
  const recoveryNotice = access.match(/<p class="access-hint access-recovery-unavailable"[^>]*>/)?.[0];

  assert.equal(manifest.templates['account-access'], 'account-access.html');
  assert.match(recoveryNotice || '', /\shidden(?:\s|>)/, 'recovery availability stays collapsed until core policy is loaded');
  for (const marker of [
    'data-account-access', 'data-access-register', 'data-access-request', 'data-access-complete',
    'data-access-switch', 'data-access-flow="register"', 'data-access-flow="recover"',
    'data-access-heading', 'data-access-intro', 'data-access-recovery-unavailable', 'data-access-result', 'data-access-success',
    'data-registration-field="invitation_code"', 'data-registration-field="registration_code"',
    'data-contact-code="email"', 'data-contact-code="phone"', 'data-send-code="email"', 'data-send-code="phone"',
  ]) assert.ok(access.includes(marker), marker + ': account access flow is missing a core hook');
  assert.match(access, /\{\{if \.CodeLoginEnabled\}\}[^]*data-access-flow="login"/);
  assert.ok(access.includes('{{template "oauth-providers" .}}'), 'access page should expose configured OAuth providers');
  assert.match(base, /\{\{if eq \.Kind "account-access"\}\}[^]*chunnel-registration\.js[^]*\{\{end\}\}/);
  assert.doesNotMatch(base, /chunnel-access\.js/);
  assert.match(base, /\{\{if and \(or \(eq \.Kind "account"\) \(eq \.Kind "account-access"\)\) \(eq \.Settings\.animate false\)\}\} theme-force-reduced-motion/);

  assert.match(hub, /href="\/account\/access\/" data-account-register>注册账号/);
  assert.match(hub, /\{\{if \.CodeLoginEnabled\}\}<a href="\/account\/access\/\?flow=login" data-account-register="login">验证码登录/);
  assert.match(hub, /href="\/account\/access\/\?flow=recover" data-account-register="recover">忘记密码/);
  assert.ok(hub.includes('{{template "oauth-providers" .}}'), 'login dialog should offer configured OAuth providers');
  assert.match(hub, /id="account-register-modal"[^]*data-registration-script="\/core-assets\/js\/chunnel-registration\.js"[^]*data-registration-style="\{\{asset "css\/baumeet\.css"\}\}"/);
  assert.ok(auth.includes('{{define "oauth-providers"}}'), 'OAuth provider partial is missing');
});

test('recovery availability follows the core flow and its failures without hiding the registration intro', () => {
  const entry = path.join(themeRoot, 'assets/js/modules/access-state.js');
  const code = buildSync({ entryPoints: [entry], bundle: true, write: false, format: 'cjs' }).outputFiles[0].text;
  const loaded = { exports: {} };
  vm.runInNewContext(code, { module: loaded, exports: loaded.exports });

  function accessRoot(introText) {
    const recovery = { hidden: true }, reset = { hidden: true }, notice = { hidden: true };
    const intro = { hidden: false, textContent: introText };
    const recoverFlow = { pressed: 'true', getAttribute() { return this.pressed; } };
    const selectors = new Map([
      ['[data-access-request]', recovery], ['[data-access-complete]', reset],
      ['[data-access-intro]', intro], ['[data-access-recovery-unavailable]', notice],
      ['[data-access-flow="recover"]', recoverFlow],
    ]);
    return {
      dataset: { registrationReady: 'false' }, recovery, reset, intro, notice, recoverFlow,
      querySelector(selector) { return selectors.get(selector) || null; },
    };
  }

  const page = accessRoot('正在读取站点的加入方式…');
  const roots = [page];
  const dialog = {};
  let refresh;
  class MutationObserver {
    constructor(callback) { refresh = callback; }
    observe() {}
  }
  const document = { querySelectorAll: () => roots, getElementById: () => dialog };
  loaded.exports.initAccessState(document, { MutationObserver });

  page.dataset.registrationReady = 'true';
  page.intro.textContent = '账号服务暂不可用，请刷新页面或重新授权。';
  refresh();
  assert.equal(page.notice.hidden, true, 'an API error must not be reported as unavailable email recovery');
  assert.equal(page.intro.hidden, false);

  page.intro.textContent = '输入绑定邮箱，接收密码重置链接。';
  refresh();
  assert.equal(page.notice.hidden, false, 'the core policy can explicitly disable recovery email');
  assert.equal(page.intro.hidden, true, 'avoid showing the standard recovery instructions beside an unavailable notice');

  page.recoverFlow.pressed = 'false';
  page.intro.textContent = '按你的习惯建立账号，收藏与创作从这里开始。';
  refresh();
  assert.equal(page.intro.textContent, '创建账号后，可以收藏文章、关注作者和管理阅读记录。');
  assert.equal(page.intro.hidden, false);
  assert.equal(page.notice.hidden, true, 'changing flow clears the recovery-only state');

  const modal = accessRoot('正在读取站点的加入方式…');
  roots.push(modal);
  modal.dataset.registrationReady = 'true';
  modal.intro.textContent = '输入绑定邮箱，接收密码重置链接。';
  refresh();
  assert.equal(modal.notice.hidden, false, 'the dynamically loaded registration modal receives the same state');

  modal.reset.hidden = false;
  modal.intro.textContent = '设置新密码后，旧会话会退出。';
  refresh();
  assert.equal(modal.notice.hidden, true, 'password-reset completion does not show the unavailable state');
});
