'use strict';
const api=window.screenpro;let isRecording=false,paused=false;
const $=id=>document.getElementById(id);
$('floatRecord').onclick=()=>api.floatingAction(isRecording?'stop':'start');
$('floatPause').onclick=()=>api.floatingAction(paused?'resume':'pause');
$('floatShot').onclick=()=>api.floatingAction('screenshot');
$('floatHide').onclick=()=>api.closeFloating();
api.on('floating:state',s=>{isRecording=!!s?.recording;paused=!!s?.paused;$('floatTimer').textContent=s?.time||'00:00:00';$('floatRecord').classList.toggle('active',isRecording);$('floatRecord').textContent=isRecording?'■':'●';$('floatPause').disabled=!isRecording;$('floatPause').textContent=paused?'▶':'Ⅱ';});
