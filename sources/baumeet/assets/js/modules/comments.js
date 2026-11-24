export function initCommentReplies(doc) {
  const form = doc.getElementById('comment-form');
  const parent = form?.querySelector('[name="parent_id"]');
  const content = form?.querySelector('[name="content"]');
  const context = form?.querySelector('[data-reply-context]');
  const label = form?.querySelector('[data-reply-label]');
  if (!form || !parent || !content || !context || !label) return;
  const replyButtons = [...doc.querySelectorAll('[data-comment-reply]')];
  const reset = () => {
    parent.value = '0';
    context.hidden = true;
    label.textContent = '';
    replyButtons.forEach(button => button.setAttribute('aria-pressed', 'false'));
  };
  replyButtons.forEach(button => {
    button.hidden = false;
    button.addEventListener('click', () => {
      if (!/^[1-9]\d*$/.test(button.dataset.commentReply || '')) return;
      parent.value = button.dataset.commentReply;
      label.textContent = '回复 ' + (button.dataset.replyAuthor || '这条评论');
      context.hidden = false;
      replyButtons.forEach(item => item.setAttribute('aria-pressed', String(item === button)));
      content.focus();
    });
  });
  if (/^[1-9]\d*$/.test(parent.value || '')) {
    const activeReply = replyButtons.find(button => button.dataset.commentReply === parent.value);
    label.textContent = activeReply ? '回复 ' + (activeReply.dataset.replyAuthor || '这条评论') : '正在回复评论 #' + parent.value;
    context.hidden = false;
    if (activeReply) activeReply.setAttribute('aria-pressed', 'true');
  }
  form.querySelector('[data-reply-cancel]')?.addEventListener('click', () => { reset(); content.focus(); });
}
