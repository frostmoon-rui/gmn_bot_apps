const {app,BrowserWindow,Menu,session,dialog,screen,shell}=require("electron");
const fs=require("node:fs");
const path=require("node:path");
const {pathToFileURL}=require("node:url");

const start=pathToFileURL(path.join(__dirname,"index.html")).href;
const MIN_WIDTH=380,MIN_HEIGHT=520,DEFAULT_WIDTH=1190,DEFAULT_HEIGHT=820,LOAD_TIMEOUT_MS=15000;
const oct="(?:25[0-5]|2[0-4]\\d|1\\d\\d|[1-9]?\\d)";
const lanRe=new RegExp("^(?:localhost|(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\\.)+(?:localhost|local)|\\[::1\\]|(?:10|127)(?:\\."+oct+"){3}|192\\.168(?:\\."+oct+"){2}|172\\.(?:1[6-9]|2\\d|3[01])(?:\\."+oct+"){2})$");

function initialPanel(u){
 const privateHost=lanRe.test(u.hostname);
 return u.port!=="0" && u.hostname!=="launcher.invalid" && u.href===u.origin+"/" &&
   (u.protocol==="https:" || (u.protocol==="http:" && privateHost));
}

function isSafeExternalHttps(rawUrl){
 if(typeof rawUrl!=="string" || !rawUrl || rawUrl.length>2048 || /[\x00-\x1f\x7f\s]/.test(rawUrl))return false;
 try{
  const u=new URL(rawUrl);
  return u.protocol==="https:" && !u.username && !u.password && u.port!=="0" &&
    Boolean(u.hostname) && u.hostname!=="launcher.invalid";
 }catch{return false;}
}

function escapeHtml(value){
 return String(value??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
}

function resolveShortcutAction(input,{origin:activeOrigin,showingError:onError}={}) {
 if(!input || input.type!=="keyDown")return null;
 if(input.key==="F5" && activeOrigin)return onError?"retry":"reload";
 if((input.control || input.meta) && !input.alt){
  if(input.key==="0")return "resetZoom";
  if(input.key==="=" || input.key==="+")return "zoomIn";
  if(input.key==="-" || input.key==="_")return "zoomOut";
 }
 return null;
}

function clampWindowBounds(saved,displays,defaults={width:DEFAULT_WIDTH,height:DEFAULT_HEIGHT}){
 const areas=(Array.isArray(displays)?displays:[])
   .map(d=>d && (d.workArea || d.bounds))
   .filter(a=>a && Number.isFinite(a.x) && Number.isFinite(a.y) && Number.isFinite(a.width) && Number.isFinite(a.height) && a.width>0 && a.height>0);
 const primary=areas[0] || {x:0,y:0,width:1920,height:1080};
 const rawW=saved && Number.isFinite(saved.width)?Math.round(saved.width):defaults.width;
 const rawH=saved && Number.isFinite(saved.height)?Math.round(saved.height):defaults.height;
 const hasPos=Boolean(saved && Number.isFinite(saved.x) && Number.isFinite(saved.y));
 const rawX=hasPos?Math.round(saved.x):primary.x;
 const rawY=hasPos?Math.round(saved.y):primary.y;

 let target=primary;
 if(hasPos && areas.length){
  const cx=rawX + Math.max(MIN_WIDTH,rawW)/2;
  const cy=rawY + Math.max(MIN_HEIGHT,rawH)/2;
  const hit=areas.find(a=>cx>=a.x && cx<=a.x+a.width && cy>=a.y && cy<=a.y+a.height);
  if(hit){
   target=hit;
  }else{
   let bestArea=0;
   for(const a of areas){
    const ox=Math.max(0,Math.min(rawX+rawW,a.x+a.width)-Math.max(rawX,a.x));
    const oy=Math.max(0,Math.min(rawY+rawH,a.y+a.height)-Math.max(rawY,a.y));
    if(ox*oy>bestArea){bestArea=ox*oy;target=a;}
   }
  }
 }

 const maxW=Math.max(MIN_WIDTH,Math.floor(target.width));
 const maxH=Math.max(MIN_HEIGHT,Math.floor(target.height));
 const width=Math.max(MIN_WIDTH,Math.min(rawW,maxW));
 const height=Math.max(MIN_HEIGHT,Math.min(rawH,maxH));
 const out={width,height,isMaximized:Boolean(saved && saved.isMaximized)};
 if(hasPos){
  out.x=Math.max(Math.floor(target.x),Math.min(rawX,Math.floor(target.x+target.width-width)));
  out.y=Math.max(Math.floor(target.y),Math.min(rawY,Math.floor(target.y+target.height-height)));
 }
 return out;
}

function buildErrorPage({panelOrigin,retryUrl,reason,code,statusCode,startUrl=start}){
 let safeRetry=startUrl;
 try{
  const candidate=new URL(retryUrl || (panelOrigin?panelOrigin+"/":""));
  if(["https:","http:"].includes(candidate.protocol) && !candidate.username && !candidate.password &&
     panelOrigin && candidate.origin===panelOrigin){
   safeRetry=candidate.href;
  }else if(panelOrigin){
   const fallback=new URL(panelOrigin+"/");
   if(["https:","http:"].includes(fallback.protocol) && fallback.origin===panelOrigin)safeRetry=fallback.href;
  }
 }catch{}
 const detailParts=[];
 if(statusCode)detailParts.push("HTTP "+statusCode);
 if(code!==undefined && code!==null && code!=="")detailParts.push("Code "+code);
 const detailText=detailParts.length?`${reason || "Panel unavailable"} (${detailParts.join(" · ")})`:(reason || "Panel unavailable");
 const html=`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">`+
  `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">`+
  `<title>GMN Panel · Connection Issue</title><style>`+
  `*{box-sizing:border-box}:root{color-scheme:dark;font:15px/1.6 system-ui,sans-serif;color:#f1f6ff;background:#0c101b}`+
  `body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px}`+
  `main{width:min(100%,480px);background:#121b2b;border:1px solid #30415a;border-radius:18px;padding:28px}`+
  `h1{margin:0 0 8px;font-size:22px}p,li{color:#a6b8d0;font-size:14px}code{font-family:monospace;color:#84e5cb}`+
  `.box{padding:12px;border-radius:10px;background:#0c1422;border:1px solid #30415a;margin:14px 0;word-break:break-word}`+
  `.actions{display:flex;flex-wrap:wrap;gap:10px;margin-top:18px}`+
  `a.btn{display:inline-flex;align-items:center;justify-content:center;padding:10px 16px;border-radius:10px;text-decoration:none;font-weight:650;border:1px solid #364662;color:#f1f6ff;background:#0c1422}`+
  `a.btn.primary{background:#84e5cb;color:#0c2225;border-color:#84e5cb}</style></head><body><main>`+
  `<h1>Unable to reach GMN Panel</h1>`+
  `<div class="box"><strong>${escapeHtml(detailText)}</strong><br><code>${escapeHtml(panelOrigin || "Unknown origin")}</code></div>`+
  `<ul><li>Verify the host is powered on and <code>gmn-panel.service</code> is running.</li>`+
  `<li>If connecting via Cloudflare Tunnel, verify <code>cloudflared</code> is online and your Cloudflare Access session is valid.</li>`+
  `<li>If connecting on a local network, confirm you are on the same LAN or VPN.</li></ul>`+
  `<div class="actions"><a class="btn primary" href="${escapeHtml(safeRetry)}">Retry connection</a>`+
  `<a class="btn" href="${escapeHtml(startUrl)}">Switch panel</a></div></main></body></html>`;
 return "data:text/html;charset=utf-8,"+encodeURIComponent(html);
}

let win,origin,loadTimer=null,showingError=false;

function stateFile(){
 try{return path.join(app.getPath("userData"),"window-state.json");}catch{return null;}
}

function readWindowBounds(){
 let saved=null;
 try{
  const f=stateFile();
  if(f && fs.existsSync(f))saved=JSON.parse(fs.readFileSync(f,"utf8"));
 }catch{saved=null;}
 const displays=screen && typeof screen.getAllDisplays==="function"?screen.getAllDisplays():[];
 return clampWindowBounds(saved,displays);
}

function writeWindowBounds(){
 if(!win || win.isDestroyed?.())return;
 try{
  const f=stateFile();
  if(!f)return;
  const isMaximized=Boolean(win.isMaximized?.());
  const b=isMaximized && typeof win.getNormalBounds==="function"?win.getNormalBounds():win.getBounds?.();
  if(!b)return;
  const payload=JSON.stringify({x:b.x,y:b.y,width:b.width,height:b.height,isMaximized});
  fs.mkdirSync(path.dirname(f),{recursive:true});
  fs.writeFileSync(f,payload,"utf8");
 }catch{}
}

function clearLoadTimer(){
 if(loadTimer){clearTimeout(loadTimer);loadTimer=null;}
}

function home(){
 clearLoadTimer();
 showingError=false;
 origin=null;
 win.loadURL(start).catch(()=>{});
}

function showErrorScreen(info){
 if(!win || !origin)return;
 clearLoadTimer();
 showingError=true;
 const url=buildErrorPage({...info,panelOrigin:origin,startUrl:start});
 win.loadURL(url).catch(()=>home());
}

function open(){
 const bounds=readWindowBounds();
 const opts={
  width:bounds.width,
  height:bounds.height,
  minWidth:MIN_WIDTH,
  minHeight:MIN_HEIGHT,
  backgroundColor:"#0c101b",
  webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false,webviewTag:false},
 };
 if(Number.isFinite(bounds.x) && Number.isFinite(bounds.y)){opts.x=bounds.x;opts.y=bounds.y;}
 win=new BrowserWindow(opts);
 if(bounds.isMaximized && typeof win.maximize==="function")win.maximize();

 let saveTimer=null;
 const scheduleSave=()=>{
  if(saveTimer)clearTimeout(saveTimer);
  saveTimer=setTimeout(()=>{saveTimer=null;writeWindowBounds();},350);
 };
 win.on?.("resize",scheduleSave);
 win.on?.("move",scheduleSave);
 win.on?.("close",()=>{clearLoadTimer();if(saveTimer){clearTimeout(saveTimer);saveTimer=null;}writeWindowBounds();});

 const wc=win.webContents;
 wc.setWindowOpenHandler(({url}={})=>{
  if(origin && isSafeExternalHttps(url)){
   try{
    const u=new URL(url);
    if(u.origin!==origin && shell && typeof shell.openExternal==="function")shell.openExternal(u.href);
   }catch{}
  }
  return {action:"deny"};
 });
 function guard(e,url=e?.url){
  if(url===start && e.type==="will-navigate"){
   e.preventDefault();
   home();
   return;
  }
  try{
   const u=new URL(url);
   if(!["https:","http:"].includes(u.protocol)||u.username||u.password)throw Error();
   if(!origin && wc.getURL()===start && e.type==="will-navigate" && initialPanel(u)) origin=u.origin;
   if(u.origin===origin){showingError=false;return;}
   if(origin && e.type==="will-navigate" && isSafeExternalHttps(url)){
    e.preventDefault();
    if(shell && typeof shell.openExternal==="function")shell.openExternal(u.href);
    return;
   }
  }catch{}
  e.preventDefault();
 }
 wc.on("will-attach-webview",event=>event.preventDefault());
 wc.on("will-navigate",guard);
 wc.on("will-redirect",(e,url)=>{if(origin)guard(e,url);else e.preventDefault()});
 wc.on("will-frame-navigate",(e,url)=>{if(origin)guard(e,url??e?.url);else e.preventDefault()});
 wc.on("before-input-event",(event,input)=>{
  const action=resolveShortcutAction(input,{origin,showingError});
  if(!action)return;
  event.preventDefault();
  if(action==="retry"){
   showingError=false;
   win.loadURL(origin+"/").catch(()=>home());
  }else if(action==="reload"){
   wc.reload?.();
  }else if(action==="resetZoom"){
   wc.setZoomLevel?.(0);
  }else if(action==="zoomIn"){
   const cur=typeof wc.getZoomLevel==="function"?wc.getZoomLevel():0;
   wc.setZoomLevel?.(Math.min(5,cur+0.5));
  }else if(action==="zoomOut"){
   const cur=typeof wc.getZoomLevel==="function"?wc.getZoomLevel():0;
   wc.setZoomLevel?.(Math.max(-5,cur-0.5));
  }
 });
 wc.on("did-start-loading",()=>{
  clearLoadTimer();
  if(!origin || showingError)return;
  loadTimer=setTimeout(()=>{
   if(!origin || showingError)return;
   wc.stop?.();
   showErrorScreen({retryUrl:origin+"/",reason:"Connection timed out",code:-7});
  },LOAD_TIMEOUT_MS);
 });
 wc.on("did-finish-load",()=>clearLoadTimer());
 wc.on("did-fail-load",(_,code,desc,url,top)=>{
   clearLoadTimer();
   if(top&&code!==-3&&url!==start&&origin&&!String(url||"").startsWith("data:")){
     showErrorScreen({retryUrl:url,reason:desc||"Panel unavailable",code});
   }
 });
 const actions=[
  {label:"Switch panel",accelerator:"CmdOrCtrl+L",click:home},
  {label:"Retry connection",accelerator:"CmdOrCtrl+R",click:()=>{if(origin){showingError=false;win.loadURL(origin+"/").catch(()=>home());}else wc.reload?.();}},
  {role:"togglefullscreen"},
  {role:"zoomIn",accelerator:"CmdOrCtrl+="},
  {role:"zoomOut",accelerator:"CmdOrCtrl+-"},
  {role:"resetZoom",accelerator:"CmdOrCtrl+0"},
  {label:"Clear sessions",click:async()=>{home();await session.defaultSession.clearStorageData();await session.defaultSession.clearCache?.();await session.defaultSession.clearAuthCache?.();home()}},
  {role:"quit"},
 ];
 Menu.setApplicationMenu(Menu.buildFromTemplate([{label:"GMN Panel",submenu:actions},{role:"editMenu"}]));
 home();
}

app.whenReady().then(()=>{
 session.defaultSession.setPermissionRequestHandler((_,__,cb)=>cb(false));
 session.defaultSession.setPermissionCheckHandler(()=>false);
 session.defaultSession.on("will-download",event=>event.preventDefault());
 session.defaultSession.webRequest?.onCompleted?.({urls:["https://*/*","http://*/*"]},details=>{
  if(!details || details.resourceType!=="mainFrame" || !origin || showingError)return;
  if(details.statusCode===502 || details.statusCode===503 || details.statusCode===504){
   try{
    if(new URL(details.url).origin===origin){
     showErrorScreen({retryUrl:details.url,reason:"Gateway temporarily unavailable",statusCode:details.statusCode});
    }
   }catch{}
  }
 });
 open();
 app.on("activate",()=>{if(!BrowserWindow.getAllWindows().length)open()});
});
app.on("window-all-closed",()=>app.quit());

if(typeof module!=="undefined" && module.exports){
 module.exports={clampWindowBounds,escapeHtml,buildErrorPage,isSafeExternalHttps,initialPanel,resolveShortcutAction};
}
