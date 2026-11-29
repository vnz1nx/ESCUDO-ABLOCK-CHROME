// Executado no MAIN world em document_start para barrar pop-unders e redirecionamentos de anúncios.

(() => {
  if (window.__escudoPopupGuardInstalled) return;
  window.__escudoPopupGuardInstalled = true;

  const BLOCKED_POPUP_HOSTS = [
    'doubleclick.net',
    'googlesyndication.com',
    'googleadservices.com',
    'taboola.com',
    'outbrain.com',
    'mgid.com',
    'revcontent.com',
    'zergnet.com',
    'adskeeper.com',
    'adnow.com',
    'propellerads.com',
    'propu.sh',
    'popads.net',
    'popcash.net',
    'hilltopads.net',
    'adsterra.com',
    'effectivegatecpm.com',
    'highperformanceformat.com',
    'topcreativeformat.com',
    'exoclick.com',
    'clickadu.com',
    'admaven.com',
    'monetag.com',
    'alwingulla.com',
    'onclicka.com',
    'popmyads.com',
    'adcash.com',
    'richpush.co',
    'pushhouse.net'
  ];

  let guardActive = true;

  window.addEventListener('escudo:site-config', (event) => {
    if (event?.detail && typeof event.detail.popupGuard === 'boolean') {
      guardActive = event.detail.popupGuard;
    }
  });

  function isSuspiciousPopupUrl(rawUrl) {
    if (!rawUrl || rawUrl === 'about:blank') return true;
    try {
      const parsed = new URL(String(rawUrl), location.href);
      const host = parsed.hostname.toLowerCase();
      if (BLOCKED_POPUP_HOSTS.some((blocked) => host === blocked || host.endsWith(`.${blocked}`))) {
        return true;
      }
      const query = parsed.search.toLowerCase();
      if (
        query.includes('utm_source=taboola') ||
        query.includes('utm_source=outbrain') ||
        query.includes('utm_source=mgid') ||
        query.includes('utm_source=revcontent') ||
        query.includes('popunder')
      ) {
        return true;
      }
    } catch {
      return false;
    }
    return false;
  }

  function notifyBlocked() {
    window.dispatchEvent(new CustomEvent('escudo:site-blocked', { detail: { count: 1 } }));
  }

  const originalWindowOpen = window.open;
  if (typeof originalWindowOpen === 'function') {
    window.open = function (url, target, features) {
      if (guardActive) {
        const hasGesture = Boolean(navigator.userActivation?.isActive);
        if (isSuspiciousPopupUrl(url)) {
          notifyBlocked();
          return null;
        }
        // Bloqueia abertura automática em nova aba sem clique real do usuário para domínio externo
        if (!hasGesture && url) {
          try {
            const parsed = new URL(String(url), location.href);
            if (parsed.hostname !== location.hostname) {
              notifyBlocked();
              return null;
            }
          } catch {
            // Segue comportamento padrão para URLs não parseáveis
          }
        }
      }
      return originalWindowOpen.apply(this, arguments);
    };
  }
})();
