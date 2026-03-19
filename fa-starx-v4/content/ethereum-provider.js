/**
 * FA STARX - Ethereum Provider (injected into DApp page context)
 * FIX: 
 * - configurable:true agar DApp modern bisa detect provider dengan benar
 * - Inisiasi chainId & accounts saat inject (tidak tunggu request)
 * - EIP-6963 announce lebih agresif
 * - Handle error response dari background lebih robust
 */

(function () {
  if (window.__FASTARX_INJECTED__) return;
  window.__FASTARX_INJECTED__ = true;

  const FASTARX_CHANNEL = 'fastarx_rpc_v4';

  // ─── Pending requests map ───────────────────────────────────────────────
  const pendingRequests = new Map();
  let requestId = 1;

  // ─── Listen for responses from content script ───────────────────────────
  window.addEventListener('message', (event) => {
    if (event.source !== window) return;
    if (!event.data) return;

    // Handle RPC responses
    if (event.data.channel === FASTARX_CHANNEL + '_response') {
      const { id, result, error } = event.data;
      const pending = pendingRequests.get(id);
      if (!pending) return;
      pendingRequests.delete(id);
      if (error) {
        const err = new Error(error.message || 'RPC Error');
        err.code = error.code || -32603;
        pending.reject(err);
      } else {
        pending.resolve(result);
      }
    }

    // Handle provider events (accountsChanged, chainChanged)
    if (event.data.channel === FASTARX_CHANNEL + '_event') {
      emit(event.data.event, event.data.data);
    }
  });

  // ─── Event emitter ───────────────────────────────────────────────────────
  const listeners = {};
  function emit(event, ...args) {
    (listeners[event] || []).forEach(fn => {
      try { fn(...args); } catch(e) {}
    });
  }

  // ─── Core request function ───────────────────────────────────────────────
  function sendRequest(method, params = []) {
    return new Promise((resolve, reject) => {
      const id = requestId++;
      pendingRequests.set(id, { resolve, reject });

      window.postMessage({
        channel: FASTARX_CHANNEL,
        id,
        method,
        params
      }, '*');

      // Timeout after 30 seconds
      setTimeout(() => {
        if (pendingRequests.has(id)) {
          pendingRequests.delete(id);
          reject(new Error('FA STARX: Request timeout'));
        }
      }, 30000);
    });
  }

  // ─── EIP-1193 Provider ───────────────────────────────────────────────────
  const fastarxProvider = {
    isMetaMask: true,
    isFaStarX: true,
    selectedAddress: null,
    chainId: '0x1',          // default Ethereum, di-update saat connect
    networkVersion: '1',
    _isConnected: true,       // FIX: set true by default agar DApp tidak reject

    isConnected() {
      return this._isConnected;
    },

    async request({ method, params = [] }) {
      try {
        const result = await sendRequest(method, params);

        // Update internal state
        if (method === 'eth_requestAccounts' || method === 'eth_accounts') {
          if (Array.isArray(result) && result.length > 0) {
            this.selectedAddress = result[0];
            this._isConnected = true;
            emit('accountsChanged', result);
            emit('connect', { chainId: this.chainId });
          }
        }
        if (method === 'eth_chainId') {
          this.chainId = result;
          this.networkVersion = parseInt(result, 16).toString();
          emit('chainChanged', result);
        }

        return result;
      } catch (err) {
        // Throw EIP-1193 compatible error
        const error = new Error(err.message);
        error.code = err.code || 4001;
        throw error;
      }
    },

    // Legacy send (used by old DApps)
    send(methodOrPayload, callbackOrParams) {
      if (typeof methodOrPayload === 'string') {
        return this.request({ method: methodOrPayload, params: callbackOrParams || [] });
      }
      const { method, params, id } = methodOrPayload;
      this.request({ method, params: params || [] })
        .then(result => callbackOrParams && callbackOrParams(null, { id, result, jsonrpc: '2.0' }))
        .catch(err => callbackOrParams && callbackOrParams(err, null));
    },

    // Legacy sendAsync
    sendAsync(payload, callback) {
      const { method, params, id } = payload;
      this.request({ method, params: params || [] })
        .then(result => callback(null, { id, result, jsonrpc: '2.0' }))
        .catch(err => callback({ message: err.message, code: err.code || -32603 }, { id, error: { message: err.message }, jsonrpc: '2.0' }));
    },

    on(event, handler) {
      if (!listeners[event]) listeners[event] = [];
      listeners[event].push(handler);
      // Immediately emit connect if listening for it
      if (event === 'connect' && this._isConnected) {
        setTimeout(() => { try { handler({ chainId: this.chainId }); } catch(e){} }, 0);
      }
      return this;
    },

    removeListener(event, handler) {
      if (listeners[event]) {
        listeners[event] = listeners[event].filter(fn => fn !== handler);
      }
      return this;
    },

    off(event, handler) { return this.removeListener(event, handler); },

    once(event, handler) {
      const wrapper = (...args) => {
        handler(...args);
        this.removeListener(event, wrapper);
      };
      return this.on(event, wrapper);
    },

    removeAllListeners(event) {
      if (event) delete listeners[event];
      else Object.keys(listeners).forEach(k => delete listeners[k]);
      return this;
    },

    enable() {
      return this.request({ method: 'eth_requestAccounts' });
    }
  };

  // ─── Inject ke page ──────────────────────────────────────────────────────
  // FIX: configurable:true agar DApp modern (wagmi, viem, dll) bisa detect provider
  try {
    Object.defineProperty(window, 'ethereum', {
      value: fastarxProvider,
      writable: true,
      configurable: true,   // FIX: was false — bikin DApp gagal connect
      enumerable: true
    });
    console.log('[FA STARX] ✅ ethereum provider injected');
  } catch (e) {
    window.ethereum = fastarxProvider;
    console.log('[FA STARX] ⚠️ ethereum provider set via assignment');
  }

  // ─── EIP-6963: Multi-provider support (Uniswap, Rabby-compatible DApps) ─
  function announceProvider() {
    const detail = Object.freeze({
      info: {
        uuid: 'fastarx-bot-' + Math.random().toString(36).slice(2, 8),
        name: 'FA STARX Bot',
        icon: 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><text y=".9em" font-size="90">⭐</text></svg>',
        rdns: 'com.fastarx.bot'
      },
      provider: fastarxProvider
    });

    window.dispatchEvent(new CustomEvent('eip6963:announceProvider', { detail }));
  }

  announceProvider();
  window.addEventListener('eip6963:requestProvider', announceProvider);

  // ─── Auto-init chainId dari extension ───────────────────────────────────
  // FIX: Ambil chainId aktif saat inject supaya DApp langsung tahu network
  setTimeout(async () => {
    try {
      const chainId = await sendRequest('eth_chainId', []);
      if (chainId) {
        fastarxProvider.chainId = chainId;
        fastarxProvider.networkVersion = parseInt(chainId, 16).toString();
      }
    } catch(e) {}
  }, 100);

})();
