// Keep live forms in their original panels so engine and availability changes survive navigation.
(() => {
  const stack = [];
  const body = document.querySelector('.more-body');
  const header = document.getElementById('more-header-title');
  const backButton = document.getElementById('more-back-btn');

  function enter(target, title, dispose) {
    const parent = target.parentElement;
    const current = stack.at(-1)?.target;
    const previous = current?.parentElement === parent ? current : null;
    stack.push({ parent, target, previous, dispose, title: header.textContent,
      focus: document.activeElement, offset: body.scrollTop });
    previous?.classList.remove('settings-current');
    parent.classList.add('settings-inside');
    target.classList.add('settings-current');
    header.textContent = title;
    body.scrollTop = 0;
    backButton.focus({ preventScroll: true });
  }

  function back() {
    const state = stack.pop();
    if (!state) return false;
    const { target, previous, dispose, title, focus, offset } = state;
    target.classList.remove('settings-current');
    if (previous) previous.classList.add('settings-current');
    else state.parent.classList.remove('settings-inside');
    dispose?.();
    header.textContent = title;
    body.scrollTop = offset;
    (focus?.offsetWidth ? focus : backButton).focus({ preventScroll: true });
    return true;
  }

  function index(parent, cards, labels = []) {
    if (!cards.length || parent.querySelector(':scope > .settings-index')) return;
    const list = document.createElement('div');
    list.className = 'more-list settings-index';
    cards[0].before(list);
    cards.forEach((card, i) => {
      const heading = card.querySelector('.about-section-title,.g-title,.dg-h');
      const title = labels[i] || heading?.textContent.trim().split(/[（(]/)[0].trim();
      if (!title) return;
      card.classList.add('settings-detail');
      const row = document.createElement('button');
      row.type = 'button';
      row.className = 'more-list-item';
      row.innerHTML = '<span></span><span class="more-arrow" aria-hidden="true">›</span>';
      row.firstChild.textContent = title;
      row.onclick = () => enter(card, title);
      list.append(row);
      const sync = () => {
        row.hidden = card.hidden || card.style.display === 'none' || card.classList.contains('mmt-hide');
      };
      sync();
      new MutationObserver(sync).observe(card, { attributeFilter: ['style', 'class', 'hidden'] });
    });
  }

  function prepare(name, page) {
    const find = selector => page.querySelector(selector);
    if (name === 'general' || name === 'students') {
      const cards = page.querySelectorAll(':scope > .about-card');
      if (!cards.length || find('.settings-index')) return;
      const toggle = find('#mmta-enabled,#mmtv-auto')?.closest('.mmt-switch-row');
      if (toggle) {
        const top = document.createElement('div');
        top.className = cards[0].className + ' settings-toggle';
        top.append(toggle);
        page.prepend(top);
      }
      if (name === 'general') {
        const test = find('#mmta-test');
        if (test) find('#mmta-status')?.before(test.parentElement);
      }
      index(page, cards);
    } else if (name === 'tutorial') {
      const guide = find('#mmt-tutorial-guide');
      if (guide) index(guide, guide.querySelectorAll(':scope > .g-card'));
    } else if (name === 'weixin') {
      const content = find('.mmt-agent-body');
      if (content) index(content, content.querySelectorAll(':scope > .mmt-model-card'),
        ({
          'zh-TW': ['值班學生與人設', '主動問候', '待核准操作'],
          en: ['Student and persona', 'Proactive greetings', 'Pending approvals'],
          ja: ['担当生徒とプロフィール', '自動あいさつ', '承認待ち']
        })[window.__MMT_LOCALE] || ['值班学生与人设', '主动问候', '待审批操作']);
    } else if (name === 'deploy') {
      const content = find('.dg-body');
      const sections = find('#dg-dyn');
      if (!sections) return;
      let group;
      for (const node of [...sections.children]) {
        if (node.matches('.dg-h')) {
          group = document.createElement('div');
          content.insertBefore(group, sections);
        }
        group.append(node);
      }
      sections.remove();
      index(content, [...content.children].filter(el => el.firstElementChild?.matches('.dg-h')));
    }
  }

  // Chat uses dialogs. Settings use the same tool controllers inside the page stack.
  function mountTool(tool, title) {
    const page = document.querySelector('#more-page.active .more-panel.active');
    if (!page || !['more-models','more-general','more-toolbox','more-appearance'].includes(page.id)) return false;
    // A tool can refresh or replace itself synchronously before its observer fires.
    while (stack.length && !stack.at(-1).target.parentElement) back();
    tool.className = 'settings-tool';
    if (tool.id === 'mmt-myavatar-overlay') {
      tool.id = 'settings-avatar';
      tool.removeAttribute('style');
    }
    const win = tool.querySelector('.mmt-agent-win');
    win?.removeAttribute('role');
    win?.removeAttribute('aria-modal');
    page.append(tool);
    const close = () => tool._close ? tool._close() : tool.remove();
    if (page.id === 'more-models' && tool.id === 'mmt-modelhub-overlay') {
      page.onMoreLeave = close;
    } else {
      const observer = new MutationObserver(() => {
        if (!tool.parentElement && stack.at(-1)?.target === tool) back();
      });
      observer.observe(page, { childList: true });
      enter(tool, title.replace(/ · 学生人设协同$/, '').split('（')[0], () => {
        observer.disconnect();
        close();
      });
    }
    return true;
  }

  window.mmtSettings = { prepare, mountTool, back, reset() { while (stack.length) back(); } };
})();
