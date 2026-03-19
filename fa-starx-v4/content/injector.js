/**
 * FA STARX - Content Script (injector.js)
 * FIX:
 * - Inject provider SEBELUM halaman load (world: MAIN tidak perlu, cukup script inject)
 * - Bridge RPC messages dengan error handling lebih robust
 * - Relay events background → page
 */

const FASTARX_CHANNEL = 'fastarx_rpc_v4';

// ─── 1. Inject provider ke page context ────────────────────────────────────
(function injectProvider() {
  const script = document.createElement('script');
  script.src = chrome.runtime.getURL('content/ethereum-provider.js');
  // Inject sebelum DOMContentLoaded
  (document.head || document.documentElement).insertBefore(script, (document.head || document.documentElement).firstChild);
  script.onload = () => script.remove();
})();

// ─── 2. Bridge: Page → Background ──────────────────────────────────────────
window.addEventListener('message', async (event) => {
  if (event.source !== window) return;
  if (!event.data || event.data.channel !== FASTARX_CHANNEL) return;

  const { id, method, params } = event.data;

  try {
    const response = await chrome.runtime.sendMessage({
      action: 'rpcRequest',
      id,
      method,
      params,
      origin: window.location.origin
    });

    if (!response) {
      window.postMessage({
        channel: FASTARX_CHANNEL + '_response',
        id,
        error: { code: -32603, message: 'Extension: no response from background' }
      }, '*');
      return;
    }

    // FIX: handle needsApproval / needsPopupSigning
    if (response.needsApproval) {
      window.postMessage({
        channel: FASTARX_CHANNEL + '_response',
        id,
        error: { code: 4001, message: 'FA STARX: Buka extension dan approve transaksi terlebih dahulu.' }
      }, '*');
      return;
    }

    window.postMessage({
      channel: FASTARX_CHANNEL + '_response',
      id,
      result: response.result,
      error: response.error
    }, '*');

  } catch (err) {
    window.postMessage({
      channel: FASTARX_CHANNEL + '_response',
      id,
      error: { code: -32603, message: err.message || 'Extension error' }
    }, '*');
  }
});

// ─── 3. Relay events background → page ─────────────────────────────────────
chrome.runtime.onMessage.addListener((message) => {
  if (message.type === 'PROVIDER_EVENT') {
    window.postMessage({
      channel: FASTARX_CHANNEL + '_event',
      event: message.event,
      data: message.data
    }, '*');
  }
});

console.log('[FA STARX] Content script ready:', window.location.origin);
