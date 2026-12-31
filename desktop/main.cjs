const {app,BrowserWindow,Menu,session,dialog}=require("electron");
const path=require("node:path");
const {pathToFileURL}=require("node:url");
const start=pathToFileURL(path.join(__dirname,"index.html")).href;
const oct="(?:25[0-5]|2[0-4]\\d|1\\d\\d|[1-9]?\\d)";
const lanRe=new RegExp("^(?:localhost|(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\\.)+(?:localhost|local)|\\[::1\\]|(?:10|127)(?:\\."+oct+"){3}|192\\.168(?:\\."+oct+"){2}|172\\.(?:1[6-9]|2\\d|3[01])(?:\\."+oct+"){2})$");
function initialPanel(u){
 const privateHost=lanRe.test(u.hostname);
 return u.port!=="0" && u.hostname!=="launcher.invalid" && u.href===u.origin+"/" &&
   (u.protocol==="https:" || (u.protocol==="http:" && privateHost));
}
let win,origin;
function home(){origin=null;win.loadURL(start).catch(()=>{});}
function open(){
 win=new BrowserWindow({width:1190,height:820,minWidth:380,minHeight:520,backgroundColor:"#0c101b",webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false,webviewTag:false}});
 const wc=win.webContents;
 wc.setWindowOpenHandler(()=>({action:"deny"}));
 function guard(e,url=e?.url){
  try{
   const u=new URL(url);
   if(!["https:","http:"].includes(u.protocol)||u.username||u.password)throw Error();
   if(!origin && wc.getURL()===start && e.type==="will-navigate" && initialPanel(u)) origin=u.origin;
   if(u.origin===origin)return;
  }catch{}
  e.preventDefault();
 }
 wc.on("will-attach-webview",event=>event.preventDefault());
 wc.on("will-navigate",guard);
 wc.on("will-redirect",(e,url)=>{if(origin)guard(e,url);else e.preventDefault()});
 wc.on("will-frame-navigate",(e,url)=>{if(origin)guard(e,url??e?.url);else e.preventDefault()});
 wc.on("did-fail-load",(_,code,desc,url,top)=>{
   if(top&&code!==-3&&url!==start&&origin){
     home();dialog.showMessageBox(win,{type:"warning",message:"Panel unavailable",detail:desc});
   }
 });
 const actions=[{label:"Switch panel",accelerator:"CmdOrCtrl+L",click:home},
  {role:"reload"},{role:"togglefullscreen"},{role:"zoomIn"},{role:"zoomOut"},{role:"resetZoom"},
  {label:"Clear sessions",click:async()=>{home();await session.defaultSession.clearStorageData();await session.defaultSession.clearCache?.();await session.defaultSession.clearAuthCache?.();home()}},{role:"quit"}];
 Menu.setApplicationMenu(Menu.buildFromTemplate([{label:"GMN Panel",submenu:actions},{role:"editMenu"}]));
 home();
}
app.whenReady().then(()=>{
 session.defaultSession.setPermissionRequestHandler((_,__,cb)=>cb(false));
 session.defaultSession.setPermissionCheckHandler(()=>false);
 session.defaultSession.on("will-download",event=>event.preventDefault());
 open();
 app.on("activate",()=>{if(!BrowserWindow.getAllWindows().length)open()});
});
app.on("window-all-closed",()=>app.quit());
