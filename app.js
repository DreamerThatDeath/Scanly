(() => {
  const $ = id => document.getElementById(id);
  const video = $('video'), canvas = $('canvas'), ctx = canvas.getContext('2d', {willReadFrequently:true});
  let stream = null, scanning = false, raf = 0, lastValue = '', toastTimer = 0, track = null, torchOn = false, installPrompt = null, scanLineAnimation = null, barcodeDetector = null;
  if ('BarcodeDetector' in window) { try { barcodeDetector = new BarcodeDetector({formats:['qr_code']}); } catch(e) {} }
  const historyKey = 'scanly-history-v1';
  const safeHistory = () => { try { return JSON.parse(localStorage.getItem(historyKey) || '[]'); } catch { return []; } };
  const saveHistory = item => { const list = safeHistory().filter(x => x.value !== item.value); list.unshift(item); localStorage.setItem(historyKey, JSON.stringify(list.slice(0,30))); };
  const toast = (message, duration=2500) => { $('toast').textContent = message; $('toast').classList.add('show'); clearTimeout(toastTimer); toastTimer = setTimeout(()=>$('toast').classList.remove('show'),duration); };
  const setCameraStatus = (active, text) => { $('cameraStatus').classList.toggle('active',active); $('cameraStatus').lastChild.textContent = ' ' + text; };
  const isUrl = value => /^https?:\/\//i.test(value.trim());
  const safeHost = value => { try { return new URL(value).hostname.toLowerCase(); } catch { return ''; } };
  function parseTLV(data) {
    const out = {}; let i=0;
    while(i+4<=data.length) {
      const tag=data.slice(i,i+2), n=Number(data.slice(i+2,i+4));
      if(!/^\d{2}$/.test(tag)||!Number.isFinite(n)||n<0||i+4+n>data.length) break;
      out[tag]=data.slice(i+4,i+4+n); i+=4+n;
    }
    return out;
  }
  function inspect(value) {
    const trimmed = value.trim();
    const host = safeHost(trimmed);
    const lower = trimmed.toLowerCase();
    const tlv = parseTLV(trimmed);
    const qris = tlv['00']==='01' && (tlv['01']==='11'||tlv['01']==='12') && (tlv['53']==='360'||Object.values(tlv).some(v=>v.includes('A000000677')));
    if(qris) {
      const merchant = tlv['59'] || 'Merchant name not embedded';
      const amount = tlv['54'] ? Number(tlv['54']).toLocaleString('id-ID',{minimumFractionDigits:0,maximumFractionDigits:2}) : '';
      return {type:'PAYMENT QR',title:'QRIS payment code',preview:['Merchant: '+merchant,tlv['60']?'City: '+tlv['60']:'',amount?'Amount: '+amount+' (currency '+(tlv['53']||'unknown')+')':'Amount: Set by payment app','QR data: '+trimmed].filter(Boolean).join('\n'),value:trimmed,payment:true,warning:false,open:false};
    }
    if(isUrl(trimmed)) {
      let type='WEBSITE', title='Website link', payment=false;
      if(/(^|\.)instagram\.com$/.test(host)||host.endsWith('.instagram.com')) {type='INSTAGRAM';title='Instagram link';}
      else if(host==='tiktok.com'||host.endsWith('.tiktok.com')) {type='TIKTOK';title='TikTok link';}
      else if(/dana\.id|linkaja\.id|gopay|ovo\.id|shopeepay|shopee\.co\.id/.test(host+' '+lower)) {type='PAYMENT LINK';title='Payment link';payment=true;}
      const suspicious = !['https:'].includes(new URL(trimmed).protocol) || /xn--|@/.test(new URL(trimmed).hostname) || /bit\.ly|tinyurl|t\.co|cutt\.ly|shorturl/.test(host);
      return {type,title,preview:trimmed,value:trimmed,payment,warning:suspicious,open:true};
    }
    if(/^WIFI:/i.test(trimmed)) return {type:'WI-FI',title:'Wi-Fi network details',preview:trimmed,value:trimmed,open:false};
    if(/^BEGIN:VCARD/i.test(trimmed)) return {type:'CONTACT',title:'Contact card',preview:trimmed,value:trimmed,open:false};
    if(/^mailto:/i.test(trimmed)) return {type:'EMAIL',title:'Email address',preview:trimmed,value:trimmed,open:true,warning:false};
    if(/^tel:/i.test(trimmed)) return {type:'PHONE',title:'Phone number',preview:trimmed,value:trimmed,open:true,warning:false};
    return {type:'TEXT',title:'Text detected',preview:trimmed,value:trimmed,open:false};
  }
  function showResult(value) {
    if(!value || value===lastValue) return;
    lastValue=value;
    const item=inspect(value);
    $('resultSection').hidden=false; $('resultTitle').textContent=item.title; $('resultType').textContent=item.type;
    $('resultPreview').textContent=item.preview;
    $('paymentNote').hidden=!item.payment;
    $('copyBtn').onclick=async()=>{try{await navigator.clipboard.writeText(item.value);toast('Copied to clipboard');}catch{toast('Clipboard unavailable. Select and copy the result.');}};
    $('shareBtn').onclick=async()=>{if(navigator.share){try{await navigator.share({title:'Scanly scan result',text:item.value});}catch(e){}}else{try{await navigator.clipboard.writeText(item.value);toast('Sharing unavailable. Result copied instead.');}catch{toast('Sharing is not supported on this device.');}}};
    saveHistory({value:item.value,type:item.type,title:item.title,time:Date.now()});
    if(isUrl(item.value)) {
      toast('Opening website…');
      location.assign(item.value);
      return;
    }
    $('resultSection').scrollIntoView({behavior:'smooth',block:'nearest'});
  }
  function startScanLineAnimation() {
    const frame = document.querySelector('.scan-frame');
    const line = document.querySelector('.scan-line');
    if (!frame || !line) return;
    const travel = Math.max(0, frame.clientHeight - line.offsetHeight - 8);
    line.style.setProperty('--scan-distance', travel + 'px');
    if (typeof line.animate === 'function') {
      if (scanLineAnimation) scanLineAnimation.cancel();
      scanLineAnimation = line.animate(
        [{ transform: 'translate3d(0, 0, 0)' }, { transform: `translate3d(0, ${travel}px, 0)` }],
        { duration: 1650, iterations: Infinity, direction: 'alternate', easing: 'ease-in-out' }
      );
    } else {
      line.style.animation = 'scanLineFallback 1.65s ease-in-out infinite alternate';
    }
  }
  window.addEventListener('resize', () => requestAnimationFrame(startScanLineAnimation));
  requestAnimationFrame(startScanLineAnimation);
  async function decodeImage(source) {
    const w=source.videoWidth||source.naturalWidth||source.width, h=source.videoHeight||source.naturalHeight||source.height;
    if(!w||!h) return null;
    if(barcodeDetector) {
      try { const codes=await barcodeDetector.detect(source); if(codes.length) return codes[0].rawValue; } catch(e) {}
    }
    if(window.jsQR) {
      const scale=Math.min(1,960/Math.max(w,h)), sw=Math.max(1,Math.round(w*scale)), sh=Math.max(1,Math.round(h*scale));
      canvas.width=sw;canvas.height=sh;ctx.drawImage(source,0,0,sw,sh);
      const image=ctx.getImageData(0,0,sw,sh);
      const code=jsQR(image.data,sw,sh,{inversionAttempts:'dontInvert'});
      if(code) return code.data;
    }
    return null;
  }
  async function loop() {
    if(!scanning||video.readyState<2) { if(scanning) raf=requestAnimationFrame(loop); return; }
    try { const value=await decodeImage(video); if(value && value!==lastValue){showResult(value);toast('QR code detected');} } catch(e) {}
    if(scanning) raf=requestAnimationFrame(loop);
  }
  async function startCamera() {
    if(!navigator.mediaDevices?.getUserMedia){toast('Camera access requires HTTPS and a supported browser.');return;}
    try {
      stopCamera();
      stream=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:{ideal:'environment'},width:{ideal:1280},height:{ideal:720}}});
      track=stream.getVideoTracks()[0]; video.srcObject=stream; await video.play();
      video.classList.add('active');$('cameraPlaceholder').hidden=true;
      scanning=true;setCameraStatus(true,'Camera active');$('scanHint').textContent='Hold steady. Scanning for a QR code…';
      const caps=track.getCapabilities?.(); if(caps?.torch){$('flashBtn').hidden=false;} else {$('flashBtn').hidden=true;}
      raf=requestAnimationFrame(loop);
    } catch(error) { stopCamera(); toast(error.name==='NotAllowedError'?'Allow camera access to scan QR codes.':'Could not start camera. Try uploading an image instead.'); }
  }
  function stopCamera() {
    scanning=false;cancelAnimationFrame(raf);
    if(stream) stream.getTracks().forEach(t=>t.stop());
    stream=null;track=null;video.pause();video.srcObject=null;video.classList.remove('active');
    $('cameraPlaceholder').hidden=false;$('flashBtn').hidden=true;
    setCameraStatus(false,'Camera off');$('scanHint').textContent='Position a QR code inside the frame';
  }
  window.addEventListener('load', () => { startCamera(); }, {once:true});
  $('flashBtn').addEventListener('click',async()=>{if(!track)return;try{torchOn=!torchOn;await track.applyConstraints({advanced:[{torch:torchOn}]});$('flashBtn').textContent=torchOn?'Turn flashlight off':'Flashlight';}catch{toast('Flashlight is not supported.');}});
  $('uploadBtn').addEventListener('click',()=>$('fileInput').click());
  $('fileInput').addEventListener('change',async e=>{
    const file=e.target.files?.[0];if(!file)return;
    if(!file.type.startsWith('image/')){toast('Please choose an image file.');return;}
    try { const img=new Image();img.onload=async()=>{const value=await decodeImage(img);if(value){showResult(value);toast('QR code found in image');}else toast('No readable QR code found in that image.');URL.revokeObjectURL(img.src);};img.onerror=()=>toast('Could not read that image.');img.src=URL.createObjectURL(file); }
    catch{toast('Could not scan this image.');}
    e.target.value='';
  });
  function renderHistory(){
    const list=safeHistory(),root=$('historyList');root.innerHTML='';
    if(!list.length){root.innerHTML='<div class="history-empty">No scans yet. Your next scan will appear here.</div>';return;}
    list.forEach(item=>{const b=document.createElement('button');b.className='history-item';const strong=document.createElement('strong');strong.textContent=item.title+' · '+item.type;const span=document.createElement('span');span.textContent=item.value;const time=document.createElement('span');time.textContent=new Date(item.time).toLocaleString();b.append(strong,span,time);b.addEventListener('click',()=>{showResult(item.value);$('historyPanel').hidden=true;});root.append(b);});
  }
  const menuBtn=$('menuBtn'), menuPanel=$('menuPanel');
  const closeMenu=()=>{menuPanel.hidden=true;menuBtn.setAttribute('aria-expanded','false');};
  menuBtn.addEventListener('click',()=>{
    const opening=menuPanel.hidden;
    menuPanel.hidden=!opening;
    menuBtn.setAttribute('aria-expanded',String(opening));
  });
  document.addEventListener('click',e=>{
    if(!e.target.closest('.menu-wrap')) closeMenu();
  });
  document.addEventListener('keydown',e=>{if(e.key==='Escape')closeMenu();});
  $('historyBtn').addEventListener('click',()=>{closeMenu();$('historyPanel').hidden=false;renderHistory();});
  $('closeHistory').addEventListener('click',()=>$('historyPanel').hidden=true);
  $('historyPanel').addEventListener('click',e=>{if(e.target===$('historyPanel'))$('historyPanel').hidden=true;});
  $('clearHistory').addEventListener('click',()=>{localStorage.removeItem(historyKey);renderHistory();toast('Scan history cleared');});
  window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();installPrompt=e;$('installBtn').hidden=false;});
  $('installBtn').addEventListener('click',async()=>{
    closeMenu();
    if(installPrompt){
      installPrompt.prompt();
      await installPrompt.userChoice;
      installPrompt=null;
      $('installBtn').hidden=true;
      return;
    }
    toast('To install: open Scanly in Chrome, tap ⋮, then choose “Install app” or “Add to Home screen”.',6500);
  });
  window.addEventListener('appinstalled',()=>{$('installBtn').hidden=true;toast('Scanly installed successfully');});
  if('serviceWorker' in navigator && (location.protocol==='https:'||location.hostname==='localhost')) window.addEventListener('load',()=>navigator.serviceWorker.register('./sw.js').catch(()=>{}));
  if(window.matchMedia('(display-mode: standalone)').matches||window.navigator.standalone)$('installBtn').hidden=true;
  window.addEventListener('pagehide',stopCamera);
})();