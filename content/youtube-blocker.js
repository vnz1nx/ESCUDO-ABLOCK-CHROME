// Content script (isolated world) para YouTube e YouTube Music.
// Sincroniza configuração com youtube-main.js, aplica fallback no player e limpa anúncios no DOM.

(() => {
  const HOSTNAME = location.hostname.toLowerCase().replace(/^www\./, '');
  const AD_NODE_SELECTORS = [
    'ytd-ad-slot-renderer',
    'ytd-in-feed-ad-layout-renderer',
    'ytd-promoted-sparkles-web-renderer',
    'ytd-promoted-video-renderer',
    'ytd-companion-slot-renderer',
    'ytd-video-masthead-ad-v3-renderer',
    'ytd-mealbar-promo-renderer',
    'ytmusic-mealbar-promo-renderer',
    'ytmusic-statement-banner-renderer'
  ].join(',');

  const SKIP_BUTTON_SELECTORS = [
    '.ytp-skip-ad-button',
    '.ytp-ad-skip-button',
    '.ytp-ad-skip-button-modern',
    '.ytp-ad-skip-button-container button',
    'button[id^="skip-button"]'
  ].join(',');

  let isActive = true;
  let pendingReportCount = 0;
  let reportScheduled = false;
  let domScanScheduled = false;
  let wasMutedBeforeAd = null;
  let lastAdSkipTime = 0;

  function queueBlockReport(count) {
    if (!count || count <= 0) return;
    pendingReportCount += count;
    if (reportScheduled) return;
    reportScheduled = true;

    setTimeout(async () => {
      const batch = pendingReportCount;
      pendingReportCount = 0;
      reportScheduled = false;
      try {
        await chrome.runtime.sendMessage({ type: 'REPORT_BLOCKS', count: batch });
      } catch {
        // Service worker pode estar reiniciando
      }
    }, 800);
  }

  function applyConfigToPage(enabled) {
    isActive = enabled;
    if (document.documentElement) {
      if (enabled) {
        delete document.documentElement.dataset.escudoPaused;
      } else {
        document.documentElement.dataset.escudoPaused = 'true';
      }
    }
    window.dispatchEvent(new CustomEvent('escudo:yt-config', { detail: { enabled } }));
  }

  async function loadConfig() {
    try {
      const stored = await chrome.storage.local.get({
        enabled: true,
        layers: { youtube_ads: true },
        whitelistedDomains: []
      });
      const whitelisted = Array.isArray(stored.whitelistedDomains) &&
        stored.whitelistedDomains.some((d) => HOSTNAME === d || HOSTNAME.endsWith(`.${d}`));
      const ytEnabled = Boolean(stored.enabled && stored.layers?.youtube_ads !== false && !whitelisted);
      applyConfigToPage(ytEnabled);
    } catch {
      applyConfigToPage(true);
    }
  }

  // Recebe contagem de anúncios removidos pelo script do MAIN world
  window.addEventListener('escudo:yt-blocked', (event) => {
    const count = Number(event?.detail?.count) || 0;
    if (count > 0) queueBlockReport(count);
  });

  chrome.storage.onChanged.addListener(() => {
    loadConfig();
  });

  function handleActiveVideoAd() {
    if (!isActive) return;

    const player = document.querySelector('#movie_player, .html5-video-player');
    const video = document.querySelector('video.html5-main-video, video');
    if (!player || !video) return;

    const isAdShowing =
      player.classList.contains('ad-showing') ||
      player.classList.contains('ad-interrupting') ||
      Boolean(document.querySelector('.ytp-ad-player-overlay, .ytp-ad-player-overlay-layout'));

    if (isAdShowing) {
      if (wasMutedBeforeAd === null) {
        wasMutedBeforeAd = video.muted;
      }
      if (!video.muted) {
        video.muted = true;
      }

      // Avança imediatamente o anúncio para o final quando a duração está disponível
      if (Number.isFinite(video.duration) && video.duration > 0 && video.currentTime < video.duration - 0.1) {
        try {
          video.currentTime = video.duration;
        } catch {
          video.playbackRate = 16;
        }
      } else {
        video.playbackRate = 16;
      }

      const skipBtn = document.querySelector(SKIP_BUTTON_SELECTORS);
      if (skipBtn && typeof skipBtn.click === 'function') {
        skipBtn.click();
      }

      const now = Date.now();
      if (now - lastAdSkipTime > 1500) {
        lastAdSkipTime = now;
        queueBlockReport(1);
      }
    } else if (wasMutedBeforeAd !== null) {
      // Restaura estado original de áudio e velocidade ao encerrar o anúncio
      video.muted = wasMutedBeforeAd;
      if (video.playbackRate > 4) {
        video.playbackRate = 1;
      }
      wasMutedBeforeAd = null;
    }

    // Dispensa aviso anti-adblock caso apareça
    const enforcement = document.querySelector('ytd-enforcement-message-view-model');
    if (enforcement) {
      const dialog = enforcement.closest('tp-yt-paper-dialog');
      if (dialog) dialog.remove();
      const backdrop = document.querySelector('tp-yt-iron-overlay-backdrop');
      if (backdrop) backdrop.remove();
      if (video.paused && !isAdShowing) {
        video.play().catch(() => {});
      }
      queueBlockReport(1);
    }
  }

  async function cleanAdNodesInBatches() {
    if (!isActive || !document.body) return;
    const nodes = Array.from(document.querySelectorAll(AD_NODE_SELECTORS)).filter(
      (el) => !el.dataset.escudoHandled
    );
    if (nodes.length === 0) return;

    const BATCH_SIZE = 15;
    let removedCount = 0;

    for (let i = 0; i < nodes.length; i += BATCH_SIZE) {
      const batch = nodes.slice(i, i + BATCH_SIZE);
      await new Promise((resolve) => {
        requestAnimationFrame(() => {
          for (const el of batch) {
            if (!el.isConnected) continue;
            el.dataset.escudoHandled = '1';
            const richItem = el.closest('ytd-rich-item-renderer');
            if (richItem && el.tagName === 'YTD-AD-SLOT-RENDERER') {
              richItem.style.display = 'none';
            } else {
              el.style.display = 'none';
            }
            removedCount += 1;
          }
          resolve();
        });
      });

      if (globalThis.scheduler?.yield) {
        await globalThis.scheduler.yield();
      }
    }

    if (removedCount > 0) {
      queueBlockReport(removedCount);
    }
  }

  let domScanTimer = null;
  let adCheckInterval = null;

  function scheduleScan(delayMs = 220) {
    if (!isActive || document.hidden || domScanScheduled) return;
    domScanScheduled = true;
    domScanTimer = setTimeout(() => {
      domScanTimer = null;
      requestAnimationFrame(() => {
        domScanScheduled = false;
        if (!isActive || document.hidden) return;
        handleActiveVideoAd();
        cleanAdNodesInBatches();
      });
    }, delayMs);
  }

  function startObserver() {
    const target = document.body || document.documentElement;
    if (!target) return;

    const observer = new MutationObserver((mutations) => {
      if (!isActive || document.hidden) return;
      let playerClassChanged = false;
      let hasAddedNodes = false;
      for (const m of mutations) {
        if (m.type === 'attributes') {
          const el = m.target;
          if (el instanceof Element && (el.id === 'movie_player' || el.classList.contains('html5-video-player'))) {
            playerClassChanged = true;
            break;
          }
        } else if (m.addedNodes && m.addedNodes.length > 0) {
          hasAddedNodes = true;
        }
      }
      if (playerClassChanged) {
        handleActiveVideoAd();
      } else if (hasAddedNodes) {
        scheduleScan(240);
      }
    });
    observer.observe(target, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });

    // Fallback leve apenas com aba visível (pausa automaticamente em abas ocultas)
    adCheckInterval = setInterval(() => {
      if (isActive && !document.hidden) handleActiveVideoAd();
    }, 1000);

    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && isActive) {
        scheduleScan(80);
      } else if (domScanTimer) {
        clearTimeout(domScanTimer);
        domScanTimer = null;
        domScanScheduled = false;
      }
    });
  }

  loadConfig();

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      startObserver();
      scheduleScan();
    }, { once: true });
  } else {
    startObserver();
    scheduleScan();
  }
})();
