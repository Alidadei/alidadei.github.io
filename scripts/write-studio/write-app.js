(function () {
  var NL = String.fromCharCode(10);
  var FENCE = String.fromCharCode(96, 96, 96);
  var qs = new URLSearchParams(location.search);
  var lang = qs.get('lang') === 'en' ? 'en' : 'zh';
  var slug = qs.get('slug') || '';
  var isNew = qs.get('new') === '1' || !slug;

  var backLink = document.getElementById('back-link');
  var titleEl = document.getElementById('title');
  var draftEl = document.getElementById('draft-chk');
  var tagsEl = document.getElementById('tags-in');
  var statusEl = document.getElementById('status');
  var filePill = document.getElementById('filepill');
  var tocNav = document.getElementById('toc-nav');
  var undoBtn = document.getElementById('sec-undo');
  var secUndo = [];
  var lastTitle = '';
  var saveTimer = null;
  var vd = null;

  function setStatus(t) { statusEl.textContent = t; }

  // ---------- 新建文章 ----------
  if (isNew) {
    backLink.href = '/' + lang + '/blog/';
    document.getElementById('open-review').style.display = 'none';
    document.getElementById('layout').style.display = 'none';
    document.getElementById('sec-undo').style.display = 'none';
    document.getElementById('showraw').style.display = 'none';
    var box = document.getElementById('newbox');
    box.style.display = 'block';
    var ns = document.getElementById('new-slug');
    var nt = document.getElementById('new-title');
    var ne = document.getElementById('new-err');
    document.getElementById('new-go').onclick = function () {
      ne.textContent = '';
      var s = ns.value.trim(), t = nt.value.trim();
      if (!s) { ne.textContent = '请先输入英文文件名（slug）'; return; }
      fetch('/__write/api/new', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lang: lang, slug: s, title: t || s })
      }).then(function (r) { return r.json(); }).then(function (d) {
        if (!d.ok) { ne.textContent = d.error || '创建失败'; return; }
        location.href = '/__write/?lang=' + encodeURIComponent(lang) + '&slug=' + encodeURIComponent(d.slug);
      }).catch(function (e) { ne.textContent = String(e); });
    };
    return;
  }

  backLink.href = '/' + lang + '/blog/' + encodeURIComponent(slug) + '/';

  // ---------- 保存 ----------
  function parseTags() {
    return tagsEl.value.split(/[,，]/).map(function (s) { return s.trim(); }).filter(Boolean);
  }
  function save() {
    if (!vd) return Promise.resolve();
    var payload = {
      lang: lang, slug: slug,
      title: titleEl.textContent.trim(),
      draft: draftEl.checked,
      tags: parseTags(),
      body: vd.getValue()
    };
    return fetch('/__write/api/save', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    }).then(function (r) { return r.json(); }).then(function (d) {
      if (!d.ok) { setStatus('✗ 保存失败: ' + (d.error || '')); return; }
      setStatus('\u2713 已保存到 ' + d.relPath + ' ' + new Date().toLocaleTimeString());
      if (document.getElementById('raw').style.display === 'flex') loadRaw();
    });
  }
  function scheduleSave() { setStatus('编辑中…'); clearTimeout(saveTimer); saveTimer = setTimeout(save, 500); }

  // ---------- 目录 / 整节移动 ----------
  function parseHeadings(md) {
    var lines = md.split(NL), items = [], fence = null;
    for (var i = 0; i < lines.length; i++) {
      var tr = lines[i].trim();
      if (fence) { if (tr.indexOf(fence) === 0) fence = null; continue; }
      if (tr.indexOf(FENCE) === 0) { fence = FENCE; continue; }
      if (tr.indexOf('~~~') === 0) { fence = '~~~'; continue; }
      var m = /^(#{1,6}) +(.*)$/.exec(lines[i]);
      if (m) items.push({ line: i, level: m[1].length, text: m[2].replace(/[#\s]+$/, '') });
    }
    return { lines: lines, items: items };
  }
  function secEndIdx(items, k, total) {
    for (var j = k + 1; j < items.length; j++) if (items[j].level <= items[k].level) return items[j].line;
    return total;
  }
  function moveLines(lines, start, end, dest) {
    var seg = lines.slice(start, end);
    var rest = lines.slice(0, start).concat(lines.slice(end));
    var d = dest > start ? dest - (end - start) : dest;
    return rest.slice(0, d).concat(seg, rest.slice(d));
  }
  function sectionMove(md, k, dir) {
    var P = parseHeadings(md), items = P.items, lines = P.lines;
    var start = items[k].line, end = secEndIdx(items, k, lines.length), lvl = items[k].level;
    if (dir > 0) {
      if (end >= lines.length) return null;
      var j = -1;
      for (var a = k + 1; a < items.length; a++) if (items[a].line === end) { j = a; break; }
      if (j < 0) return null;
      return moveLines(lines, start, end, secEndIdx(items, j, lines.length)).join(NL);
    }
    var p = -1;
    for (var b = k - 1; b >= 0; b--) if (items[b].level <= lvl) { p = b; break; }
    if (p < 0) return null;
    var dest;
    if (items[p].level === lvl) dest = items[p].line;
    else {
      var content = false;
      for (var r = items[p].line + 1; r < start; r++) if (lines[r].trim()) { content = true; break; }
      dest = content ? items[p].line + 1 : items[p].line;
    }
    if (dest === start) return null;
    return moveLines(lines, start, end, dest).join(NL);
  }
  function sectionDrop(md, k, t, before) {
    var P = parseHeadings(md), items = P.items, lines = P.lines;
    var start = items[k].line, end = secEndIdx(items, k, lines.length);
    var ts = items[t].line, te = secEndIdx(items, t, lines.length);
    if (ts >= start && ts < end) return null;
    var dest = before ? ts : te;
    if (dest === start || dest === end) return null;
    return moveLines(lines, start, end, dest).join(NL);
  }
  function applyStructure(newMd) {
    if (newMd == null) return;
    secUndo.push(vd.getValue());
    if (secUndo.length > 30) secUndo.shift();
    undoBtn.disabled = false;
    vd.setValue(newMd);
    save(); buildToc();
  }
  undoBtn.onclick = function () {
    if (!secUndo.length) return;
    vd.setValue(secUndo.pop());
    undoBtn.disabled = !secUndo.length;
    save(); buildToc();
  };

  var dragK = null;
  function clearDrop() { Array.prototype.forEach.call(tocNav.querySelectorAll('.drop-before,.drop-after,.dragging'), function (n) { n.classList.remove('drop-before', 'drop-after', 'dragging'); }); }
  function buildToc() {
    if (!vd) return;
    var items = parseHeadings(vd.getValue()).items;
    tocNav.innerHTML = '';
    items.forEach(function (it, k) {
      var d = document.createElement('div');
      d.className = 'ti l' + Math.min(it.level, 6);
      d.draggable = true; d.dataset.k = k;
      d.innerHTML = '<span class="t"></span><span class="b"><button data-d="-1" title="整节上移">\u2191</button><button data-d="1" title="整节下移">\u2193</button></span>';
      d.querySelector('.t').textContent = it.text;
      tocNav.appendChild(d);
    });
  }
  tocNav.addEventListener('click', function (e) {
    var ti = e.target.closest('.ti'); if (!ti) return;
    var k = Number(ti.dataset.k);
    var btn = e.target.closest('button');
    if (btn) { applyStructure(sectionMove(vd.getValue(), k, Number(btn.dataset.d))); return; }
    var hs = document.querySelectorAll('#vditor .vditor-ir .vditor-reset h1, #vditor .vditor-ir .vditor-reset h2, #vditor .vditor-ir .vditor-reset h3, #vditor .vditor-ir .vditor-reset h4, #vditor .vditor-ir .vditor-reset h5, #vditor .vditor-ir .vditor-reset h6');
    if (hs[k]) hs[k].scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
  tocNav.addEventListener('dragstart', function (e) {
    var ti = e.target.closest('.ti'); if (!ti) return;
    dragK = Number(ti.dataset.k); ti.classList.add('dragging');
    e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', 'toc');
  });
  tocNav.addEventListener('dragover', function (e) {
    if (dragK === null) return;
    var ti = e.target.closest('.ti'); if (!ti) return;
    e.preventDefault();
    Array.prototype.forEach.call(tocNav.querySelectorAll('.drop-before,.drop-after'), function (n) { n.classList.remove('drop-before', 'drop-after'); });
    var r = ti.getBoundingClientRect();
    ti.classList.add(e.clientY < r.top + r.height / 2 ? 'drop-before' : 'drop-after');
  });
  tocNav.addEventListener('drop', function (e) {
    if (dragK === null) return;
    var ti = e.target.closest('.ti'); if (!ti) return;
    e.preventDefault();
    var r = ti.getBoundingClientRect();
    var before = e.clientY < r.top + r.height / 2;
    var k = dragK; dragK = null; clearDrop();
    applyStructure(sectionDrop(vd.getValue(), k, Number(ti.dataset.k), before));
  });
  tocNav.addEventListener('dragend', function () { dragK = null; clearDrop(); });

  // ---------- 快捷键 & 控件 ----------
  function wrapUnderline() {
    if (!vd) return;
    var s = window.getSelection().toString();
    vd.insertValue(s ? '<u>' + s + '</u>' : '<u></u>');
  }
  document.addEventListener('keydown', function (e) {
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'u') {
      e.preventDefault(); wrapUnderline();
    }
  }, true);

  titleEl.addEventListener('blur', function () { var c = titleEl.textContent.trim(); if (c !== lastTitle) { lastTitle = c; save(); } });
  titleEl.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); titleEl.blur(); } });
  draftEl.addEventListener('change', save);
  tagsEl.addEventListener('change', save);

  function loadRaw() {
    fetch('/__write/api/raw?lang=' + encodeURIComponent(lang) + '&slug=' + encodeURIComponent(slug))
      .then(function (r) { return r.text(); })
      .then(function (t) { document.getElementById('rawtext').textContent = t; });
  }
  document.getElementById('showraw').onclick = function () { document.getElementById('raw').style.display = 'flex'; loadRaw(); };
  document.getElementById('open-review').onclick = function () {
    var btn = this;
    btn.disabled = true;
    setStatus('正在生成批注审稿页（约 15 秒）…');
    save().then(function () {
      return fetch('/__write/api/review', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lang: lang, slug: slug })
      });
    }).then(function (r) { return r.json(); }).then(function (d) {
      btn.disabled = false;
      if (!d.ok) { setStatus('✗ ' + (d.error || '生成失败')); return; }
      setStatus('✓ 批注页已就绪：' + d.url);
      window.open(d.url, '_blank');
    }).catch(function (e) { btn.disabled = false; setStatus('✗ ' + e); });
  };

  // ---------- 加载文章并启动 Vditor ----------
  fetch('/__write/api/post?lang=' + encodeURIComponent(lang) + '&slug=' + encodeURIComponent(slug))
    .then(function (r) { return r.json(); })
    .then(function (d) {
      if (!d.ok) { setStatus('✗ ' + (d.error || '加载失败')); return; }
      titleEl.textContent = d.title; lastTitle = d.title;
      document.title = '编辑: ' + d.title;
      filePill.textContent = d.relPath;
      draftEl.checked = !!d.draft;
      tagsEl.value = (d.tags || []).join(', ');
      vd = new Vditor('vditor', {
        mode: 'ir', height: 'auto', minHeight: 600,
        cdn: '/__write/vditor', cache: { enable: false },
        value: d.body,
        placeholder: '直接写，所见即所得……（支持粘贴截图）',
        counter: { enable: false }, outline: { enable: false }, toolbarConfig: { pin: true },
        preview: { math: { engine: 'KaTeX', inlineDigit: true }, hljs: { enable: true, style: 'github' } },
        upload: { url: '/__write/api/upload', accept: 'image/*', max: 10 * 1024 * 1024, fieldName: 'file[]' },
        toolbar: [
          'headings', 'bold', 'italic',
          { name: 'underline', tip: '下划线 (Ctrl+U)', icon: '<span style="font-weight:700;text-decoration:underline;font-size:13px">U</span>', click: wrapUnderline },
          'strike', 'link', '|', 'list', 'ordered-list', 'check', 'quote', 'line', '|', 'code', 'inline-code', 'table', 'upload', '|', 'undo', 'redo'
        ],
        input: function () { scheduleSave(); clearTimeout(buildToc._t); buildToc._t = setTimeout(buildToc, 300); },
        after: function () { buildToc(); setStatus('已加载'); }
      });
    });
})();
