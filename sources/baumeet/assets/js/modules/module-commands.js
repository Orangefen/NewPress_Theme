// Explicit public API bridge. It never submits unapproved fields or invents success.
const actions = { circles: new Set(['join', 'leave', 'topic', 'reply']), feedback: new Set(['submit', 'reply', 'vote']) };
const strings = new Set(['title', 'body', 'kind', 'category', 'reason', 'format']);
const integers = new Set(['topic_id', 'reply_id', 'item_id']);
const booleans = new Set(['private', 'official', 'enabled']);
const positive = value => Number.isSafeInteger(value) && value > 0;

export function moduleEndpoint(type, href, current) {
  try {
    const url = new URL(href, current);
    const prefix = type === 'circles' ? '/api/v1/community/circles/' : type === 'feedback' ? '/api/v1/feedback/' : '';
    if (!prefix || url.origin !== current.origin || !/^https?:$/.test(url.protocol) || url.search || url.hash || url.username || url.password || !url.pathname.startsWith(prefix)) return null;
    const slug = decodeURIComponent(url.pathname.slice(prefix.length).replace(/\/$/, ''));
    if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(slug)) return null;
    return { url: url.href, slug };
  } catch { return null; }
}

export function moduleCommand(type, action, entries, version, data = {}) {
  if (!actions[type]?.has(action) || !positive(version)) throw new Error('操作配置无效，请刷新页面后重试。');
  const command = { action, version };
  const seen = new Set();
  for (const [name, value] of entries) {
    if (!strings.has(name) && !integers.has(name) && !booleans.has(name)) continue;
    if (typeof value !== 'string' || seen.has(name)) throw new Error('表单字段无效，请检查输入。');
    seen.add(name);
    if (strings.has(name)) command[name] = value.trim();
    else if (integers.has(name)) { const id = Number(value); if (!positive(id)) throw new Error('内容编号无效，请刷新页面后重试。'); command[name] = id; }
    else command[name] = ['true', '1', 'on'].includes(value);
  }
  for (const [attribute, field] of [['topic', 'topic_id'], ['reply', 'reply_id'], ['item', 'item_id']]) {
    if (data[attribute] === undefined) continue;
    const id = Number(data[attribute]); if (!positive(id)) throw new Error('内容编号无效，请刷新页面后重试。'); command[field] = id;
  }
  if (action === 'reply' && !positive(command[type === 'circles' ? 'topic_id' : 'item_id'])) throw new Error('回复目标已失效，请刷新页面后重试。');
  if (action === 'vote' && !positive(command.item_id)) throw new Error('投票目标已失效，请刷新页面后重试。');
  return command;
}

export function resultDestination(type, command, result, slug, current) {
  if (!result || result.slug !== slug || !positive(result.version)) throw new Error('保存回执无效。输入已保留，原样重试可核对同一请求。');
  if (type === 'feedback' && command.action === 'vote' && (result.item_id !== command.item_id || typeof result.voted !== 'boolean' || !Number.isSafeInteger(result.vote_count) || result.vote_count < 0)) throw new Error('支持状态回执无效，输入已保留。');
  if (command.action === 'topic' || command.action === 'submit' || command.action === 'reply') {
    const field = type === 'circles' ? 'topic_id' : 'item_id';
    if (!positive(result[field]) || (command[field] && command[field] !== result[field])) throw new Error('保存回执中的内容编号无效，输入已保留。');
    let target = (type === 'circles' ? '/community/' : '/feedback/') + encodeURIComponent(slug) + (type === 'circles' ? '/topics/' : '/items/') + result[field];
    if (command.action === 'reply') {
      if (!positive(result.reply_id) || !positive(result.reply_page)) throw new Error('回复分页回执无效，输入已保留。');
      target += '?page=' + result.reply_page + (type === 'circles' ? '#circle-reply-' : '#feedback-reply-') + result.reply_id;
    }
    return target;
  }
  return current.pathname + current.search;
}

function requestKey(win) {
  if (win.crypto.randomUUID) return win.crypto.randomUUID();
  const bytes = new Uint8Array(24); win.crypto.getRandomValues(bytes);
  return [...bytes].map(value => value.toString(16).padStart(2, '0')).join('');
}

export function initModuleCommands(doc, win) {
  doc.querySelectorAll('[data-module]').forEach(root => {
    const type = root.dataset.module;
    const endpoint = moduleEndpoint(type, root.dataset.api, new URL(win.location.href));
    if (!endpoint || typeof win.fetch !== 'function' || !win.crypto || !root.dataset.csrf || !positive(Number(root.dataset.userId))) return;
    const forms = [...root.querySelectorAll('form[data-module-command]')].filter(form => actions[type].has(form.dataset.moduleCommand));
    const attempts = new WeakMap(), dirty = new Set();
    let busy = false, suspended = false, generation = 0, active = null, interrupted = null;
    const notice = (form, message, error = false) => {
      const status = form.querySelector('[data-module-status]') || root.querySelector('[data-module-notice]');
      if (status) { status.hidden = false; status.textContent = message; status.dataset.error = String(error); }
    };
    win.addEventListener('pagehide', () => {
      suspended = true; generation++;
      if (!active) return;
      const operation = active;
      interrupted = { form: operation.form, sent: operation.sent };
      active = null; busy = false;
      win.clearTimeout(operation.timer);
      operation.controller.abort();
      win.BauMeetVerification?.cancel?.(operation.form);
      operation.restore();
    });
    win.addEventListener('pageshow', () => {
      suspended = false;
      if (interrupted && root.isConnected && interrupted.form.isConnected) {
        notice(interrupted.form, interrupted.sent
          ? '页面切换中断了等待，提交结果尚未确认。输入已保留，原样重试可核对同一请求。'
          : '页面切换已取消验证。输入已保留，请重新提交。', true);
      }
      interrupted = null;
    });
    forms.forEach(form => {
      form.addEventListener('input', () => dirty.add(form));
      form.addEventListener('change', () => dirty.add(form));
      form.addEventListener('submit', async event => {
        event.preventDefault();
        if (busy || suspended || !root.isConnected || !form.isConnected || !form.reportValidity()) return;
        let command, attempt;
        try {
          command = moduleCommand(type, form.dataset.moduleCommand, new win.FormData(form), Number(root.dataset.version), form.dataset);
          const signature = JSON.stringify(command);
          attempt = attempts.get(form);
          if (!attempt || attempt.signature !== signature) { attempt = { signature, key: requestKey(win) }; attempts.set(form, attempt); }
          command.key = attempt.key;
        } catch (error) { notice(form, error.message, true); return; }
        const current = ++generation;
        const currentAction = () => current === generation && !suspended && root.isConnected && form.isConnected;
        busy = true; root.setAttribute('aria-busy', 'true');
        const controls = [...root.querySelectorAll('button,input,textarea,select')].map(control => ({ control, disabled: control.disabled }));
        controls.forEach(({ control }) => { control.disabled = true; });
        notice(form, '正在提交…');
        const controller = new win.AbortController();
        const operation = active = { form, controller, sent: false, timer: undefined, restore() {
          root.removeAttribute('aria-busy');
          controls.forEach(({ control, disabled }) => { control.disabled = disabled; });
        } };
        try {
          if (type === 'feedback' && ['submit', 'reply'].includes(command.action) && root.dataset.verificationRequired === 'true') {
            if (!win.BauMeetVerification?.getToken) throw new Error('验证组件暂未加载，请保留输入并刷新后重试。');
            command.verification_token = await win.BauMeetVerification.getToken(form, 'feedback', { csrf: root.dataset.csrf });
          }
          if (!currentAction()) return;
          operation.timer = win.setTimeout(() => controller.abort(), 20000);
          operation.sent = true;
          const response = await win.fetch(endpoint.url, { method:'POST', credentials:'same-origin', headers:{ 'Content-Type':'application/json', 'X-CSRF-Token':root.dataset.csrf }, body:JSON.stringify(command), signal:controller.signal });
          if (!currentAction()) return;
          let result;
          try { result = await response.json(); } catch { throw new Error('服务器回执无法读取。输入已保留，原样重试可核对同一请求。'); }
          if (!currentAction()) return;
          if (!response.ok) {
            let message = result.error?.message || '提交未完成，请稍后重试。';
            if (response.status === 409) message += ' 当前内容已更新，请先保留输入，再刷新核对最新状态。';
            if (response.status === 403) message += ' 请核对登录状态和操作权限。';
            throw new Error(message);
          }
          const target = resultDestination(type, command, result, endpoint.slug, new URL(win.location.href));
          attempts.delete(form); dirty.delete(form); root.dataset.version = String(result.version);
          if (type === 'feedback' && command.action === 'vote') {
            const enabled = form.querySelector('[name="enabled"]');
            const button = form.querySelector('button[type="submit"]');
            const total = root.querySelector('.feedback-vote-total b');
            if (enabled) enabled.value = String(!result.voted);
            if (button) { button.setAttribute('aria-pressed', String(result.voted)); button.textContent = result.voted ? '取消支持' : '支持这条反馈'; }
            if (total) total.textContent = String(result.vote_count);
          }
          notice(form, '已保存。');
          if (dirty.size) {
            const link = doc.createElement('a'); link.href = target; link.textContent = '查看最新内容'; link.className = 'module-result-link';
            const status = form.querySelector('[data-module-status]');
            if (status) { status.textContent = '已保存，其他表单中的输入仍为你保留。'; status.append(' ', link); }
          } else win.location.assign(target);
        } catch (error) {
          if (currentAction()) notice(form, controller.signal.aborted ? '响应超时。输入已保留，原样重试可核对同一请求。' : error.message || '网络暂不可用，输入已保留。', true);
        } finally {
          win.clearTimeout(operation.timer);
          if (currentAction()) { active = null; busy = false; operation.restore(); }
        }
      });
      form.querySelectorAll('[data-module-fields]').forEach(fields => { fields.disabled = false; });
    });
    root.dataset.moduleReady = 'true';
  });
}
