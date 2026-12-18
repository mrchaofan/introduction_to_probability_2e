(() => {
  'use strict';
  const article = document.querySelector('article.part');
  const html = article.querySelector('.part-source').textContent;

  // Local files have opaque origins. The reader accepts messages only from the frame it opened.
  if (window.parent !== window && location.hash === '#reader-source') {
    const origin = location.protocol === 'file:' ? '*' : location.origin;
    parent.postMessage({type: 'book-chapter', start: Number(article.dataset.start), html}, origin);
    return;
  }

  article.innerHTML = html;
  if (article.querySelector('book-math')) {
    const script = document.createElement('script');
    script.src = 'assets/formulas/mathml.js';
    document.head.append(script);
  }
  const target = document.getElementById(location.hash.slice(1));
  if (target) target.scrollIntoView();
})();
