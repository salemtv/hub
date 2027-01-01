window.SplashDone = new Promise(done => setTimeout(() => { document.getElementById('splash').classList.add('splash--hidden'); done(); }, 1600));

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
