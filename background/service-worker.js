// Service Worker do Escudo AdBlock (Manifest V3)
// Todo estado persistente fica em chrome.storage.local e o estado por aba em chrome.storage.session.

const DEFAULT_SETTINGS = {
  enabled: true,
  layers: {
    ads_network: true,
    native_clickbait: true,
    youtube_ads: true,
    trackers: true
  },
  whitelistedDomains: [],
  customBlockedDomains: [],
  totalBlocked: 0
};

const RULESET_IDS = ['ads_network', 'native_clickbait', 'youtube_ads', 'trackers'];
const WHITELIST_RULE_OFFSET = 100000;
const CUSTOM_BLOCK_RULE_OFFSET = 200000;

function normalizeDomain(input) {
  if (!input || typeof input !== 'string') return '';
  let value = input.trim().toLowerCase();
  try {
    if (value.includes('://')) {
      value = new URL(value).hostname;
    } else {
      value = value.split('/')[0].split(':')[0];
    }
  } catch {
    value = value.split('/')[0].split(':')[0];
  }
  value = value.replace(/^www\./, '');
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(value)) return '';
  return value;
}

function getHostnameFromUrl(url) {
  if (!url || (!url.startsWith('http://') && !url.startsWith('https://'))) return '';
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return '';
  }
}

async function getSettings() {
  const stored = await chrome.storage.local.get(DEFAULT_SETTINGS);
  return {
    enabled: Boolean(stored.enabled),
    layers: {
      ...DEFAULT_SETTINGS.layers,
      ...(stored.layers || {})
    },
    whitelistedDomains: Array.isArray(stored.whitelistedDomains) ? stored.whitelistedDomains : [],
    customBlockedDomains: Array.isArray(stored.customBlockedDomains) ? stored.customBlockedDomains : [],
    totalBlocked: Number(stored.totalBlocked) || 0
  };
}

async function syncRulesWithBrowser(settings) {
  const enableRulesetIds = [];
  const disableRulesetIds = [];

  for (const id of RULESET_IDS) {
    if (settings.enabled && settings.layers[id]) {
      enableRulesetIds.push(id);
    } else {
      disableRulesetIds.push(id);
    }
  }

  await chrome.declarativeNetRequest.updateEnabledRulesets({
    enableRulesetIds,
    disableRulesetIds
  });

  const existingDynamic = await chrome.declarativeNetRequest.getDynamicRules();
  const removeRuleIds = existingDynamic.map((rule) => rule.id);
  const addRules = [];

  if (settings.enabled) {
    settings.whitelistedDomains.forEach((domain, index) => {
      const clean = normalizeDomain(domain);
      if (!clean) return;
      const baseId = WHITELIST_RULE_OFFSET + index * 2;
      addRules.push(
        {
          id: baseId,
          priority: 1000,
          action: { type: 'allowAllRequests' },
          condition: {
            requestDomains: [clean],
            resourceTypes: ['main_frame', 'sub_frame']
          }
        },
        {
          id: baseId + 1,
          priority: 1000,
          action: { type: 'allow' },
          condition: {
            initiatorDomains: [clean]
          }
        }
      );
    });

    settings.customBlockedDomains.forEach((domain, index) => {
      const clean = normalizeDomain(domain);
      if (!clean) return;
      addRules.push({
        id: CUSTOM_BLOCK_RULE_OFFSET + index,
        priority: 500,
        action: { type: 'block' },
        condition: {
          requestDomains: [clean],
          resourceTypes: [
            'script',
            'image',
            'sub_frame',
            'xmlhttprequest',
            'media',
            'stylesheet',
            'ping',
            'other'
          ]
        }
      });
    });
  }

  await chrome.declarativeNetRequest.updateDynamicRules({
    removeRuleIds,
    addRules
  });
}

async function getTabCount(tabId) {
  const key = `tab_${tabId}`;
  const result = await chrome.storage.session.get({ [key]: 0 });
  return Number(result[key]) || 0;
}

async function updateTabBadge(tabId, count, isPaused) {
  if (typeof tabId !== 'number' || tabId < 0) return;
  try {
    if (isPaused) {
      await chrome.action.setBadgeText({ tabId, text: 'OFF' });
      await chrome.action.setBadgeBackgroundColor({ tabId, color: '#6b7280' });
      return;
    }
    const text = count > 99 ? '99+' : count > 0 ? String(count) : '';
    await chrome.action.setBadgeText({ tabId, text });
    await chrome.action.setBadgeBackgroundColor({ tabId, color: '#e65322' });
  } catch {
    // Aba pode ter sido fechada antes da atualização do badge
  }
}

async function incrementBlockCount(tabId, delta = 1) {
  if (!delta || delta <= 0) return;
  const settings = await getSettings();
  const nextTotal = settings.totalBlocked + delta;
  await chrome.storage.local.set({ totalBlocked: nextTotal });

  if (typeof tabId === 'number' && tabId >= 0) {
    const key = `tab_${tabId}`;
    const current = await getTabCount(tabId);
    const nextTab = current + delta;
    await chrome.storage.session.set({ [key]: nextTab });
    await updateTabBadge(tabId, nextTab, !settings.enabled);
  }
}

async function refreshTabBadge(tabId, url) {
  if (typeof tabId !== 'number' || tabId < 0) return;
  const settings = await getSettings();
  const hostname = getHostnameFromUrl(url);
  const isWhitelisted = Boolean(hostname && settings.whitelistedDomains.includes(hostname));
  const isPaused = !settings.enabled || isWhitelisted;
  const count = await getTabCount(tabId);
  await updateTabBadge(tabId, count, isPaused);
}

// Registro síncrono de todos os listeners no nível superior (exigência MV3)

chrome.runtime.onInstalled.addListener(async () => {
  try {
    const settings = await getSettings();
    await chrome.storage.local.set(settings);
    await syncRulesWithBrowser(settings);
  } catch (err) {
    console.error('[Escudo AdBlock] Erro ao inicializar extensão:', err);
  }
});

chrome.runtime.onStartup.addListener(async () => {
  try {
    const settings = await getSettings();
    await syncRulesWithBrowser(settings);
  } catch (err) {
    console.error('[Escudo AdBlock] Erro no startup:', err);
  }
});

chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  try {
    if (changeInfo.status === 'loading') {
      await chrome.storage.session.set({ [`tab_${tabId}`]: 0 });
      await refreshTabBadge(tabId, changeInfo.url || tab?.url || '');
    } else if (changeInfo.status === 'complete') {
      await refreshTabBadge(tabId, tab?.url || '');
    }
  } catch (err) {
    console.error('[Escudo AdBlock] Erro em tabs.onUpdated:', err);
  }
});

chrome.tabs.onRemoved.addListener(async (tabId) => {
  try {
    await chrome.storage.session.remove(`tab_${tabId}`);
  } catch {
    // Ignorar falha de limpeza em aba removida
  }
});

chrome.tabs.onActivated.addListener(async ({ tabId }) => {
  try {
    const tab = await chrome.tabs.get(tabId);
    await refreshTabBadge(tabId, tab?.url || '');
  } catch {
    // Aba pode não estar mais disponível
  }
});

// Conta bloqueios de rede do declarativeNetRequest (ativo em modo desenvolvedor/unpacked)
if (chrome.declarativeNetRequest.onRuleMatchedDebug) {
  chrome.declarativeNetRequest.onRuleMatchedDebug.addListener(async (info) => {
    try {
      const ruleId = info?.rule?.ruleId;
      // Ignora regras de whitelist (allow/allowAllRequests)
      if (typeof ruleId === 'number' && ruleId >= WHITELIST_RULE_OFFSET && ruleId < CUSTOM_BLOCK_RULE_OFFSET) {
        return;
      }
      const tabId = info?.request?.tabId;
      await incrementBlockCount(tabId, 1);
    } catch (err) {
      console.error('[Escudo AdBlock] Erro ao contabilizar regra DNR:', err);
    }
  });
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  (async () => {
    try {
      switch (message?.type) {
        case 'GET_POPUP_STATE': {
          const settings = await getSettings();
          const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
          const hostname = getHostnameFromUrl(activeTab?.url || '');
          const tabBlocked = activeTab?.id ? await getTabCount(activeTab.id) : 0;
          const isSiteWhitelisted = Boolean(hostname && settings.whitelistedDomains.includes(hostname));
          sendResponse({
            ok: true,
            settings,
            tabId: activeTab?.id ?? null,
            hostname,
            tabBlocked,
            isSiteWhitelisted
          });
          return;
        }

        case 'UPDATE_SETTINGS': {
          const current = await getSettings();
          const next = {
            ...current,
            enabled: typeof message.enabled === 'boolean' ? message.enabled : current.enabled,
            layers: {
              ...current.layers,
              ...(message.layers || {})
            }
          };
          await chrome.storage.local.set(next);
          await syncRulesWithBrowser(next);

          const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
          if (activeTab?.id) {
            await refreshTabBadge(activeTab.id, activeTab.url || '');
          }
          sendResponse({ ok: true, settings: next });
          return;
        }

        case 'TOGGLE_SITE_WHITELIST': {
          const clean = normalizeDomain(message.hostname);
          if (!clean) {
            sendResponse({ ok: false, error: 'Domínio inválido.' });
            return;
          }
          const current = await getSettings();
          const exists = current.whitelistedDomains.includes(clean);
          const whitelistedDomains = exists
            ? current.whitelistedDomains.filter((d) => d !== clean)
            : [...current.whitelistedDomains, clean];

          const next = { ...current, whitelistedDomains };
          await chrome.storage.local.set({ whitelistedDomains });
          await syncRulesWithBrowser(next);

          if (typeof message.tabId === 'number') {
            await refreshTabBadge(message.tabId, `https://${clean}/`);
          }
          sendResponse({ ok: true, isSiteWhitelisted: !exists, settings: next });
          return;
        }

        case 'ADD_CUSTOM_DOMAIN': {
          const clean = normalizeDomain(message.domain);
          if (!clean) {
            sendResponse({ ok: false, error: 'Informe um domínio válido (ex: anuncios.site.com).' });
            return;
          }
          const current = await getSettings();
          if (current.customBlockedDomains.includes(clean)) {
            sendResponse({ ok: false, error: 'Este domínio já está bloqueado.' });
            return;
          }
          const customBlockedDomains = [...current.customBlockedDomains, clean];
          const next = { ...current, customBlockedDomains };
          await chrome.storage.local.set({ customBlockedDomains });
          await syncRulesWithBrowser(next);
          sendResponse({ ok: true, settings: next });
          return;
        }

        case 'REMOVE_CUSTOM_DOMAIN': {
          const clean = normalizeDomain(message.domain);
          const current = await getSettings();
          const customBlockedDomains = current.customBlockedDomains.filter((d) => d !== clean);
          const next = { ...current, customBlockedDomains };
          await chrome.storage.local.set({ customBlockedDomains });
          await syncRulesWithBrowser(next);
          sendResponse({ ok: true, settings: next });
          return;
        }

        case 'REPORT_BLOCKS': {
          const count = Math.min(Math.max(Number(message.count) || 0, 0), 50);
          const tabId = sender?.tab?.id;
          if (count > 0) {
            await incrementBlockCount(tabId, count);
          }
          sendResponse({ ok: true });
          return;
        }

        default:
          sendResponse({ ok: false, error: 'Mensagem desconhecida.' });
      }
    } catch (err) {
      console.error('[Escudo AdBlock] Erro ao processar mensagem:', err);
      sendResponse({ ok: false, error: err?.message || 'Erro interno.' });
    }
  })();

  return true;
});
