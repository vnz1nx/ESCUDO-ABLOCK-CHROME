// Executado no MAIN world em document_start no YouTube e YouTube Music.
// Remove campos de anúncios da resposta do player antes da montagem da propaganda.

(() => {
  if (window.__escudoYtMainInstalled) return;
  window.__escudoYtMainInstalled = true;

  let active = true;

  window.addEventListener('escudo:yt-config', (event) => {
    if (event?.detail && typeof event.detail.enabled === 'boolean') {
      active = event.detail.enabled;
    }
  });

  function reportBlocked(count) {
    if (count > 0) {
      window.dispatchEvent(new CustomEvent('escudo:yt-blocked', { detail: { count } }));
    }
  }

  function stripAdsFromPayload(obj) {
    if (!active || !obj || typeof obj !== 'object') return obj;

    let removed = 0;
    const adKeys = ['adPlacements', 'playerAds', 'adSlots', 'adBreakHeartbeatParams'];

    for (const key of adKeys) {
      if (key in obj) {
        if (Array.isArray(obj[key]) && obj[key].length > 0) {
          removed += obj[key].length;
        } else if (obj[key]) {
          removed += 1;
        }
        delete obj[key];
      }
    }

    // Remove avisos anti-adblock embutidos na resposta do player
    if (obj.auxiliaryUi?.messageRenderers?.bkaEnforcementMessageViewModel) {
      delete obj.auxiliaryUi.messageRenderers.bkaEnforcementMessageViewModel;
      removed += 1;
    }

    if (obj.playerResponse && typeof obj.playerResponse === 'object') {
      stripAdsFromPayload(obj.playerResponse);
    }

    if (removed > 0) {
      reportBlocked(removed);
    }
    return obj;
  }

  // 1. Intercepta window.ytInitialPlayerResponse no carregamento inicial da página
  let currentInitialPlayerResponse = window.ytInitialPlayerResponse;
  if (currentInitialPlayerResponse) {
    stripAdsFromPayload(currentInitialPlayerResponse);
  }

  try {
    Object.defineProperty(window, 'ytInitialPlayerResponse', {
      configurable: true,
      get() {
        return currentInitialPlayerResponse;
      },
      set(val) {
        currentInitialPlayerResponse = stripAdsFromPayload(val);
      }
    });
  } catch {
    // Caso o YouTube já tenha definido a propriedade como não configurável
  }

  // 2. Intercepta fetch para /youtubei/v1/player e /youtubei/v1/next (SPA do YouTube e YT Music)
  const originalFetch = window.fetch;
  if (typeof originalFetch === 'function') {
    window.fetch = async function (...args) {
      const response = await originalFetch.apply(this, args);
      if (!active) return response;

      try {
        const reqUrl = typeof args[0] === 'string' ? args[0] : args[0]?.url || '';
        const isPlayerEndpoint =
          reqUrl.includes('/youtubei/v1/player') ||
          reqUrl.includes('/youtubei/v1/next');

        if (!isPlayerEndpoint) return response;

        const contentType = response.headers.get('content-type') || '';
        if (!contentType.includes('application/json')) return response;

        const cloned = response.clone();
        const data = await cloned.json();
        stripAdsFromPayload(data);

        return new Response(JSON.stringify(data), {
          status: response.status,
          statusText: response.statusText,
          headers: response.headers
        });
      } catch {
        return response;
      }
    };
  }

  // 3. Intercepta JSON.parse para capturar payloads hidratados em scripts inline do YouTube
  const originalJsonParse = JSON.parse;
  JSON.parse = function (...args) {
    const parsed = originalJsonParse.apply(this, args);
    if (
      active &&
      parsed &&
      typeof parsed === 'object' &&
      ('adPlacements' in parsed || 'playerAds' in parsed || 'adSlots' in parsed)
    ) {
      return stripAdsFromPayload(parsed);
    }
    return parsed;
  };
})();
