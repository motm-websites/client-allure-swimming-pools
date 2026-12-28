(function () {
  'use strict';

  // One listener for every WhatsApp link. Sends the page path only: no number, no message, no link text.
  document.addEventListener('click', function (e) {
    var link = e.target.closest && e.target.closest('a[href^="https://wa.me/"]');
    if (link && typeof window.gtag === 'function') {
      window.gtag('event', 'whatsapp_click', { page_path: location.pathname });
    }
  });

  // The floating WhatsApp button steps aside when a form, a WhatsApp button or the footer is on screen.
  var float = document.querySelector('.wa-float');
  var places = document.querySelectorAll('#enquiry-form, .pseo-cta, .guides-cta, #footer');
  if (float && places.length && 'IntersectionObserver' in window) {
    var seen = [];
    var obs = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        var i = seen.indexOf(en.target);
        if (en.isIntersecting && i === -1) seen.push(en.target);
        if (!en.isIntersecting && i !== -1) seen.splice(i, 1);
      });
      float.classList.toggle('is-hidden', seen.length > 0);
    });
    Array.prototype.forEach.call(places, function (el) { obs.observe(el); });
  }

  // Guides page: filter the list that is already in the HTML.
  var box = document.getElementById('guide-search');
  if (box) {
    var cards = Array.prototype.slice.call(document.querySelectorAll('.guides-list > li'));
    var count = document.getElementById('guide-count');
    var texts = cards.map(function (c) { return c.textContent.toLowerCase(); });
    var filter = function () {
      var words = box.value.toLowerCase().split(/\s+/).filter(Boolean);
      var shown = 0;
      cards.forEach(function (c, i) {
        var ok = words.every(function (w) { return texts[i].indexOf(w) !== -1; });
        c.hidden = !ok;
        if (ok) shown++;
      });
      count.textContent = shown === 0 ? 'No guides match your search. Try a shorter word.' : shown + (shown === 1 ? ' guide' : ' guides');
    };
    box.addEventListener('input', filter);
    if (box.value) filter();
  }
})();
