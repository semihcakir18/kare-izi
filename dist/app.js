import {assign,describeFrame,distance} from './tracking.js';
import {facesIn,eyeFeatures} from './gaze.js';
import { Chess } from 'https://cdn.jsdelivr.net/npm/chess.js@1.4.0/+esm';
import {prepare,readEyes,fit} from './gaze.js';

const $ = id => document.getElementById(id);
const board = $('board'), video = $('video'), overlay = $('overlay');
const opera = '1. e4 e5 2. Nf3 d6 3. d4 Bg4 4. dxe5 Bxf3 5. Qxf3 dxe5 6. Bc4 Nf6 7. Qb3 Qe7 8. Nc3 c6 9. Bg5 b5 10. Nxb5 cxb5 11. Bxb5+ Nbd7 12. O-O-O Rd8 13. Rxd7 Rxd7 14. Rd1 Qe6 15. Bxd7+ Nxd7 16. Qb8+ Nxb8 17. Rd8# 1-0';
const pieces = {p:'♟',n:'♞',b:'♝',r:'♜',q:'♛',k:'♚'};
const files = 'abcdefgh';
const palette = ['#82e8cd','#ffacbf'];
const engine = new Worker(new URL('./engine.js',import.meta.url),{type:'module'});
let tournament=false;
let ranked=[], rankedFen=null, hls=null;
let liveActive=false, liveTraces=[[],[]];
let mode = 'demo', move = 13, moves = [], positions = [], flipped = false;
let timer, engineDelay, engineRequest = 0, engineAvailable = true, objectUrl;
let marks = [], samples = [], projection, calibrating = false, calibrationBusy = false, trace = [], lastFrame = -1, assetVersion = 0;
const targets = [[1,1],[6,1],[4,4],[1,6],[6,6]];
const toCoord = square => [files.indexOf(square[0]), 8-Number(square[1])];
const orient = ([x,y]) => flipped ? [7-x,7-y] : [x,y];
function load(pgn, at = 0) {
  const game = new Chess();
  game.loadPgn(pgn);
  moves = game.history({verbose:true});
  positions = [moves[0]?.before || game.fen(), ...moves.map(step => step.after)];
  move = Math.min(at,moves.length);
  $('timeline').max = moves.length;
  marks = []; $('syncTotal').textContent = '';
  $('moves').replaceChildren();
  moves.forEach((step,i) => {
    if (i%2 === 0) {
      const number = document.createElement('span');
      number.textContent = (Math.floor(i/2)+1) + '.';
      $('moves').append(number);
    }
    const button = document.createElement('button');
    button.textContent = step.san;
    button.dataset.ply = i+1;
    button.onclick = () => navigate(i+1);
    $('moves').append(button);
  });
  renderPosition();
}

function renderPosition() {
  const chess = new Chess(positions[move]);
  const last = moves[move-1];
  const squares = chess.board().flat();
  if (flipped) squares.reverse();
  board.replaceChildren();
  const target = calibrating ? targets[samples.length] : null;
  squares.forEach((piece,i) => {
    const x = i%8, y = Math.floor(i/8);
    const [file,rank] = orient([x,y]);
    const square = files[file]+(8-rank);
    const isTarget = target?.[0] === file && target?.[1] === rank;
    const cell = document.createElement(isTarget ? 'button' : 'div');
    cell.className = 'square' + ((x+y)%2 === 0 ? ' light' : '');
    if (square === last?.from || square === last?.to) cell.classList.add('last');
    if (piece) cell.innerHTML = '<span class="piece '+(piece.color==='w'?'white':'black')+'">'+pieces[piece.type]+'</span>';
    if (x===0) cell.insertAdjacentHTML('beforeend','<span class="rank">'+(8-rank)+'</span>');
    if (y===7) cell.insertAdjacentHTML('beforeend','<span class="file-coord">'+files[file]+'</span>');
    if (isTarget) {
      cell.classList.add('target');
      cell.setAttribute('aria-label',square+' örneğini kaydet');
      cell.onclick = recordTarget;
    }
    board.append(cell);
  });
  board.setAttribute('role',calibrating?'group':'img');
  board.setAttribute('aria-label', 'Satranç tahtası, ' + (last ? last.san + ' sonrası' : 'başlangıç') + '. ' + (chess.turn()==='w'?'Beyaz':'Siyah')+' oynar.');
  $('timeline').value = move;
  $('position').value = move + ' / ' + moves.length;
  $('prev').disabled = move===0;
  $('next').disabled = move===moves.length;
  $('mark').disabled = !objectUrl || !moves.length;
  $('moves').querySelectorAll('button').forEach(b => b.setAttribute('aria-current',Number(b.dataset.ply)===move?'true':'false'));
  draw();
  clearTimeout(engineDelay);
  const id = ++engineRequest;
  if (engineAvailable) {
    $('engine').innerHTML = '<p class="empty">Hesaplanıyor…</p>';
    engineDelay = setTimeout(() => engine.postMessage({id,fen:chess.fen()}),120);
  }
}

engine.onmessage = ({data:{id,candidates}}) => {
  if (id!==engineRequest) return;
  ranked=candidates; rankedFen=positions[move];
  $('engine').innerHTML = candidates.length ? candidates.slice(0,3).map(({san,score}) => {
    const rating = Math.abs(score)>9000 ? (score>0?'Beyaz mat':'Siyah mat') : (score/100).toLocaleString('tr-TR',{signDisplay:'exceptZero',minimumFractionDigits:2});
    return '<div class="engine-row"><strong>'+san+'</strong><span>'+rating+'</span></div>';
  }).join('') : '<p class="empty">Yasal hamle kalmadı.</p>';
};
engine.onerror = () => { engineAvailable=false; $('engine').innerHTML='<p class="empty">Yerel motor yüklenemedi.</p>'; };

function demoTrace(index, clock) {
  const sequence = index===0 ? ['e4','c4','f7','b7','e5','f3','b3'] : ['e5','d6','f6','b5','g4','e7','c6'];
  const active = (move + Math.floor(clock/650)) % sequence.length;
  return Array.from({length:7},(_,i) => {
    const arrow = moves[move];
    const square = i%3===0 && arrow ? (i===6 ? arrow.to : arrow.from) : sequence[(active+i)%sequence.length];
    const [x,y] = toCoord(square);
    return [x+Math.sin(move+i*4+index)*.17,y+Math.cos(move-i*2+index)*.16];
  });
}
function draw() {
  const lists = liveActive ? liveTraces : mode==='demo' ? [demoTrace(0,performance.now()),demoTrace(1,performance.now())] : [trace,[]];
  const visibility = [$('whiteTrace').checked,$('blackTrace').checked];
  const counts = new Map();
  let art = '<defs>'+palette.map((color,i) => '<radialGradient id="heat'+i+'"><stop stop-color="'+color+'" stop-opacity=".57"/><stop offset="1" stop-color="'+color+'" stop-opacity="0"/></radialGradient>').join('')+'</defs>';
  lists.forEach((points,index) => {
    if (!visibility[index] || !points.length || calibrating) return;
    const centers = points.map(p => orient(p).map(n => (n+.5)*100));
    points.forEach(([x,y]) => {
      const square = files[Math.round(x)]+(8-Math.round(y));
      counts.set(square,(counts.get(square)||0)+1);
    });
    if ($('heat').checked) art += centers.map(([x,y]) => '<circle cx="'+x+'" cy="'+y+'" r="100" fill="url(#heat'+index+')"/>').join('');
    const color = palette[index];
    art += '<polyline points="'+centers.join(' ')+'" fill="none" stroke="'+color+'" stroke-width="2.5" stroke-opacity=".72"/>';
    art += centers.map(([x,y],i) => '<circle cx="'+x+'" cy="'+y+'" r="'+(i===centers.length-1?13:5)+'" fill="'+color+'" fill-opacity=".85" stroke="#182031" stroke-width="2"/>').join('');
  });
  overlay.innerHTML = art;
  const total = [...counts.values()].reduce((a,b)=>a+b,0);
  $('attention').innerHTML = [...counts.entries()].sort((a,b)=>b[1]-a[1]).slice(0,4).map(([square,count]) => {
    const percentage = Math.round(count/total*100);
    return '<div class="attention-row"><strong>'+square+'</strong><span class="bar"><i style="width:'+percentage+'%"></i></span><span>%'+percentage+'</span></div>';
  }).join('') || '<div class="empty">Görüntülenecek bakış örneği yok.</div>';
}

function navigate(ply) {
  move = Math.max(0,Math.min(moves.length,ply));
  renderPosition();
}
function stop() { clearInterval(timer); timer=undefined; $('play').textContent='Oynat'; }
function setMode(value) {
  stop();
  video.pause();
  calibrating=false;
  trace=[];
  mode=value;
  const demo = value==='demo';
  $('demoMode').setAttribute('aria-pressed',demo);
  $('uploadMode').setAttribute('aria-pressed',!demo);
  $('custom').hidden=demo;
  $('blackLegend').hidden=!demo;
  $('traceLabel').textContent=demo?'Beyaz':'Oyuncu';
  $('dataType').textContent=demo?'Simülasyon':'Kalibre video';
  $('dataNote').textContent=demo?'Bu örnekteki göz izleri sentetik, hamleler 1858’deki Opera Partisi’nden.':'Kareler, göz konumundan yapılan yaklaşık tahminleri gösterir.';
  $('gameName').textContent=demo?'Opera Partisi':'Video analizi';
  $('players').textContent=demo?'Paul Morphy · Brunswick Dükü ve Kont Isouard':'PGN ve video kaydını yükle';
  load(demo?opera:$('pgn').dataset.loaded || '',demo?13:0);
  if (!demo && projection) readFrame();
}

$('demoMode').onclick=()=>{if(mode!=='demo') setMode('demo');};
$('uploadMode').onclick=()=>{if(mode!=='video') setMode('video');};
$('prev').onclick=()=>{stop(); navigate(move-1);};
$('next').onclick=()=>{stop(); navigate(move+1);};
$('timeline').oninput=()=>{stop(); navigate(Number($('timeline').value));};
$('flip').onclick=()=>{flipped=!flipped; renderPosition();};
$('play').onclick=async ()=>{
  if(mode==='video' && objectUrl){
    if(video.paused) { try { await video.play(); } catch { status('Video oynatılamadı.'); } }
    else video.pause();
    return;
  }
  if(mode!=='demo') {status('Oynatmak için video seç.'); return;}
  if(timer) {stop();return;}
  if(move===moves.length) navigate(0);
  $('play').textContent='Duraklat';
  timer=setInterval(()=>{navigate(move+1);if(move===moves.length)stop();},1350);
};
['whiteTrace','blackTrace','heat'].forEach(id=>$(id).onchange=draw);
setInterval(()=>{if(mode==='demo' && timer) draw();},160);
function status(message) { $('cameraStatus').textContent=message; }

$('loadPgn').onclick=()=>{
  try {
    const pgn=$('pgn').value.trim();
    if(!pgn) {status('PGN metnini yapıştır.');return;}
    load(pgn);
    $('pgn').dataset.loaded=pgn;
    $('players').textContent='Yüklenen PGN';
    status('Parti yüklendi. Bir hamle seçip videodaki zamanını işaretleyebilirsin.');
  } catch { status('PGN okunamadı. Hamleleri ve başlıkları kontrol et.'); }
};
$('videoFile').onchange=()=>{
  const file=$('videoFile').files[0];
  if(!file) return;
  assetVersion++;
  video.pause();
  if(objectUrl) URL.revokeObjectURL(objectUrl);
  objectUrl=URL.createObjectURL(file);
  video.src=objectUrl;
  video.hidden=false;
  projection=null;
  calibrating=false;
  trace=[];
  marks=[]; $('syncTotal').textContent='';
  lastFrame=-1;
  $('calibrate').disabled=true;
  $('calibrate').textContent='Bakışı kalibre et';
  status('Video açılıyor…');
  renderPosition();
};
video.onloadeddata=()=>{
  $('calibrate').disabled=false;
  status('Kalibrasyon için oyuncunun beş farklı hedef kareye baktığı anları videoda bul.');
};
video.onerror=()=>{ $('calibrate').disabled=true;status('Video açılamadı. Tarayıcının desteklediği bir MP4 veya WebM dosyası seç.'); };
$('calibrate').onclick=async ()=>{
  if(calibrationBusy) return;
  if(calibrating){
    calibrating=false; $('calibrate').textContent='Bakışı kalibre et'; renderPosition(); status('Kalibrasyon durduruldu.'); return;
  }
  calibrationBusy=true;
  const version=assetVersion;
  video.pause();
  $('calibrate').disabled=true;
  status('Göz takip modeli yükleniyor…');
  try {
    await prepare();
    if(version!==assetVersion || mode!=='video') return;
    projection=null; trace=[]; samples=[]; calibrating=true;
    $('calibrate').textContent='Kalibrasyonu iptal et';
    promptTarget();
    renderPosition();
  } catch { if(version===assetVersion) status('Model yüklenemedi. Bağlantıyı kontrol edip tekrar dene.'); }
  finally { calibrationBusy=false; if(version===assetVersion) $('calibrate').disabled=false; }
};
function promptTarget(){
  const [x,y]=targets[samples.length];
  status((samples.length+1)+'/5 · Oyuncunun '+files[x]+(8-y)+' karesine baktığı ana git, duraklat ve işaretli kareye tıkla.');
}
function recordTarget(){
  if(!video.paused || video.seeking) {status('Kareyi kaydetmek için videoyu duraklat ve görüntünün gelmesini bekle.');return;}
  if(samples.some(p=>Math.abs(p.time-video.currentTime)<.04)) {status('Bu video karesi zaten kullanıldı. Oyuncunun yeni hedefe baktığı ana git.');return;}
  const eyes=safeReadEyes();
  if(!eyes) {status('Gözler seçilemiyor. Yüzün kameraya daha net göründüğü bir kare seç.');return;}
  samples.push({eyes,target:targets[samples.length],time:video.currentTime});
  if(samples.length===targets.length){
    calibrating=false;
    $('calibrate').textContent='Yeniden kalibre et';
    try { projection=fit(samples);status('Kalibrasyon hazır. Bakış izini görmek için videoyu oynat.');readFrame(); }
    catch(error) {status(error.message);}
  } else promptTarget();
  renderPosition();
}

$('mark').onclick=()=>{
  marks=marks.filter(mark=>mark.ply!==move && Math.abs(mark.time-video.currentTime)>.05);
  marks.push({ply:move,time:video.currentTime});
  marks.sort((a,b)=>a.time-b.time);
  $('syncTotal').textContent=marks.length+' zaman işareti';
  status('Hamle '+move+' videoda '+video.currentTime.toFixed(1)+' saniyeye bağlandı.');
};
function safeReadEyes(){ try { return readEyes(video); } catch { return null; } }
function readFrame(){
  if(!projection || mode!=='video' || video.readyState<2) return;
  const eyes=safeReadEyes();
  const point=eyes && projection(eyes);
  if(point?.every(value=>value>=-.45 && value<=7.45)){
    const previous=trace.at(-1);
    trace=[...trace.slice(-17),previous ? point.map((v,i)=>.58*v+.42*previous[i]) : point];
  } else { trace=trace.slice(1); }
  draw();
}
video.onseeked=()=>{trace=[];lastFrame=-1;readFrame();syncPosition();};
video.onplay=()=>{$('play').textContent='Duraklat';};
video.onpause=()=>{$('play').textContent='Oynat';};
video.onended=()=>{$('play').textContent='Oynat';};
function syncPosition(){
  if(mode!=='video' || !marks.length) return;
  const marker=marks.findLast(mark=>mark.time<=video.currentTime);
  const ply=marker?.ply ?? 0;
  if(move!==ply) navigate(ply);
}
setInterval(()=>{
  if(mode!=='video' || video.paused || video.seeking || video.currentTime===lastFrame) return;
  lastFrame=video.currentTime;
  syncPosition();
  readFrame();
},125);
setMode('demo');



const feed = $('feed');
const cams = [$('cam0'), $('cam1')];
let profiles=[[],[]], previous=[null,null], visible=[], scene=null, lastScene=null, selectedRole=null, matchObjectUrl=null;
let streak=[0,0];
let viewBanks=[[],[]], activeViews=[null,null], lastTime=-1;
const names=i=>$('name'+i).value.trim() || (i?'Siyah':'Beyaz');
let fits = [null,null], anchors = [[],[]], frozen = null, trackingTimer, connecting=false;
function resetTracking(){
  streak=[0,0]; profiles=[[],[]]; previous=[null,null]; visible=[]; scene=null; lastScene=null; selectedRole=null; viewBanks=[[],[]]; activeViews=[null,null]; lastTime=-1;
  cams.forEach(c=>c.eyes=null); fits=[null,null]; anchors=[[],[]]; liveTraces=[[],[]]; frozen=null;
  cams.forEach(c=>c.getContext('2d').clearRect(0,0,c.width,c.height));
  $('trackingStatus').textContent='Tanıtmak istediğin oyuncunun düğmesini seç.';
  draw();
}
function closeLive(){
  document.body.classList.remove('match-review'); tournament=false; feed.loop=false;
  clearInterval(trackingTimer);
  hls?.destroy(); hls=null; $('prediction').textContent=''; $('measure').textContent=''; $('features').width=1;
  liveActive=false;
  if(matchObjectUrl){URL.revokeObjectURL(matchObjectUrl);matchObjectUrl=null;}
  feed.pause(); feed.removeAttribute('src'); feed.load();
  feed.hidden=true; $('tracking').hidden=true;
  $('demoMode').disabled=false; $('uploadMode').disabled=false;
  $('custom').hidden=false;
  Array.from($('custom').children).forEach(el=>el.hidden=false);
  video.hidden=!objectUrl;
  resetTracking();
  setMode('demo');
}
function liveFrame(){
  if(!liveActive || feed.readyState<2 || !feed.videoWidth) return;
  if(feed.currentTime===lastTime || frozen) return;
  lastTime=feed.currentTime;
  let faces;
  try { faces=facesIn(feed); } catch { faces=[]; }
  showFeatures(faces);
  const frame=describeFrame(feed,faces); visible=frame.people; scene=frame.scene;
  if(tournament){renderTournament(frame.people);return;}
  const cut=!lastScene || distance(scene,lastScene)>.15;
  lastScene=scene;
  if(cut){streak=[0,0];previous=[null,null];liveTraces=[[],[]];activeViews=[null,null];}
  const paired=profiles.every(list=>list.length) ? assign(visible,profiles,previous) : [null,null];
  const notes=[];
  paired.forEach((candidate,i)=>{
    const last=previous[i];
    const continuous=candidate && last && Math.hypot(candidate.x-last.x,candidate.y-last.y)<.11 && Math.abs(candidate.h/last.h-1)<.4;
    streak[i]=candidate ? (continuous?streak[i]+1:1) : 0;
    const person=streak[i]>=3 ? candidate : null;
    const canvas=cams[i], ctx=canvas.getContext('2d');
    canvas.parentElement.querySelector('figcaption').textContent=names(i);
    canvas.eyes=null;
    if(!person){
      ctx.clearRect(0,0,240,240);liveTraces[i]=[];activeViews[i]=null;
      notes.push(names(i)+' · '+(profiles.every(p=>p.length)?'Güvenli eşleşme yok':'Oyuncu tanıtımı bekleniyor'));return;
    }
    const {x,y,w,h,face}=person;
    const size=Math.min(feed.videoWidth,feed.videoHeight,Math.max(w*feed.videoWidth,h*feed.videoHeight)*1.4);
    ctx.drawImage(feed,Math.max(0,Math.min(feed.videoWidth-size,x*feed.videoWidth-size/2)),Math.max(0,Math.min(feed.videoHeight-size,y*feed.videoHeight-size/2)),size,size,0,0,240,240);
    const eyes=eyeFeatures(face);
    canvas.eyes=eyes;
    // Require matching composition, subject location, scale and face orientation
    // before reusing any camera-specific calibration.
    const pose=(face[1].x-x)/w, pitch=(face[1].y-y)/h;
    const compatible=v=>distance(v.scene,scene)<.10 && Math.hypot(v.x-x,v.y-y)<.09 && Math.abs(v.h/h-1)<.3 && Math.abs(v.pose-pose)<.18 && Math.abs(v.pitch-pitch)<.15;
    let view=viewBanks[i].find(compatible);
    if(!view){view={scene,x,y,h,pose,pitch,anchors:[],fit:null};}
    if(view!==activeViews[i])liveTraces[i]=[];
    activeViews[i]=view; fits[i]=view.fit; anchors[i]=view.anchors;
    const point=eyes && view.fit?.(eyes);
    const valid=point?.every(v=>v>=-.45 && v<=7.45);
    liveTraces[i]=valid?[...liveTraces[i].slice(-17),point]:[];
    notes.push(names(i)+' · '+(!eyes?'Gözler seçilemiyor':valid?'Tahmini kare '+files[Math.round(point[0])]+(8-Math.round(point[1])):view.fit?'Tahta dışında':'Bu açı için kalibrasyon '+anchors[i].length+'/5'));
  });
  showCandidate();
  previous=paired;
  $('trackingStatus').textContent=notes.join('\n');
  draw();
}
[0,1].forEach(i=>$('ref'+i).onclick=()=>{
  selectedRole=i; $('liveStatus').textContent=names(i)+' kadraja geldiğinde yüzüne tıkla.';
});
feed.onclick=e=>{
  if(selectedRole===null) return;
  const r=feed.getBoundingClientRect(), x=(e.clientX-r.left)/r.width,y=(e.clientY-r.top)/r.height;
  const hits=visible.filter(p=>Math.abs(x-p.x)<=p.w*.6 && Math.abs(y-p.y)<=p.h*.6);
  if(hits.length!==1 || !hits[0].shirt){$('liveStatus').textContent='Yüzün ve omuzların net göründüğü bir an seç.';return;}
  const role=selectedRole;
  profiles[role].push(hits[0].shirt); selectedRole=null;
  $('liveStatus').textContent=names(role)+' için görünüm kaydedildi.';
};
[0,1].forEach(i=>$('sample'+i).onclick=()=>{
  if(!activeViews[i] || !cams[i].eyes){$('liveStatus').textContent='Örnek için bu oyuncunun güvenle eşleşmesini ve gözlerinin görünmesini bekle.';return;}
  frozen={i,eyes:[...cams[i].eyes],view:activeViews[i]};
  feed.pause();
  $('trackingStatus').textContent='Dondurulan anda oyuncunun baktığı kareye tahtada tıkla.';
});
board.addEventListener('click',event=>{
  if(!liveActive || !frozen) return;
  const rect=board.getBoundingClientRect();
  const target=orient([Math.floor(8*(event.clientX-rect.left)/rect.width),Math.floor(8*(event.clientY-rect.top)/rect.height)]);
  const {i,eyes,view}=frozen;
  if(!viewBanks[i].includes(view)) viewBanks[i].push(view);
  if(anchors[i].some(a=>a.target.join()===target.join())){ $('trackingStatus').textContent='Bu kare zaten kaydedildi. Farklı bir an için yeniden örnek al.'; }
  else {
    anchors[i].push({eyes,target});
    if(anchors[i].length>=5){
      try{view.fit=fits[i]=fit(anchors[i]);}
      catch(err){view.anchors=anchors[i]=[];view.fit=fits[i]=null;$('liveStatus').textContent=err.message;}
    }
  }
  frozen=null; feed.play().catch(()=>{$('liveStatus').textContent='Video oynatılamadı.';});
});
$('regions').onclick=()=>{resetTracking();feed.play().catch(()=>{});};
$('disconnect').onclick=()=>{closeLive();$('liveStatus').textContent='Yayın kapatıldı.';};
$('liveForm').onsubmit=async event=>{
  event.preventDefault();
  if(connecting) return;
  if(liveActive) closeLive();
  connecting=true;
  const button=event.currentTarget.querySelector('button');button.disabled=true;
  $('liveStatus').textContent='YouTube yayın adresi çözümleniyor…';
  try{
    const response=await fetch('/api/live',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({url:$('liveUrl').value.trim()})});
    if(!response.ok) throw Error(({400:'Geçerli bir YouTube video veya canlı yayın bağlantısı gir.',422:'Bu video şu anda canlı değil.',502:'Sunucu YouTube yayın akışına erişemedi.',504:'YouTube yanıt süresi doldu.'})[response.status]||'Canlı yayın sunucusuna erişilemedi.');
    const data=await response.json();
    await startMatch(data.src);
  }catch(error){ if(liveActive)closeLive();$('liveStatus').textContent=error.message; }
  finally{connecting=false;button.disabled=false;}
};

async function startMatch(src){
    setMode('video');
    liveActive=true;resetTracking();
    $('demoMode').disabled=true;$('uploadMode').disabled=true;
    for(const el of $('custom').children) el.hidden=el.tagName!=='DETAILS';
    $('blackLegend').hidden=false;$('traceLabel').textContent='Beyaz';
    $('gameName').textContent='Canlı analiz';$('players').textContent='Tahta konumunu maçın PGN kaydından seç.';
    $('dataType').textContent='Canlı tahmin';$('dataNote').textContent='Kıyafet ve kareler arası konumla eşleştirilir. Her farklı kamera açısı için bakış kalibrasyonu gerekir.';
    feed.hidden=false;$('tracking').hidden=false;
    if(src.includes('.m3u8')){
      const {default:Hls}=await import('https://cdn.jsdelivr.net/npm/hls.js@1.5.18/dist/hls.mjs');
      if(Hls.isSupported()){
        hls=new Hls(); hls.loadSource(src); hls.attachMedia(feed);
        await new Promise((resolve,reject)=>{
          const timeout=setTimeout(()=>reject(Error('Kayıt yükleme zaman aşımı')),20000);
          hls.once(Hls.Events.MANIFEST_PARSED,()=>{clearTimeout(timeout);resolve();});
          hls.on(Hls.Events.ERROR,(_,e)=>{if(e.fatal){clearTimeout(timeout);reject(Error(e.details));}});
        });
      }else feed.src=src;
    }else feed.src=src;
    await feed.play();
    $('liveStatus').textContent='Göz takip modeli yükleniyor…';
    await prepare();$('liveStatus').textContent='Yayın bağlı.';
    trackingTimer=setInterval(liveFrame,200);

}
$('matchFile').onchange=async ()=>{
  const file=$('matchFile').files[0]; if(!file || connecting)return;
  if(liveActive)closeLive();
  connecting=true; matchObjectUrl=URL.createObjectURL(file);
  try{await startMatch(matchObjectUrl);}
  catch(e){closeLive();$('liveStatus').textContent=e.message;}
  finally{connecting=false;$('matchFile').value='';}
};
feed.onended=()=>{liveTraces=[[],[]];draw();$('liveStatus').textContent='Görüntü sona erdi.';};

function showFeatures(faces){
  const layer=$('features');
  layer.width=feed.videoWidth;layer.height=feed.videoHeight;
  const ctx=layer.getContext('2d');
  for(const face of faces){
    const xs=face.map(p=>p.x),ys=face.map(p=>p.y);
    ctx.strokeStyle='#82e8cd';ctx.lineWidth=3;
    ctx.strokeRect(Math.min(...xs)*layer.width,Math.min(...ys)*layer.height,(Math.max(...xs)-Math.min(...xs))*layer.width,(Math.max(...ys)-Math.min(...ys))*layer.height);
    for(const index of [33,133,159,145,468,362,263,386,374,473]){
      const pt=face[index];if(!pt)continue;
      ctx.fillStyle=index===468||index===473?'#ffbb46':'#86f4e0';
      ctx.beginPath();ctx.arc(pt.x*layer.width,pt.y*layer.height,3,0,Math.PI*2);ctx.fill();
    }
  }
  $('measure').textContent=feed.currentTime.toFixed(1)+' sn · '+faces.length+' yüz · Turkuaz: yüz ve göz sınırları · Sarı: iris merkezi';
}
function showCandidate(){
  const side=positions[move].split(' ')[1]==='w'?0:1;
  const points=liveTraces[side];
  const out=$('prediction');
  if(points.length<3 || rankedFen!==positions[move] || !ranked.length){out.textContent=tournament?'Göz sinyali ve konum değerlendirmesi bekleniyor.':'Bakış destekli aday için sıradaki oyuncudan kalibre edilmiş göz verisi bekleniyor.';return;}
  const proximity=square=>{
    const [x,y]=toCoord(square);
    return points.reduce((sum,[a,b])=>sum+Math.exp(-((x-a)**2+(y-b)**2)/2),0)/points.length;
  };
  const scored=ranked.map(m=>({m,focus:.4*proximity(m.from)+.6*proximity(m.to)})).filter(v=>v.focus>.13);
  scored.sort((a,b)=>(b.m.score-a.m.score)*(side?-1:1)+140*(b.focus-a.focus));
  out.textContent=scored.length?'Bakış destekli aday · '+scored[0].m.san+' ('+scored[0].m.from+' → '+scored[0].m.to+')':'Bakış izi yasal bir hamleyi ayırt etmiyor.';
}
$('recent').onclick=async ()=>{
  if(connecting)return;
  if(liveActive)closeLive();
  connecting=true;
  try{
    $('liveStatus').textContent='Cenevre kaydı açılıyor…';
    tournament=true;
    await startMatch('./geneva-gukesh.mp4');
    const fen='r2qkb1r/pp1n1pp1/2p2n1p/4pb2/4N3/3P1NP1/PPP2PBP/R1B1QRK1 b kq - 0 9';
    load('[SetUp "1"]\n[FEN "'+fen+'"]\n\n*');
    $('name0').value='Sindarov';$('name1').value='Gukesh';
    $('gameName').textContent='Sindarov – Gukesh · 9. hamle';
    $('players').textContent='Cenevre · 7 Aralık 2026 · Siyah oynar';
    $('liveStatus').textContent='Chess.com News maç kaydı · 00:21–00:34 · Gukesh kamerası';
    $('dataType').textContent='Kalibrasyonsuz bölge tahmini';
    $('dataNote').textContent='İrisin göz köşelerine göre konumu geniş bir tahta bölgesine eşlenir. Kamera yönü yaklaşık kabul edilmiştir. Kare doğruluğu ölçülmemiştir.';
    $('tracking').hidden=true;
    document.body.classList.add('match-review'); feed.loop=true;
    feed.controls=true;
  }catch(e){if(liveActive)closeLive();$('liveStatus').textContent='Kayıt açılamadı · '+e.message;}
  finally{connecting=false;}
};

function renderTournament(people){
  // This excerpt contains a single, manually identified player. No replayed
  // moves or subsequent frames are used as features.
  const eyes=people.length===1 ? eyeFeatures(people[0].face) : null;
  if(eyes){
    const limit=v=>Math.max(.5,Math.min(6.5,v));
    const x=limit(3.5+(eyes[0]-.5)*10);
    const y=limit(3.5+eyes[1]*10);
    liveTraces[1]=[...liveTraces[1].slice(-11),[x,y]];
  }else liveTraces[1]=[];
  if(lastReplayTime>feed.currentTime)liveTraces[1]=[];
  lastReplayTime=feed.currentTime;
  showCandidate();draw();
}
let lastReplayTime=-1;
$('leaveReview').onclick=()=>{closeLive();$('liveStatus').textContent='Kayıt kapatıldı.';};
