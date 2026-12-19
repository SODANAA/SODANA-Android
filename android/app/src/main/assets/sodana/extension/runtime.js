(function(){
'use strict';
if(window.__sodanaChromeShim)return;window.__sodanaChromeShim=true;
// Compatibility helpers for the older Android 7 System WebView (Chromium 51-era).
if(!Object.values)Object.values=function(o){return Object.keys(o).map(function(k){return o[k];});};
if(!Object.entries)Object.entries=function(o){return Object.keys(o).map(function(k){return [k,o[k]];});};
if(!Array.prototype.includes)Array.prototype.includes=function(v,from){var a=Object(this),n=a.length>>>0,i=from|0;if(i<0)i=Math.max(n+i,0);for(;i<n;i++)if(a[i]===v||(a[i]!==a[i]&&v!==v))return true;return false;};
if(!String.prototype.includes)String.prototype.includes=function(v,start){return String(this).indexOf(v,start||0)!==-1;};
if(!Promise.prototype.finally)Promise.prototype.finally=function(fn){var P=this.constructor||Promise,cb=typeof fn==="function"?fn:function(){};return this.then(function(v){return P.resolve(cb()).then(function(){return v;});},function(e){return P.resolve(cb()).then(function(){throw e;});});};
if(window.Element&&!Element.prototype.closest)Element.prototype.closest=function(selector){var el=this;while(el&&el.nodeType===1){if(el.matches&&el.matches(selector))return el;el=el.parentElement;}return null;};
if(window.Node&&!("isConnected" in Node.prototype))Object.defineProperty(Node.prototype,"isConnected",{get:function(){return !!(this.ownerDocument&&this.ownerDocument.documentElement&&this.ownerDocument.documentElement.contains(this));}});

if(!window.CSS)window.CSS={};if(!CSS.escape)CSS.escape=function(v){return String(v).replace(/[^a-zA-Z0-9_-]/g,function(c){return '\\'+c;});};
function EventBus(){this.items=[];}EventBus.prototype.addListener=function(fn){if(typeof fn==='function')this.items.push(fn);};EventBus.prototype.removeListener=function(fn){this.items=this.items.filter(function(x){return x!==fn;});};EventBus.prototype.dispatch=function(arg){this.items.slice().forEach(function(fn){try{fn(arg);}catch(e){console.error(e);}});};
function read(k){try{return JSON.parse(localStorage.getItem('sodana.ext.'+k));}catch(e){return null;}}
function write(k,v){localStorage.setItem('sodana.ext.'+k,JSON.stringify(v));}
try{if(localStorage.getItem('sodana.ext.filters')===null){var legacy=JSON.parse(localStorage.getItem('sodana_filters_v1')||'null');var legacyList=Array.isArray(legacy)?legacy:(legacy&&Array.isArray(legacy.filters)?legacy.filters:[]);if(legacyList.length){write('filters',legacyList.filter(function(f){return f&&String(f.name||'').trim()&&String(f.code||'').trim();}).slice(0,20).map(function(f,i){return {id:String(f.id||('sodana-migrated-'+Date.now()+'-'+i)),name:String(f.name).trim(),code:String(f.code).trim(),enabled:f.enabled!==false,alertEnabled:f.alertEnabled!==false};}));}}}catch(e){console.warn('SODANA filter migration skipped',e);}
var local={
 get:function(keys){return Promise.resolve().then(function(){var out={};if(keys==null){for(var i=0;i<localStorage.length;i++){var k=localStorage.key(i);if(k.indexOf('sodana.ext.')===0){var n=k.slice(11);out[n]=read(n);}}}else if(typeof keys==='string'){out[keys]=read(keys);}else if(Array.isArray(keys)){keys.forEach(function(k){out[k]=read(k);});}else{Object.keys(keys).forEach(function(k){var v=read(k);out[k]=v===null?keys[k]:v;});}return out;});},
 set:function(obj){Object.keys(obj||{}).forEach(function(k){write(k,obj[k]);});return Promise.resolve();},
 remove:function(keys){(Array.isArray(keys)?keys:[keys]).forEach(function(k){localStorage.removeItem('sodana.ext.'+k);});return Promise.resolve();},
 clear:function(){var a=[];for(var i=0;i<localStorage.length;i++){var k=localStorage.key(i);if(k.indexOf('sodana.ext.')===0)a.push(k);}a.forEach(function(k){localStorage.removeItem(k);});return Promise.resolve();}
};
var messageBus=new EventBus(), alarmBus=new EventBus(), removedBus=new EventBus(), clickedBus=new EventBus(), closedBus=new EventBus(), alarmTimers={};
function nativeNotify(id,opt,cb){try{if(window.SodanaAndroid&&SodanaAndroid.showNotification){var all=read('notificationTargets')||{},target=all[id]||{};SodanaAndroid.showNotification(String(id),String(opt.title||''),String(opt.message||''),String(target.insCode||''),String(target.symbol||''));}}catch(e){}if(cb)setTimeout(function(){cb(id);},0);return Promise.resolve(id);}
function sendMessage(msg,callback){
 if(msg&&msg.type==='PLAY_ALERT'){var p=Promise.resolve({ok:false,error:'صدای هشدار در این دستگاه در دسترس نیست'});try{if(window.SodanaAndroid&&SodanaAndroid.playAlert){SodanaAndroid.playAlert();p=Promise.resolve({ok:true});}}catch(e){p=Promise.resolve({ok:false,error:String(e)});}if(callback)p.then(callback);return p;}
 if(msg&&msg.type==='TEST_NOTIFICATION'){var id='tsw-test-'+Date.now();nativeNotify(id,{title:'آزمایش هشدار تصویری',message:'اعلان آزمایشی SODANA'},function(){});var q=Promise.resolve({ok:true,id:id});if(callback)q.then(callback);return q;}
 return new Promise(function(resolve){
  var done=false,asyncExpected=false,last;
  function respond(v){if(done)return;done=true;last=v;resolve(v);}
  messageBus.items.slice().forEach(function(fn){try{var r=fn(msg,{},respond);if(r===true)asyncExpected=true;else if(r&&typeof r.then==='function'){asyncExpected=true;r.then(respond).catch(function(e){respond({ok:false,error:String(e)});});}else if(r!==undefined)last=r;}catch(e){last={ok:false,error:e.message||String(e)};}});
  setTimeout(function(){if(!done)respond(last);},asyncExpected?25000:20);
  if(callback){} 
 });
}
var chromeShim={
 storage:{local:local},
 runtime:{onMessage:{addListener:function(fn){messageBus.addListener(fn);},removeListener:function(fn){messageBus.removeListener(fn);}},sendMessage:sendMessage,getURL:function(p){return 'file:///android_asset/sodana/'+String(p||'');},getContexts:function(){return Promise.resolve([]);},lastError:null},
 tabs:{
  onRemoved:{addListener:function(fn){removedBus.addListener(fn);}},
  query:function(){return Promise.resolve([{id:1,url:location.href,status:'complete',windowId:1}]);},
  get:function(id){return Promise.resolve({id:id,url:location.href,status:'complete',windowId:1});},
  sendMessage:function(id,msg){return sendMessage(msg);},
  create:function(opt){var url=opt&&opt.url?opt.url:'https://old.tsetmc.com/Loader.aspx?ParTree=15131F';if(/old\.tsetmc\.com\/Loader\.aspx|ParTree=15131F/i.test(url)&&window.SodanaAndroid&&SodanaAndroid.openTsetmc){SodanaAndroid.openTsetmc('');}else if(/tsetmc\.com/.test(url)&&window.SodanaAndroid&&SodanaAndroid.openUrl){SodanaAndroid.openUrl(url);}else location.href=url;return Promise.resolve({id:1,url:url,status:'complete',windowId:1});},
  update:function(id,opt){if(opt&&opt.url){if(/old\.tsetmc\.com\/Loader\.aspx|ParTree=15131F/i.test(opt.url)&&window.SodanaAndroid&&SodanaAndroid.openTsetmc){SodanaAndroid.openTsetmc('');}else if(/tsetmc\.com/.test(opt.url)&&window.SodanaAndroid&&SodanaAndroid.openUrl){SodanaAndroid.openUrl(opt.url);}else location.href=opt.url;}return Promise.resolve({id:id,url:opt&&opt.url||location.href,status:'complete',windowId:1});},
  remove:function(id){removedBus.dispatch(id);if(/tsetmc\.com/.test(location.hostname))location.href='file:///android_asset/sodana/index.html';return Promise.resolve();}
 },
 windows:{update:function(){return Promise.resolve();}},
 alarms:{onAlarm:{addListener:function(fn){alarmBus.addListener(fn);}},create:function(name,info){if(alarmTimers[name])clearInterval(alarmTimers[name]);var ms=Math.max(1000,((info&&info.periodInMinutes)||0.5)*60000);alarmTimers[name]=setInterval(function(){alarmBus.dispatch({name:name});},ms);},clear:function(name){if(alarmTimers[name])clearInterval(alarmTimers[name]);delete alarmTimers[name];return Promise.resolve(true);}},
 notifications:{onClicked:{addListener:function(fn){clickedBus.addListener(fn);}},onClosed:{addListener:function(fn){closedBus.addListener(fn);}},create:function(id,opt,cb){return nativeNotify(id,opt,cb);},clear:function(id,cb){closedBus.dispatch(id);if(cb)cb(true);return Promise.resolve(true);}},
 offscreen:{createDocument:function(){return Promise.resolve();}}
};
var targetChrome=window.chrome;if(!targetChrome){targetChrome={};try{Object.defineProperty(window,'chrome',{value:targetChrome,writable:true,configurable:true});}catch(e){window.chrome=targetChrome;}}Object.keys(chromeShim).forEach(function(k){targetChrome[k]=chromeShim[k];});
window.__sodanaSendRuntimeMessage=sendMessage;
})();