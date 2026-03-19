'use strict';
function $(id){return document.getElementById(id);}
function msg(action,data){
  data=data||{};
  return new Promise(function(resolve){
    try{
      chrome.runtime.sendMessage(Object.assign({action:action},data),function(r){
        if(chrome.runtime.lastError) return resolve(null);
        resolve(r);
      });
    }catch(e){resolve(null);}
  });
}
function toast(t,type,ms){
  type=type||'ok'; ms=ms||2500;
  var el=$('toast');
  el.textContent=t; el.className='show '+type;
  setTimeout(function(){el.className='';},ms);
}
var cfg=null, curMode='localhost';
var CHAINS={1:'Ethereum',56:'BNB Chain',137:'Polygon',42161:'Arbitrum',10:'Optimism',8453:'Base',43114:'Avalanche',250:'Fantom'};

function switchTab(tab){
  ['status','config'].forEach(function(t){
    $('screen-'+t).classList.toggle('on',t===tab);
    $('tab-'+t).classList.toggle('on',t===tab);
  });
  if(tab==='config') renderConfig();
}

function setMode(m){
  curMode=m;
  $('btnModeLocal').classList.toggle('on',m==='localhost');
  $('btnModeVps').classList.toggle('on',m==='vps');
  $('vpsSection').style.display=m==='vps'?'block':'none';
}

async function renderStatus(){
  var res=await Promise.all([msg('getStatus'),msg('getConfig')]);
  var st=res[0]||{connected:false}; cfg=res[1];
  var ok=st.connected;
  var conn=$('scConn');
  conn.classList.toggle('gn',ok); conn.classList.toggle('rd',!ok);
  $('sDot').className='dot '+(ok?'on':'off');
  $('sStatusTxt').textContent=ok?'ONLINE — BOT AKTIF':'OFFLINE — BOT TIDAK TERDETEKSI';
  $('sStatus').className='sc-val '+(ok?'ok':'er');
  $('sMode').textContent=cfg&&cfg.mode==='vps'?'VPS / REMOTE':'LOCALHOST';
  $('sPort').textContent=cfg?cfg.activePort:8545;
  var host=(cfg&&cfg.mode==='vps'&&cfg.vpsHost)?cfg.vpsHost:'127.0.0.1';
  var port=cfg?cfg.activePort:8545;
  $('sUrl').textContent='http://'+host+':'+port;
  $('sUrl').className='sc-val '+(ok?'ok':'dm');
  if(st.chainId){
    var dec=parseInt(st.chainId,16);
    $('sChain').textContent=dec; $('sChain').className='sc-val or';
    $('sNet').textContent=CHAINS[dec]||('Chain '+dec); $('sNet').className='sc-val or';
  } else {
    $('sChain').textContent='—'; $('sChain').className='sc-val dm';
    $('sNet').textContent='—'; $('sNet').className='sc-val dm';
  }
  if(st.address){
    var a=st.address;
    $('sWallet').textContent=a.slice(0,10)+'...'+a.slice(-8);
    $('sWallet').className='sc-val ok';
  } else {
    $('sWallet').textContent=ok?'Wallet belum dipilih':'Bot offline';
    $('sWallet').className='sc-val dm';
  }
}

async function renderConfig(){
  if(!cfg) cfg=await msg('getConfig');
  if(!cfg) return;
  setMode(cfg.mode||'localhost');
  $('inputVpsHost').value=cfg.vpsHost||'';
  renderPortList();
}

function renderPortList(){
  if(!cfg) return;
  var list=$('portList'); list.innerHTML='';
  (cfg.ports||[]).forEach(function(p){
    var el=document.createElement('div');
    el.className='pi'+(p.port===cfg.activePort?' sel':'');
    el.dataset.port=p.port;
    var isActive=p.port===cfg.activePort;
    var rightHtml=p.isPermanent
      ?'<span class="pi-perm">PERM</span>'
      :'<button class="pi-del" data-del="'+p.port+'">X DEL</button>';
    el.innerHTML='<div class="pi-l"><div class="pi-n">'+p.port+'</div>'
      +'<div class="pi-m"><div class="pi-label">'+p.label+'</div>'
      +'<div class="pi-tag">'+(isActive?'AKTIF':'tersedia')+'</div></div></div>'
      +'<div class="pi-r">'+(isActive?'<span class="pi-adot"></span>':'')+rightHtml+'</div>';
    el.addEventListener('click',function(e){
      if(e.target.classList.contains('pi-del')||e.target.dataset.del) return;
      cfg.activePort=p.port; renderPortList();
      toast('Port '+p.port+' dipilih','ok',1500);
    });
    list.appendChild(el);
  });
  list.querySelectorAll('.pi-del').forEach(function(btn){
    btn.addEventListener('click',async function(e){
      e.stopPropagation();
      var port=parseInt(btn.dataset.del);
      var r=await msg('removePort',{port:port});
      if(r&&r.ok){ cfg=await msg('getConfig'); renderPortList(); toast('Port '+port+' dihapus','ok'); }
      else toast((r&&r.msg)||'Gagal hapus','err');
    });
  });
}

async function init(){ await renderStatus(); }

document.addEventListener('DOMContentLoaded',function(){
  $('tab-status').addEventListener('click',function(){switchTab('status');});
  $('tab-config').addEventListener('click',function(){switchTab('config');});
  $('btnModeLocal').addEventListener('click',function(){setMode('localhost');});
  $('btnModeVps').addEventListener('click',function(){setMode('vps');});

  $('btnRefresh').addEventListener('click',async function(){
    $('btnRefresh').disabled=true; $('btnRefresh').textContent='CHECKING...';
    cfg=await msg('getConfig');
    var st=await msg('checkBot');
    await renderStatus();
    $('btnRefresh').disabled=false; $('btnRefresh').textContent='REFRESH STATUS';
    if(st&&st.connected) toast('Bot terdeteksi!','ok');
    else toast('Bot tidak merespons','err');
  });

  $('btnAddPort').addEventListener('click',async function(){
    var pv=$('inputNewPort').value.trim();
    var lv=$('inputNewLabel').value.trim();
    if(!pv){toast('Masukkan nomor port','err');return;}
    var r=await msg('addPort',{port:parseInt(pv),label:lv||('Port '+pv+' (Custom)')});
    if(r&&r.ok){ cfg=await msg('getConfig'); renderPortList(); $('inputNewPort').value=''; $('inputNewLabel').value=''; toast('Port '+pv+' ditambahkan!','ok'); }
    else toast((r&&r.msg)||'Gagal','err');
  });

  $('inputNewPort').addEventListener('keydown',function(e){if(e.key==='Enter') $('btnAddPort').click();});

  $('btnSave').addEventListener('click',async function(){
    var vps=$('inputVpsHost').value.trim();
    if(curMode==='vps'&&!vps){toast('Masukkan IP/Host VPS dulu','err');return;}
    var nc=Object.assign({},cfg,{mode:curMode,vpsHost:vps,activePort:cfg?cfg.activePort:8545,ports:cfg?cfg.ports:[]});
    var r=await msg('saveConfig',{config:nc});
    if(r&&r.ok){ cfg=await msg('getConfig'); toast('Config tersimpan!','ok'); await renderStatus(); }
    else toast('Gagal simpan','err');
  });

  $('btnTest').addEventListener('click',async function(){
    $('btnTest').disabled=true; $('btnTest').textContent='TESTING...';
    var vps=$('inputVpsHost').value.trim();
    var nc=Object.assign({},cfg,{mode:curMode,vpsHost:vps,activePort:cfg?cfg.activePort:8545});
    await msg('saveConfig',{config:nc});
    var st=await msg('checkBot');
    $('btnTest').disabled=false; $('btnTest').textContent='TEST KONEKSI';
    if(st&&st.connected){ var dec=st.chainId?parseInt(st.chainId,16):null; toast('Terhubung! Chain: '+(CHAINS[dec]||dec||'?'),'ok',3500); }
    else toast('Gagal: '+(st&&st.error?st.error:'Bot tidak merespons'),'err',3500);
  });

  var ar=setInterval(renderStatus,5000);
  window.addEventListener('unload',function(){clearInterval(ar);});
  init();
});
