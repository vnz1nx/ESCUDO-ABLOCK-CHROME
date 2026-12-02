// Content script global para remover banners, widgets clickbait e overlays invisíveis de redirecionamento.

(() => {
  const HOSTNAME = location.hostname.toLowerCase().replace(/^www\./, '');

  const AD_SELECTORS = [
    'ins.adsbygoogle',
    '[id^="google_ads_iframe"]',
    '[id^="div-gpt-ad"]',
    'iframe[src*="doubleclick.net"]',
    'iframe[src*="googlesyndication.com"]',
    'iframe[src*="adnxs.com"]',
    'iframe[src*="criteo.com"]',
    'iframe[src*="amazon-adsystem.com"]'
  ];

  const CLICKBAIT_SELECTORS = [
    '[id^="taboola-"]',
    '.trc_related_container',
    '.OUTBRAIN',
    '.ob-widget',
    '[data-ob-template]',
    '[data-type="_mgwidget"]',
    '.mgbox',
    '#rc-widget-container',
    '.rc-wc',
    '[data-rc-widget]',
    '.teads-inread',
    '.zergnet-widget',
    '.dianomi_context',
    'iframe[src*="taboola.com"]',
    'iframe[src*="outbrain.com"]',
    'iframe[src*="mgid.com"]',
    'iframe[src*="revcontent.com"]',
    'iframe[src*="adskeeper.com"]'
  ];

  let config = {
    paused: false,
    ads: true,
    clickbait: true
  };

  let pendingReportCount = 0;
  let reportTimer = null;
  let scanScheduled = false;

  function queueBlockReport(count) {
    if (!count || count <= 0) return;
    pendingReportCount += count;
    if (reportTimer) return;
    reportTimer = setTimeout(async () => {
      const batch = pendingReportCount;
      pendingReportCount = 0;
      reportTimer = null;
      try {
        await chrome.runtime.sendMessage({ type: 'REPORT_BLOCKS', count: batch });
      } catch {
        // Service worker pode estar reiniciando
      }
    }, 900);
  }

  function syncAttributesAndMainWorld() {
    const root = document.documentElement;
    if (root) {
      if (config.paused) {
        root.dataset.escudoPaused = 'true';
      } else {
        delete root.dataset.escudoPaused;
      }
      root.dataset.escudoAds = String(config.ads);
      root.dataset.escudoClickbait = String(config.clickbait);
    }

    window.dispatchEvent(
      new CustomEvent('escudo:site-config', {
        detail: { popupGuard: !config.paused && config.clickbait }
      })
    );
  }

  async function loadConfig() {
    try {
      const stored = await chrome.storage.local.get({
        enabled: true,
        layers: { ads_network: true, native_clickbait: true },
        whitelistedDomains: []
      });
      const whitelisted = Array.isArray(stored.whitelistedDomains) &&
        stored.whitelistedDomains.some((d) => HOSTNAME === d || HOSTNAME.endsWith(`.${d}`));

      config = {
        paused: !stored.enabled || whitelisted,
        ads: stored.layers?.ads_network !== false,
        clickbait: stored.layers?.native_clickbait !== false
      };
      syncAttributesAndMainWorld();
    } catch {
      syncAttributesAndMainWorld();
    }
  }

  window.addEventListener('escudo:site-blocked', (event) => {
    const count = Number(event?.detail?.count) || 0;
    if (count > 0) queueBlockReport(count);
  });

  chrome.storage.onChanged.addListener(() => {
    loadConfig();
  });

  function isInvisibleClickHijackOverlay(el) {
    if (!el || el.tagName === 'BODY' || el.tagName === 'HTML') return false;
    const style = window.getComputedStyle(el);
    if (style.position !== 'fixed' && style.position !== 'absolute') return false;

    const zIndex = Number.parseInt(style.zIndex, 10);
    if (!Number.isFinite(zIndex) || zIndex < 9999) return false;

    const rect = el.getBoundingClientRect();
    const coversViewport =
      rect.width >= window.innerWidth * 0.6 &&
      rect.height >= window.innerHeight * 0.5;
    if (!coversViewport) return false;

    const opacity = Number.parseFloat(style.opacity);
    const isTransparent =
      opacity <= 0.05 ||
      style.backgroundColor === 'rgba(0, 0, 0, 0)' ||
      style.backgroundColor === 'transparent';

    if (!isTransparent) return false;

    // Só remove se for um link externo vazio/transparente ou container sem texto visível
    const textLength = (el.innerText || '').trim().length;
    if (el.tagName === 'A' && el.href && !el.href.includes(HOSTNAME) && textLength === 0) {
      return true;
    }
    if (textLength === 0 && el.querySelector('a[target="_blank"]') && el.children.length <= 2) {
      return true;
    }
    return false;
  }

  async function sweepPageInBatches() {
    if (config.paused || !document.body) return;

    const selectors = [];
    if (config.ads) selectors.push(...AD_SELECTORS);
    if (config.clickbait) selectors.push(...CLICKBAIT_SELECTORS);
    if (selectors.length === 0) return;

    const targets = Array.from(document.querySelectorAll(selectors.join(','))).filter(
      (el) => !el.dataset.escudoCleaned
    );

    if (config.clickbait) {
      const candidateOverlays = document.querySelectorAll('body > a, body > div[style*="z-index"]');
      for (const el of candidateOverlays) {
        if (!el.dataset.escudoCleaned && isInvisibleClickHijackOverlay(el)) {
          targets.push(el);
        }
      }
    }

    if (targets.length === 0) return;

    const BATCH_SIZE = 20;
    let hiddenCount = 0;

    for (let i = 0; i < targets.length; i += BATCH_SIZE) {
      const batch = targets.slice(i, i + BATCH_SIZE);
      await new Promise((resolve) => {
        requestAnimationFrame(() => {
          for (const el of batch) {
            if (!el.isConnected) continue;
            el.dataset.escudoCleaned = '1';
            el.style.setProperty('display', 'none', 'important');
            hiddenCount += 1;
          }
          resolve();
        });
      });

      if (globalThis.scheduler?.yield) {
        await globalThis.scheduler.yield();
      }
    }

    if (hiddenCount > 0) {
      queueBlockReport(hiddenCount);
    }
  }

  let sweepTimer = null;

  function scheduleSweep() {
    if (config.paused || document.hidden || scanScheduled) return;
    scanScheduled = true;
    sweepTimer = setTimeout(() => {
      sweepTimer = null;
      scanScheduled = false;
      if (!config.paused && !document.hidden) {
        sweepPageInBatches();
      }
    }, 450);
  }

  function startObserver() {
    if (!document.body) return;
    const observer = new MutationObserver((mutations) => {
      if (config.paused || document.hidden) return;
      for (const m of mutations) {
        if (m.addedNodes && m.addedNodes.length > 0) {
          scheduleSweep();
          break;
        }
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });

    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && !config.paused) {
        scheduleSweep();
      } else if (sweepTimer) {
        clearTimeout(sweepTimer);
        sweepTimer = null;
        scanScheduled = false;
      }
    });
  }

  loadConfig();

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      startObserver();
      sweepPageInBatches();
    }, { once: true });
  } else {
    startObserver();
    sweepPageInBatches();
  }
})();
