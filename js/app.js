/* Cinema Hub — interfaz, navegación (táctil, mouse y control remoto) y arranque */
(function () {
  'use strict';
  const C = window.APP_CONFIG;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const jget = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
  const jset = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
  const norm = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const ms = (n, c = '') => `<span class="ms${c ? ' ' + c : ''}" aria-hidden="true">${n}</span>`;

  const S = {
    items: new Map(), byEntry: new Map(), catalog: { hero: [], rows: [] }, ov: {}, top10: new Set(),
    list: jget('cv_list', []), last: jget('cv_last', {}), seed: (Math.random() * 4294967296) >>> 0, n: 1, wx: 0,
    synced: false, syncing: false, bg: false, phase2: false, lq: '', seasonOf: {}, snap: {}, tok: 0, scroll: {}, focus: {}, heroId: null, key: '', nav: '',
    expanded: false, row: 0, wt: 0, modes: {}, season: 1, q: '', genre: '', detailId: '',
    // [PUNTO 8] Próximamente (aislado)
    proximamente: { title: 'Próximamente', items: [] }, proximamenteIds: new Set(),
    // [PUNTO 11] Mapa de renombrado de categorías
    categoryMap: {}
  };
  const view = $('#view');
  const isDesk = () => true;
  const COARSE = matchMedia('(pointer:coarse)').matches;
  const isTouch = () => COARSE;
  const vkMQ = matchMedia('(min-width:1200px) and (orientation:landscape)');
  document.title = C.APP_NAME;

  /* ---------- Rail ---------- */
  const NAV = [['buscar', 'Buscar', 'search'], ['', 'Inicio', 'home'], ['peliculas', 'Películas', 'theaters'], ['series', 'Series', 'tv'], ['canales', 'Canales', 'settings_input_antenna'], ['lista', 'Mi lista', 'bookmark']];
  $('#rail').innerHTML =
    `<button id="logoBtn" class="logo-btn focusable" aria-label="Inicio" title="Inicio"><img src="icons/logo.png" alt=""></button>` +
    `<div class="navs">${NAV.map(([h, l, i]) => `<a class="nav focusable" href="#/${h}" data-nav="${h}" aria-label="${l}" title="${l}">${ms(i)}</a>`).join('')}</div>`;
  const logoBtn = $('#logoBtn');
  const proBack = () => `<button class="ibtn pro-back focusable" data-act="back" aria-label="Atrás">${ms('arrow_back')}</button>`;

  /* ---------- Datos ---------- */
  function fmtRun(m) { const h = Math.floor(m / 60), r = m % 60; return h ? `${h}h ${r}m` : `${r}m`; }
  function badgeOf(it) {
	 // [FIX] Badge forzado para ítems del TOP 10 (solo pelis/series → "Destacado")
    if (it._top10Badge) return it._top10Badge;
    if (it.type === 'channel') return ('badge' in it.ov && it.ov.badge !== null) ? it.ov.badge : 'En vivo';
    if ('badge' in it.ov && it.ov.badge !== null) return it.ov.badge;
    const now = Date.now();
    if (!it.initial && it.addedAt && now - it.addedAt < C.JUST_ADDED_DAYS * 864e5) return 'Recién añadido';
    if (it.release) { const age = (now - new Date(it.release)) / 864e5; if (age <= C.NEW_DAYS && age >= -30) return 'Nuevo'; }
    return '';
  }
  function labelOf(it) {
    if ('label' in it.ov && it.ov.label !== null) return it.ov.label;
    if (it.release) { const age = (Date.now() - new Date(it.release)) / 864e5; if (age <= 120 && age >= -60) return 'Estreno'; }
    return '';
  }
  const isTop10 = it => ('top10' in it.ov && it.ov.top10 !== null) ? !!it.ov.top10 : S.top10.has(it.id);
  // Flag "exclusive" para canales (manual). Puede venir en el propio objeto (channelItems) o en overrides.
  function isExclusive(it) {
    if (it.type !== 'channel') return false;
    if (it.ov && 'exclusive' in it.ov && it.ov.exclusive !== null) return !!it.ov.exclusive;
    return !!it.exclusive;
  }

  async function loadLocal() {
    const arr = await DB.all();
    S.ov = (await DB.get('overrides')) || {};
    S.catalog = (await DB.get('catalog')) || { hero: [], rows: [] };
    S.proximamente = (await DB.get('proximamente')) || { title: 'Próximamente', items: [] };
    S.categoryMap = (await DB.get('categoryMap')) || {};
    S.synced = !!(await DB.get('synced'));
    S.phase2 = !!(await DB.get('phase2'));
    S.items = new Map(); S.byEntry = new Map();
    arr.forEach(raw => { const e = TMDB.effective(raw, S.ov); S.items.set(e.id, e); S.byEntry.set(e.entryKey, e); });
    // [PUNTO 8] IDs de Próximamente: se excluyen del pool normal
    S.proximamenteIds = new Set();
    (S.proximamente.items || []).forEach(en => { const it = S.byEntry.get(en.entryKey); if (it) S.proximamenteIds.add(it.id); });
    S.top10 = new Set();
    S.catalog.rows.filter(r => r.top10).forEach(r => r.items.forEach(en => { const it = S.byEntry.get(en.entryKey); if (it) S.top10.add(it.id); }));
  }
  const visible = () => [...S.items.values()].filter(x => !x.hidden && !S.proximamenteIds.has(x.id));
  const visibleAll = () => [...S.items.values()].filter(x => !x.hidden);
  function proximamenteItems() {
    return (S.proximamente.items || []).map(en => S.byEntry.get(en.entryKey)).filter(x => x && !x.hidden);
  }
  const byDate = (a, b) => (b.release || '').localeCompare(a.release || '') || (a.order || 0) - (b.order || 0);
  function shuffle(list, key) {
    let h = S.seed | 0;
    for (const ch of key) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
    let t = h >>> 0;
    const rnd = () => { t += 0x6D2B79F5; let r = Math.imul(t ^ (t >>> 15), 1 | t); r ^= r + Math.imul(r ^ (r >>> 7), 61 | r); return ((r ^ (r >>> 14)) >>> 0) / 4294967296; };
    const a = list.slice();
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }
  function mapCategoryTitle(kind, rawTitle) {
    const m = S.categoryMap && S.categoryMap[kind];
    if (m && typeof m === 'object' && m[rawTitle]) return m[rawTitle];
    return rawTitle;
  }

  /* [PUNTOS 6, 7, 9, 13] Categorías automáticas de películas y series */
  function autoRowsFor(type) {
    const base = visible().filter(x => x.type === type);
    if (!base.length) return [];
    const rows = [];
    const used = new Set();

    const estCandidates = base.filter(x => labelOf(x));
    const estPicked = shuffle(estCandidates, type + ':estrenos').slice(0, C.ROW_LIMIT);
    estPicked.forEach(x => used.add(x.id));
    if (estPicked.length) rows.push({ title: C.ESTRENOS_TITLE || 'Estrenos imperdibles', items: estPicked });

    const allTitle = type === 'tv' ? (C.ALL_SERIES_TITLE || 'Lo último en series') : (C.ALL_MOVIES_TITLE || 'Lo último en películas');
    const lastCandidates = base.filter(x => !used.has(x.id)).sort(byDate).slice(0, C.ROW_LIMIT);
    const lastPicked = shuffle(lastCandidates, type + ':ultimo');
    lastPicked.forEach(x => used.add(x.id));
    rows.push({ title: allTitle, items: lastPicked, isLatest: true });

    const topCandidates = base
      .filter(x => x.vote >= C.TOP_MIN_VOTE && !used.has(x.id))
      .sort((a, b) => b.vote - a.vote)
      .slice(0, C.ROW_LIMIT);
    const topPicked = shuffle(topCandidates, type + ':top');
    topPicked.forEach(x => used.add(x.id));
    if (topPicked.length) rows.push({ title: C.TOP_TITLE || 'Mejor puntuados', items: topPicked, poster: true });

    const map = new Map();
    base.forEach(x => x.genres.forEach(g => { if (!map.has(g)) map.set(g, []); map.get(g).push(x); }));
    const genreRows = [...map].filter(([, a]) => a.length >= 2)
      .sort((a, b) => b[1].length - a[1].length).slice(0, 12);
    genreRows.forEach(([g, a]) => {
      const avail = a.filter(x => !used.has(x.id));
      const picked = shuffle(avail, type + ':' + g).slice(0, C.ROW_LIMIT);
      picked.forEach(x => used.add(x.id));
      if (picked.length) rows.push({ title: mapCategoryTitle(type, g), items: picked, rawTitle: g });
    });

    return rows;
  }

  function related(it) {
    const g = new Set(it.genres);
    return visible().filter(x => x.id !== it.id && (x.type !== 'channel' || it.type === 'channel'))
      .map(x => ({ x, s: x.genres.filter(n => g.has(n)).length + (x.type === it.type ? .5 : 0) + (it.category && x.category === it.category ? 1 : 0) }))
      .filter(o => o.s >= 1).sort((a, b) => b.s - a.s || b.x.vote - a.x.vote).slice(0, 20).map(o => o.x);
  }
  function playLink(it, s, e, trailer) {
    return `href="#/play/${encodeURIComponent(it.id)}${trailer ? '/trailer' : (s && e ? `/${s}x${e}` : '')}"`;
  }
  function resolveSource(it, s, e) {
    if (s && e) {
      const se = TMDB.seasonsOf(it).find(x => x.n === s);
      const ep = se && se.episodes.find(x => x.n === e);
      if (ep && ep.watch) return ep.watch;
    }
    return it.watch || '';
  }
  function firstEp(it) {
    const ss = TMDB.seasonsOf(it);
    for (const s of ss) for (const e of s.episodes) if (resolveSource(it, s.n, e.n)) return { s: s.n, e: e.n };
    return null;
  }

  /* ---------- Piezas ---------- */
  const dots = it => `<button type="button" class="more3" tabindex="-1" data-info="${esc(it.id)}" aria-label="Información">${ms('more_vert')}</button>`;
    function card(it, row, opts = {}) {
    const b = badgeOf(it);
    const t10 = (it._top10 === true) || (row && row.top10 && it.ov.top10 !== false);
    const lazy = opts.lazy ? ' loading="lazy"' : '';
    const wide = row && row.poster;
    const inner = it.poster ? `<img src="${esc(it.poster)}" alt=""${lazy}>` :
      (it.type === 'channel' && it.logo ? `<span class="noimg chtile"><img src="${esc(it.logo)}" alt=""${lazy}><span>${esc(it.title)}</span></span>` : `<span class="noimg">${esc(it.title)}</span>`);
    const ph = it.poster ? `<span class="noimg ph">${esc(it.title)}</span>` : '';
    return `<a class="card focusable${wide ? ' card-wide' : ''}" href="#/t/${encodeURIComponent(it.id)}" data-id="${esc(it.id)}" aria-label="${esc(it.title)}">` +
      ph + inner + dots(it) + (b ? `<span class="tag">${esc(b)}</span>` : '') + (t10 ? '<span class="t10">TOP10</span>' : '') + '</a>';
  }
  function wideCard(it) {
    const b = badgeOf(it);
    const t10 = it.ov.top10 !== false && isTop10(it);
    const img = it.frontimg || it.backdrop || '';
    const logo = it.logo ? `<img class="wide-logo" src="${esc(it.logo)}" alt="${esc(it.title)}">` : '';
    const inner = img ? `<span class="noimg ph">${esc(it.title)}</span>` + `<img src="${esc(img)}" alt="">` : `<span class="noimg">${esc(it.title)}</span>`;
    return `<a class="card card-wide focusable" href="#/t/${encodeURIComponent(it.id)}" data-id="${esc(it.id)}" aria-label="${esc(it.title)}">` +
      inner + `<span class="wide-overlay">${logo}</span>` + dots(it) +
      (b ? `<span class="tag">${esc(b)}</span>` : '') + (t10 ? '<span class="t10">TOP10</span>' : '') + '</a>';
  }
  function rowHtml(r) {
    let items = r.items;
    if (!r.noLimit && r.all) items = items.slice(0, C.ROW_LIMIT);
    const cards = r.poster ? items.map(it => wideCard(it)).join('') : items.map(it => card(it, r)).join('');
    return `<section class="row${r.poster ? ' row-wide' : ''}${r.cv ? ' row-cv' : ''}"><h2>${r.logo ? `<img class="ch-logo" src="${esc(r.logo)}" alt="">` : ''}${esc(r.title)}</h2><div class="track">${cards}</div></section>`;
  }
  function epCard(it, e) {
    const ok = !!resolveSource(it, e.s, e.n);
    const body = `<span class="ep-img">${e.still ? `<img src="${esc(e.still)}" alt="" loading="lazy" decoding="async">` : ''}<span class="ep-n">E${e.n}</span>` +
      (ok ? ms('play_arrow', 'fill ep-play') : `<span class="ep-lock">${ms('lock')}<span>No disponible</span></span>`) + '</span>' +
      `<span class="ep-t">${esc(e.title)}</span><span class="ep-m">${e.runtime ? fmtRun(e.runtime) : ''}</span><span class="ep-o">${esc(e.overview)}</span>`;
    const at = `data-id="${esc(it.id)}" data-ep="${e.s}x${e.n}"`;
    return ok ? `<a class="ep focusable" ${playLink(it, e.s, e.n)} ${at}>${body}</a>`
      : `<button class="ep locked focusable" data-act="locked" aria-disabled="true" ${at}>${body}</button>`;
  }
  function titleBlock(it) {
    const inner = it.logo ? `<img class="logo" src="${esc(it.logo)}" alt="${esc(it.title)}" data-title="${esc(it.title)}">` : (it.title ? `<h1 class="title">${esc(it.title)}</h1>` : '');
    return `<div class="logo-box">${inner}</div>`;
  }
  function meta(it, detail, preview) {
    const p = [];
    if (isTop10(it) || it._inHomeTop10) p.push('<span class="t10chip">TOP 10</span>');
    if (it.rating && !preview) p.push(`<span class="age">${esc(it.rating)}</span>`);
    if (detail) {
      if (it.type === 'channel' && it.category) p.push(`<span>${esc(it.category)}</span>`);
      if (it.type === 'movie' && it.runtime) p.push(`<span>${fmtRun(it.runtime)}</span>`);
      else if (it.type === 'tv' && it.seasons) p.push(`<span>${it.seasons} ${it.seasons === 1 ? 'temporada' : 'temporadas'}</span>`);
      if (it.year) p.push(`<span>${esc(it.year)}</span>`);
      if (it.ad) p.push('<span class="ad">AD</span>');
    } else {
      if (it.year) p.push(`<span>${esc(it.year)}</span>`);
    }
    return p.join('');
  }
  const bgCache = new Map();
  function swapBg(wrap, url) {
    const tok = ++S.tok;
    if (!url) { wrap.querySelectorAll('.bgimg').forEach(x => x.classList.remove('on')); return; }
    const im = new Image();
    im.className = 'bgimg'; im.alt = ''; im.decoding = 'async';
    im.onload = () => {
      if (tok !== S.tok) return;
      wrap.insertBefore(im, wrap.querySelector('.shade'));
      requestAnimationFrame(() => {
        im.classList.add('on');
        wrap.querySelectorAll('.bgimg').forEach(x => { if (x !== im) { x.classList.remove('on'); setTimeout(() => x.remove(), 700); } });
      });
    };
    im.src = url;
    bgCache.set(url, im);
  }
  function carouselList(kind) {
    const ok = x => kind === 'tv' ? x.type === 'tv' : kind === 'movie' ? x.type === 'movie' : kind === 'channels' ? x.type === 'channel' : true;
    const manual = (kind === 'home' || kind === 'tv' || kind === 'movie') ? S.catalog.hero.map(e => S.byEntry.get(e.entryKey)) : [];
    const car = x => ('carousel' in x.ov && x.ov.carousel !== null) ? x.ov.carousel : x.carousel;
    const on = x => car(x) !== undefined && car(x) !== null && car(x) !== false;
    const ord = x => typeof car(x) === 'number' ? car(x) : 999;
    const flagged = visible().filter(on).sort((a, b) => ord(a) - ord(b));
    const seen = new Set();
    let list = [...manual, ...flagged].filter(x => x && !x.hidden && ok(x) && !seen.has(x.id) && seen.add(x.id));
    if (!list.length) list = visible().filter(ok).sort((a, b) => b.vote - a.vote).slice(0, 5);
    return list;
  }
  function genreText(list) {
    const g = list.map((x, i) => i ? x.charAt(0).toLowerCase() + x.slice(1) : x);
    if (g.length < 2) return g[0] || '';
    const last = g[g.length - 1];
    return g.slice(0, -1).join(', ') + (/^h?i(?![aeiou])/i.test(last) ? ' e ' : ' y ') + last;
  }
  function votesLine(it) {
    return `<div class="votes-line"><span class="score">★ ${it.vote.toFixed(1)}</span>` +
      (it.votes > 0 ? `<span class="votes">${it.votes.toLocaleString('es-MX')} votos</span>` : '') + '</div>';
  }
  function fixClamp(root) {
    $$('.hero-info .overview', root || document).forEach(p => {
      const cs = getComputedStyle(p);
      const n = parseInt(cs.getPropertyValue('-webkit-line-clamp'), 10);
      if (!n) { p.style.maxHeight = ''; return; }
      const fs = parseFloat(cs.fontSize) || 16;
      p.style.maxHeight = Math.ceil(n * (parseFloat(cs.lineHeight) || fs * 1.2)) + 'px';
    });
  }
  function heroHtml(it, preview) {
    const l = labelOf(it), n = S.slides.length;
    const lab = l ? `<span class="label">${esc(l)}</span>` : '';
    const gen = it.genres[0] ? `<span class="h-genres">${esc(it.genres[0])}</span>` : '';
    let bottom;
    if (preview) {
      const st = [];
      if (it.rating) st.push(`<span class="age">${esc(it.rating)}</span>`);
      if (it.vote > 0) st.push(`<span class="score">★ ${it.vote.toFixed(1)}</span>`);
      if (it.votes > 0) st.push(`<span class="votes">${it.votes.toLocaleString('es-MX')} votos</span>`);
      bottom = `<div class="hero-cta"><div class="hstats">${lab}${st.join('')}</div></div>`;
    } else {
      bottom = `<div class="hero-cta"><a class="btn primary focusable hero-btn" href="#/t/${encodeURIComponent(it.id)}">${ms('info')}<span>Ver Detalle</span></a>` +
        (n > 1 ? `<div class="dots">${S.slides.map((x, i) => `<button class="dot${i === S.si ? ' on' : ''}" data-act="slide" data-i="${i}" aria-label="Diapositiva ${i + 1}"></button>`).join('')}</div>` : '') + '</div>';
    }
    return titleBlock(it) + `<div class="meta">${preview ? '' : lab}${meta(it, !!preview, !!preview)}${gen}</div>` +
      `<p class="overview">${esc(it.overview)}</p>` + bottom;
  }
  function showSlide(i, fromUser) {
    const n = S.slides.length; if (!n) return;
    S.si = (i + n) % n;
    const it = S.slides[S.si], info = $('.hero-info'), wrap = $('.hero-bg');
    if (!info || !wrap) return;
    const hadFocus = document.activeElement && document.activeElement.classList.contains('hero-btn');
    S.heroId = it.id;
    swapBg(wrap, it.backdrop);
    info.innerHTML = heroHtml(it);
    fixClamp(info);
    info.classList.remove('in'); void info.offsetWidth; info.classList.add('in');
    if (hadFocus) { const b = $('.hero-btn'); if (b) b.focus({ preventScroll: true }); }
    if (fromUser) startRot();
  }
  function startRot() {
    clearInterval(S.rot);
    if (S.slides.length > 1) S.rot = setInterval(() => { if (!document.hidden && $('.hero-info')) showSlide(S.si + 1); }, 8000);
  }
  function previewHero(it) {
    const info = $('.hero-info'), wrap = $('.hero-bg');
    if (!info || !wrap || !it) return;
    S.preview = it.id; clearInterval(S.rot);
    swapBg(wrap, it.backdrop);
    info.innerHTML = heroHtml(it, true);
    fixClamp(info);
    info.classList.remove('in'); void info.offsetWidth; info.classList.add('in');
  }
  function endPreview() {
    if (!S.preview) return;
    S.preview = null; S.previewTouch = false;
    $$('.card.sel').forEach(c => c.classList.remove('sel'));
    if ($('.hero-info')) { showSlide(S.si); startRot(); }
  }

  /* ==========================================================
     [TOP 10 / CANALES IMPERDIBLES / CANALES EXCLUSIVOS]
     ========================================================== */

  /* Lista de canales exclusivos (manual: flag exclusive) */
  function exclusiveChannels() {
    return visible().filter(x => x.type === 'channel' && isExclusive(x)).sort(byDate);
  }
  /* Lista de canales NO exclusivos (para imperdibles y categorías manuales) */
  function nonExclusiveChannels() {
    return visible().filter(x => x.type === 'channel' && !isExclusive(x)).sort(byDate);
  }

  /* Reparte "total" en cuotas según porcentajes (arr redondeado, resto al primero). */
  function quota(total, ratios) {
    const keys = Object.keys(ratios);
    const out = {}; let sum = 0;
    keys.forEach(k => { out[k] = Math.floor(total * ratios[k] / 100); sum += out[k]; });
    let rem = total - sum;
    for (let i = 0; rem > 0; i = (i + 1) % keys.length, rem--) out[keys[i]]++;
    return out;
  }

    /* ==========================================================
     [NUEVO] TOP 10 del Home:
       50% pelis / 30% series / 20% canales (con máx 10% exclusivos).
       Compensación: lo que falte → películas.
       Badge "Destacado" en pelis/series; canales mantienen "En vivo".
       Todos los ítems llevan top10: true para mostrar el chip.
  ========================================================== */
  function buildTop10(usedHome) {
    const total = C.ROW_LIMIT;
    const ratios = C.TOP10_RATIO || { movie: 50, tv: 30, channel: 20 };
    const q = quota(total, ratios);
    const capExcl = Math.floor(total * (C.TOP10_EXCLUSIVE_CAP || 10) / 100);

    const used = new Set(usedHome);

    function poolFor(type) {
      const base = visible().filter(x => x.type === type && !used.has(x.id));
      const est = base.filter(x => labelOf(x));
      const last = base.filter(x => !labelOf(x)).sort(byDate);
      return [...shuffle(est, type + ':top10:est'), ...shuffle(last, type + ':top10:last')];
    }
    const poolMovie = poolFor('movie');
    const poolTv = poolFor('tv');
    const poolExcl = shuffle(exclusiveChannels().filter(x => !used.has(x.id)), 'top10:excl');
    const poolImpe = shuffle(nonExclusiveChannels().filter(x => !used.has(x.id)), 'top10:impe');

    let needM = q.movie, needT = q.tv, needC = q.channel;
    let takeExcl = 0, takeImpe = 0;

    if (needC > 0) {
      takeExcl = Math.min(needC, capExcl, poolExcl.length);
      takeImpe = Math.min(needC - takeExcl, poolImpe.length);
      needM += (needC - takeExcl - takeImpe);
      needC = 0;
    }
    const chPicked = [...poolExcl.slice(0, takeExcl), ...poolImpe.slice(0, takeImpe)];

    const mPicked = poolMovie.slice(0, needM);
    let faltaM = needM - mPicked.length;
    const tPicked = poolTv.slice(0, needT + faltaM);
    let faltaT = (needT + faltaM) - tPicked.length;
    if (faltaT > 0) {
      const extra = poolMovie.slice(mPicked.length, mPicked.length + faltaT);
      mPicked.push(...extra);
    }

    const all = [...mPicked, ...tPicked, ...chPicked].filter(Boolean);
    const seen = new Set();
    const uniq = [];
    all.forEach(x => { if (!seen.has(x.id)) { seen.add(x.id); uniq.push(x); } });
    const finalList = shuffle(uniq, 'top10:final').slice(0, total);

    // [FIX] Marcar cada ítem:
    //  - Pelis/series: badge "Destacado" + top10:true
    //  - Canales: mantienen su badge (En vivo) + top10:true
    finalList.forEach(x => {
      usedHome.add(x.id);
      if (x.type !== 'channel') {
        // Forzamos el badge "Destacado" SOLO en el contexto del TOP 10.
        // Lo guardamos en un flag temporal en el objeto (se respeta en card()).
        x._top10Badge = 'Destacado';
      }
      x._top10 = true;
	  x._inHomeTop10 = true;
    });

    return finalList;
  }

  /* ==========================================================
     HOME ROWS: TOP 10 → Próximamente → filas manuales (con pool Home)
  ========================================================== */
  /* Continuar viendo: solo aparece si hay algo visto (type vacío = todo) */
  function seenRow(type) {
    const items = Object.entries(S.last).sort((x, y) => (y[1].t || 0) - (x[1].t || 0))
      .map(([id]) => S.items.get(id)).filter(x => x && !x.hidden && (!type || x.type === type)).slice(0, C.ROW_LIMIT);
    return items.length ? { title: 'Continuar viendo', cv: true, poster: C.CONTINUE_WIDE, items } : null;
  }
  function homeRows() {
    const rows = [];
    const usedHome = new Set();   // pool exclusivo del Home (TOP 10 + Próximamente + manuales)

    // 1) TOP 10 (solo si hay ítems)
    const top10 = buildTop10(usedHome);
    if (top10.length) rows.push({
      title: C.TOP10_TITLE || 'TOP 10',
      poster: false, top10: false, isTop10Row: true,
      items: top10
    });

    // 2) Próximamente (si hay ítems) — también consume del pool del Home
    const prox = proximamenteItems().filter(x => !usedHome.has(x.id));
    if (prox.length) {
      const lim = prox.slice(0, C.ROW_LIMIT);
      lim.forEach(x => usedHome.add(x.id));
      rows.push({
        title: S.proximamente.title || C.PROX_TITLE || 'Próximamente',
        poster: true, top10: false, comingSoon: true,
        items: lim
      });
    }

    // 3) Filas manuales del catálogo (excluyendo los ya usados en el Home)
    S.catalog.rows.forEach(r => {
      const items = r.items.map(e => S.byEntry.get(e.entryKey)).filter(x => x && !x.hidden && !usedHome.has(x.id));
      if (!items.length) return;
      const lim = items.slice(0, C.ROW_LIMIT);
      lim.forEach(x => usedHome.add(x.id));
      rows.push({ title: r.title, top10: r.top10, poster: !!r.poster, items: lim });
    });

    const seen = seenRow();
    if (seen) rows.unshift(seen);
    return rows;
  }

  /* ==========================================================
     CANALES:
       - "Canales exclusivos" → MANUAL (flag exclusive:true).
       - "Canales imperdibles" → AUTOMÁTICO (random de canales no exclusivos).
       - Categorías manuales (category) → random de los restantes, sin repetición.
  ========================================================== */
  function channelRows() {
    const all = visible().filter(x => x.type === 'channel');
    if (!all.length) return [];
    const rows = [];
    const used = new Set();

    // 1) Canales exclusivos (manual, por flag)
    const excl = exclusiveChannels();
    if (excl.length) {
      const lim = excl.slice(0, C.ROW_LIMIT);
      lim.forEach(x => used.add(x.id));
      rows.push({ title: C.CHANNELS_EXCLUSIVE_TITLE || 'Canales exclusivos', items: lim, poster: false, exclusiveRow: true });
    }

    // 2) Canales imperdibles (automático, random de los no exclusivos)
    const impePool = nonExclusiveChannels().filter(x => !used.has(x.id));
    const impePicked = shuffle(impePool, 'channel:imperdibles').slice(0, C.ROW_LIMIT);
    impePicked.forEach(x => used.add(x.id));
    if (impePicked.length) rows.push({ title: C.CANALES_IMPERDIBLES_TITLE || 'Canales imperdibles', items: impePicked, poster: false, imperdiblesRow: true });

    // 3) Categorías manuales (por category), excluyendo los ya usados
    const cats = new Map();
    all.forEach(x => { if (x.category) { if (!cats.has(x.category)) cats.set(x.category, []); cats.get(x.category).push(x); } });
    cats.forEach((items, title) => {
      const avail = items.filter(x => !used.has(x.id));
      const picked = shuffle(avail, 'channel:' + title).slice(0, C.ROW_LIMIT);
      picked.forEach(x => used.add(x.id));
      if (picked.length) rows.push({ title, items: picked, all: { kind: 'channel', key: title } });
    });
    return rows;
  }

  function setRow(i) {
    if (COARSE) { const r = $$('.row')[i], v = $('.rows'); if (r && v) { S.row = i; v.scrollTop = r.offsetTop; } return; }
    const vp = $('.rows'); if (!vp) return;
    const total = $$('.row', vp).length;
    S.row = Math.max(0, Math.min(Math.max(0, total - (S.n || 1)), i));
    vp.style.setProperty('--ri', S.row);
  }
  function ensureRow(j) {
    const n = S.n || 1;
    if (j < S.row) setRow(j); else if (j > S.row + n - 1) setRow(j - n + 1);
  }
  function fitRows() {
    const row = $('.row'); if (!row || !$('.rows')) return;
    const rh = row.offsetHeight || 1;
    const peek = (parseFloat(getComputedStyle(document.documentElement).fontSize) || 16) * 2.6;
    S.n = Math.max(1, Math.floor((innerHeight * 0.62 - peek) / rh));
    document.documentElement.style.setProperty('--rows-n', S.n);
    setRow(S.row);
  }

  /* ---------- Vistas ---------- */
  const emptyState = (msg, back) => `<section class="page">${back ? `<div class="page-head">${proBack()}</div>` : ''}<p class="empty">${esc(msg)}</p></section>`;

  function renderBrowse(kind) {
    const rows = kind === 'tv' || kind === 'movie' ? autoRowsFor(kind) : kind === 'channels' ? channelRows() : homeRows();
    if (kind === 'tv' || kind === 'movie' || kind === 'channels') {
      const row = seenRow(kind === 'channels' ? 'channel' : kind);
      const at = rows.findIndex(r => kind === 'channels' ? r.imperdiblesRow : r.title === (C.TOP_TITLE || 'Mejor puntuados'));
      if (row) rows.splice(at < 0 ? Math.min(1, rows.length) : at + 1, 0, row);
    }
    if (!rows.length) { view.innerHTML = emptyState(kind === 'channels' ? 'Aún no hay canales. Agrégalos a mano en data/channels.json.' : 'No hay títulos en esta sección.'); return; }
    S.slides = carouselList(kind); S.si = 0;
        view.innerHTML = `<section class="browse"><div class="hero-bg"><div class="shade s1"></div><div class="shade s2"></div></div>` +
      `<button id="heroX" class="hero-x" hidden aria-label="Cerrar selección">${ms('close')}</button><div class="hero-info"></div><div class="rows" id="rows"><div class="rows-stack">${rows.map(rowHtml).join('')}</div></div></section>`;
    // [FIX] Limpiar flags de TOP 10 una vez pintado el DOM (evita que "Destacado" aparezca en otras filas)
    rows.forEach(r => r.items.forEach(it => { delete it._top10Badge; delete it._top10; }));
    const vp = $('.rows');
    vp.addEventListener('scroll', () => {
      if (!COARSE) { vp.scrollTop = 0; vp.scrollLeft = 0; return; }
      const r = $('.row'); if (r) S.row = Math.round(vp.scrollTop / r.offsetHeight);
    }, { passive: true });
    fitRows();
    const m = S.focus[S.key];
    if (m) { const c = $(`.card[data-id="${CSS.escape(m.id)}"]`); if (c) ensureRow($$('.row').indexOf(c.closest('.row'))); }
    showSlide(0); startRot();
  }

  function renderDetail(id) {
    const it = S.items.get(id);
    if (!it || it.hidden) { view.innerHTML = emptyState('Este título no está disponible.', true); return; }
    S.expanded = false; S.detailId = id;
    if (S.returnMode !== id) delete S.seasonOf[id];
    const rel = related(it), ss = TMDB.seasonsOf(it), first = firstEp(it);
    const last = S.last[it.id];
    const cont = !!(last && (it.type !== 'tv' || ss.some(s => s.n === last.s && s.episodes.some(x => x.n === last.e))) && resolveSource(it, last.s, last.e));
    const fe = cont ? last : first;
    const canWatch = resolveSource(it, fe && fe.s, fe && fe.e);
    const watchLink = playLink(it, fe && fe.s, fe && fe.e);
    const lab = labelOf(it);
    const labHtml = lab ? `<span class="label">${esc(lab)}</span>` : '';
    view.innerHTML =
      `<section class="detail" data-mode="info" data-eps="${ss.length ? 1 : 0}"><div class="hero-bg"><div class="shade s1"></div><div class="shade s2"></div></div>` +
      `<div class="d-main"><div class="d-top">${titleBlock(it)}<div class="d-full">` +
      ((labHtml || meta(it, true)) ? `<div class="meta">${labHtml}${meta(it, true)}</div>` : '') +
      (it.tagline ? `<div class="tagline">${esc(it.tagline)}</div>` : '') +
      (it.overview ? '<p class="overview" id="ov"></p>' : '') +
      (it.genres.length ? `<div class="genres">${esc(genreText(it.genres))}</div>` : '') +
      (it.vote > 0 ? votesLine(it) : '') +
      `<div class="actions">${proBack()}` +
      (canWatch ? `<a class="btn primary focusable" ${watchLink}>${ms('play_arrow', 'fill')}<span>${cont ? (fe.s ? `Continuar T${fe.s} E${fe.e}` : it.type === 'channel' ? 'Continuar' : 'Continuar viendo') : fe ? `Ver T${fe.s} E${fe.e}` : it.type === 'channel' ? 'Ver en vivo' : 'Ver ahora'}</span></a>` :
        `<button class="btn primary locked focusable" data-act="locked" aria-disabled="true">${ms('lock')}<span>No disponible</span></button>`) +
      `<button class="ibtn focusable" data-act="list" aria-label="Mi lista"></button>` +
      (it.trailer ? `<a class="ibtn focusable" ${playLink(it, 0, 0, true)} aria-label="Tráiler">${ms('movie')}</a>` : '') +
      `</div></div></div>` +
      `<div class="d-tabs">` + (ss.length ? `<button class="tab focusable" data-act="tab" data-tab="episodes" data-l="Episodios" data-c="Cerrar episodios">Episodios</button>` : '') +
      (rel.length ? `<button class="tab focusable" data-act="tab" data-tab="related" data-l="Quizá también te guste" data-c="Cerrar recomendaciones">Quizá también te guste</button>` : '') + `</div>` +
      `<div class="d-panel" id="dpanel" inert></div></div></section>`;
    S.heroId = it.id;
    swapBg($('.hero-bg'), it.backdrop);
    paintToggles(it);
    if (it.overview) requestAnimationFrame(() => fitOverview(it));
    setMode(S.returnMode === id ? (S.modes[id] || 'info') : 'info', true);
    S.returnMode = '';
  }
  const ready = new Set();
  /* El detalle vive solo mientras se mira: al salir se libera */
  async function release() {
    const ids = [...ready]; ready.clear();
    const all = ids.length ? await DB.all() : [];
    ids.forEach(id => {
      const raw = all.find(x => x.id === id); if (!raw) return;
      const it = TMDB.effective(raw, S.ov); S.items.set(id, it); S.byEntry.set(it.entryKey, it);
    });
  }
  addEventListener('hashchange', () => { if (!['t', 'play'].includes(parse().name)) release(); });
  async function openDetail(id) {
    if (ready.has(id) || !S.items.get(id)) return renderDetail(id);
    view.innerHTML = ''; Boot.loader(true);
    let it = S.items.get(id), ok = true;
    try {
      const raw = it.type === 'tv' && (await DB.all()).find(x => x.id === id);
      if (raw && (raw.seasonNums || []).length) {
        raw.seasonsData = await TMDB.fetchSeasons(raw.tmdb, raw.seasonNums.map(n => ({ season_number: n, episode_count: 1 })));
        raw.seasonsPending = false;
        it = TMDB.effective(raw, S.ov); S.items.set(id, it); S.byEntry.set(it.entryKey, it);
      }
    } catch (e) { ok = false; }
    const first = TMDB.seasonsOf(it)[0];
    await Boot.images([it.backdrop, it.logo, it.poster, ...related(it).map(x => x.poster), ...(first ? first.episodes.map(x => x.still) : [])]);
    if (S.key !== 't/' + id) return;
    if (ok) ready.add(id); else toast('No se pudieron actualizar los episodios.');
    Boot.loader(false); renderDetail(id); focusInitial();
  }
  function setMode(m, init) {
    const d = $('.detail'); const it = S.items.get(S.detailId); if (!d || !it) return;
    if (m === 'episodes' && d.dataset.eps !== '1') m = 'info';
    if (m === 'related' && !related(it).length) m = 'info';
    d.dataset.mode = m; S.modes[it.id] = m;
    $('.d-full').toggleAttribute('inert', isDesk() && m !== 'info');
    $$('.tab').forEach(t => { const on = t.dataset.tab === m; t.classList.toggle('active', on); t.textContent = on ? t.dataset.c : t.dataset.l; });
    const p = $('#dpanel');
    p.toggleAttribute('inert', m === 'info');
    if (m === 'related') p.innerHTML = `<div class="track">${related(it).map(x => card(x)).join('')}</div>`;
    else if (m === 'episodes') { p.innerHTML = episodesPanel(it); centerSeason(); }
    if (!init && m !== 'info' && document.body.classList.contains('kb')) {
      setTimeout(() => { const t = $('#dpanel .ep, #dpanel .card'); if (t) { t.focus({ preventScroll: true }); vis(t); } }, 60);
    }
  }
  function curSeason(it) {
    const ss = TMDB.seasonsOf(it); if (!ss.length) return null;
    const last = S.last[it.id];
    return ss.find(s => s.n === S.seasonOf[it.id]) || (last && ss.find(s => s.n === last.s)) || ss[0];
  }
  function epsHtml(it) {
    const cur = curSeason(it);
    return `<div class="track eps">${cur ? cur.episodes.map(e => epCard(it, e)).join('') : ''}</div>`;
  }
  function episodesPanel(it) {
    const ss = TMDB.seasonsOf(it); if (!ss.length) return '';
    const cur = curSeason(it);
    return (ss.length > 1 ? `<div class="seasons">${ss.map(s => `<button class="spill focusable${s.n === cur.n ? ' on' : ''}" data-act="season" data-s="${s.n}">Temporada ${s.n}</button>`).join('')}</div>` : '') + epsHtml(it);
  }
  function centerSeason() {
    const sc = $('#dpanel .seasons'), on = $('#dpanel .spill.on');
    if (!sc || !on) return;
    const a = sc.getBoundingClientRect(), b = on.getBoundingClientRect();
    sc.scrollLeft += (b.left + b.width / 2) - (a.left + a.width / 2);
  }
  function paintToggles(it) {
    const l = $('[data-act="list"]');
    if (l) l.innerHTML = S.list.includes(it.id) ? ms('check') : ms('add');
  }
  function fitOverview(it) {
    const p = $('#ov'); if (!p) return;
    const text = it.overview, lines = 2;
    p.textContent = text;
    if (S.expanded) { p.innerHTML = esc(text) + ' <button class="more focusable" data-act="more">Menos</button>'; return; }
    const lh = parseFloat(getComputedStyle(p).lineHeight) || 24, max = lh * lines + 2;
    if (p.offsetHeight <= max) return;
    let lo = 0, hi = text.length;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      p.innerHTML = esc(text.slice(0, mid).trimEnd()) + '… <button class="more focusable">Más</button>';
      if (p.offsetHeight <= max) lo = mid; else hi = mid - 1;
    }
    p.innerHTML = esc(text.slice(0, lo).trimEnd()) + '… <button class="more focusable" data-act="more">Más</button>';
  }

  function renderPlay(r) {
    const it = S.items.get(r.id);
    if (!it) { view.innerHTML = emptyState('Este título no está disponible.', true); return; }
    let src = '', title = it.title;
    if (r.ep === 'trailer') { src = it.trailer; title += ' · Tráiler'; }
    else {
      const m = /^(\d+)x(\d+)$/.exec(r.ep || '');
      let sn = 0, en = 0;
      if (m) { sn = +m[1]; en = +m[2]; title += ` · T${sn} E${en}`; }
      src = resolveSource(it, sn, en);
    }
    if (src && r.ep !== 'trailer') {
      const m = /^(\d+)x(\d+)$/.exec(r.ep || '');
      S.last[it.id] = { s: m ? +m[1] : 0, e: m ? +m[2] : 0, t: Date.now() };
      S.last = Object.fromEntries(Object.entries(S.last).sort((x, y) => (y[1].t || 0) - (x[1].t || 0)).slice(0, C.ROW_LIMIT));
      jset('cv_last', S.last);
    }
    if (!src) { toast('Este título aún no tiene video.'); if (history.length > 1) history.back(); else location.hash = '#/t/' + encodeURIComponent(it.id); return; }
    S.returnMode = r.id;
    Player.open(view, { title, rating: it.rating, src, onBack: goBack });
  }

  function renderAll(r) {
    view.innerHTML = emptyState('Esta sección ya no está disponible.', true);
  }

  function sfield(id, val, t, ph) {
    return `<div class="sfield">${ms('search')}<input id="${id}" class="focusable" type="search" placeholder="${ph}" autocomplete="off" aria-label="${ph}" value="${esc(val)}">` +
      `<button class="sclear focusable" data-act="sclear" data-t="${t}" aria-label="Limpiar"${val ? '' : ' hidden'}>${ms('close')}</button></div>`;
  }
  function renderSearch() {
    const vk = vkMQ.matches;
    const cnt = new Map(); visible().forEach(x => x.genres.forEach(g => cnt.set(g, (cnt.get(g) || 0) + 1)));
    const genres = [...cnt].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'es')).map(g => g[0]);
    const gbtns = genres.map(g => `<button class="gbtn focusable" data-act="genre" data-g="${esc(g)}">${esc(g)}<span class="gx">${ms('close')}</span></button>`).join('');
    const keys = 'abcdefghijklmnñopqrstuvwxyz1234567890'.split('').map(k => `<button class="key focusable" data-k="${k}">${k}</button>`).join('');
    view.innerHTML = `<section class="page search-page${vk ? ' vk' : ''}"><aside class="s-side">` +
      (vk ? `<div class="vkeys">${keys}</div><div class="vwide"><button class="key focusable" data-k="BACK" aria-label="Borrar">${ms('backspace')}</button><button class="key focusable" data-k="SPACE" aria-label="Espacio">${ms('space_bar')}</button><button class="key focusable" data-k="CLEAR" aria-label="Limpiar">${ms('delete')}</button></div><div class="glist">${gbtns}</div>` : '') +
      `</aside><div class="s-main">` +
      (vk ? `<h1 class="s-q">${ms('search')}<span id="qtxt"></span><button class="sclear focusable" data-act="sclear" data-t="search" aria-label="Limpiar" hidden>${ms('close')}</button></h1>` :
        `<div class="search">${sfield('q', S.q, 'search', 'Encuentra películas, series y más')}<button class="fbtn focusable" data-act="filter" aria-label="Filtrar por género">${ms('tune')}<span id="ftxt">Filtrar</span></button></div><div class="fpanel" id="fpanel" hidden>${gbtns}</div>`) +
      `<div id="res"></div></div></section>`;
    const q = $('#q');
    if (q) { q.addEventListener('input', () => { S.q = q.value; paintSearch(); }); if (!isTouch()) q.focus({ preventScroll: true }); }
    paintSearch();
  }
  function paintSearch() {
    const res = $('#res'); if (!res) return;
    const t = norm(S.q).trim();
    const qt = $('#qtxt');
    if (qt) { qt.textContent = S.q || 'Encuentra películas, series y más'; qt.classList.toggle('ph', !S.q); }
    $$('.sclear[data-t="search"]').forEach(b => { b.hidden = !S.q; });
    const ft = $('#ftxt'); if (ft) ft.textContent = S.genre || 'Filtrar';
    const fb = $('.fbtn'); if (fb) fb.classList.toggle('on', !!S.genre);
    $$('.gbtn').forEach(b => b.classList.toggle('on', b.dataset.g === S.genre));
    if (!t && !S.genre) {
      const rows = [];
      const movieRows = autoRowsFor('movie');
      if (movieRows.length) rows.push(movieRows[0]);
      const tvRows = autoRowsFor('tv');
      if (tvRows.length) rows.push(tvRows[0]);
      // [NUEVO] 1ª fila de canales = "Canales imperdibles" (channelRows() ya devuelve: exclusivos → imperdibles → categorías)
            // [FIX] 1ª fila de canales en Search: "Canales exclusivos" si existen (exclusive:true);
      // si no hay exclusivos, "Canales imperdibles". Si no hay canales, nada.
      const chRows = channelRows();
      const exclRow = chRows.find(r => r.exclusiveRow);
      if (exclRow) rows.push(exclRow);
      else {
        const impeRow = chRows.find(r => r.imperdiblesRow);
        if (impeRow) rows.push(impeRow);
        else if (chRows.length) rows.push(chRows[0]);
      }
      res.innerHTML = rows.length ? rows.map(rowHtml).join('') : '<p class="empty">Aún no hay títulos.</p>';
      return;
    }
    let list = visibleAll();
    if (S.genre) list = list.filter(x => x.genres.includes(S.genre));
    if (t) list = list.filter(x => norm([x.title, x.genres.join(' '), x.year, x.imdb].join(' ')).includes(t));
    res.innerHTML = (S.genre ? `<h2 class="s-g">${esc(S.genre)}</h2>` : '') +
      (list.length ? `<div class="grid">${list.map(x => card(x, null, { lazy: true })).join('')}</div>` : '<p class="empty">Sin resultados. Prueba con otro título o género.</p>');
  }

  const onVk = () => { if (parse().name === 'buscar') renderSearch(); };
  if (vkMQ.addEventListener) vkMQ.addEventListener('change', onVk); else if (vkMQ.addListener) vkMQ.addListener(onVk);

  function renderList() {
    view.innerHTML = `<section class="page"><div class="search">${sfield('lq', S.lq, 'list', 'Buscar en mi lista')}</div><div id="lres"></div></section>`;
    const q = $('#lq'); q.addEventListener('input', () => { S.lq = q.value; paintList(); });
    paintList();
  }
  function paintList() {
    const res = $('#lres'); if (!res) return;
    const t = norm(S.lq).trim();
    const all = S.list.map(id => S.items.get(id)).filter(x => x && !x.hidden);
    const list = t ? all.filter(x => norm([x.title, x.genres.join(' '), x.year].join(' ')).includes(t)) : all;
    const c = $('.sclear[data-t="list"]'); if (c) c.hidden = !S.lq;
    res.innerHTML = list.length ? `<div class="grid">${list.map(x => card(x, null, { lazy: true })).join('')}</div>` :
      `<p class="empty">${all.length ? 'Sin resultados en tu lista.' : 'Aún no agregas nada. Abre un título y toca + para guardarlo aquí.'}</p>`;
  }

  /* ---------- Router ---------- */
  function parse() {
    const h = decodeURIComponent(location.hash.replace(/^#\/?/, ''));
    if (h.startsWith('t/')) return { name: 't', id: h.slice(2) };
    if (h.startsWith('todo/')) { const [, kind, ...rest] = h.split('/'); return { name: 'todo', kind, key: rest.join('/') }; }
    if (h.startsWith('play/')) { const [id, ep] = h.slice(5).split('/'); return { name: 'play', id, ep: ep || '' }; }
    const n = h.split('/')[0] || 'home';
    return { name: ['home', 'buscar', 'peliculas', 'series', 'canales', 'lista'].includes(n) ? n : 'home' };
  }
  function takeSnap() {
    const m = $('.s-main');
    return { y: scrollY, row: S.row, si: S.si, main: m ? m.scrollTop : 0, tracks: $$('.track').map(t => t.scrollLeft) };
  }
  function applySnap(sn) {
    const st = $('.rows-stack');
    if (st) st.style.transition = 'none';
    if ($('.browse')) { if (sn.row) setRow(sn.row); if (sn.si && S.slides && S.slides.length > sn.si) showSlide(sn.si); }
    $$('.track').forEach((t, i) => { if (sn.tracks[i]) { t.style.scrollBehavior = 'auto'; t.scrollLeft = sn.tracks[i]; } });
    const m = $('.s-main'); if (m) m.scrollTop = sn.main;
    scrollTo(0, sn.y);
    if (st) { void st.offsetHeight; requestAnimationFrame(() => requestAnimationFrame(() => { st.style.transition = ''; })); }
  }
  function render(keepScroll) {
    try { renderRoute(keepScroll); }
    catch (err) {
      console.error(err);
      try { Player.close(); } catch (e) {}
      clearInterval(S.rot);
      view.innerHTML = `<section class="page"><p class="empty">Ocurrió un problema al mostrar esta pantalla.</p><div class="actions"><a class="btn primary focusable" href="#/">${ms('home')}<span>Ir al Inicio</span></a></div></section>`;
    }
  }
  function renderRoute(keepScroll) {
    const r = parse();
    const from = S.key;
    if (from && !/^(t\/|play\/)/.test(from)) S.snap[from] = takeSnap();
    if (r.name !== 't' && r.name !== 'play') S.returnMode = '';
    Player.close(); clearInterval(S.rot);
    const key = r.name === 't' ? 't/' + r.id : r.name === 'todo' ? 'todo/' + r.kind + '/' + (r.key || '') : r.name === 'play' ? 'play/' + r.id + '/' + (r.ep || '') : r.name;
    S.key = key; S.heroId = null; S.row = 0; S.preview = null; S.previewTouch = false; S.selMode = false;
    if (r.name === 'todo') S.nav = { tv: 'series', movie: 'peliculas', channel: 'canales' }[r.kind] || '';
    else if (r.name !== 't' && r.name !== 'play') S.nav = r.name === 'home' ? '' : r.name;
    document.body.dataset.view = r.name;
    $$('.nav').forEach(a => a.classList.toggle('active', a.dataset.nav === S.nav));
    Boot.loader(false);
    if (r.name === 't') openDetail(r.id);
    else if (r.name === 'play') renderPlay(r);
    else if (r.name === 'series') renderBrowse('tv');
    else if (r.name === 'peliculas') renderBrowse('movie');
    else if (r.name === 'canales') renderBrowse('channels');
    else if (r.name === 'todo') renderAll(r);
    else if (r.name === 'buscar') renderSearch();
    else if (r.name === 'lista') renderList();
    else renderBrowse('home');
    const restore = keepScroll || /^(t\/|play\/|todo\/)/.test(from || '');
    if (restore && S.snap[key]) applySnap(S.snap[key]); else { delete S.snap[key]; scrollTo(0, 0); }
    focusInitial();
  }

  /* ---------- Foco / control remoto ---------- */
  function focusInitial(force) {
    if (!force && !document.body.classList.contains('kb')) return;
    if (Player.active()) { const b = $('.player [data-p="back"]'); b && b.focus(); return; }
    const m = S.focus[S.key];
    let el = null;
    if (m) el = m.ep ? $(`.ep[data-id="${CSS.escape(m.id)}"][data-ep="${m.ep}"]`) : $(`.card[data-id="${CSS.escape(m.id)}"]`);
    el = el || $('.d-full .btn') || $('.d-full .ibtn:not(.pro-back)') || $('.search-page.vk .key') || $('.hero-btn') || $('.card') || $('#q') || $('.nav.active');
    if (el) { el.focus({ preventScroll: true }); vis(el); }
  }
  function alignTrack(tr, el) {
    const cs = getComputedStyle(tr);
    const lp = parseFloat(cs.paddingLeft) || 0, rp = parseFloat(cs.paddingRight) || 0;
    const a = tr.getBoundingClientRect(), b = el.getBoundingClientRect();
    const now = Date.now();
    const base = (tr._tx !== undefined && now - tr._tt < 700) ? tr._tx : tr.scrollLeft;
    const x = tr.scrollLeft + (b.left - a.left);
    const view = tr.clientWidth, max = Math.max(0, tr.scrollWidth - view);
    const step = b.width + (parseFloat(cs.columnGap) || 0);
    let target = null;
    if (x - base < lp - 2) target = x - lp;
    else if (x - base + b.width > view - rp + 1) target = Math.ceil((x + b.width + rp - view) / step - 0.001) * step;
    if (target === null) return;
    target = Math.max(0, Math.min(max, Math.round(target)));
    tr._tx = target; tr._tt = now;
    tr.scrollTo({ left: target, behavior: 'smooth' });
  }
  function vis(el) {
    const tr = el.closest('.track,.seasons');
    if (tr) {
      if (tr.classList.contains('track')) alignTrack(tr, el);
      else {
        const cs = getComputedStyle(tr), a = tr.getBoundingClientRect(), b = el.getBoundingClientRect();
        const lp = parseFloat(cs.paddingLeft) || 0, rp = parseFloat(cs.paddingRight) || 0;
        if (b.left < a.left + lp - 2) tr.scrollBy({ left: b.left - a.left - lp, behavior: 'smooth' });
        else if (b.right > a.right - rp) tr.scrollBy({ left: b.right - a.right + rp, behavior: 'smooth' });
      }
    }
    const row = el.closest('.row');
    if ($('.detail') && el.closest('.d-main')) return;
    if (row && $('.browse')) { ensureRow($$('.row').indexOf(row)); return; }
    if ($('.player')) return;
    el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
  }
  function move(dir) {
    const a = document.activeElement;
    const cur = a && a.classList && a.classList.contains('focusable') ? a : null;
    if (!cur) { focusInitial(true); return; }
    const c = cur.getBoundingClientRect();
    const scope = $('.player') ? $$('.player .focusable') : $$('.focusable');
    const strict = cur.matches('.card,.ep,.spill');
    let best = null, bs = Infinity;
    for (const el of scope) {
      if (el === cur || !el.getClientRects().length || el.closest('[inert]') || el.closest('[hidden]')) continue;
      const r = el.getBoundingClientRect();
      const cx = (c.left + c.right) / 2, cy = (c.top + c.bottom) / 2, rx = (r.left + r.right) / 2, ry = (r.top + r.bottom) / 2;
      if (strict && (dir === 'left' || dir === 'right') && Math.abs(ry - cy) > c.height * .5) continue;
      let p, s;
      if (dir === 'right') { p = r.left - c.right; s = Math.abs(ry - cy); if (p < -c.width * .3) continue; }
      else if (dir === 'left') { p = c.left - r.right; s = Math.abs(ry - cy); if (p < -c.width * .3) continue; }
      else if (dir === 'down') { p = r.top - c.bottom; s = Math.abs(rx - cx); if (p < -c.height * .3) continue; }
      else { p = c.top - r.bottom; s = Math.abs(rx - cx); if (p < -c.height * .3) continue; }
      const score = Math.max(p, 0) + s * (dir === 'left' || dir === 'right' ? 2.5 : 1.2);
      if (score < bs) { bs = score; best = el; }
    }
    if (best) { best.focus({ preventScroll: true }); vis(best); }
    else if (dir === 'up' && cur.classList.contains('tab') && $('.detail') && $('.detail').dataset.mode !== 'info' && isDesk()) {
      setMode('info'); setTimeout(() => { const b = $('.d-full .btn') || $('.d-full .ibtn:not(.pro-back)'); b && b.focus({ preventScroll: true }); }, 60);
    }
  }
  function toggleList(it) {
    const i = S.list.indexOf(it.id);
    if (i < 0) S.list.push(it.id); else S.list.splice(i, 1);
    jset('cv_list', S.list);
    if (S.key === 't/' + it.id) paintToggles(it);
    toast(i < 0 ? 'Agregado a Mi lista' : 'Quitado de Mi lista');
  }
  function goBack() {
    if (S.selMode) { selClose(); return; }
    const r = parse();
    if (r.name === 't' && isDesk() && $('.detail') && $('.detail').dataset.mode !== 'info') { setMode('info'); return; }
    if (r.name === 't' || r.name === 'play' || r.name === 'todo') { if (history.length > 1) history.back(); else location.hash = r.name === 'play' ? '#/t/' + encodeURIComponent(r.id) : '#/'; }
    else if (r.name !== 'home') location.hash = '#/';
  }
  function moveVert(dir) {
    const a = document.activeElement;
    if (!a || !a.classList || !$('.browse')) return false;
    if (a.classList.contains('hero-btn')) {
      if (dir !== 'down') return false;
      const row = $$('.row')[S.row]; if (!row) return false;
      const all = [...row.querySelectorAll('.focusable')];
      const c = all.find(x => !x.classList.contains('gone') && !x.classList.contains('under')) || all[0];
      if (!c) return false;
      c.focus({ preventScroll: true }); vis(c); return true;
    }
    const row = a.closest('.row');
    if (!row || !a.matches('.card')) return false;
    const rows = $$('.row'), j = rows.indexOf(row) + (dir === 'down' ? 1 : -1);
    if (j >= rows.length) return true;
    if (j < 0) return false;
    const ar = a.getBoundingClientRect(), cx = ar.left + ar.width / 2;
    const own = row.querySelectorAll('.card');
    if (own.length > 1 && a === own[own.length - 1]) {
      const next = rows[j].querySelectorAll('.card'), end = next[next.length - 1];
      if (end) { end.focus({ preventScroll: true }); vis(end); return true; }
    }
    let best = null, bd = Infinity;
    rows[j].querySelectorAll('.focusable').forEach(el => {
      const r = el.getBoundingClientRect(), d = Math.abs(r.left + r.width / 2 - cx);
      if (d < bd) { bd = d; best = el; }
    });
    if (!best) return false;
    best.focus({ preventScroll: true }); vis(best); return true;
  }
  const DIRS = { ArrowRight: 'right', ArrowLeft: 'left', ArrowUp: 'up', ArrowDown: 'down', Right: 'right', Left: 'left', Up: 'up', Down: 'down', 39: 'right', 37: 'left', 38: 'up', 40: 'down' };
  addEventListener('keydown', e => {
    if (Player.active() && Player.key(e)) { e.preventDefault(); return; }
    const inInput = e.target && e.target.tagName === 'INPUT' && e.target.type !== 'range';
    const vkOn = parse().name === 'buscar' && $('.search-page.vk') && !e.ctrlKey && !e.metaKey && !e.altKey;
    if (vkOn) {
      if (/^[\p{L}\p{N}]$/u.test(e.key)) { S.q += e.key.toLowerCase(); paintSearch(); e.preventDefault(); return; }
      if (e.key === 'Backspace' && S.q) { S.q = S.q.slice(0, -1); paintSearch(); e.preventDefault(); return; }
    }
    const dir = DIRS[e.key] || DIRS[e.code] || DIRS[e.keyCode || e.which];
    if (dir) {
      if (inInput && (dir === 'left' || dir === 'right')) return;
      const ae = document.activeElement;
      if (ae && ae.classList && ae.classList.contains('hero-btn') && (dir === 'left' || dir === 'right')) {
        document.body.classList.add('kb'); e.preventDefault();
        if (dir === 'right') showSlide(S.si + 1, true); else if (S.si > 0) showSlide(S.si - 1, true); else move('left');
        return;
      }
      document.body.classList.add('kb'); e.preventDefault();
      if ((dir === 'up' || dir === 'down') && moveVert(dir)) return;
      const was = document.activeElement; move(dir);
      if (document.activeElement === was && (dir === 'up' || dir === 'down')) scrollBy(0, (dir === 'up' ? -1 : 1) * innerHeight * 0.6);
      return;
    }
    if (e.key === 'Enter' || e.key === 'Tab') document.body.classList.add('kb');
    const back = e.key === 'Escape' || e.key === 'BrowserBack' || e.key === 'GoBack' || e.key === 'XF86Back' || e.keyCode === 10009 || e.keyCode === 461 || (e.key === 'Backspace' && !inInput);
    if (back) { e.preventDefault(); goBack(); }
  });
  let lpT = 0, lpX = 0, lpY = 0, lpFired = false;
  const selX = on => { const x = $('#heroX'); if (x) x.hidden = !on; };
  function selectCard(c) {
    const it = S.items.get(c.dataset.id); if (!it) return;
    $$('.card.sel').forEach(x => x.classList.remove('sel'));
    c.classList.add('sel');
    S.previewTouch = true; clearTimeout(S.ht); previewHero(it); S.previewTouch = true;
  }
  function selClose() { S.selMode = false; selX(false); endPreview(); }
  addEventListener('pointerdown', e => {
    document.body.classList.remove('kb');
    clearTimeout(lpT); lpFired = false;
    if (!S.selMode) endPreview();
    const c = !S.selMode && e.pointerType !== 'mouse' && e.target.closest && e.target.closest('.card[data-id]');
    if (c && $('.browse')) {
      lpX = e.clientX; lpY = e.clientY;
      lpT = setTimeout(() => {
        lpFired = true; S.selMode = true; selX(true); selectCard(c);
        if (navigator.vibrate) navigator.vibrate(15);
      }, 450);
    }
  }, true);
  addEventListener('pointermove', e => { if (lpT && Math.hypot(e.clientX - lpX, e.clientY - lpY) > 10) { clearTimeout(lpT); lpT = 0; } }, { passive: true });
  ['pointerup', 'pointercancel'].forEach(t => addEventListener(t, () => { clearTimeout(lpT); lpT = 0; }, true));
  document.addEventListener('click', e => {
    const c = e.target.closest && e.target.closest('.card[data-id]');
    if (lpFired && e.target.closest && e.target.closest('.card')) { e.preventDefault(); e.stopPropagation(); lpFired = false; return; }
    if (S.selMode && c && $('.browse') && !c.classList.contains('sel')) { e.preventDefault(); e.stopPropagation(); selectCard(c); }
  }, true);

  /* Panel de información (solo texto) */
  const sheet = document.createElement('aside');
  sheet.className = 'sheet'; sheet.setAttribute('role', 'dialog'); sheet.inert = true;
  document.body.append(sheet);
  const shade = document.createElement('div');
  shade.className = 'sheet-shade'; document.body.append(shade);
  const closeSheet = () => { sheet.classList.remove('on'); sheet.inert = true; };
  function openSheet(it, card) {
    sheet.innerHTML = `<button class="grab focusable" aria-label="Cerrar"></button><div class="sheet-body"><h2>${esc(it.title)}</h2>` +
      `<div class="meta">${labelOf(it) ? `<span class="label">${esc(labelOf(it))}</span>` : ''}${meta(it, true)}</div>` +
      (it.tagline ? `<p class="tagline">${esc(it.tagline)}</p>` : '') + `<p class="overview">${esc(it.overview || 'Sin descripción.')}</p>` +
      (it.genres.length ? `<p class="genres">${esc(genreText(it.genres))}</p>` : '') + (it.vote > 0 ? votesLine(it) : '') + '<button type="button" class="sheet-list focusable"></button></div>';
    const lb = sheet.querySelector('.sheet-list');
    const paintList = () => { lb.innerHTML = S.list.includes(it.id) ? ms('check') + '<span>Quitar de Mi lista</span>' : ms('add') + '<span>Agregar a Mi lista</span>'; };
    paintList();
    lb.onclick = () => { toggleList(it); paintList(); if (parse().name === 'lista') { const y = scrollY; render(true); scrollTo(0, y); } };
    sheet.inert = false; sheet.classList.add('on');
    sheet.firstChild.onclick = closeSheet; sheet.firstChild.focus({ preventScroll: true });

  }
  document.addEventListener('click', e => {
    const d = e.target.closest && e.target.closest('[data-info]'); if (!d) return;
    e.preventDefault(); e.stopPropagation();
    const it = S.items.get(d.dataset.info); if (it) openSheet(it, d.closest('.card'));
  }, true);
  addEventListener('keydown', e => {
    if (!sheet.classList.contains('on')) return;
    e.stopImmediatePropagation();
    if (e.key !== 'Enter') { e.preventDefault(); if (e.key.startsWith('Arrow')) { document.body.classList.add('kb'); const g = sheet.querySelector('.grab'); (document.activeElement === g ? sheet.querySelector('.sheet-list') : g).focus(); } if (['Escape', 'Backspace', 'GoBack', 'BrowserBack'].includes(e.key)) closeSheet(); }
  }, true);
  shade.addEventListener('click', closeSheet);
  /* Deslizar hacia abajo también cierra */
  let sy = null;
  sheet.addEventListener('touchstart', e => { const b = sheet.querySelector('.sheet-body'); sy = !b || b.scrollTop <= 0 ? e.touches[0].clientY : null; }, { passive: true });
  sheet.addEventListener('touchend', e => { if (sy !== null && e.changedTouches[0].clientY - sy > 70) closeSheet(); sy = null; }, { passive: true });
  addEventListener('hashchange', () => { closeSheet(); });

  let tg = null;
  document.addEventListener('touchstart', e => {
    tg = null;
    if (COARSE || !$('.browse') || e.touches.length !== 1) return;
    if (e.target.closest && e.target.closest('input,textarea,.hero-x')) return;
    const t = e.touches[0], row = $('.row');
    tg = { x: t.clientX, y: t.clientY, dy: 0, axis: '', base: S.row, t0: Date.now(), st: $('.rows-stack'), rh: row ? row.offsetHeight : 0 };
  }, { passive: true });
  document.addEventListener('touchmove', e => {
    if (!tg) return;
    const t = e.touches[0], dx = t.clientX - tg.x, dy = t.clientY - tg.y;
    if (!tg.axis) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      tg.axis = Math.abs(dy) > Math.abs(dx) * 1.2 ? 'y' : 'x';
      if (tg.axis === 'y' && tg.st) tg.st.style.transition = 'none';
    }
    if (tg.axis !== 'y' || !tg.st || !tg.rh) return;
    if (e.cancelable) e.preventDefault();
    tg.dy = dy;
    const max = Math.max(0, $$('.row', tg.st).length - (S.n || 1)) * tg.rh;
    const off = Math.max(0, Math.min(max, tg.base * tg.rh - dy));
    tg.st.style.transform = `translateY(${-off}px)`;
  }, { passive: false });
  const tEnd = () => {
    const g = tg; tg = null;
    if (!g || g.axis !== 'y' || !g.st) return;
    const v = Math.abs(g.dy) / Math.max(Date.now() - g.t0, 1);
    const step = (Math.abs(g.dy) > g.rh * 0.22 || (v > 0.5 && Math.abs(g.dy) > 24)) ? (g.dy < 0 ? 1 : -1) : 0;
    g.st.style.transition = ''; g.st.style.transform = '';
    setRow(g.base + step);
  };
  document.addEventListener('touchend', tEnd, { passive: true });
  document.addEventListener('touchcancel', tEnd, { passive: true });

  /* Táctil: deslizar en vertical en cualquier parte de la pestaña mueve las categorías */
  (function () {
    let anim = 0;
    addEventListener('touchstart', e => {
      const t = e.target, v = $('.browse .rows');
      if (!COARSE || !v || e.touches.length !== 1 || !t.closest || !t.closest('.browse')) return;
      cancelAnimationFrame(anim);
      const x0 = e.touches[0].clientX, y0 = e.touches[0].clientY, s0 = v.scrollTop;
      let axis = '', y = y0, time = e.timeStamp, speed = 0;
      const move = ev => {
        const p = ev.touches[0], dx = p.clientX - x0, dy = p.clientY - y0;
        if (!axis && Math.max(Math.abs(dx), Math.abs(dy)) > 8) axis = Math.abs(dy) >= Math.abs(dx) ? 'y' : 'x';
        if (axis !== 'y') return;
        if (ev.cancelable) ev.preventDefault();
        speed = (p.clientY - y) / Math.max(1, ev.timeStamp - time); y = p.clientY; time = ev.timeStamp;
        v.scrollTop = s0 - dy;
        const max = v.scrollHeight - v.clientHeight, want = s0 - dy, over = want < 0 ? -want : want > max ? max - want : 0;
        const st = v.firstElementChild; st.style.transition = 'none'; st.style.transform = over ? `translateY(${over * 0.35}px)` : '';
      };
      const end = ev => {
        /* Los oyentes van en el propio elemento: siguen vivos aunque la portada se redibuje */
        t.removeEventListener('touchmove', move); t.removeEventListener('touchend', end); t.removeEventListener('touchcancel', end);
        const moved = v.scrollTop - s0;
        if (axis !== 'y' && !moved && !$$('.row', v).some(r => Math.abs(r.offsetTop - s0) < 2)) return snap(v, s0, 0);
        const st = v.firstElementChild;
        if (st.style.transform) { st.style.transition = 'transform .5s cubic-bezier(.25,1.5,.5,1)'; st.style.transform = ''; }
        if (axis === 'y') snap(v, s0, ev.timeStamp - time > 100 ? 0 : speed);
      };
      t.addEventListener('touchmove', move, { passive: false });
      t.addEventListener('touchend', end); t.addEventListener('touchcancel', end);
    }, { passive: true, capture: true });

    function snap(v, from, speed) {
      const max = v.scrollHeight - v.clientHeight;
      const tops = $$('.row', v).map(r => Math.min(r.offsetTop, max));
      if (!tops.length) return;
      const near = y => tops.reduce((b, top, i) => Math.abs(top - y) < Math.abs(tops[b] - y) ? i : b, 0);
      const start = near(from), now = v.scrollTop, moved = now - from;
      let i = near(now - speed * 180);
      /* Un gesto corto pero claro avanza al menos una categoría */
      if (i === start && (Math.abs(moved) > 40 || Math.abs(speed) > 0.3)) i = Math.max(0, Math.min(tops.length - 1, start + Math.sign(moved || -speed)));
      const dist = tops[i] - now, t0 = performance.now();
      const step = t => {
        const k = Math.max(0, Math.min(1, (t - t0) / 380));
        v.scrollTop = now + dist * (1 + 2.1 * Math.pow(k - 1, 3) + 1.1 * Math.pow(k - 1, 2));
        if (k < 1) anim = requestAnimationFrame(step);
      };
      anim = requestAnimationFrame(step);
    }
  })();

  /* PC: arrastrar con el ratón para mover una categoría a los lados */
  (function () {
    let dragged = false, timer = 0;
    addEventListener('pointerdown', e => {
      dragged = false;
      const tr = e.target.closest && e.target.closest('.track,.seasons');
      if (COARSE || e.pointerType !== 'mouse' || e.button !== 0 || !tr) return;
      const x0 = e.clientX, s0 = tr.scrollLeft;
      let x = x0, time = e.timeStamp, speed = 0;
      const move = ev => {
        if (!dragged && Math.abs(ev.clientX - x0) < 6) return;
        if (!dragged) { dragged = true; clearTimeout(timer); tr.classList.add('dragging'); }
        speed = (ev.clientX - x) / Math.max(1, ev.timeStamp - time); x = ev.clientX; time = ev.timeStamp;
        tr.scrollLeft = s0 - (ev.clientX - x0);
      };
      const up = ev => {
        removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', up);
        if (!dragged) return;
        const want = tr.scrollLeft - (ev.timeStamp - time > 100 ? 0 : speed * 200);
        const pad = parseFloat(getComputedStyle(tr).scrollPaddingLeft) || 0, left = tr.getBoundingClientRect().left;
        const spots = [...tr.children].map(c => c.getBoundingClientRect().left - left - pad + tr.scrollLeft);
        const to = spots.reduce((b, p) => Math.abs(p - want) < Math.abs(b - want) ? p : b, spots[0] || 0);
        tr.scrollTo({ left: to, behavior: 'smooth' });
        timer = setTimeout(() => tr.classList.remove('dragging'), 450);
      };
      addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', up);
    }, true);
    /* Soltar después de arrastrar no abre el artículo */
    addEventListener('click', e => { if (dragged && e.detail) { dragged = false; e.preventDefault(); e.stopImmediatePropagation(); } }, true);
  })();

  /* Atajo: pulsar fuera cierra lo que esté desplegado (misma lógica que su botón) */
  document.addEventListener('click', e => {
    const t = e.target;
    if (!t.closest || t.closest('button, a, input, #rail, .sheet, .sheet-shade, #fpanel')) return;
    const d = $('.detail');
    if (d) {
      if (d.dataset.mode && d.dataset.mode !== 'info' && !t.closest('.d-panel, .d-tabs')) return setMode('info');
      const it = S.items.get(S.detailId);
      if (S.expanded && it && !t.closest('.overview, .d-panel')) { S.expanded = false; fitOverview(it); }
    } else if (S.selMode && !t.closest('.card, .hero-info')) selClose();
  }, true);

  const inField = el => { const t = el && (el.nodeType === 1 ? el : el.parentElement); return !!(t && t.closest && t.closest('input,textarea')); };
  document.addEventListener('contextmenu', e => { if (!inField(e.target)) e.preventDefault(); });
  document.addEventListener('selectstart', e => { if (!inField(e.target)) e.preventDefault(); });
  document.addEventListener('dragstart', e => e.preventDefault());
  ['gesturestart', 'gesturechange', 'gestureend'].forEach(t => document.addEventListener(t, e => e.preventDefault()));
  addEventListener('wheel', e => { if (e.ctrlKey) e.preventDefault(); }, { passive: false });
  addEventListener('keydown', e => { if ((e.ctrlKey || e.metaKey) && ['+', '-', '=', '_', '0'].includes(e.key)) e.preventDefault(); });
  document.addEventListener('focusin', e => {
    const el = e.target;
    if (!el.classList) return;
    if ((el.classList.contains('card') || el.classList.contains('ep')) && el.dataset.id) S.focus[S.key] = { id: el.dataset.id, ep: el.dataset.ep || '' };
    clearTimeout(S.ht);
    const it = el.classList.contains('card') && el.dataset.id && S.items.get(el.dataset.id);
    if (it && $('.browse') && isDesk() && document.body.classList.contains('kb')) S.ht = setTimeout(() => previewHero(it), 90);
    else if (S.preview && !S.previewTouch) S.ht = setTimeout(endPreview, 60);
  });
  document.addEventListener('focusout', () => {
    if (!S.preview || S.previewTouch) return;
    clearTimeout(S.ht);
    S.ht = setTimeout(() => {
      const a = document.activeElement;
      if (!(a && a.classList && a.classList.contains('card') && a.dataset.id && $('.browse') && document.body.classList.contains('kb'))) endPreview();
    }, 120);
  });
  document.addEventListener('error', e => {
    const t = e.target;
    if (!t || t.tagName !== 'IMG') return;
    if (t.classList.contains('logo')) { const h = document.createElement('h1'); h.className = 'title'; h.textContent = t.dataset.title || ''; t.replaceWith(h); }
    else t.style.visibility = 'hidden';
  }, true);

  /* Rueda del mouse / trackpad */
  let wacc = 0, wlast = 0;
  window.addEventListener('wheel', e => {
    if (e.ctrlKey) return;
    const k = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? innerHeight : 1;
    const dx = e.deltaX * k, dy = e.deltaY * k;
    const tr = e.target.closest && e.target.closest('.track');
    if (tr && Math.abs(dx) > Math.abs(dy)) {
      e.preventDefault();
      const now = Date.now();
      if (now - S.wx < 260 || Math.abs(dx) < 8) return;
      S.wx = now;
      const c = tr.firstElementChild; if (!c) return;
      const step = c.getBoundingClientRect().width + (parseFloat(getComputedStyle(tr).columnGap) || 0);
      tr.scrollBy({ left: (dx > 0 ? 1 : -1) * step, behavior: 'smooth' });
      return;
    }
    if (!$('.browse') || Math.abs(dx) > Math.abs(dy)) return;
    e.preventDefault();
    const now = Date.now();
    if (now - S.wt < 380) { wacc = 0; wlast = now; return; }
    if (now - wlast > 160 || (wacc && Math.sign(wacc) !== Math.sign(dy))) wacc = 0;
    wlast = now; wacc += dy;
    if (Math.abs(wacc) < 40) return;
    S.wt = now; wacc = 0;
    setRow(S.row + (dy > 0 ? 1 : -1));
  }, { passive: false });

  let hx0 = null, hy0 = 0;
  view.addEventListener('touchstart', e => { if (!e.target.closest('.browse') || e.target.closest('.rows')) return; hx0 = e.touches[0].clientX; hy0 = e.touches[0].clientY; }, { passive: true });
  view.addEventListener('touchend', e => {
    if (hx0 == null) return;
    const t = e.changedTouches[0], dx = t.clientX - hx0, dy = t.clientY - hy0; hx0 = null;
    if (!S.preview && Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.3) showSlide(S.si + (dx < 0 ? 1 : -1), true);
  }, { passive: true });



  /* ---------- Acciones ---------- */
  view.addEventListener('click', e => {
    if (e.target.closest('#heroX')) { selClose(); return; }
    const kb = e.target.closest('[data-k]');
    if (kb) {
      const k = kb.dataset.k;
      if (k === 'BACK') S.q = S.q.slice(0, -1); else if (k === 'SPACE') S.q += ' '; else if (k === 'CLEAR') { S.q = ''; S.genre = ''; } else S.q += k;
      paintSearch(); return;
    }
    const b = e.target.closest('[data-act]'); if (!b) return;
    const act = b.dataset.act, it = S.items.get(S.detailId);
    if (act === 'back') goBack();
    else if (act === 'locked') toast('Este contenido aún no tiene video disponible.');
    else if (act === 'slide') showSlide(+b.dataset.i, true);
    else if (act === 'genre') { S.genre = S.genre === b.dataset.g ? '' : b.dataset.g; const fp = $('#fpanel'); if (fp) fp.hidden = true; paintSearch(); }
    else if (act === 'filter') { const fp = $('#fpanel'); if (fp) fp.hidden = !fp.hidden; }
    else if (act === 'sclear') {
      const list = b.dataset.t === 'list', inp = $(list ? '#lq' : '#q');
      if (list) S.lq = ''; else S.q = '';
      if (inp) { inp.value = ''; if (!isTouch()) inp.focus({ preventScroll: true }); }
      if (list) paintList(); else paintSearch();
    }
    else if (act === 'tab') { const m = b.dataset.tab; setMode($('.detail').dataset.mode === m ? 'info' : m); }
    else if (act === 'season') { S.seasonOf[it.id] = +b.dataset.s; $$('#dpanel .spill').forEach(p => p.classList.toggle('on', p === b)); const old = $('#dpanel .eps'); if (old) old.outerHTML = epsHtml(it); }
    else if (act === 'more' && it) { S.expanded = !S.expanded; fitOverview(it); const m = $('.more'); if (m && document.body.classList.contains('kb')) m.focus({ preventScroll: true }); }
    else if (act === 'list' && it) toggleList(it);
  });

  $('#rail').addEventListener('click', e => {
    const n = e.target.closest('.nav'); if (!n) return;
    const name = n.dataset.nav || 'home';
    if (parse().name === name) { e.preventDefault(); return; }
    delete S.focus[name]; delete S.scroll[name]; delete S.snap[name];
  });

  function markUnder(tr) {
    const a = tr.getBoundingClientRect(); if (!a.width) return;
    const sx = a.left + (parseFloat(getComputedStyle(tr).paddingLeft) || 0);
    for (const c of tr.children) {
      const l = c.getBoundingClientRect();
      c.classList.toggle('gone', l.right <= sx + 2);
      c.classList.toggle('under', l.left < sx - 2 && l.right > sx + 2);
    }
  }
  const refreshUnder = () => $$('.track').forEach(markUnder);
  view.addEventListener('scroll', e => { const t = e.target; if (t && t.classList && t.classList.contains('track')) markUnder(t); }, true);
  new MutationObserver(() => { cancelAnimationFrame(S.uf); S.uf = requestAnimationFrame(refreshUnder); }).observe(view, { childList: true, subtree: true });
  addEventListener('resize', () => { refreshUnder(); fitRows(); fixClamp(); });

  let fsOut = 0, fsTry = 0;
  function isFull() {
    if (document.fullscreenElement || document.webkitFullscreenElement || document.mozFullScreenElement || document.msFullscreenElement) return true;
    try { if (matchMedia('(display-mode: fullscreen)').matches) return true; } catch (e) {}
    if (navigator.standalone) return true;
    return Math.abs(innerWidth - screen.width) <= 2 && Math.abs(innerHeight - screen.height) <= 2;
  }
  ['fullscreenchange', 'webkitfullscreenchange'].forEach(t => document.addEventListener(t, () => { if (!isFull()) fsOut = Date.now(); }));
  function goFull() {
    const now = Date.now();
    if (isFull() || now - fsOut < 1500 || now - fsTry < 4000) return;
    const el = document.documentElement;
    const f = el.requestFullscreen || el.webkitRequestFullscreen || el.mozRequestFullScreen || el.msRequestFullscreen;
    if (!f) return;
    fsTry = now;
    try { const r = f.call(el, { navigationUI: 'hide' }); if (r && r.catch) r.catch(() => {}); } catch (e) {}
  }
  document.addEventListener('click', goFull, true);
  document.addEventListener('keydown', e => { if (e.key === 'Enter') goFull(); }, true);

  /* ---------- Avisos ---------- */
  let tt;
  function toast(msg, ms2 = 3200) {
    const t = $('#toast'); t.textContent = msg; t.classList.add('on');
    clearTimeout(tt); if (ms2) tt = setTimeout(() => t.classList.remove('on'), ms2);
  }
  function errMsg(e) {
    const m = e && e.message;
    if (m === 'NO_KEY') return 'Falta tu API Key de TMDB. Agrégala en js/config.js.';
    if (m === 'BAD_KEY') return 'La API Key de TMDB no es válida. Revisa js/config.js.';
    if (m === 'EMPTY') return 'No se pudo descargar ningún título. Revisa data/catalog.json y tu conexión.';
    if (e instanceof TypeError || !navigator.onLine) return 'Sin conexión a internet.';
    return 'No se pudo actualizar: ' + (m || 'error desconocido');
  }

  /* ---------- Sincronización ---------- */
  /* El logo busca cambios; si no hay, responde al instante */
  let refreshing = false;
  async function refresh() {
    if (refreshing || !entered) return;
    if (!navigator.onLine) return toast('Sin conexión a internet.');
    refreshing = true; logoBtn.classList.add('refreshing');
    try {
      const dirty = await Sync.changed();
      if (!dirty) {
        /* Respuesta inmediata; lo que falló antes se reintenta de fondo */
        if (await DB.get('failed')) update(false);
        return toast('Todo está al día.');
      }
      const r = await update(false);
      if (!r) return toast('No se pudo actualizar.');
      if (r.added || r.updated || r.removed) { location.hash = '#/'; render(); } else if (dirty) { render(true); toast('Contenido actualizado.'); } else toast('Todo está al día.');
    } catch (e) { toast('No se pudo actualizar.'); }
    finally { refreshing = false; logoBtn.classList.remove('refreshing'); }
  }
  logoBtn.setAttribute('aria-label', 'Actualizar'); logoBtn.title = 'Actualizar';
  logoBtn.addEventListener('click', refresh);

  /* Descarga y novedades: todo interno, con porcentaje abajo */
  let lastCheck = 0, entered = false;
  /* En cola: una actualización nunca se descarta si ya hay otra en curso */
  let job = Promise.resolve();
  const update = first => (job = job.catch(() => {}).then(() => runUpdate(first)));
  const META = ['seasonsData', 'seasonsPending', 'hash', 'srcSig', 'addedAt', 'initial', '_top10', '_top10Badge'];
  const photo = () => new Map([...S.items.values()].filter(x => !x.hidden).map(x => [x.id, JSON.stringify(x, (k, v) => META.includes(k) ? undefined : v)]));
  const summary = r => [[r.added, 'nuevo'], [r.updated, 'cambiado'], [r.removed, 'eliminado']]
    .filter(p => p[0]).map(p => `${p[0]} ${p[1]}${p[0] > 1 ? 's' : ''}`).join(' · ');
  let notice = '';
  async function runUpdate(first) {
    const before = first ? null : photo();
    if (!first && !navigator.onLine) return true;
    S.syncing = true; lastCheck = Date.now(); Boot.progress(0);
    try {
      const r = await Sync.run({ first, phase: 'data', onProgress: (t, p) => Boot.progress(p * .6) });
      await loadLocal(); ready.clear();
      if (before) {
        const after = photo();
        r.added = [...after.keys()].filter(k => !before.has(k)).length;
        r.removed = [...before.keys()].filter(k => !after.has(k)).length;
        r.updated = [...after].filter(([k, v]) => before.has(k) && before.get(k) !== v).length;
        const msg = summary(r);
        if (msg) { if (entered) toast(msg); else notice = msg; }
      }
      /* Buscar y Mi lista se repintan sin perder lo escrito */
      if (entered && parse().name === 'buscar') paintSearch();
      if (entered && parse().name === 'lista') paintList();
      if (entered && (r.added || r.updated || r.removed) && !['play', 't', 'buscar'].includes(parse().name)) render(true);
      const posters = visibleAll().flatMap(x => [x.poster, x.backdrop, x.logo]);
      Boot.precache(posters, first ? f => Boot.progress(60 + f * 40) : () => {});
      return r;
    } catch (e) {
      console.warn(e);
      if (first) throw e;
      return null;
    } finally { S.syncing = false; Boot.progress(100); }
  }

  /* ---------- Arranque ---------- */
  async function boot() {
    if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    history.scrollRestoration = 'manual';
    try { history.replaceState(null, '', location.pathname + location.search + '#/'); } catch (e) { location.hash = '#/'; }
    const splash = window.SplashDone;
    let failed = null, usable;
    const data = new Promise(r => { usable = r; });
    (async () => {
      /* Limpia episodios guardados por versiones anteriores */
      const heavy = (await DB.all()).filter(i => i.seasonsData && i.seasonsData.length);
      if (heavy.length) { heavy.forEach(i => { delete i.seasonsData; i.seasonsPending = true; }); await DB.putMany(heavy); }
      await loadLocal();
      if (S.synced && S.items.size) {
        usable();
        const dirty = navigator.onLine && await Sync.changed().catch(() => false);
        if (dirty) update(false);
        else Boot.precache(visibleAll().flatMap(x => [x.poster, x.backdrop, x.logo]), () => {});
        return;
      }
      /* Primera vez: se puede entrar cuando los datos ya están guardados */
      const run = update(true);
      const wait = setInterval(async () => { await loadLocal(); if (S.synced && S.items.size) { clearInterval(wait); usable(); } }, 700);
      try { await run; } catch (e) { failed = e; }
      clearInterval(wait); usable();
    })().catch(e => { failed = e; usable(); });
    $('#prof').inert = true;
    const chosen = Boot.profile();
    Boot.loader(true);
    await splash;
    $('#splash').hidden = true;
    await Promise.all([Boot.ready, new Promise(r => setTimeout(r, 1500))]);
    Boot.loader(false);
    $('#prof').inert = false;
    const firstBtn = $('#prof .focusable'); if (firstBtn) firstBtn.focus({ preventScroll: true });
    await chosen;
    Boot.loader(true);
    await Promise.all([data, new Promise(r => setTimeout(r, 3000))]);
    if (!S.items.size) return Boot.loader(true, errMsg(failed));
    entered = true;
    if (notice) toast(notice);
    addEventListener('hashchange', () => render());
    addEventListener('online', async () => { if (await Sync.changed().catch(() => false)) update(false); });
    document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - lastCheck > 1800000) { lastCheck = Date.now(); Sync.changed().then(c => c && update(false), () => {}); } });
    render();
    await Boot.images($$('#view img').slice(0, 8).map(i => i.src), 4000);
    if (parse().name !== 't') Boot.loader(false);
  }
  boot().catch(err => {
    console.error(err);
    $('#splash').hidden = true;
    Boot.loader(true, 'No se pudo iniciar la app. Intenta de nuevo.');
  });
})();
