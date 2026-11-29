// Lógica do popup do Escudo AdBlock (Manifest V3 — sem scripts inline e 100% async/await)

const ui = {
  globalToggle: document.getElementById('globalToggle'),
  siteHost: document.getElementById('siteHost'),
  siteToggleBtn: document.getElementById('siteToggleBtn'),
  tabBlockedCount: document.getElementById('tabBlockedCount'),
  totalBlockedCount: document.getElementById('totalBlockedCount'),
  reloadBanner: document.getElementById('reloadBanner'),
  reloadTabBtn: document.getElementById('reloadTabBtn'),
  layerAds: document.getElementById('layerAds'),
  layerYoutube: document.getElementById('layerYoutube'),
  layerClickbait: document.getElementById('layerClickbait'),
  layerTrackers: document.getElementById('layerTrackers'),
  customDomainForm: document.getElementById('customDomainForm'),
  customDomainInput: document.getElementById('customDomainInput'),
  formFeedback: document.getElementById('formFeedback'),
  customDomainsList: document.getElementById('customDomainsList'),
  whitelistedDomainsList: document.getElementById('whitelistedDomainsList')
};

let currentState = {
  tabId: null,
  hostname: '',
  isSiteWhitelisted: false,
  settings: null
};

function formatCount(value) {
  return Number(value || 0).toLocaleString('pt-BR');
}

function showReloadPrompt() {
  if (currentState.tabId && currentState.hostname) {
    ui.reloadBanner.hidden = false;
  }
}

function setFeedback(text, kind = '') {
  ui.formFeedback.textContent = text;
  ui.formFeedback.className = 'feedback-msg';
  if (kind === 'error') ui.formFeedback.classList.add('is-error');
  if (kind === 'ok') ui.formFeedback.classList.add('is-ok');
}

function renderChipList(container, items, emptyText, onRemove) {
  container.textContent = '';
  if (!items || items.length === 0) {
    const empty = document.createElement('li');
    empty.className = 'chip-empty';
    empty.textContent = emptyText;
    container.appendChild(empty);
    return;
  }

  for (const domain of items) {
    const li = document.createElement('li');
    li.className = 'chip';

    const span = document.createElement('span');
    span.textContent = domain;

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'chip-remove';
    btn.textContent = '×';
    btn.setAttribute('aria-label', `Remover ${domain}`);
    btn.addEventListener('click', () => onRemove(domain));

    li.append(span, btn);
    container.appendChild(li);
  }
}

function renderState() {
  const { settings, hostname, isSiteWhitelisted, tabBlocked } = currentState;
  if (!settings) return;

  ui.globalToggle.checked = settings.enabled;
  ui.tabBlockedCount.textContent = formatCount(tabBlocked);
  ui.totalBlockedCount.textContent = formatCount(settings.totalBlocked);

  const layersDisabled = !settings.enabled;
  ui.layerAds.checked = settings.layers.ads_network;
  ui.layerYoutube.checked = settings.layers.youtube_ads;
  ui.layerClickbait.checked = settings.layers.native_clickbait;
  ui.layerTrackers.checked = settings.layers.trackers;

  ui.layerAds.disabled = layersDisabled;
  ui.layerYoutube.disabled = layersDisabled;
  ui.layerClickbait.disabled = layersDisabled;
  ui.layerTrackers.disabled = layersDisabled;

  if (!hostname) {
    ui.siteHost.textContent = 'Página interna do Chrome';
    ui.siteToggleBtn.disabled = true;
    ui.siteToggleBtn.textContent = 'Não aplicável';
    ui.siteToggleBtn.classList.add('is-paused');
  } else {
    ui.siteHost.textContent = hostname;
    ui.siteToggleBtn.disabled = !settings.enabled;
    if (!settings.enabled || isSiteWhitelisted) {
      ui.siteToggleBtn.textContent = 'Pausado aqui';
      ui.siteToggleBtn.classList.add('is-paused');
    } else {
      ui.siteToggleBtn.textContent = 'Escudo ativo';
      ui.siteToggleBtn.classList.remove('is-paused');
    }
  }

  renderChipList(
    ui.customDomainsList,
    settings.customBlockedDomains,
    'Nenhum domínio extra adicionado.',
    handleRemoveCustomDomain
  );

  renderChipList(
    ui.whitelistedDomainsList,
    settings.whitelistedDomains,
    'Nenhum site pausado.',
    handleRemoveWhitelistedSite
  );
}

async function refreshPopup() {
  try {
    const response = await chrome.runtime.sendMessage({ type: 'GET_POPUP_STATE' });
    if (!response?.ok) return;
    currentState = {
      tabId: response.tabId,
      hostname: response.hostname,
      isSiteWhitelisted: response.isSiteWhitelisted,
      tabBlocked: response.tabBlocked,
      settings: response.settings
    };
    renderState();
  } catch (err) {
    console.error('[Escudo AdBlock] Erro ao carregar popup:', err);
    ui.siteHost.textContent = 'Erro ao carregar estado';
  }
}

async function updateSettings(patch) {
  try {
    const response = await chrome.runtime.sendMessage({
      type: 'UPDATE_SETTINGS',
      ...patch
    });
    if (response?.ok) {
      currentState.settings = response.settings;
      renderState();
      showReloadPrompt();
    }
  } catch (err) {
    console.error('[Escudo AdBlock] Erro ao salvar configurações:', err);
  }
}

async function handleToggleCurrentSite() {
  if (!currentState.hostname) return;
  try {
    const response = await chrome.runtime.sendMessage({
      type: 'TOGGLE_SITE_WHITELIST',
      hostname: currentState.hostname,
      tabId: currentState.tabId
    });
    if (response?.ok) {
      currentState.isSiteWhitelisted = response.isSiteWhitelisted;
      currentState.settings = response.settings;
      renderState();
      showReloadPrompt();
    }
  } catch (err) {
    console.error('[Escudo AdBlock] Erro ao alternar site:', err);
  }
}

async function handleRemoveWhitelistedSite(domain) {
  try {
    const response = await chrome.runtime.sendMessage({
      type: 'TOGGLE_SITE_WHITELIST',
      hostname: domain,
      tabId: domain === currentState.hostname ? currentState.tabId : null
    });
    if (response?.ok) {
      currentState.settings = response.settings;
      if (domain === currentState.hostname) {
        currentState.isSiteWhitelisted = false;
      }
      renderState();
      showReloadPrompt();
    }
  } catch (err) {
    console.error('[Escudo AdBlock] Erro ao remover site da whitelist:', err);
  }
}

async function handleRemoveCustomDomain(domain) {
  try {
    const response = await chrome.runtime.sendMessage({
      type: 'REMOVE_CUSTOM_DOMAIN',
      domain
    });
    if (response?.ok) {
      currentState.settings = response.settings;
      renderState();
      setFeedback(`Removido: ${domain}`, 'ok');
      showReloadPrompt();
    }
  } catch (err) {
    console.error('[Escudo AdBlock] Erro ao remover domínio:', err);
  }
}

ui.globalToggle.addEventListener('change', async () => {
  await updateSettings({ enabled: ui.globalToggle.checked });
});

ui.layerAds.addEventListener('change', async () => {
  await updateSettings({ layers: { ads_network: ui.layerAds.checked } });
});

ui.layerYoutube.addEventListener('change', async () => {
  await updateSettings({ layers: { youtube_ads: ui.layerYoutube.checked } });
});

ui.layerClickbait.addEventListener('change', async () => {
  await updateSettings({ layers: { native_clickbait: ui.layerClickbait.checked } });
});

ui.layerTrackers.addEventListener('change', async () => {
  await updateSettings({ layers: { trackers: ui.layerTrackers.checked } });
});

ui.siteToggleBtn.addEventListener('click', handleToggleCurrentSite);

ui.reloadTabBtn.addEventListener('click', async () => {
  if (!currentState.tabId) return;
  try {
    await chrome.tabs.reload(currentState.tabId);
    window.close();
  } catch (err) {
    console.error('[Escudo AdBlock] Erro ao recarregar aba:', err);
  }
});

ui.customDomainForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const domain = ui.customDomainInput.value.trim();
  if (!domain) {
    setFeedback('Digite um domínio para bloquear.', 'error');
    return;
  }

  try {
    const response = await chrome.runtime.sendMessage({
      type: 'ADD_CUSTOM_DOMAIN',
      domain
    });
    if (!response?.ok) {
      setFeedback(response?.error || 'Não foi possível adicionar.', 'error');
      return;
    }
    ui.customDomainInput.value = '';
    currentState.settings = response.settings;
    renderState();
    setFeedback(`Bloqueado: ${domain}`, 'ok');
    showReloadPrompt();
  } catch (err) {
    console.error('[Escudo AdBlock] Erro ao adicionar domínio:', err);
    setFeedback('Erro ao salvar domínio.', 'error');
  }
});

document.addEventListener('DOMContentLoaded', refreshPopup);
