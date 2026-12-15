'use strict';
/* SetsBuddy website: install-guide tabs, device detection, reveal-on-scroll. */

// Install tabs
const tabs = [...document.querySelectorAll('.tabs [role="tab"]')];
function selectTab(tab, focus) {
  tabs.forEach(t => {
    const on = t === tab;
    t.setAttribute('aria-selected', on);
    t.tabIndex = on ? 0 : -1;
    document.getElementById(t.getAttribute('aria-controls')).hidden = !on;
  });
  if (focus) tab.focus();
}
tabs.forEach((t, i) => {
  t.addEventListener('click', () => selectTab(t));
  t.addEventListener('keydown', e => {
    const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (d) { e.preventDefault(); selectTab(tabs[(i + d + tabs.length) % tabs.length], true); }
  });
});

// Open the guide for the visitor's own device
const ua = navigator.userAgent;
const isIOS = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isAndroid = /Android/.test(ua);
selectTab(document.getElementById(isIOS ? 'tab-iphone' : isAndroid ? 'tab-android' : 'tab-desktop'));
if (isIOS) {
  const hint = document.querySelector('a[href="#install"].btn-ghost');
  if (hint) hint.lastChild.textContent = ' Add to Home Screen';
}

// Old GitHub Pages address: point people at the new home
if (/github\.io$/.test(location.hostname)) {
  const a = document.createElement('a');
  a.className = 'moved-site'; a.href = 'https://setsbuddy.vercel.app/';
  a.textContent = 'SetsBuddy has moved to setsbuddy.vercel.app →';
  document.body.prepend(a);
}

// Reveal sections as they scroll into view
const targets = document.querySelectorAll('.strip > div, .feature, .cell, .step, details, .final-card');
if ('IntersectionObserver' in window) {
  const io = new IntersectionObserver(entries => entries.forEach(e => {
    if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); }
  }), { rootMargin: '0px 0px -8% 0px' });
  targets.forEach(el => { el.classList.add('reveal'); io.observe(el); });
}
