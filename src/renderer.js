'use strict';
const $ = id => document.getElementById(id);
const api = window.screenpro;
const state = { settings: null, sources: [], selectedSource: null, mode: 'screen', recorder: null, stream: null, micStream: null, audioContext: null, chunks: [], appendQueue: Promise.resolve(), startedAt: 0, elapsedBeforePause: 0, timer: null, recording: false, paused: false, media: [], filter: 'all', toastTimer: null, busy: false };
const qualityMap = { '1080': 1920, '720': 1280, '480': 854 };
function toast(message, error = false) { const el=$('toast'); el.textContent=message; el.style.borderColor=error?'#b94b61':'#425574'; el.classList.add('show'); clearTimeout(state.toastTimer); state.toastTimer=setTimeout(()=>el.classList.remove('show'),2800); }
function setStatus(text){ $('statusText').textContent=text; }
function showPage(name){ document.querySelectorAll('.page').forEach(p=>p.classList.toggle('active',p.id===`page-${name}`)); document.querySelectorAll('.nav-item').forEach(b=>b.classList.toggle('active',b.dataset.page===name)); if(name==='library') loadLibrary(); }
function fmtTime(ms){const s=Math.floor(ms/1000),h=Math.floor(s/3600),m=Math.floor((s%3600)/60),r=s%60;return [h,m,r].map(n=>String(n).padStart(2,'0')).join(':');}
function safeName(name){return name.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
function humanSize(n){if(n<1024)return `${n} B`;if(n<1048576)return `${(n/1024).toFixed(1)} KB`;return `${(n/1048576).toFixed(1)} MB`;}
async function init(){
  $('versionText').textContent=`v${await api.getVersion()}`;
  state.settings=await api.getSettings();
  $('qualitySelect').value=state.settings.quality==='ultra'?'1080':state.settings.quality==='low'?'480':state.settings.quality==='medium'?'720':'1080';
  $('fpsSelect').value=String(state.settings.fps||60); $('micToggle').checked=state.settings.recordMic!==false; $('systemToggle').checked=state.settings.recordSystemAudio!==false;
  $('floatingToggle').checked=state.settings.showFloating!==false; $('startupToggle').checked=!!state.settings.launchAtStartup; $('trayToggle').checked=state.settings.closeToTray!==false; updateFolderLabels(state.settings.saveFolder);
  const hk=state.settings.hotkeys||{}; $('hotkeyRecord').value=hk.toggleRecording||'F9'; $('hotkeyPause').value=hk.pauseRecording||'F10'; $('hotkeyShot').value=hk.screenshot||'F11';
  $('bitrateSelect').value='9000000';
  await loadMicrophones(); await refreshSources(); await loadLibrary(); bindEvents();
  api.on('hotkey:toggle',()=>toggleRecording()); api.on('hotkey:pause',()=>togglePause()); api.on('hotkey:screenshot',()=>takeScreenshot());
  api.on('floating:start',()=>startRecording()); api.on('floating:stop',()=>stopRecording()); api.on('floating:pause',()=>togglePause()); api.on('floating:resume',()=>togglePause()); api.on('floating:screenshot',()=>takeScreenshot());
  api.on('recording:saved',()=>loadLibrary());
  api.on('player:source',()=>{});
}
function bindEvents(){
  document.querySelectorAll('.nav-item').forEach(b=>b.addEventListener('click',()=>showPage(b.dataset.page)));
  $('minBtn').onclick=()=>api.minimize(); $('maxBtn').onclick=()=>api.toggleMaximize(); $('closeBtn').onclick=()=>api.close();
  document.querySelector('.topbar').addEventListener('dblclick',e=>{if(!e.target.closest('.window-actions'))api.toggleMaximize();});
  $('chooseSource').onclick=openSourceModal; $('refreshSources').onclick=refreshSources; $('closeSource').onclick=closeSourceModal; $('cancelSource').onclick=closeSourceModal; $('confirmSource').onclick=confirmSource;
  document.querySelectorAll('.mode-chip').forEach(b=>b.onclick=()=>{state.mode=b.dataset.mode;document.querySelectorAll('.mode-chip').forEach(x=>x.classList.toggle('selected',x===b));refreshSources();});
  $('recordBtn').onclick=toggleRecording; $('pauseBtn').onclick=togglePause; $('snapshotBtn').onclick=takeScreenshot; $('quickShot').onclick=takeScreenshot;
  $('floatingBtn').onclick=()=>api.toggleFloating(); $('folderQuick').onclick=chooseFolder; $('chooseFolderBtn').onclick=chooseFolder; $('floatingToggle').onchange=async e=>{await saveSetting('showFloating',e.target.checked);toast('تم تحديث إعداد الشريط العائم.');}; $('startupToggle').onchange=e=>saveSetting('launchAtStartup',e.target.checked); $('trayToggle').onchange=e=>saveSetting('closeToTray',e.target.checked); $('checkUpdateBtn').onclick=checkUpdates;
  $('qualitySelect').onchange=e=>saveSetting('quality',e.target.value==='1080'?'high':e.target.value==='720'?'medium':'low');
  $('fpsSelect').onchange=e=>saveSetting('fps',Number(e.target.value)); $('micToggle').onchange=e=>saveSetting('recordMic',e.target.checked); $('systemToggle').onchange=e=>saveSetting('recordSystemAudio',e.target.checked);
  $('micSelect').onchange=e=>saveSetting('micDeviceId',e.target.value);
  $('saveHotkeys').onclick=saveHotkeys; $('openLibrary').onclick=()=>showPage('library'); $('refreshLibrary').onclick=loadLibrary; $('librarySearch').oninput=renderLibrary;
  document.querySelectorAll('.filter-tab').forEach(b=>b.onclick=()=>{state.filter=b.dataset.filter;document.querySelectorAll('.filter-tab').forEach(x=>x.classList.toggle('active',x===b));renderLibrary();});
  window.addEventListener('beforeunload',()=>{if(state.timer)clearInterval(state.timer);});
}
async function checkUpdates(){const b=$('checkUpdateBtn'),label=$('updateStatus');b.disabled=true;b.textContent='جارٍ التحقق...';try{const r=await api.checkUpdate();if(r.available){label.textContent=`يتوفر الإصدار ${r.version}`;if(confirm(`يتوفر تحديث ${r.version}. هل تريد تثبيته الآن؟`)){b.textContent='جارٍ تثبيت التحديث...';const done=await api.installUpdate();if(!done.ok)toast(done.message||'تعذر تثبيت التحديث',true);}}else label.textContent=r.message||r.error||'تعذر التحقق من التحديث.';}catch(e){label.textContent=e.message;}finally{b.disabled=false;b.textContent='التحقق من التحديث';}}
async function saveSetting(key,value){try{await api.setSetting(key,value);state.settings[key]=value;toast('تم حفظ الإعداد.');}catch(e){toast(e.message,true);}}
function updateFolderLabels(folder){const label=folder||'Videos / ScreenRecorderPro';$('folderLabel').textContent=label;$('settingsFolder').textContent=label;}
async function chooseFolder(){try{const folder=await api.chooseFolder();if(folder){await saveSetting('saveFolder',folder);updateFolderLabels(folder);}}catch(e){toast(e.message,true);}}
async function loadMicrophones(){
  const select=$('micSelect');
  try{
    let permissionStream;try{permissionStream=await navigator.mediaDevices.getUserMedia({audio:true});}catch(_){}
    const devices=await navigator.mediaDevices.enumerateDevices();const mics=devices.filter(d=>d.kind==='audioinput');
    select.innerHTML='<option value="">الميكروفون الافتراضي</option>';
    mics.forEach((d,i)=>{const o=document.createElement('option');o.value=d.deviceId;o.textContent=d.label||`ميكروفون ${i+1}`;select.appendChild(o);});
    if(state.settings?.micDeviceId)select.value=state.settings.micDeviceId;
    permissionStream?.getTracks().forEach(t=>t.stop());
  }catch(e){select.innerHTML='<option value="">تعذر تحميل الأجهزة</option>';}
}
async function refreshSources(){
  try{state.sources=await api.getSources();const filtered=state.sources.filter(s=>state.mode==='window'?!s.id.startsWith('screen:'):s.id.startsWith('screen:'));
    if(state.selectedSource&&!filtered.some(s=>s.id===state.selectedSource.id)){state.selectedSource=null;$('sourceName').textContent='لم يتم اختيار مصدر';$('sourcePreview').innerHTML='<div class="preview-placeholder"><div class="monitor-icon">▣</div><b>اختر الشاشة أو نافذة التطبيق</b><span>سيظهر معاين المصدر هنا</span></div>'; }
    if(!state.selectedSource&&filtered.length===1)selectSource(filtered[0]);
    renderSourceList();
  }catch(e){toast(`تعذر جلب مصادر الالتقاط: ${e.message}`,true);}
}
function selectSource(source){state.selectedSource=source;$('sourceName').textContent=source.name;const preview=$('sourcePreview');preview.innerHTML='';const img=document.createElement('img');img.src=source.thumbnail;img.alt='معاينة المصدر';preview.appendChild(img);}
function openSourceModal(){ $('sourceModal').classList.add('show');renderSourceList(); }
function closeSourceModal(){ $('sourceModal').classList.remove('show'); }
function renderSourceList(){
  const list=$('sourceList');list.innerHTML='';const items=state.sources.filter(s=>state.mode==='window'?!s.id.startsWith('screen:'):s.id.startsWith('screen:'));
  if(!items.length){list.innerHTML='<div class="empty-state">لا توجد مصادر من هذا النوع. جرّب تحديث المصادر أو تغيير الوضع.</div>';return;}
  items.forEach(s=>{const b=document.createElement('button');b.className='source-option'+(state.selectedSource?.id===s.id?' selected':'');const img=document.createElement('img');img.src=s.thumbnail;const name=document.createElement('b');name.textContent=s.name;const kind=document.createElement('small');kind.textContent=s.id.startsWith('screen:')?'شاشة':'نافذة تطبيق';b.append(img,name,kind);b.onclick=()=>{state.pendingSource=s;document.querySelectorAll('.source-option').forEach(x=>x.classList.remove('selected'));b.classList.add('selected');$('confirmSource').disabled=false;};list.appendChild(b);});
  $('confirmSource').disabled=!state.pendingSource;
}
function confirmSource(){if(state.pendingSource){selectSource(state.pendingSource);state.pendingSource=null;}closeSourceModal();}
function getVideoConstraints(sourceId){const maxWidth=qualityMap[$('qualitySelect').value]||1920;return {audio:false,video:{mandatory:{chromeMediaSource:'desktop',chromeMediaSourceId:sourceId,maxWidth,maxHeight:Math.round(maxWidth*9/16),maxFrameRate:Number($('fpsSelect').value)||60}}};}
async function createCaptureStream(sourceId,{withAudio=true}={}){
  const systemEnabled=withAudio&&$('systemToggle').checked;const micEnabled=withAudio&&$('micToggle').checked;
  const desktop=await navigator.mediaDevices.getUserMedia({...getVideoConstraints(sourceId),audio:systemEnabled?{mandatory:{chromeMediaSource:'desktop'}}:false});
  let mic=null,audioContext=null,finalStream;
  try{
    const videoTracks=desktop.getVideoTracks();let audioTracks=[];
    if(systemEnabled&&micEnabled){
      const audioCtx=new AudioContext();audioContext=audioCtx;const destination=audioCtx.createMediaStreamDestination();
      if(desktop.getAudioTracks().length){const sys=audioCtx.createMediaStreamSource(new MediaStream(desktop.getAudioTracks()));sys.connect(destination);}
      const micConstraints=$('micSelect').value?{deviceId:{exact:$('micSelect').value}}:true;
      mic=await navigator.mediaDevices.getUserMedia({audio:micConstraints});
      const micSource=audioCtx.createMediaStreamSource(mic);micSource.connect(destination);audioTracks=destination.stream.getAudioTracks();
    }else if(micEnabled){
      const micConstraints=$('micSelect').value?{deviceId:{exact:$('micSelect').value}}:true;
      mic=await navigator.mediaDevices.getUserMedia({audio:micConstraints});audioTracks=mic.getAudioTracks();
    }else if(systemEnabled){audioTracks=desktop.getAudioTracks();}
    finalStream=new MediaStream([...videoTracks,...audioTracks]);
    return {stream:finalStream,desktop,mic,audioContext};
  }catch(e){desktop.getTracks().forEach(t=>t.stop());mic?.getTracks().forEach(t=>t.stop());if(audioContext)await audioContext.close().catch(()=>{});throw e;}
}
async function startRecording(){
  if(state.recording||state.busy)return;
  if(!state.selectedSource){openSourceModal();toast('اختر الشاشة أو نافذة التطبيق أولاً.');return;}
  state.busy=true;setStatus('يتم تجهيز التسجيل...');
  try{
    const filename=`ScreenPro-${new Date().toISOString().replace(/[:.]/g,'-')}.webm`;
    const save=await api.beginRecording(filename);if(save.canceled){state.busy=false;setStatus('جاهز للتسجيل');return;}
    const capture=await createCaptureStream(state.selectedSource.id);state.stream=capture.stream;state.desktopStream=capture.desktop;state.micStream=capture.mic;state.audioContext=capture.audioContext;
    const mime=['video/webm;codecs=vp9,opus','video/webm;codecs=vp8,opus','video/webm'].find(t=>MediaRecorder.isTypeSupported(t));
    if(!mime)throw new Error('هذا الجهاز لا يدعم ترميز WebM عبر MediaRecorder.');
    const bitrate=Number($('bitrateSelect').value)||9000000;state.recorder=new MediaRecorder(state.stream,{mimeType:mime,videoBitsPerSecond:bitrate,audioBitsPerSecond:192000});state.appendQueue=Promise.resolve();state.writeError=null;state.chunks=[];
    state.recorder.ondataavailable=e=>{if(e.data&&e.data.size){const chunk=e.data.arrayBuffer();state.appendQueue=state.appendQueue.then(()=>chunk).then(buf=>api.appendRecording(buf)).catch(err=>{state.writeError=err;console.error(err);toast(`خطأ أثناء كتابة التسجيل: ${err.message}`,true);});}};
    state.recorder.onerror=e=>{console.error(e.error);toast(`خطأ في التسجيل: ${e.error?.message||'غير معروف'}`,true);};
    state.recorder.onstop=finalizeRecording;
    state.recorder.start(1000);state.recording=true;state.paused=false;state.startedAt=Date.now();state.elapsedBeforePause=0;state.busy=false;
    updateRecordingUI();state.timer=setInterval(updateTimer,250);setStatus('يتم التسجيل');toast('بدأ التسجيل بنجاح.');
    
  }catch(e){console.error(e);await api.cancelRecording().catch(()=>{});cleanupCapture();state.busy=false;state.recording=false;updateRecordingUI();setStatus('حدث خطأ');toast(`تعذر بدء التسجيل: ${e.message}`,true);}
}
function updateTimer(){if(!state.recording)return;const elapsed=state.elapsedBeforePause+(state.paused?0:Date.now()-state.startedAt);$('timer').textContent=fmtTime(elapsed);api.setFloatingState({recording:state.recording,paused:state.paused,time:$('timer').textContent});}
function updateRecordingUI(){api.setFloatingState({recording:state.recording,paused:state.paused,time:$('timer').textContent});const btn=$('recordBtn');btn.classList.toggle('is-recording',state.recording);btn.querySelector('span').textContent=state.recording?'إيقاف التسجيل':'بدء التسجيل';$('pauseBtn').disabled=!state.recording;$('pauseBtn').textContent=state.paused?'▶':'Ⅱ';$('recordState').textContent=!state.recording?'جاهز لبدء جلسة جديدة':state.paused?'التسجيل متوقف مؤقتاً':'يتم تسجيل الشاشة الآن';$('recordDot').parentElement.classList.toggle('recording',state.recording&&!state.paused);}
function togglePause(){if(!state.recording||!state.recorder)return;if(state.paused){state.recorder.resume();state.startedAt=Date.now();state.paused=false;setStatus('يتم التسجيل');}else{state.elapsedBeforePause+=Date.now()-state.startedAt;state.recorder.pause();state.paused=true;setStatus('التسجيل متوقف مؤقتاً');}updateRecordingUI();updateTimer();}
function toggleRecording(){if(state.recording)stopRecording();else startRecording();}
function stopRecording(){if(!state.recording||!state.recorder||state.recorder.state==='inactive')return;state.recording=false;state.paused=false;if(state.timer){clearInterval(state.timer);state.timer=null;}state.recorder.stop();setStatus('يتم حفظ التسجيل...');$('recordState').textContent='يتم حفظ الملف بأمان...';$('recordBtn').disabled=true;}
async function finalizeRecording(){
  try{await state.appendQueue;if(state.writeError)throw state.writeError;const result=await api.finishRecording();if(result?.filePath){toast(`تم حفظ التسجيل: ${result.filePath.split(/[\\/]/).pop()}`);await loadLibrary();}else toast('لم يتم حفظ ملف التسجيل.',true);}
  catch(e){await api.cancelRecording().catch(()=>{});toast(`فشل حفظ التسجيل: ${e.message}`,true);}
  finally{cleanupCapture();state.recording=false;state.paused=false;state.busy=false;$('recordBtn').disabled=false;$('timer').textContent='00:00:00';updateRecordingUI();setStatus('جاهز للتسجيل');}
}
async function cleanupCapture(){if(state.timer){clearInterval(state.timer);state.timer=null;}for(const s of [state.stream,state.desktopStream,state.micStream])s?.getTracks().forEach(t=>{try{t.stop();}catch(_){}});if(state.audioContext&&state.audioContext.state!=='closed')await state.audioContext.close().catch(()=>{});state.stream=null;state.desktopStream=null;state.micStream=null;state.audioContext=null;}
async function takeScreenshot(){
  if(!state.selectedSource){openSourceModal();toast('اختر مصدر الالتقاط أولاً.');return;}
  let capture=null;
  try{
    capture=await createCaptureStream(state.selectedSource.id,{withAudio:false});const track=capture.stream.getVideoTracks()[0];const imageCapture=window.ImageCapture?new ImageCapture(track):null;let blob;
    if(imageCapture&&imageCapture.grabFrame){const bitmap=await imageCapture.grabFrame();const canvas=document.createElement('canvas');canvas.width=bitmap.width;canvas.height=bitmap.height;canvas.getContext('2d').drawImage(bitmap,0,0);blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));bitmap.close?.();}
    else{const video=document.createElement('video');video.srcObject=capture.stream;video.muted=true;await video.play();await new Promise(r=>setTimeout(r,250));const canvas=document.createElement('canvas');canvas.width=video.videoWidth;canvas.height=video.videoHeight;canvas.getContext('2d').drawImage(video,0,0);blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));video.pause();video.srcObject=null;}
    if(!blob)throw new Error('تعذر إنشاء الصورة.');const data=await blobToDataUrl(blob);const result=await api.saveScreenshot(data,`ScreenPro-${Date.now()}.png`);if(!result.canceled){toast('تم حفظ لقطة الشاشة.');await loadLibrary();}
  }catch(e){toast(`فشل التقاط الصورة: ${e.message}`,true);}finally{if(capture){capture.stream.getTracks().forEach(t=>t.stop());capture.desktop.getTracks().forEach(t=>t.stop());}}
}
function blobToDataUrl(blob){return new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(r.result);r.onerror=reject;r.readAsDataURL(blob);});}
async function loadLibrary(){try{state.media=await api.listMedia();$('libraryCount').textContent=state.media.length;renderLibrary();}catch(e){toast(`تعذر تحميل المكتبة: ${e.message}`,true);}}
function renderLibrary(){const grid=$('mediaGrid');grid.innerHTML='';const q=$('librarySearch').value.trim().toLowerCase();const items=state.media.filter(m=>(state.filter==='all'||m.type===state.filter)&&m.name.toLowerCase().includes(q));if(!items.length){grid.innerHTML='<div class="empty-state"><div>▤</div><b>لا توجد ملفات مطابقة</b><span>ستظهر التسجيلات ولقطات الشاشة هنا بعد حفظها.</span></div>';return;}
  items.forEach(m=>{const card=document.createElement('article');card.className='media-card';const thumb=document.createElement('div');thumb.className='media-thumb';thumb.textContent=m.type==='image'?'▧':'▶';const info=document.createElement('div');info.className='media-info';const name=document.createElement('b');name.textContent=m.name;name.title=m.name;const meta=document.createElement('small');meta.textContent=`${m.type==='image'?'صورة':'فيديو'} · ${humanSize(m.size)} · ${new Date(m.modified).toLocaleDateString('ar-SA')}`;info.append(name,meta);const actions=document.createElement('div');actions.className='media-actions';const open=document.createElement('button');open.textContent=m.type==='image'?'فتح الصورة':'تشغيل';open.onclick=()=>m.type==='video'?api.openPlayer(m.path):api.openMedia(m.path);const folder=document.createElement('button');folder.textContent='المجلد';folder.onclick=()=>api.showInFolder(m.path);const del=document.createElement('button');del.textContent='حذف';del.onclick=async()=>{try{if(await api.deleteMedia(m.path)){toast('تم حذف الملف.');await loadLibrary();}}catch(e){toast(e.message,true);}};actions.append(open,folder,del);card.append(thumb,info,actions);grid.append(card);});
}
async function saveHotkeys(){const hotkeys={toggleRecording:$('hotkeyRecord').value,pauseRecording:$('hotkeyPause').value,screenshot:$('hotkeyShot').value};if(new Set(Object.values(hotkeys)).size!==3){toast('اختر اختصاراً مختلفاً لكل وظيفة.',true);return;}try{await api.setSetting('hotkeys',hotkeys);toast('تم حفظ الاختصارات العامة.');}catch(e){toast(`تعذر تسجيل الاختصارات: ${e.message}`,true);}}

init().catch(e=>{console.error(e);toast(`تعذر تشغيل التطبيق: ${e.message}`,true);});
