'use strict';
const KEY_CONFIG = 'fastarx_bot_config';
const KEY_STATUS = 'fastarx_bot_status';
const DEFAULT_CONFIG = {
  mode: 'localhost', vpsHost: '', activePort: 8545,
  ports: [
    { port: 8545, label: 'Port 8545 (Default)', isPermanent: true },
    { port: 8546, label: 'Port 8546 (Default)', isPermanent: true }
  ]
};
function sGet(key) { return new Promise(r => chrome.storage.local.get(key, d => r(d[key]))); }
function sSet(key, val) { return new Promise(r => chrome.storage.local.set({[key]: val}, r)); }

async function loadConfig() {
  const s = await sGet(KEY_CONFIG);
  if (!s) return {...DEFAULT_CONFIG};
  const ports = s.ports || [];
  if (!ports.find(p=>p.port===8545)) ports.unshift({port:8545,label:'Port 8545 (Default)',isPermanent:true});
  if (!ports.find(p=>p.port===8546)) ports.splice(1,0,{port:8546,label:'Port 8546 (Default)',isPermanent:true});
  return {...DEFAULT_CONFIG, ...s, ports};
}

function buildUrl(cfg, port) {
  const host = cfg.mode==='vps' && cfg.vpsHost ? cfg.vpsHost : '127.0.0.1';
  return `http://${host}:${port||cfg.activePort||8545}`;
}

async function fetchRpc(method, params, url) {
  const ctrl = new AbortController();
  const t = setTimeout(()=>ctrl.abort(), 5000);
  try {
    const r = await fetch(url, {
      method:'POST', signal: ctrl.signal,
      headers:{'Content-Type':'application/json'},
      body: JSON.stringify({jsonrpc:'2.0',id:1,method,params})
    });
    clearTimeout(t);
    const d = await r.json();
    if (d.error) throw new Error(d.error.message);
    return d.result;
  } catch(e) { clearTimeout(t); throw e; }
}

async function checkBot(cfg) {
  const url = buildUrl(cfg);
  try {
    const [accounts, chainId] = await Promise.all([
      fetchRpc('eth_accounts',[],url),
      fetchRpc('eth_chainId',[],url)
    ]);
    const chainDec = chainId ? parseInt(chainId,16) : null;
    const status = { connected:true, address:accounts?.[0]||null, chainId, chainDec, rpcUrl:url, ts:Date.now() };
    await sSet(KEY_STATUS, status);
    return status;
  } catch(e) {
    const status = { connected:false, error:e.message, rpcUrl:url, ts:Date.now() };
    await sSet(KEY_STATUS, status);
    return status;
  }
}

chrome.runtime.onMessage.addListener((msg, _, sendResponse) => {
  (async () => {
    const cfg = await loadConfig();
    switch(msg.action) {
      case 'getConfig': return cfg;
      case 'getStatus': return (await sGet(KEY_STATUS)) || {connected:false};
      case 'checkBot':  return await checkBot(cfg);
      case 'rpcRequest': {
        const url = buildUrl(cfg);
        try { return {result: await fetchRpc(msg.method, msg.params||[], url)}; }
        catch(e) { return {error:{code:-32603,message:e.message}}; }
      }
      case 'saveConfig': {
        const nc = msg.config;
        const perms = [
          {port:8545,label:'Port 8545 (Default)',isPermanent:true},
          {port:8546,label:'Port 8546 (Default)',isPermanent:true}
        ];
        const custom = (nc.ports||[]).filter(p=>!p.isPermanent);
        nc.ports = [...perms, ...custom];
        await sSet(KEY_CONFIG, nc);
        return {ok:true};
      }
      case 'addPort': {
        const n = parseInt(msg.port);
        if (isNaN(n)||n<1024||n>65535) return {ok:false,msg:'Port tidak valid (1024–65535)'};
        if (cfg.ports.find(p=>p.port===n)) return {ok:false,msg:`Port ${n} sudah ada`};
        cfg.ports.push({port:n, label:msg.label||`Port ${n} (Custom)`, isPermanent:false});
        await sSet(KEY_CONFIG, cfg);
        return {ok:true};
      }
      case 'removePort': {
        const n = parseInt(msg.port);
        const e = cfg.ports.find(p=>p.port===n);
        if (!e) return {ok:false,msg:'Port tidak ditemukan'};
        if (e.isPermanent) return {ok:false,msg:`Port ${n} adalah port permanen`};
        cfg.ports = cfg.ports.filter(p=>p.port!==n);
        if (cfg.activePort===n) cfg.activePort=8545;
        await sSet(KEY_CONFIG, cfg);
        return {ok:true};
      }
      case 'setActivePort': {
        const n = parseInt(msg.port);
        if (!cfg.ports.find(p=>p.port===n)) return {ok:false,msg:'Port tidak ada'};
        cfg.activePort = n;
        await sSet(KEY_CONFIG, cfg);
        return {ok:true};
      }
      default: return {error:'Unknown action'};
    }
  })().then(sendResponse).catch(e=>sendResponse({error:e.message}));
  return true;
});

chrome.runtime.onInstalled.addListener(async()=>{
  if (!await sGet(KEY_CONFIG)) await sSet(KEY_CONFIG, {...DEFAULT_CONFIG});
  console.log('[FA STARX v4] installed');
});
