/* E2M motion: reveal on scroll, group stagger, chart and progress entrances,
   tab indicator, accordion height, and page transition helpers.
   Animates transform and opacity via CSS classes and WAAPI. Respects reduced motion. */
(function () {
  'use strict';
  const E2M = window.E2M;
  if (!E2M) throw new Error('motion.js requires core.js');

  const reduced = function () { return E2M.prefersReducedMotion(); };
  const motion = (E2M.motion = {});

  /* Reveal: [data-reveal] or .reveal elements, grouped stagger via data-stagger. */
  motion.initReveal = function (root) {
    const scope = root || document;
    const targets = E2M.utils.qsa('.reveal, [data-stagger]', scope);
    if (!targets.length) return;
    if (reduced() || !('IntersectionObserver' in window)) {
      targets.forEach(markStagger); targets.forEach(function (el) { el.classList.add('is-revealed'); });
      return;
    }
    const io = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        entry.target.classList.add('is-revealed');
        io.unobserve(entry.target);
      });
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.12 });
    targets.forEach(function (el) {
      if (el.hasAttribute('data-stagger')) markStagger(el);
      io.observe(el);
    });
  };

  function markStagger(group) {
    Array.prototype.forEach.call(group.children, function (child, i) {
      child.style.setProperty('--i', String(Math.min(i, 12)));
    });
  }
  motion.markStagger = markStagger;

  /* Page entrance: adds .page-enter to the page root once. */
  motion.pageEnter = function (el) {
    if (!el || reduced()) return;
    el.classList.remove('page-leave');
    el.classList.add('page-enter');
    el.addEventListener('animationend', function done() {
      el.classList.remove('page-enter');
      el.removeEventListener('animationend', done);
    });
  };

  /* Animate progress bars to their data value (value 0..1 or 0..100). */
  motion.measureProgress = function (root) {
    E2M.utils.qsa('.progress[data-value]', root || document).forEach(function (bar) {
      let v = parseFloat(bar.getAttribute('data-value')) || 0;
      if (v > 1) v = v / 100;
      v = E2M.utils.clamp(v, 0, 1);
      bar.style.setProperty('--p', String(v));
      bar.setAttribute('role', 'progressbar');
      bar.setAttribute('aria-valuemin', '0');
      bar.setAttribute('aria-valuemax', '100');
      bar.setAttribute('aria-valuenow', String(Math.round(v * 100)));
      requestAnimationFrame(function () { bar.classList.add('is-measured'); });
    });
  };

  /* Chart entrances. Call only after real data has been rendered into the chart. */
  motion.drawChart = function (chartEl) {
    if (!chartEl) return;
    chartEl.classList.remove('is-drawn');
    requestAnimationFrame(function () {
      requestAnimationFrame(function () { chartEl.classList.add('is-drawn'); });
    });
  };

  /* Set the stroke length for a line path so it can draw in. */
  motion.prepareLine = function (pathEl) {
    if (!pathEl || !pathEl.getTotalLength) return;
    pathEl.classList.add('draw');
    pathEl.style.setProperty('--len', String(Math.ceil(pathEl.getTotalLength())));
  };

  /* Smooth numeric change on tabular values. Uses real values only. */
  motion.animateValue = function (el, from, to, duration) {
    if (!el) return;
    if (reduced() || from === to) { el.textContent = E2M.utils.formatNumber(to); return; }
    const start = performance.now(), dur = duration || 420;
    function step(now) {
      const t = E2M.utils.clamp((now - start) / dur, 0, 1);
      const eased = 1 - Math.pow(1 - t, 3);
      el.textContent = E2M.utils.formatNumber(Math.round(from + (to - from) * eased));
      if (t < 1) requestAnimationFrame(step);
    }
    requestAnimationFrame(step);
  };

  /* Accordion: height animation from measured height, no layout thrash. */
  motion.toggleAccordion = function (trigger, panel) {
    const expanded = trigger.getAttribute('aria-expanded') === 'true';
    if (reduced()) {
      trigger.setAttribute('aria-expanded', String(!expanded));
      panel.hidden = expanded;
      return;
    }
    if (!expanded) {
      panel.hidden = false;
      const h = panel.scrollHeight;
      panel.style.height = '0px';
      requestAnimationFrame(function () {
        panel.style.height = h + 'px';
      });
      trigger.setAttribute('aria-expanded', 'true');
      panel.addEventListener('transitionend', function end() {
        panel.style.height = 'auto';
        panel.removeEventListener('transitionend', end);
      });
    } else {
      panel.style.height = panel.scrollHeight + 'px';
      requestAnimationFrame(function () { panel.style.height = '0px'; });
      trigger.setAttribute('aria-expanded', 'false');
      panel.addEventListener('transitionend', function end() {
        panel.hidden = true;
        panel.removeEventListener('transitionend', end);
      });
    }
  };

  /* Tab indicator follows the selected tab width and offset. */
  motion.moveTabIndicator = function (tablist, tab) {
    const ind = tablist.querySelector('.tab-indicator');
    if (!ind || !tab) return;
    ind.style.setProperty('--x', tab.offsetLeft + 'px');
    ind.style.setProperty('--w', tab.offsetWidth + 'px');
  };

  /* Click feedback on any element: brief scale, ignored with reduced motion. */
  motion.pressFeedback = function (el) {
    if (reduced() || !el.animate) return;
    el.animate([{ transform: 'scale(.98)' }, { transform: 'scale(1)' }], { duration: 160, easing: 'ease-out' });
  };

  /* Page transitions between app or site pages. Fades out, then navigates. */
  motion.navigate = function (href) {
    // Authenticated app routes should always use the in-memory router. Public/auth
    // pages keep normal document navigation so login/logout boundaries remain explicit.
    if (window.E2MPageRouter && typeof window.E2MPageRouter.navigate === 'function') {
      const target = new URL(href, window.location.href);
      if (target.origin === window.location.origin && /^\/(dashboard|tasks|team|messages|reports|analytics|organization|notifications|settings|profile|task|review)\.html$/.test(target.pathname)) {
        window.E2MPageRouter.navigate(target.href);
        return;
      }
    }
    const main = document.querySelector('[data-page-root]') || document.body;
    if (reduced() || !main.animate) { window.location.href = href; return; }
    main.classList.add('page-leave');
    setTimeout(function () { window.location.href = href; }, 80);
  };

  /* Scroll reveal and progress run after the DOM is ready. */
  motion.init = function (root) {
    motion.initReveal(root);
    motion.measureProgress(root);
  };
  document.addEventListener('DOMContentLoaded', function () { motion.init(document); });
  window.addEventListener('pageshow', function (e) {
    // Back/forward cache restores the page in its last state; re-apply entrance cleanly.
    if (e.persisted) E2M.utils.qsa('.page-leave').forEach(function (el) { el.classList.remove('page-leave'); });
  });
})();
