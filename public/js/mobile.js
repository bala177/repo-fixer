/**
 * mobile.js — Shared mobile UI behaviour
 *
 * Handles:
 *  • Hamburger / mobile nav drawer
 *  • Explorer slide-in overlay on mobile (≤767px)
 *  • Close panels when viewport is resized to desktop
 *
 * Loaded via <script src="/js/mobile.js" defer> in every view.
 * The `defer` attribute guarantees it runs AFTER inline scripts,
 * so it can safely wrap functions defined by each page.
 */

(function () {
  'use strict';

  var MOBILE_BP = 768; // px — matches @media (max-width: 767px)

  /* ---------------------------------------------------------------- */
  /*  Helpers                                                          */
  /* ---------------------------------------------------------------- */

  function isMobile() {
    return window.innerWidth < MOBILE_BP;
  }

  function el(id) {
    return document.getElementById(id);
  }

  /* ---------------------------------------------------------------- */
  /*  Mobile nav toggle                                               */
  /* ---------------------------------------------------------------- */

  window.openMobileNav = function () {
    var btn = el('navHamburger');
    var nav = document.querySelector('.topbar nav');
    var backdrop = el('mobileNavBackdrop');
    if (!btn || !nav) return;
    btn.classList.add('is-open');
    btn.setAttribute('aria-expanded', 'true');
    nav.classList.add('nav-is-open');
    if (backdrop) backdrop.classList.add('is-visible');
    document.body.style.overflow = 'hidden';
  };

  window.closeMobileNav = function () {
    var btn = el('navHamburger');
    var nav = document.querySelector('.topbar nav');
    var backdrop = el('mobileNavBackdrop');
    if (!btn || !nav) return;
    btn.classList.remove('is-open');
    btn.setAttribute('aria-expanded', 'false');
    nav.classList.remove('nav-is-open');
    if (backdrop) backdrop.classList.remove('is-visible');
    document.body.style.overflow = '';
  };

  window.toggleMobileNav = function () {
    var nav = document.querySelector('.topbar nav');
    if (!nav) return;
    if (nav.classList.contains('nav-is-open')) {
      window.closeMobileNav();
    } else {
      window.openMobileNav();
    }
  };

  /* ---------------------------------------------------------------- */
  /*  Explorer overlay (mobile only)                                  */
  /* ---------------------------------------------------------------- */

  /* Patch the global toggleExplorer if it exists on this page */
  document.addEventListener('DOMContentLoaded', function () {

    var origToggleExplorer = window.toggleExplorer;

    if (origToggleExplorer) {
      window.toggleExplorer = function () {
        if (isMobile()) {
          var sidebar = el('explorerSidebar');
          var overlay = el('explorerOverlay');
          if (!sidebar) { origToggleExplorer(); return; }

          var isCollapsed = sidebar.classList.contains('collapsed');
          if (isCollapsed) {
            // Open
            sidebar.classList.remove('collapsed');
            if (overlay) overlay.classList.add('is-visible');
            document.body.style.overflow = 'hidden';
          } else {
            // Close
            sidebar.classList.add('collapsed');
            if (overlay) overlay.classList.remove('is-visible');
            document.body.style.overflow = '';
          }
          return;
        }
        origToggleExplorer();
      };
    }

    /* Explorer overlay tap-to-close */
    var explorerOverlay = el('explorerOverlay');
    if (explorerOverlay) {
      explorerOverlay.addEventListener('click', function () {
        if (isMobile()) {
          var sidebar = el('explorerSidebar');
          if (sidebar) sidebar.classList.add('collapsed');
          explorerOverlay.classList.remove('is-visible');
          document.body.style.overflow = '';
        }
      });
    }

    /* Hamburger button click */
    var hamburger = el('navHamburger');
    if (hamburger) {
      hamburger.addEventListener('click', function (e) {
        e.stopPropagation();
        window.toggleMobileNav();
      });
    }

    /* Backdrop tap-to-close for nav */
    var navBackdrop = el('mobileNavBackdrop');
    if (navBackdrop) {
      navBackdrop.addEventListener('click', window.closeMobileNav);
    }

    /* Close nav on link click */
    var navLinks = document.querySelectorAll('.topbar nav a');
    navLinks.forEach(function (link) {
      link.addEventListener('click', function () {
        if (isMobile()) window.closeMobileNav();
      });
    });

    /* Close panels on resize to desktop */
    window.addEventListener('resize', function () {
      if (!isMobile()) {
        window.closeMobileNav();
        /* Restore explorer state from localStorage */
        var sidebar = el('explorerSidebar');
        var overlay = el('explorerOverlay');
        if (sidebar && overlay) overlay.classList.remove('is-visible');
        document.body.style.overflow = '';
      }
    });

    /* Keyboard: Escape closes everything */
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') {
        window.closeMobileNav();
        if (isMobile()) {
          var sidebar = el('explorerSidebar');
          var overlay = el('explorerOverlay');
          if (sidebar) sidebar.classList.add('collapsed');
          if (overlay) overlay.classList.remove('is-visible');
          document.body.style.overflow = '';
        }
      }
    });

    /* ── Set data-icon attributes for nav links ──────────────────── */
    var iconMap = {
      '/':         '🏠',
      '/settings': '⚙️',
      '/api':      '📡',
    };
    var allNavLinks = document.querySelectorAll('.topbar nav a');
    allNavLinks.forEach(function (a) {
      var path = a.getAttribute('href') || '';
      var icon = iconMap[path] || '→';
      a.setAttribute('data-icon', icon);
    });

  }); // DOMContentLoaded

}());
