'use strict';
const api=window.screenpro;const video=document.getElementById('video');let currentPath='';
api.on('player:source',data=>{if(!data?.url)return;currentPath=data.path;video.src=data.url;document.getElementById('fileName').textContent=data.path.split(/[\\/]/).pop();document.getElementById('playingName').textContent=document.getElementById('fileName').textContent;document.getElementById('empty').style.display='none';video.play().catch(()=>{});});
document.getElementById('speed').onchange=e=>video.playbackRate=Number(e.target.value);
document.getElementById('volume').oninput=e=>video.volume=Number(e.target.value);
document.getElementById('fullscreen').onclick=()=>{const stage=document.getElementById('stage');if(!document.fullscreenElement)stage.requestFullscreen?.();else document.exitFullscreen?.();};
document.getElementById('openFolder').onclick=()=>{if(currentPath)api.showInFolder(currentPath);};
document.getElementById('closePlayer').onclick=()=>window.close();
