(() => {
  const $ = id => document.getElementById(id);
  const video = $('video'), canvas = $('canvas'), ctx = canvas.getContext('2d', {willReadFrequently:true});
  let stream = null, scanning = false, raf = 0, lastValue = '', toastTimer = 0, track = null, torchOn = false, installPrompt = null, scanLineAnimation = null, barcodeDetector = null;
  if ('BarcodeDetector' in window) { try { barcodeDetector = new BarcodeDetector({formats:['qr_code']}); } catch(e) {} }
  const historyKey = 'scanly-history-v1';
  const redirectKey = 'scanly-auto-redirect-v1';
  const languageKey = 'scanly-language-v1';
  let autoRedirect = localStorage.getItem(redirectKey) !== 'false';
  let language = localStorage.getItem(languageKey) === 'id' ? 'id' : 'en';
  const translations = {
    en: {history:'Scan history',install:'Install app',autoOn:'Auto-redirect: On',autoOff:'Auto-redirect: Off',language:'Language: English',eyebrow:'YOUR EVERYDAY QR TOOL',intro:'Web links, social profiles, payment QR codes and more. One quick scan is all it takes.',scanner:'SCANNER',liveScanner:'Live scanner',scanHint:'Position a QR code inside the frame',upload:'Upload image',privacy:'Camera processing happens on your device. Images are not uploaded.',scanResult:'SCAN RESULT',copy:'Copy',share:'Share',featureTitle:'Not just a normal scanner',featureText:'Scanly recognizes websites, Instagram, TikTok, contact details, Wi-Fi data, plain text and common payment QR formats.',yourDevice:'YOUR DEVICE',clearHistory:'Clear history',go:'Go to website',cameraOff:'Camera off',cameraActive:'Camera active',cameraStart:'Starting your camera…',cameraHelp:'Scanly starts automatically and keeps scanning while this page is open.',scanReady:'Hold steady. Scanning for a QR code…',position:'Position a QR code inside the frame',emptyHistory:'No scans yet. Your next scan will appear here.',paymentTitle:'Payment QR detected',paymentText:'Review the payment details in your trusted payment app. Scanly never initiates or confirms a payment.'},
    id: {history:'Riwayat pemindaian',install:'Pasang aplikasi',autoOn:'Redirect otomatis: Aktif',autoOff:'Redirect otomatis: Mati',language:'Bahasa: Indonesia',eyebrow:'ALAT QR HARIANMU',intro:'Tautan web, profil sosial, QR pembayaran, dan lainnya. Cukup satu kali pemindaian.',scanner:'PEMINDAI',liveScanner:'Pemindai langsung',scanHint:'Posisikan kode QR di dalam bingkai',upload:'Unggah gambar',privacy:'Pemrosesan kamera dilakukan di perangkatmu. Gambar tidak diunggah.',scanResult:'HASIL PEMINDAIAN',copy:'Salin',share:'Bagikan',featureTitle:'Lebih dari pemindai biasa',featureText:'Scanly mengenali situs web, Instagram, TikTok, kontak, data Wi-Fi, teks biasa, dan format QR pembayaran umum.',yourDevice:'PERANGKATMU',clearHistory:'Hapus riwayat',go:'Buka situs',cameraOff:'Kamera mati',cameraActive:'Kamera aktif',cameraStart:'Menyalakan kamera…',cameraHelp:'Scanly berjalan otomatis dan terus memindai selama halaman ini terbuka.',scanReady:'Tahan posisi. Memindai kode QR…',position:'Posisikan kode QR di dalam bingkai',emptyHistory:'Belum ada pemindaian. Hasil berikutnya akan muncul di sini.',paymentTitle:'QR pembayaran terdeteksi',paymentText:'Periksa detail pembayaran melalui aplikasi pembayaran tepercaya. Scanly tidak memulai atau mengonfirmasi pembayaran.'}
  };
  const tr = key => translations[language][key] || translations.en[key] || key;
  function applyLanguage() {
    document.documentElement.lang = language;
    document.querySelectorAll('[data-i18n]').forEach(el => { const key=el.dataset.i18n; if(translations[language][key]) el.textContent=tr(key); });
    $('languageLabel').textContent=tr('language');
    $('autoRedirectLabel').textContent=autoRedirect?tr('autoOn'):tr('autoOff');
    $('autoRedirectBtn').setAttribute('aria-pressed',String(autoRedirect));
    $('autoRedirectSwitch').classList.toggle('is-on',autoRedirect);
    $('goBtn').textContent=tr('go');
    $('cameraPlaceholder').querySelector('strong').textContent=tr('cameraStart');
    $('cameraPlaceholder').querySelector('span').textContent=tr('cameraHelp');
    if (!$('paymentNote').hidden) { $('paymentNote').querySelector('strong').textContent=tr('paymentTitle'); $('paymentNote').querySelector('span').textContent=tr('paymentText'); }
    if (!$('video').classList.contains('active')) setCameraStatus(false,tr('cameraOff'));
    else setCameraStatus(true,tr('cameraActive'));
  }
  function setAutoRedirect(value) {
    autoRedirect=value; localStorage.setItem(redirectKey,String(value));
    $('autoRedirectLabel').textContent=autoRedirect?tr('autoOn'):tr('autoOff');
    $('autoRedirectBtn').setAttribute('aria-pressed',String(autoRedirect));
    $('autoRedirectSwitch').classList.toggle('is-on',autoRedirect);
    toast(language==='id'?(autoRedirect?'Redirect otomatis diaktifkan':'Redirect otomatis dinonaktifkan'):(autoRedirect?'Auto-redirect enabled':'Auto-redirect disabled'));
  }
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
    $('resultSection').hidden=false;
    const translatedTitles={ 'Website link':'Tautan situs web','Instagram link':'Tautan Instagram','TikTok link':'Tautan TikTok','QRIS payment code':'Kode pembayaran QRIS','Wi-Fi network details':'Detail jaringan Wi-Fi','Contact card':'Kartu kontak','Email address':'Alamat email','Phone number':'Nomor telepon','Text detected':'Teks terdeteksi' };
    $('resultTitle').textContent=language==='id'?(translatedTitles[item.title]||item.title):item.title;
    $('resultType').textContent=item.type;
    $('resultPreview').textContent=item.preview;
    $('paymentNote').hidden=!item.payment;
    if(item.payment){$('paymentNote').querySelector('strong').textContent=tr('paymentTitle');$('paymentNote').querySelector('span').textContent=tr('paymentText');}
    $('copyBtn').onclick=async()=>{try{await navigator.clipboard.writeText(item.value);toast('Copied to clipboard');}catch{toast('Clipboard unavailable. Select and copy the result.');}};
    $('shareBtn').onclick=async()=>{if(navigator.share){try{await navigator.share({title:'Scanly scan result',text:item.value});}catch(e){}}else{try{await navigator.clipboard.writeText(item.value);toast('Sharing unavailable. Result copied instead.');}catch{toast('Sharing is not supported on this device.');}}};
    saveHistory({value:item.value,type:item.type,title:item.title,time:Date.now()});
    const goBtn=$('goBtn');
    goBtn.hidden=!isUrl(item.value);
    goBtn.onclick=()=>{ if(isUrl(item.value)) location.assign(item.value); };
    if(isUrl(item.value) && autoRedirect) {
      toast(language==='id'?'Membuka situs…':'Opening website…');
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
      scanning=true;setCameraStatus(true,tr('cameraActive'));$('scanHint').textContent=tr('scanReady');
      const caps=track.getCapabilities?.(); if(caps?.torch){$('flashBtn').hidden=false;} else {$('flashBtn').hidden=true;}
      raf=requestAnimationFrame(loop);
    } catch(error) { stopCamera(); toast(error.name==='NotAllowedError'?'Allow camera access to scan QR codes.':'Could not start camera. Try uploading an image instead.'); }
  }
  function stopCamera() {
    scanning=false;cancelAnimationFrame(raf);
    if(stream) stream.getTracks().forEach(t=>t.stop());
    stream=null;track=null;video.pause();video.srcObject=null;video.classList.remove('active');
    $('cameraPlaceholder').hidden=false;$('flashBtn').hidden=true;
    setCameraStatus(false,tr('cameraOff'));$('scanHint').textContent=tr('scanHint');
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
    if(!list.length){root.innerHTML='';const empty=document.createElement('div');empty.className='history-empty';empty.textContent=tr('emptyHistory');root.append(empty);return;}
    list.forEach(item=>{const b=document.createElement('button');b.className='history-item';const strong=document.createElement('strong');strong.textContent=item.title+' · '+item.type;const span=document.createElement('span');span.textContent=item.value;const time=document.createElement('span');time.textContent=new Date(item.time).toLocaleString();b.append(strong,span,time);b.addEventListener('click',()=>{showResult(item.value);$('historyPanel').hidden=true;});root.append(b);});
  }
  const menuBtn=$('menuBtn'), menuPanel=$('menuPanel');
  $('autoRedirectBtn').addEventListener('click',()=>setAutoRedirect(!autoRedirect));
  $('languageBtn').addEventListener('click',()=>{language=language==='en'?'id':'en';localStorage.setItem(languageKey,language);applyLanguage();toast(language==='id'?'Bahasa diubah ke Indonesia':'Language changed to English');});
  applyLanguage();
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