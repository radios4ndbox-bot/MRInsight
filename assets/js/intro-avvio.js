// MRInsight · decide prima del primo disegno se mostrare l'intro (FLAIR che scorre e «StructuRad»
// che compare come una lesione). Script classico nel <head>: così la pagina non lampeggia sotto.
// Si mostra una volta per sessione del browser; non dopo un ricarica, «indietro» o il ritorno da ESGAR.
(function () {
  'use strict';
  try {
    var CHIAVE = 'mrinsight.intro';
    if (sessionStorage.getItem(CHIAVE)) return;
    var nav = performance.getEntriesByType ? performance.getEntriesByType('navigation')[0] : null;
    if (nav && (nav.type === 'reload' || nav.type === 'back_forward')) { sessionStorage.setItem(CHIAVE, '1'); return; }
    if (document.referrer) {
      var da = new URL(document.referrer);
      if (da.origin === location.origin && da.pathname.indexOf('/retto/') === 0) return;
    }
    document.documentElement.classList.add('con-intro');
  } catch (e) { /* senza sessionStorage niente intro */ }
}());
