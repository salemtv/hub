/* Splash, perfil, cargador, progreso y precarga */
(function () {
  const KEY = 'ch_profile';
  const COLORS = ['#c0392b', '#8e44ad', '#2471a3', '#148f77', '#b9770e', '#ad1457'];
  const read = () => { try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; } };
  const write = p => { try { localStorage.setItem(KEY, JSON.stringify(p)); } catch {} };
  const el = id => document.getElementById(id);
  const icon = n => `<span class="ms" aria-hidden="true">${n}</span>`;
  const seen = new Set();
  const hello = fetch('data/saludos.json').then(r => r.json()).catch(() => ({}));

  async function greet(name) {
    const h = new Date().getHours();
    const list = (await hello)[h < 5 ? 'madrugada' : h < 12 ? 'manana' : h < 19 ? 'tarde' : 'noche'] || ['Hola {nombre}'];
    return list[Math.floor(Math.random() * list.length)].replaceAll('{nombre}', name);
  }
  const shrink = file => new Promise((res, rej) => {
    const img = new Image(), url = URL.createObjectURL(file);
    img.onload = () => {
      const c = document.createElement('canvas'), s = Math.min(img.width, img.height);
      c.width = c.height = 256;
      c.getContext('2d').drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, 256, 256);
      URL.revokeObjectURL(url); res(c.toDataURL('image/jpeg', .85));
    };
    img.onerror = rej; img.src = url;
  });
  function paint(box, p) {
    box.textContent = '';
    if (p.photo) { const i = new Image(); i.src = p.photo; i.alt = ''; box.append(i); box.style.background = ''; return; }
    box.textContent = p.name.charAt(0).toUpperCase();
    box.style.background = COLORS[[...p.name].reduce((a, c) => a + c.charCodeAt(0), 0) % COLORS.length];
  }
  function pick(done) {
    const f = el('pFile');
    f.onchange = async () => { if (f.files[0]) try { done(await shrink(f.files[0])); } catch {} f.value = ''; };
    f.click();
  }

  /* Se resuelve al pulsar Ingresar */
  function profile() {
    return new Promise(done => {
      const root = el('prof'); root.hidden = false;
      const file = '<input type="file" id="pFile" accept="image/*" hidden>';
      function create() {
        let photo = '';
        root.innerHTML = `<div class="box"><h1>Crear perfil</h1><button class="avatar focusable" id="pAv" aria-label="Poner foto de perfil">${icon('add')}</button>` +
          `<input id="pName" class="focusable" maxlength="20" placeholder="Apodo" aria-label="Apodo" autocomplete="off"><button class="btn focusable" id="pOk">Crear</button>${file}</div>`;
        el('pAv').onclick = () => pick(d => { photo = d; paint(el('pAv'), { photo }); });
        el('pOk').onclick = () => {
          const name = el('pName').value.trim();
          if (!name) return el('pName').focus();
          write({ name, photo }); show();
        };
        el('pName').onkeydown = e => { if (e.key === 'Enter') el('pOk').click(); };
        el('pAv').focus();
      }
      function show() {
        const p = read();
        root.innerHTML = `<div class="box"><div class="av-wrap"><div class="avatar" id="pAv"></div><button class="round focusable" id="pPen" aria-label="Editar perfil">${icon('edit')}</button></div>` +
          `<div class="name-row" id="pHi">&nbsp;</div><button class="btn focusable" id="pGo">Ingresar</button></div>`;
        paint(el('pAv'), p);
        greet(p.name).then(t => { if (el('pHi')) el('pHi').textContent = t; });
        el('pPen').onclick = edit;
        el('pGo').onclick = () => { root.hidden = true; done(); };
        el('pGo').focus();
      }
      /* Cambios en vivo; solo se guardan con el botón Guardar */
      function edit() {
        const p = read(); let photo = p.photo;
        root.innerHTML = `<div class="box"><h1>Editar perfil</h1><div class="av-wrap"><div class="avatar" id="pAv"></div><button class="av-add focusable" id="pAdd" aria-label="Cambiar foto">${icon('add')}</button></div>` +
          `<input id="pName" class="focusable" maxlength="20" placeholder="Apodo" aria-label="Apodo" autocomplete="off"><button class="btn focusable" id="pSave">Guardar</button>${file}</div>`;
        const input = el('pName'); input.value = p.name;
        const live = () => paint(el('pAv'), { name: input.value.trim() || p.name, photo });
        live(); input.oninput = live;
        el('pAdd').onclick = () => pick(d => { photo = d; live(); });
        el('pSave').onclick = () => { write({ name: input.value.trim() || p.name, photo }); show(); };
        input.onkeydown = e => { if (e.key === 'Enter') el('pSave').click(); };
        el('pAdd').focus();
      }
      read() ? show() : create();
    });
  }

  /* Control remoto dentro del perfil; la app de fondo no recibe teclas ni rueda */
  addEventListener('keydown', e => {
    const r = el('prof'); if (!r || r.hidden) return;
    e.stopImmediatePropagation();
    /* Enter (PC o control remoto) en el apodo activa Crear / Guardar */
    if ((e.key === 'Enter' || e.keyCode === 13) && e.target.tagName === 'INPUT') {
      e.preventDefault(); const ok = r.querySelector('#pOk, #pSave'); if (ok && !e.repeat) ok.click(); return;
    }
    const step = { ArrowUp: -1, ArrowLeft: -1, ArrowDown: 1, ArrowRight: 1 }[e.key];
    if (!step || (e.target.tagName === 'INPUT' && (e.key === 'ArrowLeft' || e.key === 'ArrowRight'))) return;
    e.preventDefault(); document.body.classList.add('kb');
    const f = [...r.querySelectorAll('.focusable')], i = f.indexOf(document.activeElement);
    const next = f[Math.max(0, Math.min(f.length - 1, i + step))];
    if (next) next.focus();
  }, true);
  addEventListener('wheel', e => { const r = el('prof'); if (r && !r.hidden) e.stopImmediatePropagation(); }, true);

  /* El título solo existe mientras falta el póster */
  document.addEventListener('load', e => {
    const t = e.target; if (t.tagName !== 'IMG') return;
    seen.add(t.getAttribute('src'));
    const ph = t.previousElementSibling; if (ph && ph.classList.contains('ph')) ph.remove();
  }, true);

  const image = u => new Promise(res => { const i = new Image(); i.onload = i.onerror = res; i.src = u; });
  const images = (urls, ms = 12000) => Promise.race([Promise.all(urls.filter(Boolean).map(image)), new Promise(r => setTimeout(r, ms))]);

  async function precache(urls, onProgress) {
    if (!('caches' in window)) return;
    const cache = await caches.open('ch-img-v1'), list = [...new Set(urls.filter(Boolean))];
    let i = 0, n = 0;
    await Promise.all([0, 1, 2, 3].map(async () => {
      while (i < list.length) {
        const u = list[i++];
        try {
          let hit = await cache.match(u, { ignoreVary: true });
          if (!hit) { const r = await fetch(u, { mode: 'cors' }); if (r.ok) { await cache.put(u, r); hit = true; } }
          if (hit) seen.add(u);
        } catch {}
        onProgress(++n / list.length);
      }
    }));
  }
  function progress(p) {
    const b = el('prog'); b.hidden = p >= 100;
    b.style.setProperty('--p', Math.round(p) + '%');
    b.querySelector('.pct').textContent = Math.round(p) + '%';
  }
  function loader(on, error) {
    el('load').hidden = !on;
    el('load').classList.toggle('fail', !!error);
    el('loadMsg').textContent = error || '';
    el('loadRetry').hidden = !error;
    if (error) el('loadRetry').focus();
  }
  window.Boot = { ready: hello, profile, images, precache, progress, loader, seen };
})();
