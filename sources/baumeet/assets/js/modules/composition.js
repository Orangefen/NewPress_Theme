export function initComposition(doc, win, motion) {
  const states = {
    balance: { title: '平衡', description: '圆形、方形与三角形形成不对称构图。' },
    rhythm: { title: '节奏', description: '通过形状的重复与错位，建立视觉节奏。' },
    play: { title: '趣味', description: '改变位置和比例，组合出不同的构图。' }
  };
  const order = Object.keys(states);
  doc.querySelectorAll('.composition-lab').forEach(lab => {
    const board = lab.querySelector('[data-artboard]');
    const buttons = [...lab.querySelectorAll('button[data-composition]')];
    if (!board || !buttons.length) return;
    let animationTimer;
    const select = (name, animate = true) => {
      if (!Object.prototype.hasOwnProperty.call(states, name)) return;
      board.dataset.composition = name;
      board.setAttribute('aria-label', states[name].title + '。' + states[name].description);
      buttons.forEach(button => button.setAttribute('aria-pressed', String(button.dataset.composition === name)));
      const title = lab.querySelector('[data-composition-title]');
      const description = lab.querySelector('[data-composition-description]');
      if (title) title.textContent = states[name].title;
      if (description) description.textContent = states[name].description;
      win.clearTimeout(animationTimer);
      board.classList.remove('is-changing');
      if (animate && motion.allowed()) {
        board.classList.add('is-changing');
        animationTimer = win.setTimeout(() => board.classList.remove('is-changing'), 420);
      }
    };
    buttons.forEach(button => button.addEventListener('click', () => select(button.dataset.composition)));
    lab.querySelectorAll('[data-shuffle]').forEach(button => button.addEventListener('click', () => {
      const index = order.indexOf(board.dataset.composition);
      select(order[(index + 1) % order.length]);
    }));
    select(Object.prototype.hasOwnProperty.call(states, board.dataset.composition) ? board.dataset.composition : 'balance', false);
    lab.dataset.labReady = 'true';
  });
}
