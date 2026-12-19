(function(){
'use strict';
var $=function(id){return document.getElementById(id);},filters=[],filterTabs={},editing=-1;
function status(t){$('status').textContent=t;}
function uid(){return 'f-'+Date.now()+'-'+Math.random().toString(36).slice(2,10);}
function selected(f){return f.monitorEnabled!==false&&f.enabled!==false;}
function load(){chrome.storage.local.get(['filters','settings','filterTabs']).then(function(d){
 filters=(d.filters||[]).map(function(f){return Object.assign({},f,{monitorEnabled:f.monitorEnabled!==false&&f.enabled!==false});});
 filterTabs=d.filterTabs||{};var s=d.settings||{};
 $('soundEnabled').checked=s.sound!==false;$('desktopEnabled').checked=s.desktop!==false;
 var mode=s.dashboardDisplayMode==='horizontal'?'horizontal':'vertical';
 $('displayVertical').checked=mode==='vertical';$('displayHorizontal').checked=mode==='horizontal';render();
});}
function persist(){return chrome.storage.local.set({filters:filters});}
function render(){
 $('count').textContent=filters.length.toLocaleString('fa-IR')+' از ۲۰';
 var chosen=filters.filter(selected),running=chosen.length>0&&chosen.every(function(f){return !!filterTabs[f.id];});
 $('startAll').classList.toggle('all-selected-running',running);
 var host=$('filters');host.innerHTML='';
 if(!filters.length){host.innerHTML='<p class="empty">هنوز فیلتری اضافه نکرده‌ای.</p>';return;}
 filters.forEach(function(f,i){
  var card=document.createElement('div');card.className='filter-card'+(selected(f)?'':' monitor-disabled');
  var info=document.createElement('div');info.className='filter-info';
  var name=document.createElement('strong');name.textContent=(i+1)+'. '+f.name;
  var pick=document.createElement('label');pick.className='filter-select';
  var check=document.createElement('input');check.type='checkbox';check.checked=selected(f);check.title='انتخاب برای پایش';
  check.onchange=function(){
   f.monitorEnabled=check.checked;f.enabled=check.checked;
   if(!check.checked&&filterTabs[f.id]){
    chrome.runtime.sendMessage({type:'REMOVE_MULTI_FILTER',filterId:f.id}).catch(function(){});
    delete filterTabs[f.id];
    if(!Object.keys(filterTabs).length&&window.SodanaAndroid&&SodanaAndroid.stopMonitoring)SodanaAndroid.stopMonitoring();
   }
   chrome.storage.local.set({filterTabs:filterTabs}).then(persist).then(render);
  };
  pick.append(check,document.createTextNode('پایش'));info.append(name,pick);
  var actions=document.createElement('div');actions.className='filter-actions';
  var run=document.createElement('button');run.textContent=filterTabs[f.id]?'اجرای مجدد':'شروع پایش';run.classList.toggle('running-again',!!filterTabs[f.id]);run.disabled=!selected(f);run.onclick=function(){start([f]);};
  var edit=document.createElement('button');edit.textContent='ویرایش';edit.className='secondary';edit.onclick=function(){editing=i;$('filterName').value=f.name;$('filterCode').value=f.code;$('formTitle').textContent='ویرایش فیلتر';$('save').textContent='ذخیره تغییرات';document.querySelector('.add-filter-group').open=true;window.scrollTo(0,0);};
  var del=document.createElement('button');del.textContent='حذف';del.className='danger';del.onclick=function(){
   if(!confirm('فیلتر «'+f.name+'» حذف شود؟'))return;
   if(filterTabs[f.id])chrome.runtime.sendMessage({type:'REMOVE_MULTI_FILTER',filterId:f.id}).catch(function(){});
   filters.splice(i,1);delete filterTabs[f.id];
   chrome.storage.local.set({filterTabs:filterTabs}).then(persist).then(function(){render();status('فیلتر حذف شد.');});
  };
  actions.append(run,edit,del);card.append(info,actions);host.append(card);
 });
}
function clearForm(){editing=-1;$('filterName').value='';$('filterCode').value='';$('formTitle').textContent='افزودن فیلتر';$('save').textContent='ذخیره فیلتر';}
function encodeToken(list){var bytes=unescape(encodeURIComponent(JSON.stringify(list)));return btoa(bytes).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');}
function start(list){
 var active=(list||[]).filter(function(f){return f&&selected(f)&&f.name&&f.code;});
 if(!active.length){status('هیچ فیلتری برای پایش انتخاب نشده است.');return;}
 filterTabs={};active.forEach(function(f){filterTabs[f.id]=1;});
 chrome.storage.local.set({activeFilters:active,filterTabs:filterTabs}).then(function(){
  status('در حال باز کردن TSETMC و راه‌اندازی '+active.length+' فیلتر انتخاب‌شده...');
  if(window.SodanaAndroid&&SodanaAndroid.openTsetmc)SodanaAndroid.openTsetmc(encodeToken(active));
  else status('پل ارتباطی اندروید در دسترس نیست.');
  render();
 });
}
$('save').onclick=function(){
 var name=$('filterName').value.trim(),code=$('filterCode').value.trim();
 if(!name||!code){status('نام و کد فیلتر را وارد کن.');return;}
 if(editing>=0){var old=filters[editing];filters[editing]=Object.assign({},old,{name:name,code:code});}
 else{if(filters.length>=20){status('حداکثر ۲۰ فیلتر قابل ذخیره است.');return;}filters.push({id:uid(),name:name,code:code,alertEnabled:true,enabled:true,monitorEnabled:true});}
 persist().then(function(){clearForm();render();status('فیلتر ذخیره شد.');});
};
$('clear').onclick=clearForm;
$('startAll').onclick=function(){start(filters.filter(selected));};
$('openSite').onclick=function(){if(window.SodanaAndroid&&SodanaAndroid.openTsetmc)SodanaAndroid.openTsetmc('');};
$('stopMonitor').onclick=function(){
 if(window.SodanaAndroid&&SodanaAndroid.stopMonitoring)SodanaAndroid.stopMonitoring();
 chrome.storage.local.set({activeFilters:[],filterTabs:{}}).then(function(){filterTabs={};render();status('پایش همه فیلترها متوقف شد.');});
};
function saveSettings(){
 chrome.storage.local.get('settings').then(function(d){var s=d.settings||{};s.sound=$('soundEnabled').checked;s.desktop=$('desktopEnabled').checked;return chrome.storage.local.set({settings:s});}).then(function(){status('تنظیمات هشدار ذخیره شد.');});
}
$('soundEnabled').onchange=saveSettings;$('desktopEnabled').onchange=saveSettings;
function saveDisplayMode(){
 chrome.storage.local.get('settings').then(function(d){var s=d.settings||{};s.dashboardDisplayMode=$('displayHorizontal').checked?'horizontal':'vertical';return chrome.storage.local.set({settings:s});}).then(function(){status('نحوه نمایش پنل شناور ذخیره شد.');});
}
$('displayVertical').onchange=saveDisplayMode;$('displayHorizontal').onchange=saveDisplayMode;
$('testSound').onclick=function(){chrome.runtime.sendMessage({type:'TEST_SOUND'}).then(function(r){status(r&&r.ok?'صدای آزمایشی پخش شد.':'پخش صدا در این دستگاه ممکن نشد.');});};
$('testDesktop').onclick=function(){chrome.runtime.sendMessage({type:'TEST_NOTIFICATION'}).then(function(r){status(r&&r.ok?'اعلان آزمایشی ارسال شد.':'ارسال اعلان ممکن نشد.');});};
$('export').onclick=function(){
 var payload={format:'TSETMC-Smart-Watch-Backup',version:5,exportedAt:new Date().toISOString(),filters:filters};
 var json=JSON.stringify(payload,null,2);
 if(window.SodanaAndroid&&SodanaAndroid.exportBackup)SodanaAndroid.exportBackup(json);
 else{var blob=new Blob([json],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='tsetmc-smart-watch-backup.json';a.click();setTimeout(function(){URL.revokeObjectURL(url);},1000);}
 status('فایل پشتیبان آمادهٔ ذخیره است.');
};
$('importBtn').onclick=function(){if(window.SodanaAndroid&&SodanaAndroid.allowFileChooser)SodanaAndroid.allowFileChooser();$('importFile').click();};
$('importFile').onchange=function(e){
 var file=e.target.files[0];if(!file)return;var reader=new FileReader();
 reader.onload=function(){try{
  var data=JSON.parse(reader.result);
  if(data.format!=='TSETMC-Smart-Watch-Backup'||!Array.isArray(data.filters)||data.filters.length>20||data.filters.some(function(f){return typeof f.name!=='string'||typeof f.code!=='string';}))throw Error('invalid');
  if(!confirm(data.filters.length+' فیلتر وارد شود؟ فیلترهای فعلی جایگزین می‌شوند.'))return;
  filters=data.filters.map(function(f){var on=f.monitorEnabled!==false&&f.enabled!==false;return Object.assign({},f,{id:f.id||uid(),enabled:on,monitorEnabled:on});});
  filterTabs={};chrome.storage.local.set({filterTabs:filterTabs}).then(persist).then(function(){render();status('فیلترها وارد شدند.');});
 }catch(err){status('فایل پشتیبان معتبر نیست.');}e.target.value='';};
 reader.readAsText(file);
};
$('updateSymbols').onclick=function(){if(window.SodanaAndroid&&SodanaAndroid.allowFileChooser)SodanaAndroid.allowFileChooser();$('symbolFile').click();};
$('symbolFile').onchange=function(e){
 var file=e.target.files[0];if(!file)return;var reader=new FileReader();
 reader.onload=function(){try{
  var doc=new DOMParser().parseFromString(reader.result,'text/html'),bank={};
  function norm(s){return String(s||'').normalize('NFKC').replace(/[\u200c\u200d\u200e\u200f\ufeff]/g,'').replace(/[\u064b-\u065f\u0670ـ]/g,'').replace(/[يى]/g,'ی').replace(/ك/g,'ک').replace(/\s+/g,' ').trim();}
  Array.prototype.forEach.call(doc.querySelectorAll('#main > div[id]'),function(row){var code=row.id.trim(),a=row.querySelector('a.inst'),name=norm(a&&a.textContent);if(/^\d{8,25}$/.test(code)&&name&&name!=='{l18}')bank[name]=code;});
  if(!Object.keys(bank).length)throw Error('هیچ نماد معتبری پیدا نشد.');
  chrome.storage.local.set({symbolBank:bank}).then(function(){status('بانک نمادها با '+Object.keys(bank).length.toLocaleString('fa-IR')+' نماد به‌روزرسانی شد.');});
 }catch(err){status(err.message||'خواندن فایل ناموفق بود.');}e.target.value='';};
 reader.readAsText(file);
};
load();
})();