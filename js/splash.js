/* Splash: termina con la animación "splash-cat" (maullido al aterrizar) */
window.SplashDone = new Promise(done => {
  const splash = document.getElementById('splash');
  const meow = new Audio('css/meow.mp3'); meow.volume = 0.8;
  const still = matchMedia('(prefers-reduced-motion:reduce)').matches;
  const sound = setTimeout(() => meow.play().catch(() => {}), still ? 200 : 2800);
  let ended = false;
  const end = () => { if (ended) return; ended = true; splash.classList.add('splash--hidden'); done(); };
  splash.addEventListener('animationend', e => { if (e.animationName === 'splash-cat') end(); });
  setTimeout(end, still ? 1500 : 6200);
  const img = splash.querySelector('img'), t0 = performance.now();
  (function watch() {
    if (ended || still) return;
    if (performance.now() - t0 > 3800 && (img.getBoundingClientRect().left > innerWidth - 30 || +getComputedStyle(img).opacity < 0.3)) return end();
    requestAnimationFrame(watch);
  })();
});

/* Sin scroll por detrás de splash, perfil, cargador y panel */
(function () {
  const open = () => document.querySelector('#splash:not(.splash--hidden):not([hidden]), #load:not([hidden]), #prof:not([hidden]), .sheet.on, #fpanel:not([hidden])');
  const block = e => {
    if (!open()) return;
    for (let n = e.target; n && n.nodeType === 1; n = n.parentElement)
      if (n.matches('#prof, .sheet-body, #fpanel') && n.scrollHeight > n.clientHeight) return;
    if (e.cancelable) e.preventDefault();
    e.stopImmediatePropagation();
  };
  ['touchmove', 'wheel'].forEach(t => addEventListener(t, block, { capture: true, passive: false }));
})();
