// Content-page controls use the program's session, CSRF and engagement APIs.
export function initEngagement(doc, win) {
  const groups = [...doc.querySelectorAll('[data-engagement]')];
  if (!groups.length || !win.NewPressClient) return;
  const controls = groups.flatMap(group => [...group.querySelectorAll('[data-engagement-action]')]);
  const labels = { bookmark: ['收藏', '已收藏'], like: ['点赞', '已点赞'], follow: ['关注作者', '已关注'] };
  const client = win.NewPressClient.create();
  let session = null, states = {}, sequence = 0, busy = false, suspended = false;
  const target = button => Number(button.dataset.targetId);
  const kind = button => button.dataset.engagementAction;
  const ids = follow => [...new Set(controls.filter(button => (kind(button) === 'follow') === follow).map(target).filter(id => Number.isSafeInteger(id) && id > 0))];
  const endpoint = '/api/v1/social/engagement?posts=' + ids(false).join(',') + '&authors=' + ids(true).join(',');
  function message(text = '', error = false) {
    for (const group of groups) {
      const status = group.querySelector('[data-engagement-status]');
      status.textContent = text; status.dataset.error = String(error);
      group.querySelector('[data-engagement-login]').hidden = !!session?.authenticated || !text;
    }
  }
  function paint() {
    for (const button of controls) {
      const action = kind(button), id = target(button);
      const own = action === 'follow' && session?.authenticated && id === session.id;
      const active = !!states[action]?.find(item => item.target_id === id)?.active;
      button.hidden = false;
      button.disabled = !!(busy || own || !Number.isSafeInteger(id) || id <= 0);
      button.setAttribute('aria-pressed', String(active));
      button.querySelector('[data-engagement-label]').textContent = own ? '本人' : labels[action][Number(active)];
    }
  }
  client.subscribe(next => {
    if (session?.id !== next.id || session?.authenticated !== next.authenticated) states = {};
    session = next; paint();
  });
  async function read() {
    if (!session?.authenticated) return {};
    return client.request(endpoint);
  }
  async function refresh() {
    if (busy || suspended) return;
    const stamp = ++sequence;
    try {
      await client.getSession(true);
      if (stamp !== sequence || suspended) return;
      const data = await read();
      if (stamp !== sequence) return;
      states = data; paint(); message();
    } catch (error) {
      if (stamp !== sequence || error.name === 'AbortError') return;
      paint(); message(error.message, true);
    }
  }
  async function toggle(button) {
    if (busy || suspended || button.disabled) return;
    const stamp = ++sequence;
    const currentAction = () => stamp === sequence && !suspended;
    busy = true; paint();
    const owner = session?.id;
    try {
      const current = await client.getSession(true);
      if (!currentAction()) return;
      if (!current.authenticated) { message('登录后可收藏、点赞和关注。'); return; }
      if (kind(button) === 'follow' && target(button) === current.id) return;
      const data = await read();
      if (!currentAction()) return;
      states = data;
      if (owner && owner !== current.id) { message('登录账号已变化，请重新操作。'); return; }
      const item = states[kind(button)]?.find(entry => entry.target_id === target(button));
      if (!item) throw new Error('内容或账号当前不可用，请刷新页面。');
      const active = !item.active;
      await client.request('/api/v1/social/engagement', { method: 'POST', body: { kind: kind(button), target_id: target(button), active, collection: item.collection || '' } });
      if (!currentAction()) return;
      item.active = active;
      message(active ? { bookmark: '已加入收藏。', like: '已点赞。', follow: '已关注作者。' }[kind(button)] : { bookmark: '已取消收藏。', like: '已取消点赞。', follow: '已取消关注。' }[kind(button)]);
    } catch (error) {
      if (currentAction() && error.name !== 'AbortError') message(error.message, true);
    } finally { if (currentAction()) { busy = false; paint(); } }
  }
  controls.forEach(button => button.addEventListener('click', () => toggle(button)));
  doc.addEventListener('visibilitychange', () => { if (!doc.hidden) refresh(); });
  win.addEventListener('pageshow', event => { if (event.persisted) { suspended = false; return refresh(); } });
  win.addEventListener('pagehide', () => { suspended = true; sequence++; busy = false; client.cancel(); });
  paint();
  return { ready: refresh(), refresh };
}
