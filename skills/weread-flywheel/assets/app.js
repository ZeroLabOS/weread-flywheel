'use strict';
const $ = (s) => document.querySelector(s);
const main = $('#main'),
  modal = $('#modal'),
  nav = $('nav'),
  tools = $('.tools');
const pages = {
  shelf: ['书架', 'shelf'],
  notes: ['笔记库', 'note'],
  review: ['每日回顾', 'review'],
  write: ['创作台', 'pen'],
  stats: ['阅读统计', 'chart'],
};
const shelfTabs = { all: '全部', reading: '在读', unread: '未读', finished: '已读完', fav: '收藏' };
const sortItems = { recent: '最近阅读', count: '笔记最多', progress: '阅读进度', title: '书名排序' };
const escapeText = (v) =>
  String(v ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
const e = escapeText;
const num = (n) => n.toLocaleString('en-US');
const midnightZone = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});
const day = (t) => midnightZone.format(t ? new Date(t * 1000) : new Date());
const duration = (s) => Math.floor(s / 3600) + '小时' + Math.floor((s % 3600) / 60) + '分钟';
const notesCount = (b) => b.highlights + b.thoughts + b.bookmarks;
const kindText = (n) => (n.kind === 'highlight' ? '划线' : '想法');
const noteText = (n) =>
  n.text || (n.handwritten ? '手写想法，请在微信读书中查看' : '此条内容请在微信读书中查看');
const contains = (q, ...values) =>
  values.some((v) =>
    String(v || '')
      .toLowerCase()
      .includes(q.trim().toLowerCase()),
  );
const shortTitle = (b) => b.title.split(/[（(：:]/)[0].trim() || b.title;
const bp = () => Number(getComputedStyle(document.documentElement).getPropertyValue('--cols'));
let db,
  desk,
  byBook,
  byNote,
  shelf,
  busy = false,
  toastTimer,
  shownCols = bp();
function route() {
  const [id, search] = location.hash.slice(1).split('?');
  return {
    page: Object.hasOwn(pages, id) ? id : 'shelf',
    query: new URLSearchParams(search).get('q') || '',
  };
}
let page = route().page;
const ownKey = (name) => 'flywheel:' + location.pathname + name;

let filter = 'all',
  sort = 'recent',
  genre = '',
  view = sessionStorage.getItem(ownKey('shelf-mode')) === 'list' ? 'list' : 'grid';
let noteFilter = 'all',
  noteBook = '',
  noteQuery = route().query,
  limit = 30,
  detailId = '',
  detailKind = 'all',
  detailLimit = 20;
let period = 'annually',
  reviewIndex = 0,
  extraRound = 0,
  editing = null;
function toast(msg) {
  const t = $('#toast');
  t.hidden = false;
  t.textContent = msg;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), 3300);
}
async function api(path, body) {
  const response = await fetch(
    'api/' + path,
    body
      ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
      : {},
  );
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || '连接失败，请稍后再试');
  return data;
}
async function load() {
  [db, desk] = await Promise.all([api('library'), api('state')]);
  shelf = db.books.filter((b) => b.kind !== 'archive');
  byBook = new Map(db.books.map((b) => [b.id, b]));
  byNote = new Map(db.notes.map((n) => [n.id, n]));
}
let pending = Promise.resolve();
function change(op, id, attrs = {}) {
  const job = pending.then(async () => {
    desk = await api('state', { op, id, ...attrs });
  });
  pending = job.catch(() => {});
  return job;
}
const square = (action, symbol, label, extra = '', cls = '') =>
  `<button type="button" class="square ${cls}" data-action="${action}" aria-label="${label}" title="${label}" ${extra}>${icon(symbol, 19)}</button>`;
const closeBtn = () => square('close', 'close', '关闭', '', 'x');
const empty = (msg, body = '', symbol = 'book') =>
  `<div class="empty">${icon(symbol, 34)}<h3>${msg}</h3>${body}</div>`;
function navigation() {
  if (!db) return;
  nav.innerHTML = Object.entries(pages)
    .map(
      ([id, [title, sym]]) =>
        `<button data-go="${id}" ${page === id ? 'aria-current="page"' : ''}>${icon(sym, 19)}${title}</button>`,
    )
    .join('');
  const full = document.fullscreenElement;
  tools.innerHTML = `<button class="search" data-action="search" aria-label="搜索书籍或笔记">${icon('search', 17)}<span>搜索书籍、笔记</span><kbd>⌘ K</kbd></button>
 ${square('sync', 'sync', busy ? '正在同步' : '同步微信读书', busy ? 'disabled' : '', busy ? 'spin' : '')}
 ${document.fullscreenEnabled ? square('full', full ? 'minimize' : 'expand', full ? '退出全屏' : '进入全屏', '', 'fullscreen') : ''}`;
}
function destination() {
  return page === 'shelf' ? '我的书架' : pages[page][0];
}
function renderPage() {
  navigation();
  document.body.dataset.page = page;
  document.title = pages[page][0] + ' · 坐标飞轮';
  if (!db.at || (db.preview && !['shelf', 'write'].includes(page))) {
    main.innerHTML = pageHead(destination(), busy ? '正在同步微信读书…' : '尚未完成同步') +
      (busy ? '<div class="loading" role="status">正在整理书架，笔记和封面会陆续更新…</div>' :
        empty(e(lastProblem || '暂时无法打开书架'), '<button class="primary" data-action="sync">重新同步</button><p class="hint">如需更换密钥，请让 Agent 重新连接坐标飞轮。</p>'));
    return;
  }
  ({ shelf: drawShelf, notes: drawNotes, review: drawReview, write: drawWriting, stats: drawStats })[
    page
  ]();
}
function go(next) {
  if (modal.open) modal.close();
  page = next;
  history.replaceState(null, '', '#' + next);
  renderPage();
  window.scrollTo(0, 0);
}
function welcome(status) {
  document.title = '连接微信读书 · 坐标飞轮';
  document.body.dataset.page = 'connect';
  nav.innerHTML = '';
  tools.innerHTML = '<span class="private">' + icon('cloud', 16) + '仅本机可见</span>';
  main.innerHTML = `<section class="introHead welcome">${streetArt}
    <div>${mastheadTitle(destination())}<p>读过的书，写下的想法，<br>都在这里相遇。</p></div>
    </section>
    <section class="join">
      <div class="join-title"><h2>连接微信读书</h2>
      <p>用自己的账号导入书架、划线和想法。<br>回顾记录与写作草稿保存在这台电脑上。</p></div>
      <form id="connect" autocomplete="off">
        <div class="step"><b>01</b> 在微信读书领取个人密钥</div>
        <a target="_blank" rel="noopener noreferrer" href="https://weread.qq.com/r/weread-skills">前往微信读书获取 API Key ${icon('out', 15)}</a>
        <label for="key"><b>02</b> 将密钥粘贴到这里</label>
        <input type="password" id="key" aria-label="微信读书 API Key" autocomplete="off" required spellcheck="false" maxlength="1028" placeholder="wrk-…" />
        ${status.mac ? '<label class="remember"><input type="checkbox" id="remember">存入这台 Mac 的钥匙串，下次自动连接</label>' : ''}
        <button type="submit" class="primary">连接并打开${destination()} ${icon('arrow', 17)}</button>
        <p role="alert" id="issue"></p>
        <p class="hint">密钥仅用于访问微信读书，请勿发送到聊天里。<br>${status.mac ? '不勾选时，' : ''}关闭本地服务后需重新连接。</p>
      </form>
    </section>`;
  $('#connect').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const button = $('#connect button');
    if (button.disabled) return;
    const key = $('#key').value.trim();
    const remember = Boolean($('#remember')?.checked);
    $('#key').value = '';
    button.disabled = true;
    button.textContent = '正在验证授权…';
    $('#issue').textContent = '';
    try {
      const result = await api('connect', {key, remember});
      if (remember && !result.saved) toast('钥匙串写入失败，本次连接仍可使用');
      await init();
    } catch (err) {
      $('#issue').textContent = err.message;
      button.disabled = false;
      button.textContent = '重新连接';
    }
  });
}

let watching = false, lastProblem = '', version = 0;
async function watch(status) {
  if (watching) return;
  watching = true;
  try {
    while (true) {
      busy = status.stage === 'syncing';
      lastProblem = status.message;
      version = status.version;
      if (!db || !busy || (!db.at && (status.preview || status.cached))) {
        await pending;
        await load();
        renderPage();
        if (detailId && modal.open && byBook.has(detailId)) showBook(detailId, true);
      }
      if (!busy) {
        if (lastProblem) toast(lastProblem);
        else if (status.warnings.length) toast('部分数据未更新 · ' + status.warnings.join('、'));
        break;
      }
      await new Promise((done) => setTimeout(done, 850));
      status = await api('status');
    }
  } finally {
    watching = busy = false;
    if (db) navigation();
  }
}
async function sync() {
  if (busy || watching) return;
  toast('正在同步微信读书…');
  busy = true;
  navigation();
  try { await watch(await api('sync', {})); } finally { busy = false; navigation(); }
  if (!lastProblem && !db.errors.length && !db.missing)
    toast(`同步完成 · ${shelf.length} 个书架条目，${num(db.notes.length)} 条划线和想法`);
}
function select(label, action, items, value, sym) {
  return `<label class="choose">${sym ? icon(sym, 17) : ''}<span>${e(items[value] || label)}</span>${icon('down', 14)}<select aria-label="${label}" data-select="${action}">${Object.entries(
    items,
  )
    .map(([key, v]) => `<option value="${e(key)}" ${value === key ? 'selected' : ''}>${e(v)}</option>`)
    .join('')}</select></label>`;
}
function tabs(items, action, value) {
  return `<div class="tabs">${Object.entries(items)
    .map(
      ([id, label]) => `<button data-${action}="${id}" aria-pressed="${value === id}">${label}</button>`,
    )
    .join('')}</div>`;
}
const streetArt =
  '<img class="street-art" src="zuobiaojiang.png" alt="街角书店「坐标酱」" width="2100" height="749" />';

function mastheadTitle(title) {
  const section = {
    shelf: 'My Bookshelf',
    notes: 'Reading Notes',
    review: 'Daily Review',
    write: 'Writing Desk',
    stats: 'Reading Stats',
  };
  return `<div class="masthead-title">
    <span class="section-name" aria-hidden="true">${section[page]}</span>
    <h1>${title}</h1>
  </div>`;
}

function summary() {
  const stats = db.stats.overall;
  const totals = (s) => db.books.reduce((n, b) => n + b[s], 0);
  const labels = [
    [
      'shelf',
      num(shelf.length),
      '书架藏书',
      'shelf',
      `含 ${shelf.filter((b) => b.kind === 'book').length} 本电子书、${shelf.filter((b) => b.kind === 'audio').length} 个有声专辑及 ${shelf.filter((b) => b.kind === 'mp').length} 个文章收藏入口`,
    ],
    [
      'clock',
      stats
        ? Math.floor(stats.totalReadTime / 3600) +
          '<small>小时</small>' +
          Math.floor((stats.totalReadTime % 3600) / 60) +
          '<small>分钟</small>'
        : '—',
      '累计阅读',
      'stats',
      '查看阅读统计',
    ],
    ['high', num(totals('highlights')), '划线', 'highlight', '浏览划线'],
    ['idea', num(totals('thoughts')), '想法', 'thought', '浏览想法'],
  ];
  const stale = lastProblem || db.errors.length || day(db.at) !== day();
  const at =
    day(db.at) +
    ' ' +
    new Date(db.at * 1000).toLocaleTimeString('zh-CN', {
      timeZone: 'Asia/Shanghai',
      hour: '2-digit',
      minute: '2-digit',
    });
  return `<section class="hero">${streetArt}<div class="heading">${mastheadTitle('我的书架')}
 <button data-action="sync" class="status ${stale ? 'old' : ''}" title="上次同步 ${at}，点击重新同步">
 ${icon('cloud', 16)} 微信读书${busy ? ' · 同步中' : lastProblem ? ' · 同步失败' : db.errors.length ? ' · 部分同步' : stale ? ' · ' + day(db.at) : '已同步'}</button></div>
 <div class="metrics">${labels.map(([sym, val, text, action, title]) => `<button class="metric" data-metric="${action}" title="${title}"><strong>${db.preview && sym !== 'shelf' ? '—' : val}</strong><span>${icon(sym, 15)}${text}</span></button>`).join('')}</div></section>`;
}
function drawShelf() {
  const categories = Array.from(
    new Set((filter === 'fav' ? db.books : shelf).map((b) => b.category.split('-')[0])),
  ).sort((a, b) => a.localeCompare(b, 'zh'));
  if (!categories.includes(genre)) genre = '';
  const groups = { '': '全部分类', ...Object.fromEntries(categories.map((c) => [c, c])) };
  main.innerHTML =
    summary() +
    `<div class="bar">${tabs(shelfTabs, 'filter', filter)}
 <div class="align">
 ${select('全部分类', 'category', groups, genre, 'filter')}
 ${select('排序', 'sort', sortItems, sort, 'sort')}
 <div class="mode">${['grid', 'list'].map((v, i) => `<button data-view="${v}" title="${i ? '列表视图' : '书架视图'}" aria-label="${i ? '列表视图' : '书架视图'}" aria-pressed="${view === v}">${icon(v, 17)}</button>`).join('')}</div>
 </div></div><section id="books" aria-label="书架"></section>`;
  drawBooks();
}
function thumb(b, cls = '') {
  return `<span class="thumb ${cls}" aria-hidden="true"><span>${e(shortTitle(b))}</span><img src="cover/${e(b.id)}" alt="" loading="lazy"></span>`;
}
function progress(b) {
  if (b.kind === 'audio')
    return `<span class="muted">${icon('audio', 14)} 有声书 · ${b.tracks} 集</span>`;
  if (b.kind === 'mp') return '<span class="muted">微信读书收藏夹</span>';
  if (b.done) return `<span class="done">${icon('tick', 14)} 已读完</span>`;
  if (b.progress == null) return '<span class="muted">暂无进度</span>';
  if (!b.progress) return '<span class="muted">未读</span>';
  return `<span class="percent"><span class="track"><i style="width:${b.progress}%"></i></span>${b.progress}%</span>`;
}
function drawBooks() {
  const candidates = filter === 'fav' ? db.books : shelf;
  const shown = candidates.filter((b) => {
    if (genre && b.category.split('-')[0] !== genre) return false;
    if (filter === 'fav') return desk.favorites.includes(b.id);
    if (filter === 'reading') return !b.done && b.progress > 0;
    if (filter === 'unread') return b.progress === 0 && !b.done;
    if (filter === 'finished') return b.done;
    return true;
  });
  if (sort === 'count') shown.sort((a, b) => notesCount(b) - notesCount(a));
  if (sort === 'progress')
    shown.sort((a, b) => (b.done ? 100 : (b.progress ?? -1)) - (a.done ? 100 : (a.progress ?? -1)));
  if (sort === 'title') shown.sort((a, b) => a.title.localeCompare(b.title, 'zh'));
  const root = $('#books');
  if (!shown.length) {
    if (filter === 'all' && !shelf.length) {
      root.innerHTML = empty('书架还是空的', '在微信读书添加书籍后，点击右上角的同步按钮。', 'shelf');
      return;
    }
    root.innerHTML = empty(
      filter === 'fav' ? '这里还没有收藏的书' : '没有符合条件的书',
      '<button class="secondary" data-action="reset">查看全部书籍</button>',
      filter === 'fav' ? 'star' : 'shelf',
    );
    return;
  }
  if (view === 'list') {
    root.innerHTML = shown
      .map(
        (b, i) =>
          `<button class="lineBook" data-book="${b.id}"><span class="num">${String(i + 1).padStart(2, 0)}</span>${thumb(b)}<span class="flexText"><b>${e(b.title)}</b><small>${e(b.author)}</small></span><span class="cat">${e(b.category)}</span><span>${progress(b)}</span><span class="cat">${notesCount(b)} 条笔记</span>${icon('arrow', 16)}</button>`,
      )
      .join('');
    return;
  }
  const cols = (shownCols = bp());
  let html = '';
  for (let i = 0; i < shown.length; i += cols) {
    html += '<div class="rack"><div class="plank"></div>';
    html +=
      shown
        .slice(i, i + cols)
        .map((b, j) => {
          const saved = desk.favorites.includes(b.id);
          const fav = square(
            'favorite',
            'star',
            saved ? '取消收藏' : '收藏本书',
            `data-id="${b.id}"`,
            'fav ' + (saved ? 'on' : ''),
          );
          return `<article class="volume"><button class="book" data-book="${b.id}" title="${e(b.title)}" aria-label="${i + j + 1}. ${e(b.title)}">
   <span class="stand"><span class="hardback">${thumb(b, 'face')}</span></span>
   <span class="caption"><b>${e(shortTitle(b))}</b>${progress(b)}</span></button>${fav}</article>`;
        })
        .join('') + '</div>';
  }
  root.innerHTML = html;
}
function connectLink(b) {
  const url = b.reader || b.detail;
  if (!url || !/^https:\/\/weread\.qq\.com\//.test(url)) return '';
  return `<a class="primary" target="_blank" rel="noopener noreferrer" href="${e(url)}">${icon('book', 17)}${b.reader ? (b.progress ? '继续阅读' : '打开阅读') : '查看详情'}${icon('out', 14)}</a>`;
}
function dialog(content, cls = '') {
  modal.className = cls;
  modal.innerHTML = content;
  if (!modal.open) modal.showModal();
  modal.scrollTop = 0;
}
function showBook(id, keep = false) {
  const b = byBook.get(id);
  if (!b) return;
  detailId = id;
  if (!keep) {
    detailKind = 'all';
    detailLimit = 20;
  }
  const fav = desk.favorites.includes(id);
  const related = desk.drafts.filter((d) => d.book === id);
  const links = related.length
    ? `<div class="links"><h3>我的创作 · ${related.length}</h3>${related.map((d) => `<button data-action="openDraft" data-id="${e(d.id)}">${icon('pen', 15)} ${e(d.title)}</button>`).join('')}</div>`
    : '';
  dialog(
    `${closeBtn()}<div class="bookHead">${thumb(b, 'large')}<div class="details"><span class="tag">${e(b.category)}</span><h2>${e(b.title)}</h2><p>${e(b.author)}</p>${progress(b)}
 <div class="row">${connectLink(b)}<button class="secondary" data-action="compose" data-id="${id}">${icon('edit', 16)}写想法</button>${square('favorite', 'star', fav ? '取消收藏' : '收藏本书', `data-id="${id}"`, fav ? 'on' : '')}</div></div></div>
 <div class="detailInner">${links}${b.intro ? `<p class="intro">${e(b.intro)}</p>` : ''}
 ${b.kind === 'book' || b.kind === 'archive' ? `<div class="bar">${tabs({ all: '全部笔记', highlight: '划线 ' + b.highlights, thought: '想法 ' + b.thoughts }, 'detail', detailKind)}<span class="muted">${b.bookmarks ? '另有 ' + b.bookmarks + ' 个书签' : ''}</span></div><div id="bookNotes"></div>` : `<p class="muted">${b.kind === 'mp' ? '请在微信读书的「文章收藏」中查看具体文章。' : '请在微信读书中收听此专辑。'}</p>`}</div>`,
    'detail',
  );
  if ($('#bookNotes')) detailNotes();
}
function detailNotes() {
  const arr = db.notes.filter(
    (n) => n.book === detailId && (detailKind === 'all' || detailKind === n.kind),
  );
  $('#bookNotes').innerHTML = noteList(arr, detailLimit, 'detailMore', true);
}
function noteCard(n, brief = false) {
  const b = byBook.get(n.book);
  const active = desk.starred.includes(n.id);
  return `<article class="noteCard"><div class="row">
 ${brief ? '' : `<button class="origin" data-book="${b.id}">${thumb(b)}<b>${e(shortTitle(b))}</b></button>`}
 <span class="label ${n.kind}">${kindText(n)}</span><span class="date">${day(n.at)}</span></div>
 ${n.quote ? `<blockquote>${e(n.quote)}</blockquote>` : ''}
 <p>${e(noteText(n))}</p><div class="row footer"><span class="chapter">${e(n.chapter)}</span>
 ${square('star', 'star', active ? '取消星标' : '标星', `data-id="${e(n.id)}"`, active ? 'on' : '')}
 ${square('copy', 'copy', '复制笔记', `data-id="${e(n.id)}"`)}
 <button class="textBtn" data-action="cite" data-id="${e(n.id)}">${icon('pen', 16)}引用创作</button>
 </div></article>`;
}
function noteList(arr, count, more, brief = false) {
  if (!arr.length)
    return empty(
      brief ? '暂无匹配的划线或想法' : '没有找到笔记',
      brief ? '' : '试试其他关键词，或更换筛选条件。',
      'note',
    );
  return (
    arr
      .slice(0, count)
      .map((n) => noteCard(n, brief))
      .join('') +
    (arr.length > count
      ? `<button class="more secondary" data-action="${more}">加载更多 · 剩余 ${num(arr.length - count)} 条</button>`
      : '')
  );
}
function pageHead(title, desc, action = '') {
  return `<section class="introHead">${streetArt}<div>${mastheadTitle(title)}<p>${desc}</p></div>${action}</section>`;
}
function drawNotes() {
  const books = {
    '': '全部书籍',
    ...Object.fromEntries(db.books.filter(notesCount).map((b) => [b.id, shortTitle(b)])),
  };
  main.innerHTML =
    pageHead(
      '笔记库',
      `${db.books.filter(notesCount).length} 本书中的 ${num(db.notes.length)} 条划线与想法`,
    ) +
    `
 <div class="bar notesBar">${tabs({ all: '全部', highlight: '划线', thought: '想法', starred: '星标' }, 'notes', noteFilter)}
 <div class="align">${select('笔记书籍', 'notebook', books, noteBook, 'book')}
 <label class="inputLine">${icon('search', 17)}<input id="query" type="search" placeholder="搜索笔记" aria-label="搜索笔记" value="${e(noteQuery)}"></label>
 </div></div><div id="notes"></div>`;
  noteResults();
}
function findNotes(q) {
  return db.notes.filter((n) => !q || contains(q, n.text, n.chapter, n.quote, byBook.get(n.book)?.title));
}
function noteResults() {
  const arr = findNotes(noteQuery).filter(
    (n) =>
      (!noteBook || noteBook === n.book) &&
      (noteFilter === 'all' ||
        noteFilter === n.kind ||
        (noteFilter === 'starred' && desk.starred.includes(n.id))),
  );
  $('#notes').innerHTML =
    `<div class="resultTotal">${num(arr.length)} 条结果</div>` + noteList(arr, limit, 'more');
}

async function init() {
  try {
    const status = await api('status');
    if (status.stage === 'connect') return welcome(status);
    await watch(status);
  } catch (err) {
    console.error(err);
    main.innerHTML = empty(
      '未能打开书架',
      '<button data-action="reload" class="secondary">重新加载</button>',
    );
  }
}
function reviewPool() {
  const today = day();
  const seed = Number(today.replaceAll('-', ''));
  let done = 0;
  const queue = [];
  db.notes.forEach((n, i) => {
    if (!n.text.trim()) return;
    const r = desk.reviews[n.id];
    if (r?.last === today) done++;
    if (r && r.due > today) return;
    const hash = Math.imul(i + 1, 2654435761) ^ Math.imul(seed, 2246822519);
    queue.push({ n, rank: r ? 0 : desk.starred.includes(n.id) ? 1 : 2, hash });
  });
  queue.sort((a, b) => a.rank - b.rank || a.hash - b.hash);
  return { done, queue };
}
function drawReview() {
  const { done, queue } = reviewPool();
  const goal = (extraRound + 1) * 5;
  const n = queue[reviewIndex % queue.length]?.n;
  const b = byBook.get(n?.book);
  let body;
  if (!n || done >= goal) {
    body = empty(
      '今天已回顾 ' + done + ' 条',
      `<div class="row">${n ? '<button class="secondary" data-action="extra">再来 5 条</button>' : ''}<button class="primary" data-go="write">去写点什么</button></div>`,
      'tick',
    );
  } else {
    body = `<div class="row"><button class="origin" data-book="${b.id}">${thumb(b)}<span><b>${e(b.title)}</b><small>${e(n.chapter)}</small></span></button>
  <button data-action="shuffle" class="textBtn">${icon('shuffle', 16)}换一条</button></div>
  <div class="quoteBody"><div class="row"><span class="label ${n.kind}">${kindText(n)}</span><span class="muted">${day(n.at)}</span></div>
  ${n.quote ? `<blockquote>${e(n.quote)}</blockquote>` : ''}<p>${e(n.text)}</p></div>
  <div class="row choices"><button class="textBtn" data-action="cite" data-id="${e(n.id)}">${icon('pen', 17)} 引用创作</button>
  <button class="secondary" data-action="again" data-id="${e(n.id)}">明天再看</button>
  <button class="primary" data-action="remember" data-id="${e(n.id)}">${icon('check', 17)}记住了</button></div>`;
  }
  main.innerHTML =
    pageHead('每日回顾', '每天重读 5 条笔记，优先回顾到期和星标内容。') +
    `<section class="reviewWrap"><div class="reviewTitle row"><b>今日进度　${done} / ${Math.max(done, goal)}</b><div class="track"><i style="width:${Math.min(100, (done / goal) * 100)}%"></i></div></div>
 <div class="reviewCard">${body}</div><p class="hint">选「记住了」后，复习间隔会从 3 天逐步延长至 120 天。</p></section>`;
}
function drawWriting() {
  const backup = getBackup();
  main.innerHTML =
    pageHead(
      '创作台',
      `已保存 ${desk.drafts.length} 篇草稿<span class="local-only">仅存于本机</span>`,
      `<button class="primary" data-action="compose">${icon('add')}新建草稿</button>`,
    ) +
    `<div class="draftGrid">${backup ? `<button class="draft" data-action="restore"><p class="tag">未保存 · 点击继续编辑</p><h3>${e(backup.title || '未命名草稿')}</h3><p>${e(backup.text)}</p></button>` : ''}
 ${desk.drafts.map((d) => `<button class="draft" data-action="openDraft" data-id="${e(d.id)}"><small>${day(d.at)}　${d.text.length} 字</small><h3>${e(d.title)}</h3><p>${e(d.text || byNote.get(d.source)?.text || d.excerpt?.text || '暂无正文')}</p><small class="tag">${d.book ? '《' + e(byBook.get(d.book)?.title || d.origin?.title || '原书') + '》' : '随笔'}</small></button>`).join('')}</div>
 ${desk.drafts.length || backup ? '' : empty('从一条笔记开始创作', '<button class="secondary" data-go="notes">浏览笔记库</button>', 'pen')}`;
}
function getBackup() {
  try {
    return JSON.parse(sessionStorage.getItem(ownKey('draft-backup')));
  } catch {
    return null;
  }
}
function compose(book = '', source = '', draft = null) {
  const backup = getBackup();
  if (backup && draft?.id === backup.id) draft = backup;
  if (backup && backup.id !== draft?.id) {
    if (!confirm('有尚未保存的草稿，是否先恢复它？可在编辑器中保存或删除。')) return;
    draft = backup;
  }
  editing = draft ? { ...draft } : { id: crypto.randomUUID(), title: '', text: '', book, source };
  detailId = '';
  const b = byBook.get(editing.book) || editing.origin,
    n = byNote.get(editing.source) || editing.excerpt;
  if (b) editing.origin = { title: b.title };
  if (n) editing.excerpt = { text: noteText(n), chapter: n.chapter };
  const cite = n
    ? `<blockquote>${e(noteText(n))}<small>—— 《${e(b?.title)}》 ${e(n.chapter)}</small></blockquote>`
    : b
      ? `<span class="tag">《${e(b.title)}》</span>`
      : '';
  dialog(
    `${closeBtn()}<h2>${draft ? '编辑草稿' : '新建草稿'}</h2>
 <input id="draftTitle" maxlength="160" placeholder="标题" aria-label="草稿标题" value="${e(editing.title)}">
 ${cite}<textarea id="draftText" aria-label="正文" placeholder="写下你的想法…">${e(editing.text)}</textarea>
 <div class="row">${draft ? square('delete', 'trash', '删除草稿') : ''}<span class="muted" id="words">${editing.text.length} 字</span>
 <button class="secondary" data-action="download">${icon('save', 16)}导出 Markdown</button>
 <button class="primary" data-action="save">保存草稿</button></div>`,
    'editor',
  );
  $(editing.title ? '#draftText' : '#draftTitle').focus();
}
function updateDraft() {
  editing.title = $('#draftTitle').value;
  editing.text = $('#draftText').value;
  $('#words').textContent = editing.text.length + ' 字';
  sessionStorage.setItem(ownKey('draft-backup'), JSON.stringify(editing));
}
function exportDraft() {
  const d = editing,
    b = byBook.get(d.book) || d.origin,
    n = byNote.get(d.source) || d.excerpt;
  const title = d.title.trim() || '未命名草稿';
  const cite = [n?.text, b ? '—— 《' + b.title + '》 ' + (n?.chapter || '') : '']
    .filter(Boolean)
    .join('\n');
  const md =
    '# ' +
    title +
    '\n\n' +
    (cite
      ? cite
          .split('\n')
          .map((line) => '> ' + line)
          .join('\n') + '\n\n'
      : '') +
    d.text +
    '\n';
  const url = URL.createObjectURL(new Blob([md], { type: 'text/markdown;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = title.replace(/[\\/:*?"<>|]/g, '_') + '.md';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
function drawStats() {
  const stats = db.stats[period];
  const choices = tabs(
    { weekly: '本周', monthly: '本月', annually: '今年', overall: '累计' },
    'period',
    period,
  );
  const head =
    pageHead('阅读统计', `微信读书 · 更新于 ${day(db.at)}`) + `<div class="bar">${choices}</div>`;
  if (!stats) {
    main.innerHTML =
      head +
      empty(
        '本期统计暂不可用',
        '<button data-action="sync" class="secondary">重新同步</button>',
        'chart',
      );
    return;
  }
  const times = { ...(stats.readTimes || {}) };
  if (['weekly', 'monthly'].includes(period) && stats.baseTime) {
    const span = period === 'weekly' ? 7 : 31;
    for (let i = 0; i < span; i++) {
      const ts = stats.baseTime + i * 86400;
      if (ts > db.at) break;
      if (period === 'monthly' && day(ts).slice(0, 7) !== day(stats.baseTime).slice(0, 7)) break;
      times[ts] ??= 0;
    }
  }
  const values = Object.entries(times).sort((a, b) => Number(a[0]) - Number(b[0]));
  const max = Math.max(60, ...values.map((v) => v[1]));
  const caption = (ts) => {
    const date = day(+ts);
    return period === 'overall'
      ? date.slice(0, 4)
      : period === 'annually'
        ? Number(date.slice(5, 7)) + '月'
        : date.slice(-2) + '日';
  };
  const cards = [
    ['clock', '阅读时间', duration(stats.totalReadTime || 0)],
    ['calendar', '阅读天数', (stats.readDays || 0) + ' 天'],
    stats.counts?.['读过']
      ? ['book', '读过', stats.counts['读过']]
      : [
          'chart',
          '日均阅读',
          stats.dayAverageReadTime != null ? duration(stats.dayAverageReadTime) : '—',
        ],
    stats.counts?.['读完']
      ? ['tick', '读完', stats.counts['读完']]
      : ['book', '单日最长', duration(Math.max(0, ...Object.values(times)))],
  ];
  main.innerHTML =
    head +
    `<section class="cards">${cards.map(([sym, label, value]) => `<div><span>${icon(sym, 17)} ${label}</span><strong>${e(value)}</strong></div>`).join('')}</section>
 <section class="graph"><h2>阅读时长</h2><div class="bars">
 ${values.map(([ts, sec]) => `<button class="column" data-action="bar" aria-label="${caption(ts)}　${duration(sec)}" title="${caption(ts)}　${duration(sec)}"><span style="height:${Math.max(0.7, (sec / max) * 90)}%"></span><small>${caption(ts)}</small></button>`).join('')}
 </div><div class="hint" id="barHint">选择柱形查看对应时长</div></section>`;
}
function search() {
  detailId = '';
  dialog(
    `${closeBtn()}<label class="bigSearch">${icon('search', 21)}<input id="searchAll" type="search" placeholder="搜索书名、作者、划线和想法" aria-label="全局搜索" autocomplete="off"></label><div id="found"></div>`,
    'lookup',
  );
  $('#searchAll').focus();
  searchResults('');
}
function searchResults(q) {
  const books = db.books.filter((b) => !q || contains(q, b.title, b.author, b.category));
  const notes = q ? findNotes(q) : [];
  $('#found').innerHTML = `${books.length ? `<h3>${q ? '书籍 · ' + books.length : '最近阅读'}</h3>` : ''}
 ${books
   .slice(0, q ? books.length : 5)
   .map(
     (b) =>
       `<button class="origin" data-book="${b.id}">${thumb(b)}<span><b>${e(b.title)}</b><small>${e(b.author)}</small></span>${icon('arrow', 16)}</button>`,
   )
   .join('')}
 ${
   notes.length
     ? `<div class="row"><h3>笔记 · ${num(notes.length)}</h3><button class="textBtn" data-action="findAll">查看全部 ${icon('arrow', 16)}</button></div>` +
       notes
         .slice(0, 5)
         .map((n) => noteCard(n))
         .join('')
     : ''
 }
 ${!books.length && !notes.length ? empty('没有找到相关书籍或笔记', '换个关键词再试试', 'search') : ''}`;
}
function resetNotes(kind = 'all', q = '') {
  noteFilter = kind;
  noteBook = '';
  noteQuery = q;
  limit = 30;
}
async function act(btn) {
  const a = btn.dataset,
    id = a.id,
    action = a.action;
  if (a.go) {
    if (a.go === 'notes') resetNotes();
    go(a.go);
    return;
  }
  if (a.metric) {
    if (a.metric === 'shelf') {
      filter = 'all';
      genre = '';
      drawShelf();
      $('#books').scrollIntoView({ block: 'start', behavior: 'smooth' });
    } else if (a.metric === 'stats') {
      period = 'overall';
      go('stats');
    } else {
      resetNotes(a.metric);
      go('notes');
    }
    return;
  }
  if (a.book) {
    showBook(a.book);
    return;
  }
  if (a.filter) {
    filter = a.filter;
    drawShelf();
    return;
  }
  if (a.view) {
    view = a.view;
    sessionStorage.setItem(ownKey('shelf-mode'), view);
    drawShelf();
    return;
  }
  if (a.notes) {
    noteFilter = a.notes;
    limit = 30;
    drawNotes();
    return;
  }
  if (a.period) {
    period = a.period;
    drawStats();
    return;
  }
  if (a.detail) {
    detailKind = a.detail;
    detailLimit = 20;
    showBook(detailId, true);
    return;
  }
  switch (action) {
    case 'search':
      search();
      break;
    case 'full':
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
      break;
    case 'sync':
      await sync();
      break;
    case 'reload':
      location.reload();
      break;
    case 'up':
      window.scrollTo({ top: 0, behavior: 'smooth' });
      break;
    case 'reset':
      genre = '';
      filter = 'all';
      drawShelf();
      break;
    case 'close':
      modal.close();
      break;
    case 'detailMore':
      detailLimit += 30;
      detailNotes();
      break;
    case 'more':
      limit += 40;
      noteResults();
      break;
    case 'favorite': {
      const value = !desk.favorites.includes(id);
      await change('favorites', id, { value });
      if (page === 'shelf') drawBooks();
      if (modal.open) {
        btn.classList.toggle('on', value);
        btn.title = value ? '取消收藏' : '收藏本书';
        btn.setAttribute('aria-label', btn.title);
      } else toast(value ? '已加入本地收藏' : '已取消收藏');
      break;
    }
    case 'star': {
      const value = !desk.starred.includes(id);
      await change('starred', id, { value });
      btn.classList.toggle('on', value);
      btn.title = value ? '取消星标' : '标星';
      btn.setAttribute('aria-label', btn.title);
      if (page === 'notes' && noteFilter === 'starred') noteResults();
      break;
    }
    case 'copy': {
      const n = byNote.get(id);
      await navigator.clipboard.writeText(noteText(n) + '\n—— 《' + byBook.get(n.book).title + '》');
      btn.innerHTML = icon('check', 18);
      setTimeout(() => (btn.innerHTML = icon('copy', 18)), 1600);
      break;
    }
    case 'findAll':
      resetNotes('all', $('#searchAll').value);
      go('notes');
      break;
    case 'shuffle':
      reviewIndex++;
      drawReview();
      break;
    case 'extra':
      extraRound = Math.floor(reviewPool().done / 5);
      drawReview();
      break;
    case 'remember':
    case 'again':
      await change('review', id, { remembered: action === 'remember' });
      reviewIndex = 0;
      drawReview();
      window.scrollTo(0, 0);
      break;
    case 'bar':
      $('#barHint').textContent = btn.title;
      break;
    case 'cite':
      compose(byNote.get(id).book, id);
      break;
    case 'compose':
      compose(id);
      break;
    case 'openDraft':
      compose(
        '',
        '',
        desk.drafts.find((d) => d.id === id),
      );
      break;
    case 'restore':
      compose('', '', getBackup());
      break;
    case 'save':
      if (!editing.title.trim() && !editing.text.trim() && !editing.source) {
        $('#draftText').placeholder = '请先写下你的想法，再保存草稿';
        $('#draftText').focus();
        return;
      }
      await change('save', editing.id, editing);
      sessionStorage.removeItem(ownKey('draft-backup'));
      modal.close();
      toast('已保存到创作台');
      break;
    case 'download':
      exportDraft();
      break;
    case 'delete':
      if (confirm('确定删除这篇本地草稿？')) {
        await change('delete', editing.id);
        sessionStorage.removeItem(ownKey('draft-backup'));
        modal.close();
        toast('草稿已删除');
      }
      break;
  }
}
document.addEventListener('click', (ev) => {
  if (ev.target === modal) {
    const box = modal.getBoundingClientRect();
    if (ev.clientX < box.x || ev.clientX > box.right || ev.clientY < box.y || ev.clientY > box.bottom)
      modal.close();
  }
  const el = ev.target.closest('button');
  if (el?.dataset.action === 'reload') { location.reload(); return; }
  if (el && !el.disabled && db)
    act(el).catch((ex) => {
      console.error(ex);
      if (modal.open) alert(ex.message);
      else toast(ex.message);
    });
});
modal.addEventListener('close', () => {
  detailId = '';
  editing = null;
  if (page === 'write') drawWriting();
  modal.innerHTML = '';
});
document.addEventListener('input', (ev) => {
  const el = ev.target;
  if (el.id === 'query') {
    noteQuery = el.value;
    limit = 30;
    noteResults();
  }
  if (el.id === 'searchAll') searchResults(el.value.trim());
  if (el.id === 'draftTitle' || el.id === 'draftText') updateDraft();
});
document.addEventListener('change', (ev) => {
  const el = ev.target;
  switch (el.dataset.select) {
    case 'sort':
      sort = el.value;
      drawShelf();
      break;
    case 'category':
      genre = el.value;
      drawShelf();
      break;
    case 'notebook':
      noteBook = el.value;
      limit = 30;
      drawNotes();
      break;
  }
});
document.addEventListener('keydown', (ev) => {
  if ((ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === 'k' && db) {
    ev.preventDefault();
    if (!editing) search();
  }
  if (editing && (ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === 's') {
    ev.preventDefault();
    modal.querySelector('[data-action="save"]').click();
  }
});
document.addEventListener('fullscreenchange', navigation);
document.addEventListener(
  'error',
  (ev) => {
    if (ev.target.tagName === 'IMG') ev.target.hidden = true;
  },
  true,
);
async function checkUpdates() {
  if (document.hidden || !db || watching || busy || editing) return;
  try {
    const info = await api('status');
    if (info.stage === 'syncing' || info.version !== version || info.message !== lastProblem)
      await watch(info);
  } catch {
    if (!$('.offline')) {
      const warning = document.createElement('p');
      warning.className = 'offline';
      warning.textContent = '本地服务已断开，请让 Agent 重新打开坐标飞轮。';
      main.prepend(warning);
    }
  }
}
window.addEventListener('focus', checkUpdates);
setInterval(checkUpdates, 8000);
window.addEventListener('hashchange', () => {
  const next = route();
  page = next.page;
  resetNotes('all', next.query);
  if (!db && $('#connect') && !$('#connect button').disabled) init();
  if (db) {
    if (modal.open && !editing) modal.close();
    renderPage();
    window.scrollTo(0, 0);
  }
});
window.addEventListener('resize', () => {
  if (page === 'shelf' && $('#books') && bp() !== shownCols) drawBooks();
});
window.addEventListener('scroll', () => ($('#up').hidden = window.scrollY < 650), { passive: true });
$('#up').innerHTML = icon('up');

init();
