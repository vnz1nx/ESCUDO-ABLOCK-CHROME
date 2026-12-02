# Escudo AdBlock (Chrome Manifest V3)

Extensão bloqueadora de anúncios inspirada no **Brave Shields**, feita em **Manifest V3** (sem dependências externas), compatível com **Google Chrome no Ubuntu e no Windows** (além de Edge e outros navegadores Chromium).

## O que ela bloqueia

1. **Anúncios e Banners (`rules/ads-network.json` + `content/cosmetic-blocker.*`):**
   - Bloqueio de rede nativo (`declarativeNetRequest`) contra DoubleClick, Google Ads, Criteo, AdRoll, PubMatic, PropellerAds, PopAds, Adsterra e outras redes.
   - Remoção visual de espaços vazios, banners laterais e anúncios fixos.
2. **YouTube e YouTube Music (`rules/youtube-ads.json` + `content/youtube-*`):**
   - Limpeza de metadados de anúncios (`adPlacements`, `playerAds`, `adSlots`) antes de o player carregar a propaganda.
   - Bloqueio de endpoints publicitários de `youtube.com` e `music.youtube.com`.
   - Ocultação cosmética de anúncios no feed/barra lateral e fallback de pulo automático caso algum anúncio passe no player.
3. **Anúncios ao redor de sites e redirecionamentos (`rules/native-clickbait.json` + `content/popup-guard.js`):**
   - Bloqueia redes de widgets patrocinados/clickbait que levam para outros sites (Taboola, Outbrain, MGID, Revcontent, ZergNet, Teads, AdNow, etc.).
   - Neutraliza camadas transparentes de sequestro de clique (*click-hijack overlays*) e bloqueia `window.open` de pop-unders/redirecionamentos publicitários.
4. **Rastreadores (`rules/trackers.json`):**
   - Bloqueia pixels e scripts comuns de rastreamento de terceiros (alternável no popup).

---

## Como instalar no Chrome (Ubuntu ou Windows)

1. Abra o Google Chrome e digite na barra de endereços:
   ```text
   chrome://extensions
   ```
2. Ative a opção **Modo do desenvolvedor** (canto superior direito).
3. Clique em **Carregar sem compactação** (*Load unpacked*).
4. Selecione a pasta `escudo-adblock` (a pasta que contém o arquivo `manifest.json`).
5. Fixe o ícone do **Escudo AdBlock** na barra de extensões para pausar/ativar por site ou alternar camadas.

### Para levar ao Windows
- Copie a pasta `escudo-adblock` (ou o arquivo `escudo-adblock-v1.0.0.zip` extraído) para o PC com Windows e siga os mesmos 5 passos acima no Chrome do Windows.

---

## Estrutura de arquivos

- `manifest.json` — Configuração Manifest V3, permissões, rulesets e content scripts.
- `background/service-worker.js` — Sincronização de regras estáticas/dinâmicas, whitelist e contadores no badge.
- `rules/` — Regras `declarativeNetRequest` divididas por camada.
- `content/` — Scripts e CSS para YouTube/YT Music, filtros cosméticos e guarda contra pop-ups/redirecionamentos.
- `popup/` — Interface estilo Brave Shields (tema claro/escuro automático).
- `icons/` — Ícones PNG (`16×16`, `48×48`, `128×128`) gerados por `scripts/generate-icons.mjs`.

---

## Propriedade Intelectual e Direitos Autorais

**Copyright © 2026 Marcos Vinicius Goncalves Piedade (vnz1nxz). Todos os direitos reservados.**

Todo o código-fonte, arquitetura, design, interface e ativos originais deste projeto são de propriedade intelectual exclusiva de **Marcos Vinicius Goncalves Piedade (vnz1nxz)**. É proibida a cópia, redistribuição, modificação ou uso comercial/não comercial por terceiros sem autorização prévia e por escrito do titular. Consulte o arquivo [LICENSE](./LICENSE) para os termos completos.
