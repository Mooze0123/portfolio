'use strict';

// Cookieless Umami Cloud analytics: no cookies, no consent banner, no personal data stored.
(() => {
  const websiteId = '0e372892-1625-4589-8f60-3db183d148f6';
  const production = ['junebrink.com', 'www.junebrink.com'].includes(location.hostname);
  if (!production || !websiteId) return;

  const tag = document.createElement('script');
  tag.defer = true;
  tag.src = 'https://cloud.umami.is/script.js';
  tag.setAttribute('data-website-id', websiteId);
  tag.setAttribute('data-domains', 'junebrink.com,www.junebrink.com');
  document.head.append(tag);

  function track(name, data) {
    try { window.umami?.track(name, data); } catch { /* Analytics must never break the page. */ }
  }

  const page = location.pathname.replace(/index\.html$/, '') || '/';
  const project = location.pathname.match(/\/projects\/([^/]+)\//)?.[1];

  // Contact intent: CV opens, email clicks and LinkedIn clicks, with the page they came from.
  document.addEventListener('click', event => {
    const link = event.target?.closest?.('a[href]');
    if (!link) return;
    const href = link.getAttribute('href') || '';
    if (href.endsWith('oskar-junebrink-cv.pdf')) track('cv-open', { page });
    else if (href.startsWith('mailto:')) track('email-click', { page });
    else if (href.includes('linkedin.com')) track('linkedin-click', { page });
  });

  if (!project) return;

  // Reading signals on case studies. Umami has no time-per-page metric, so these fill the gap.
  // read-30s: the case study has been open and visible for 30 seconds in total.
  let visibleSeconds = 0;
  const timer = setInterval(() => {
    if (document.visibilityState !== 'visible') return;
    visibleSeconds += 5;
    if (visibleSeconds >= 30) {
      clearInterval(timer);
      track('read-30s', { project });
    }
  }, 5000);

  // read-to-end: the reader reached the closing "What I learned" section.
  const ending = document.getElementById('learning-title');
  if (ending && typeof IntersectionObserver === 'function') {
    const observer = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return;
      observer.disconnect();
      track('read-to-end', { project });
    });
    observer.observe(ending);
  }
})();
