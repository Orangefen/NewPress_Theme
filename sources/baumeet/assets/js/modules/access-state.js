const recoverIntro = '输入绑定邮箱，接收密码重置链接。';
const registrationIntro = '按你的习惯建立账号，收藏与创作从这里开始。';
const registrationCopy = '创建账号后，可以收藏文章、关注作者和管理阅读记录。';

function syncRecoveryState(root) {
  const recovery = root.querySelector('[data-access-request]');
  const reset = root.querySelector('[data-access-complete]');
  const intro = root.querySelector('[data-access-intro]');
  const notice = root.querySelector('[data-access-recovery-unavailable]');
  const recoverFlow = root.querySelector('[data-access-flow="recover"]');
  if (!recovery || !reset || !intro || !notice || !recoverFlow) return;

  if (intro.textContent === registrationIntro) intro.textContent = registrationCopy;
  const unavailable = root.dataset.registrationReady === 'true' &&
    recoverFlow.getAttribute('aria-pressed') === 'true' && recovery.hidden && reset.hidden &&
    intro.textContent === recoverIntro;
  if (intro.hidden !== unavailable) intro.hidden = unavailable;
  if (notice.hidden !== !unavailable) notice.hidden = !unavailable;
}

export function initAccessState(doc, win) {
  const accessRoots = [...doc.querySelectorAll('[data-account-access]')];
  const registrationDialog = doc.getElementById('account-register-modal');
  const observedRoots = [...new Set([...accessRoots, registrationDialog].filter(Boolean))];
  if (!observedRoots.length || !win.MutationObserver) return;

  const update = () => doc.querySelectorAll('[data-account-access]').forEach(syncRecoveryState);
  const observer = new win.MutationObserver(update);
  observedRoots.forEach(root => observer.observe(root, {
    subtree: true,
    childList: true,
    characterData: true,
    attributes: true,
    attributeFilter: ['aria-pressed', 'hidden', 'data-registration-ready'],
  }));
  update();
}
