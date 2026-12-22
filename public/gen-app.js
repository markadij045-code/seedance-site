function toggleSidebar(){
  document.getElementById('sidebar').classList.toggle('open');
  document.getElementById('sidebarBackdrop').classList.toggle('open');
}

/* Тарифная сетка видео утверждена владельцем 2026-12-14:
   HappyWan — секунды × ставка качества (12/24/48 🐭) + 39 🐭 фикса;
   Seedance — прежняя формула до сверки себестоимости cometapi. */
var MODELS={
 'wan-3.0':{name:'HappyWan',api:'wan-3.0',provider:'ranvik',max:45,qualities:{'480p':0,'720p':0,'1080p':0},pricing:{mode:'persec',fixed:39,rates:{'480p':12,'720p':24,'1080p':48}}},
 'seedance-2.0':{name:'Seedance 2.0',base:129,per:15,max:15,api:'seedance-2-0',provider:'cometapi',qualities:{'480p':0,'720p':200,'1080p':300},pricing:{mode:'legacy'}},
 'seedance-2.5':{name:'Seedance 2.5',base:199,per:30,max:30,api:'seedance-2-5',provider:'cometapi',qualities:{'480p':0,'720p':200,'1080p':300},pricing:{mode:'legacy'}}
};
var STYLES={
 'real':{name:'Реализм',ico:'🎥',desc:'Живая картинка как съёмка на камеру: фактура, свет, дыхание кадра.'},
 'cartoon':{name:'Мультфильм',ico:'🎭',desc:'Мягкие формы, яркая палитра, как рисованный мультик.'},
 'anime':{name:'Аниме',ico:'🌸',desc:'Японская школа: выразительные глаза, чистые линии, драматический свет.'},
 'noir':{name:'Нуар',ico:'🌑',desc:'Чёрно-белое настроение, тени, дождь и детектив.'}
};
var MAXIMG=10, MAXVIDSEC=15, MAXAUDSEC=15, MAXVIDMB=20, MAXAUDMB=5;
var modelKey='seedance-2.5';
var styleKey='real';
var enhance=true;
var orientation='16:9';
var quality='480p';
var seconds=5;
var refs=[];
var refVideo=null, refAudio=null;
var restoring=false, stage='setup', paidSeen=false, activePaymentId=null;
var sendBtn=document.getElementById('sendBtn'), statusEl=document.getElementById('status');
var rz=(window.RZ)?RZ.mount('rzZone',{aspect:orientation,doneTitle:'Твоё видео готово',workTitle:'Съёмка идёт... обычно 1–5 минут'}):null;
var promptBox=document.getElementById('promptBox'), pop=document.getElementById('popMenu'), studio=document.getElementById('stage');
var refPrev=document.getElementById('refPrev'), refRow=document.getElementById('refRow');
sendBtn.insertAdjacentHTML('beforeend','<span style="display:none">Оплатить</span>');
var token=''; try{ token=localStorage.getItem('seedgen_token')||localStorage.getItem('yk_token')||''; }catch(e){}
var consentBox=document.createElement('div');
consentBox.id='genConsent';
consentBox.style.cssText='margin:8px 0 0;display:flex;flex-direction:column;gap:4px;font:400 .74rem Inter,sans-serif;color:#9ca3af';
consentBox.innerHTML='<label style="display:flex;gap:6px;align-items:flex-start;cursor:pointer"><input type="checkbox" id="accOffer"> <span>Принимаю <a href="/legal.html#offer" target="_blank" style="color:#A3E635">оферту</a> и правила платежей</span></label>'
 +'<label style="display:flex;gap:6px;align-items:flex-start;cursor:pointer"><input type="checkbox" id="accPd"> <span>Даю согласие на <a href="/legal.html#policy" target="_blank" style="color:#A3E635">обработку персональных данных</a></span></label>';
if(studio&&studio.parentNode) studio.parentNode.insertBefore(consentBox, studio.nextSibling);
var popKind=null;
var savedRange=null;

/* --- стена работ (лента) + отмена/повтор --- */
var TAPE_KEY='seedgen_gen_tape';
var tape=[];
var undoStack=[], redoStack=[];
var durSnap=null;
var EXAMPLES=[
 'Кот-космонавт плывёт сквозь звёзды, мягкое свечение иллюминаторов',
 'Гигантский кот идёт по ночному городу, неон отражается в лужах',
 'Кот-рыцарь в доспехах идёт на дракона, дым и искры',
 'Котёнок танцует под весёлую музыку в солнечной комнате'
];
function escAttr(s){ return String(s||'').replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;'); }
function tapeUid(){ return 'v'+Date.now().toString(36)+Math.floor(Math.random()*1e4).toString(36); }
function tapeLoad(){
  try{ var t=JSON.parse(localStorage.getItem(TAPE_KEY)||'null'); if(Array.isArray(t)) return t; }catch(e){}
  var l=histLoad();
  return l.map(function(h,i){ return {id:'h'+i,url:h.url,name:h.name||'видео',prompt:h.name||'видео',date:h.date,aspect:'16:9',status:'done',ts:0}; });
}
function tapeSave(){ try{ localStorage.setItem(TAPE_KEY,JSON.stringify(tape.slice(0,24))); }catch(e){} }
function tapeFind(id){ for(var i=0;i<tape.length;i++){ if(tape[i].id===id) return tape[i]; } return null; }
function tapeRatio(t){ var p=String(t.aspect||'16:9').split(':'); var w=parseFloat(p[0])||16,h=parseFloat(p[1])||9; return w/h; }
function rowHeight(){ return window.innerWidth<=900?150:180; }
function snap(){ return {m:modelKey,s:styleKey,e:enhance,o:orientation,q:quality,d:seconds}; }
function actSnap(prev){ undoStack.push(prev); if(undoStack.length>20) undoStack.shift(); redoStack.length=0; }
function restoreSnap(s){ modelKey=s.m; styleKey=s.s; enhance=s.e; orientation=s.o; quality=s.q; seconds=s.d; fixQuality(); updateChips(); saveDraft(); }
function doUndo(){ var e=undoStack.pop(); if(!e) return; redoStack.push(snap()); restoreSnap(e); }
function doRedo(){ var e=redoStack.pop(); if(!e) return; undoStack.push(snap()); restoreSnap(e); }

function setStatus(t){ statusEl.textContent=t; }
function model(){ return MODELS[modelKey]||MODELS['seedance-2.5']; }
function modelKeys(){ return Object.keys(MODELS).sort(function(a,b){ return MODELS[a].name.localeCompare(MODELS[b].name); }); }
function qualities(){ return model().qualities; }
function fixQuality(){ if(!(quality in qualities())){ quality=Object.keys(qualities())[0]; } }
function priceAt(s,q,key){
  var m=MODELS[key||modelKey]||MODELS['seedance-2.5'];
  var p=m.pricing;
  if(p&&p.mode==='persec') return p.fixed + s*(p.rates[q]||p.rates['480p']);
  return m.base + Math.max(0,(s-5))*m.per + ((m.qualities&&m.qualities[q])||0);
}
function price(){ return priceAt(seconds,quality); }
function fmtDur(s){ if(!s&&s!==0) return ''; s=Math.round(s); var m=Math.floor(s/60), ss=s%60; return m>0? m+':'+(ss<10?'0':'')+ss : '0:'+ss; }
function refCount(){ return refs.length+(refVideo?1:0)+(refAudio?1:0); }
function shortName(n){ n=n||'файл'; return n.length>18? n.slice(0,17)+'…':n; }

function requireAuth(){
  if(token){ return true; }
  saveDraft();
  location.href='/account.html?return='+encodeURIComponent('/gen.html');
  return false;
}

function saveCaret(){
  var sel=window.getSelection();
  if(!sel||!sel.rangeCount) return;
  var r=sel.getRangeAt(0);
  if(promptBox.contains(r.commonAncestorContainer)){ savedRange=r.cloneRange(); }
}
document.addEventListener('selectionchange',saveCaret);
promptBox.addEventListener('keyup',saveCaret);
promptBox.addEventListener('mouseup',saveCaret);

function promptText(){
  var c=promptBox.cloneNode(true);
  c.querySelectorAll('.reftile,.addbadge,.tile-stack').forEach(function(e){ e.remove(); });
  c.querySelectorAll('.mention').forEach(function(m){
    var txt=document.createTextNode((m.dataset.tok||'')+' ');
    m.replaceWith(txt);
  });
  return (c.textContent||'').replace(/\s+/g,' ').trim();
}

function updateChips(){
  document.getElementById('pcModel').textContent='⚙ '+model().name+' ⌄';
  document.getElementById('pcStyle').textContent=STYLES[styleKey].ico+' '+STYLES[styleKey].name+' ⌄';
  document.getElementById('pcEnh').textContent=(enhance?'✨ Простой режим':'✨ Продвинутый')+' ⌄';
  document.getElementById('pcRef').textContent='🖼 Референсы ('+refCount()+') ⌄';
  document.getElementById('pcFQ').textContent='📱 '+orientation+' · '+quality+' ⌄';
  document.getElementById('pcDur').textContent='⏱ '+seconds+' сек ⌄';
  document.getElementById('priceVal').textContent=price();
}
function updateSend(){
  if(stage==='done'){ sendBtn.disabled=true; sendBtn.title='Готово'; }
  else{ sendBtn.disabled=false; sendBtn.title=(paidSeen?'Запустить генерацию за ':'Создать за ')+price()+' 🐭'; sendBtn.setAttribute('aria-label',sendBtn.title); }
}
function updateSteps(){
  /* шаги 1-2-3 убраны со страницы: функция оставлена пустой, чтобы старые вызовы не сыпались */
}

/* --- стена работ: отрисовка --- */
var resizeT=null;
window.addEventListener('resize',function(){ clearTimeout(resizeT); resizeT=setTimeout(renderTape,200); closePop(); hideRefPrev(); });
function toggleExamples(){
  var ex=document.getElementById('exRow');
  if(!ex) return;
  ex.style.display=(tape.length||promptText())?'none':'';
}
function renderTape(){
  var sec=document.getElementById('tapeSec');
  var grid=document.getElementById('tapeGrid');
  var empty=document.getElementById('tapeEmpty');
  if(!sec||!grid||!empty) return;
  sec.style.display='';
  var rs=document.getElementById('recentSec'); if(rs) rs.style.display='none';
  empty.style.display=tape.length?'none':'';
  toggleExamples();
  var rh=rowHeight();
  grid.innerHTML=tape.map(function(t){
    var w=Math.round(rh*tapeRatio(t));
    var st='height:'+rh+'px;width:'+w+'px';
    if(t.status==='gen') return '<div class="tile gen" data-id="'+t.id+'" style="'+st+'"><div class="shim"></div></div>';
    return '<div class="tile" data-id="'+t.id+'" style="'+st+'" title="'+escAttr(t.prompt||t.name||'видео')+'"><video src="'+t.url+'" muted preload="metadata" playsinline></video><button type="button" class="dots" data-dots="'+t.id+'" title="Действия">⋮</button></div>';
  }).join('');
  grid.querySelectorAll('.tile:not(.gen)').forEach(function(el){
    var v=el.querySelector('video');
    el.addEventListener('mouseenter',function(){ if(v){ v.play().catch(function(){}); } });
    el.addEventListener('mouseleave',function(){ if(v){ v.pause(); v.currentTime=0; } });
  });
  grid.querySelectorAll('.dots').forEach(function(el){
    el.addEventListener('click',function(e){
      e.stopPropagation();
      openTileMenu(el.getAttribute('data-dots'), el.getBoundingClientRect());
    });
  });
}
(function buildExamples(){
  var ex=document.getElementById('exRow'); if(!ex) return;
  ex.innerHTML=EXAMPLES.map(function(s,i){ return '<button type="button" data-i="'+i+'" title="'+escAttr(s)+'">'+s+'</button>'; }).join('');
  ex.querySelectorAll('button').forEach(function(b){
    b.addEventListener('click',function(){
      promptBox.textContent=EXAMPLES[parseInt(b.getAttribute('data-i'),10)];
      updateSteps(); updateSend(); saveDraft(); toggleExamples(); promptBox.focus();
    });
  });
})();

/* --- меню трёх точек на плитке --- */
var tileMenu=null;
function ensureTileMenu(){
  if(!tileMenu){
    tileMenu=document.createElement('div'); tileMenu.className='tmenu'; document.body.appendChild(tileMenu);
    document.addEventListener('mousedown',function(e){ if(tileMenu&&!tileMenu.contains(e.target)) closeTileMenu(); });
    window.addEventListener('scroll',function(){ closeTileMenu(); },true);
  }
  return tileMenu;
}
function closeTileMenu(){ if(tileMenu){ tileMenu.classList.remove('open'); tileMenu.innerHTML=''; } }
function openTileMenu(id,rect){
  var t=tapeFind(id); if(!t||t.status==='gen') return;
  var m=ensureTileMenu();
  m.innerHTML=
    '<div class="item"><button type="button" data-k="dl">📥 Скачать</button></div>'
    +'<div class="item"><button type="button" data-k="ref">🎯 В референсы этой студии</button></div>'
    +'<div class="item"><button type="button" data-k="del" class="danger">✕ Убрать</button></div>';
  m.classList.add('open');
  var mw=230, top=rect.bottom+6, left=rect.right-mw;
  if(left<8) left=8;
  if(top+140>window.innerHeight-8) top=Math.max(8,rect.top-140);
  m.style.top=top+'px'; m.style.left=left+'px';
  m.querySelectorAll('[data-k]').forEach(function(b){
    b.addEventListener('click',function(){ var k=b.getAttribute('data-k'); closeTileMenu(); tileAction(k,id); });
  });
}
function probeMediaUrl(url,maxSec,cb){
  var el=document.createElement('video'); el.preload='metadata'; el.src=url;
  el.addEventListener('loadedmetadata',function(){ cb(Math.min(maxSec,Math.ceil(el.duration||maxSec))); });
  el.addEventListener('error',function(){ cb(maxSec); });
}
function tileAction(k,id){
  var t=tapeFind(id); if(!t) return;
  if(k==='dl'){ var a=document.createElement('a'); a.href=t.url; a.download='yoshkin-'+t.id+'.mp4'; document.body.appendChild(a); a.click(); a.remove(); return; }
  if(k==='ref'){
    if(refVideo){ setStatus('Видео-референс уже занят — сними его крестиком, если хочешь заменить'); setTimeout(function(){ setStatus(''); },4000); return; }
    probeMediaUrl(t.url,MAXVIDSEC,function(sec){
      refVideo={url:t.url,sec:sec,name:(t.prompt||'видео').slice(0,40)};
      renderTiles(); saveDraft();
      setStatus('Видео со стены поставлено референсом @Video1'); setTimeout(function(){ setStatus(''); },4000);
    });
    return;
  }
  if(k==='del'){ tape.splice(tape.indexOf(t),1); tapeSave(); renderTape(); return; }
}

function hideRefPrev(){ refPrev.classList.remove('open'); refPrev.innerHTML=''; }
function showPrevHTML(html,el){
  hideRefPrev();
  refPrev.innerHTML=html;
  refPrev.classList.add('open');
  var s=studio.getBoundingClientRect(), t=el.getBoundingClientRect();
  var left=t.left-s.left;
  if(left+240>s.width-8) left=Math.max(8,s.width-248);
  refPrev.style.left=left+'px';
  var top=t.top-s.top-refPrev.offsetHeight-10;
  if(top<-40) top=t.bottom-s.top+10;
  refPrev.style.top=top+'px';
}

function makeTile(opts){
  var t=document.createElement('span');
  t.className='reftile';
  t.title=opts.title;
  t.innerHTML=opts.inner;
  var x=document.createElement('button'); x.type='button'; x.className='x'; x.textContent='✕';
  x.onclick=function(ev){ ev.stopPropagation(); opts.onRemove(); };
  t.appendChild(x);
  if(opts.onHover){ t.addEventListener('mouseenter',function(){ opts.onHover(t); }); t.addEventListener('mouseleave',hideRefPrev); }
  if(opts.onClick){ t.addEventListener('click',function(ev){ if(ev.target.classList.contains('x'))return; opts.onClick(); }); }
  return t;
}

function renderTiles(){
  hideRefPrev();
  refRow.innerHTML='';
  if(refs.length){
    var stack=document.createElement('span');
    stack.className='tile-stack';
    stack.setAttribute('contenteditable','false');
    stack.title='Фото-референсы: '+refs.length+'. Наведи — раскрыть, кликни — меню';
    refs.forEach(function(r,i){
      var t=makeTile({
        title:'Референс @Image'+(i+1),
        inner:'<img src="data:image/jpeg;base64,'+r+'">',
        onRemove:function(){ refs.splice(i,1); renderTiles(); saveDraft(); },
        onHover:function(el){ showPrevHTML('<img src="data:image/jpeg;base64,'+r+'">',el); },
        onClick:function(){ openPopEl(stack,refPopHTML(),'ref',mountRefPop); }
      });
      stack.appendChild(t);
    });
    refRow.appendChild(stack);
  }
  if(refVideo){
    refRow.appendChild(makeTile({
      title:'Видео-референс @Video1 · '+fmtDur(refVideo.sec),
      inner:'<span class="big">🎬</span><span class="durb">'+fmtDur(refVideo.sec)+'</span>',
      onRemove:function(){ refVideo=null; renderTiles(); saveDraft(); },
      onHover:function(el){ showPrevHTML('<video src="'+refVideo.url+'" muted preload="metadata"></video>',el); },
      onClick:function(){ openPopEl(refRow.lastElementChild,refPopHTML(),'ref',mountRefPop); }
    }));
  }
  if(refAudio){
    refRow.appendChild(makeTile({
      title:'Звук-референс @Audio1 · '+fmtDur(refAudio.sec),
      inner:'<span class="big">🎵</span><span class="durb">'+fmtDur(refAudio.sec)+'</span>',
      onRemove:function(){ refAudio=null; renderTiles(); saveDraft(); },
      onHover:function(el){
        showPrevHTML('<div class="ap"><button type="button" id="rpPlay">▶</button><span>'+shortName(refAudio.name)+' · '+fmtDur(refAudio.sec)+'</span></div>',el);
        var b=refPrev.querySelector('#rpPlay'); var au=new Audio(refAudio.url);
        b.onclick=function(){ if(au.paused){au.play();b.textContent='❚';} else {au.pause();b.textContent='▶';} };
      },
      onClick:function(){ openPopEl(refRow.lastElementChild,refPopHTML(),'ref',mountRefPop); }
    }));
  }
  var add=document.createElement('span');
  add.className='addbadge'; add.setAttribute('contenteditable','false');
  add.title='Загрузить референс'; add.textContent='+';
  add.onclick=function(){ openPopEl(add,refPopHTML(),'ref',mountRefPop); };
  refRow.appendChild(add);
  updateChips(); updateSteps(); updateSend();
}

function closePop(){ pop.classList.remove('open'); popKind=null; }
function openPop(rect,html,kind,mount){
  popKind=kind; pop.innerHTML=html; pop.classList.add('open');
  var s=studio.getBoundingClientRect();
  var w=pop.offsetWidth, h=pop.offsetHeight, sw=s.width;
  var left=rect.left-s.left;
  if(left+w>sw-8) left=Math.max(8,sw-w-8);
  if(left<8) left=8;
  var top=rect.top-s.top-h-8;
  if(rect.top-h-8<8){
    top=rect.bottom-s.top+8;
    if(rect.bottom+8+h>window.innerHeight-8){ top=Math.max(8,window.innerHeight-8-h-s.top); }
  }
  pop.style.left=left+'px'; pop.style.top=top+'px';
  if(mount)mount();
}
function openPopEl(el,html,kind,mount){ openPop(el.getBoundingClientRect(),html,kind,mount); }
document.addEventListener('mousedown',function(e){
  if(!pop.contains(e.target)) closePop();
  var rm=document.getElementById('rmenu');
  if(rm.classList.contains('open')&&!rm.contains(e.target)&&!e.target.closest('#rbUser')) rm.classList.remove('open');
});
document.addEventListener('keydown',function(e){ if(e.key==='Escape'){ closePop(); hideRefPrev(); closeTileMenu(); document.getElementById('shopMask').classList.remove('open'); document.getElementById('rmenu').classList.remove('open'); } });
document.addEventListener('keydown',function(e){
  var inText=document.activeElement===promptBox;
  if((e.ctrlKey||e.metaKey)&&!e.shiftKey&&e.key.toLowerCase()==='z'&&!inText){ e.preventDefault(); doUndo(); return; }
  if((e.ctrlKey||e.metaKey)&&(e.key.toLowerCase()==='y'||(e.shiftKey&&e.key.toLowerCase()==='z'))&&!inText){ e.preventDefault(); doRedo(); return; }
});

function modelPopHTML(){
  var h='<div class="pu-head">Модель генерации</div>';
  modelKeys().forEach(function(k){
    var m=MODELS[k];
    var qs=Object.keys(m.qualities).join(' / ');
    h+='<div class="pu-item" data-model="'+k+'"><span class="nc"><span class="nm">'+m.name+'</span><span class="pu-desc">от '+priceAt(5,'480p',k)+' 🐭 · до '+m.max+' сек · '+qs+'</span></span>'+(modelKey===k?'<span class="chk">✓</span>':'')+'</div>';
  });
  return h;
}
function mountModelPop(){
  pop.querySelectorAll('[data-model]').forEach(function(el){
    el.addEventListener('click',function(){
      var prev=snap();
      modelKey=el.getAttribute('data-model');
      var cap=model().max;
      if(seconds>cap) seconds=cap;
      fixQuality();
      actSnap(prev);
      closePop(); updateChips(); saveDraft();
    });
  });
}

function stylePopHTML(){
  var h='<div class="pu-head">Стиль картинки</div>';
  Object.keys(STYLES).forEach(function(k){
    var s=STYLES[k];
    h+='<div class="pu-item" data-style="'+k+'"><span class="mi">'+s.ico+'</span><span class="nc"><span class="nm">'+s.name+'</span><span class="pu-desc">'+s.desc+'</span></span>'+(styleKey===k?'<span class="chk">✓</span>':'')+'</div>';
  });
  return h;
}
function mountStylePop(){
  pop.querySelectorAll('[data-style]').forEach(function(el){
    el.addEventListener('click',function(){ var prev=snap(); styleKey=el.getAttribute('data-style'); actSnap(prev); closePop(); updateChips(); saveDraft(); });
  });
}

function enhPopHTML(){
  return '<div class="pu-head">Режим промпта — как нейросеть читает твой текст</div>'
    +'<div class="pu-item" data-enh="1"><span class="mi">✨</span><span class="nc"><span class="nm">Простой режим</span><span class="pu-desc">Пиши своими словами, как говоришь другу. Модель сама переведёт на киноязык: добавит камеру, свет, движение и детали. Выбери, если пробуешь впервые.</span></span>'+(enhance?'<span class="chk">✓</span>':'')+'</div>'
    +'<div class="pu-item" data-enh="0"><span class="mi">🎛</span><span class="nc"><span class="nm">Продвинутый режим</span><span class="pu-desc">Твой текст уходит в нейросеть дословно, без правок и улучшений. Выбери, если уже умеешь писать промпты сам и хочешь полный контроль.</span></span>'+(!enhance?'<span class="chk">✓</span>':'')+'</div>';
}
function mountEnhPop(){
  pop.querySelectorAll('[data-enh]').forEach(function(el){
    el.addEventListener('click',function(){ var prev=snap(); enhance=el.getAttribute('data-enh')==='1'; actSnap(prev); closePop(); updateChips(); saveDraft(); });
  });
}

function refPopHTML(){
  var h='<div class="pu-head">Референсы</div>';
  h+='<div class="pu-item" data-act="upload"><span class="mi">＋</span><span class="nm">Загрузить референс</span></div>';
  if(refCount()){
    h+='<div class="pu-head">Добавленные</div>';
    refs.forEach(function(r,i){
      h+='<div class="pu-item" data-del="img:'+i+'"><img src="data:image/jpeg;base64,'+r+'"><span class="nm">@Image'+(i+1)+'</span><span class="chk" style="color:#fca5a5">✕</span></div>';
    });
    if(refVideo) h+='<div class="pu-item" data-del="video"><span class="mi">🎬</span><span class="nm">@Video1 · '+fmtDur(refVideo.sec)+'</span><span class="chk" style="color:#fca5a5">✕</span></div>';
    if(refAudio) h+='<div class="pu-item" data-del="audio"><span class="mi">🎵</span><span class="nm">@Audio1 · '+fmtDur(refAudio.sec)+'</span><span class="chk" style="color:#fca5a5">✕</span></div>';
  }
  return h;
}
function mountRefPop(){
  pop.querySelectorAll('[data-act="upload"]').forEach(function(el){ el.addEventListener('click',function(){ closePop(); document.getElementById('refInput').click(); }); });
  pop.querySelectorAll('[data-del]').forEach(function(el){
    el.addEventListener('click',function(){
      var v=el.getAttribute('data-del');
      if(v==='video') refVideo=null;
      else if(v==='audio') refAudio=null;
      else { var i=parseInt(v.split(':')[1],10); refs.splice(i,1); }
      closePop(); renderTiles(); saveDraft();
    });
  });
}

function fqPopHTML(){
  var q=qualities();
  var pp=model().pricing;
  var persec=pp&&pp.mode==='persec';
  return '<div class="pu-lbl">Формат кадра</div><div class="pu-row" id="puAsp">'+['16:9','9:16','1:1','4:3','3:4','21:9'].map(function(a){ return '<button type="button" data-asp="'+a+'" class="'+(a===orientation?'on':'')+'">'+a+'</button>'; }).join('')+'</div>'
    +'<div class="pu-lbl">Качество · шкала модели '+model().name+'</div><div class="pu-row" id="puQ">'+Object.keys(q).map(function(k){ return '<button type="button" data-q="'+k+'" class="'+(k===quality?'on':'')+'">'+k+(persec?' · '+pp.rates[k]+' 🐭/с':(q[k]?' +'+q[k]:''))+'</button>'; }).join('')+'</div>';
}
function mountFqPop(){
  pop.querySelectorAll('[data-asp]').forEach(function(b){ b.addEventListener('click',function(){ var prev=snap(); orientation=b.getAttribute('data-asp'); actSnap(prev); closePop(); updateChips(); saveDraft(); }); });
  pop.querySelectorAll('[data-q]').forEach(function(b){ b.addEventListener('click',function(){ var prev=snap(); quality=b.getAttribute('data-q'); actSnap(prev); closePop(); updateChips(); saveDraft(); }); });
}

function durPopHTML(){
  var cap=model().max;
  return '<div class="pu-lbl">Длительность · лимит модели '+model().max+' сек</div>'
    +'<div class="pu-dur"><input type="range" id="puRange" min="5" max="'+cap+'" step="1" value="'+seconds+'"><span id="puVal">'+seconds+' сек</span></div>';
}
function mountDurPop(){
  var r=pop.querySelector('#puRange'), v=pop.querySelector('#puVal');
  r.addEventListener('input',function(){ seconds=parseInt(r.value,10); v.textContent=seconds+' сек'; updateChips(); });
  r.addEventListener('change',function(){ if(durSnap){ actSnap(durSnap); durSnap=null; } saveDraft(); });
}

function atPopHTML(){
  if(!refCount()) return '<div class="pu-head">Упоминания</div><div class="pu-item dis"><span class="nm">Сначала добавь референсы кружком +</span></div>';
  var h='<div class="pu-head">Вставить в текст, где стоит курсор</div>';
  refs.forEach(function(r,i){
    h+='<div class="pu-item" data-tok="@Image'+(i+1)+'"><img src="data:image/jpeg;base64,'+r+'"><span class="nm">@Image'+(i+1)+'</span></div>';
  });
  if(refVideo) h+='<div class="pu-item" data-tok="@Video1"><span class="mi">🎬</span><span class="nm">@Video1</span></div>';
  if(refAudio) h+='<div class="pu-item" data-tok="@Audio1"><span class="mi">🎵</span><span class="nm">@Audio1</span></div>';
  return h;
}
function mountAtPop(){
  pop.querySelectorAll('[data-tok]').forEach(function(el){
    el.addEventListener('click',function(){ insertMention(el.getAttribute('data-tok')); closePop(); });
  });
}

function insertMention(tok){
  promptBox.focus();
  var sel=window.getSelection();
  var range=null;
  if(savedRange&&promptBox.contains(savedRange.commonAncestorContainer)){ range=savedRange; }
  else if(sel&&sel.rangeCount&&promptBox.contains(sel.getRangeAt(0).commonAncestorContainer)){ range=sel.getRangeAt(0); }

  var thumb='';
  if(tok.indexOf('@Image')===0){
    var i=parseInt(tok.replace('@Image',''),10)-1;
    if(refs[i]) thumb='<img src="data:image/jpeg;base64,'+refs[i]+'">';
  }else if(tok==='@Video1'){ thumb='<span class="vic">🎬</span>'; }
  else if(tok==='@Audio1'){ thumb='<span class="vic">🎵</span>'; }

  var chip=document.createElement('span');
  chip.className='mention';
  chip.setAttribute('contenteditable','false');
  chip.dataset.tok=tok;
  chip.innerHTML=thumb+'<span class="tok">'+tok+'</span><button type="button" class="x" title="Убрать">✕</button>';
  chip.querySelector('.x').onclick=function(ev){ ev.stopPropagation(); chip.remove(); updateSteps(); updateSend(); saveDraft(); };

  if(range){
    sel.removeAllRanges(); sel.addRange(range);
    var container=range.startContainer, offset=range.startOffset, prevChar='';
    if(container.nodeType===3 && offset>0){ prevChar=container.textContent[offset-1]||''; }
    if(prevChar && prevChar!==' ' && prevChar!=='\n' && prevChar!=='\t'){
      var sp=document.createTextNode(' ');
      range.insertNode(sp); range.setStartAfter(sp); range.collapse(true);
    }
    range.deleteContents();
    range.insertNode(chip);
    range.setStartAfter(chip); range.collapse(true);
    var trail=document.createTextNode(' ');
    range.insertNode(trail);
    range.setStartAfter(trail); range.collapse(true);
    sel.removeAllRanges(); sel.addRange(range);
    savedRange=range.cloneRange();
  }else{
    var tail=promptBox.textContent||'';
    if(tail && !/\s$/.test(tail)) promptBox.appendChild(document.createTextNode(' '));
    promptBox.appendChild(chip);
    promptBox.appendChild(document.createTextNode(' '));
    var r2=document.createRange(); r2.selectNodeContents(promptBox); r2.collapse(false);
    sel.removeAllRanges(); sel.addRange(r2);
    savedRange=r2.cloneRange();
  }
  updateSteps(); updateSend(); saveDraft();
}

document.getElementById('pcModel').addEventListener('click',function(){ openPopEl(this,modelPopHTML(),'model',mountModelPop); });
document.getElementById('pcStyle').addEventListener('click',function(){ openPopEl(this,stylePopHTML(),'style',mountStylePop); });
document.getElementById('pcEnh').addEventListener('click',function(){ openPopEl(this,enhPopHTML(),'enh',mountEnhPop); });
document.getElementById('pcRef').addEventListener('click',function(){ openPopEl(this,refPopHTML(),'ref',mountRefPop); });
document.getElementById('pcFQ').addEventListener('click',function(){ openPopEl(this,fqPopHTML(),'fq',mountFqPop); });
document.getElementById('pcDur').addEventListener('click',function(){ durSnap=snap(); openPopEl(this,durPopHTML(),'dur',mountDurPop); });
document.getElementById('pcAt').addEventListener('click',function(){ openPopEl(this,atPopHTML(),'at',mountAtPop); });

function shrink(dataUrl,cb){
  var img=new Image();
  img.onload=function(){
    var max=1024,w=img.width,h=img.height;
    if(w>max||h>max){ var k=Math.min(max/w,max/h); w=Math.round(w*k); h=Math.round(h*k); }
    var c=document.createElement('canvas'); c.width=w; c.height=h;
    c.getContext('2d').drawImage(img,0,0,w,h);
    cb(c.toDataURL('image/jpeg',0.85));
  };
  img.src=dataUrl;
}
function probeMedia(f,maxSec,cb){
  var url=URL.createObjectURL(f);
  var el=document.createElement(f.type.indexOf('video')===0?'video':'audio');
  el.preload='metadata'; el.src=url;
  el.addEventListener('loadedmetadata',function(){
    var d=el.duration; URL.revokeObjectURL(url);
    if(d>maxSec){ alert('Файл длиннее '+maxSec+' секунд. Выбери короче.'); return; }
    cb(d);
  });
  el.addEventListener('error',function(){ URL.revokeObjectURL(url); alert('Не удалось прочитать файл'); });
}
function safeFileName(prefix,f,defExt){
  var m=(f.name||'').match(/\.[a-z0-9]+$/i);
  var ext=m?m[0].toLowerCase():defExt;
  return prefix+'-'+Date.now()+'-'+Math.random().toString(36).slice(2,8)+ext;
}
function uploadMedia(f,kind,sec){
  if(!window.blobUpload){ alert('Загрузка ещё готовится — подожди пару секунд и выбери файл снова.'); return; }
  setStatus('Загружаем '+ (kind==='video'?'видео':'звук') +'...');
  window.blobUpload(safeFileName(kind==='video'?'gen-video':'gen-audio',f,kind==='video'?'.mp4':'.mp3'), f, {access:'public'})
    .then(function(blob){
      if(kind==='video') refVideo={url:blob.url,sec:sec,name:f.name};
      else refAudio={url:blob.url,sec:sec,name:f.name};
      setStatus(''); renderTiles(); saveDraft();
    })
    .catch(function(err){ setStatus(''); alert('Не удалось загрузить файл: '+err.message); });
}

function handleFiles(files){
  if(!files||!files.length) return;
  var imgs=[], vids=[], auds=[];
  files.forEach(function(f){
    if(f.type.indexOf('image/')===0) imgs.push(f);
    else if(f.type.indexOf('video/')===0) vids.push(f);
    else if(f.type.indexOf('audio/')===0) auds.push(f);
  });
  if(imgs.length){
    var room=MAXIMG-refs.length;
    if(room<=0){ alert('Максимум '+MAXIMG+' фото-референсов.'); }
    else{
      if(imgs.length>room){ alert('Влезет ещё '+room+' фото — лишние пропустим.'); imgs=imgs.slice(0,room); }
      setStatus('Обрабатываем фото...');
      var done=0;
      imgs.forEach(function(f){
        if(f.size>10*1024*1024){ done++; if(done>=imgs.length){renderTiles();setStatus('');} return; }
        var reader=new FileReader();
        reader.onload=function(){
          shrink(reader.result,function(d){
            refs.push(d.split(',')[1]);
            done++;
            if(done>=imgs.length){ renderTiles(); setStatus(''); saveDraft(); }
          });
        };
        reader.readAsDataURL(f);
      });
    }
  }
  if(vids.length){
    var vf=vids[0];
    if(vf.size>MAXVIDMB*1024*1024){ alert('Видео больше '+MAXVIDMB+' МБ. Выбери файл поменьше.'); }
    else probeMedia(vf,MAXVIDSEC,function(d){ uploadMedia(vf,'video',Math.min(MAXVIDSEC,Math.ceil(d))); });
  }
  if(auds.length){
    var af=auds[0];
    if(af.size>MAXAUDMB*1024*1024){ alert('Звук больше '+MAXAUDMB+' МБ. Выбери файл поменьше.'); }
    else probeMedia(af,MAXAUDSEC,function(d){ uploadMedia(af,'audio',Math.min(MAXAUDSEC,Math.ceil(d))); });
  }
}
document.getElementById('refInput').addEventListener('change',function(e){
  var files=Array.prototype.slice.call(e.target.files);
  handleFiles(files);
  e.target.value='';
});
document.addEventListener('dragover',function(e){ e.preventDefault(); });
document.addEventListener('drop',function(e){
  e.preventDefault();
  var f=e.dataTransfer&&e.dataTransfer.files;
  if(f&&f.length) handleFiles(Array.prototype.slice.call(f));
});

function histLoad(){ try{ return JSON.parse(localStorage.getItem('seedgen_gen_history')||'[]'); }catch(e){ return []; } }
function histPush(url,name){
  var g=null;
  for(var i=0;i<tape.length;i++){ if(tape[i].status==='gen'){ g=tape[i]; break; } }
  if(g){ g.status='done'; g.url=url; }
  else{ tape.unshift({id:tapeUid(),status:'done',url:url,aspect:orientation,prompt:name,name:name,date:new Date().toLocaleDateString('ru-RU'),ts:Date.now()}); }
  tapeSave(); renderTape();
}

function saveDraft(){
  if(restoring) return;
  try{
    localStorage.setItem('seedgen_gen_draft',JSON.stringify({
      prompt:promptText(),model:modelKey,style:styleKey,enhance:enhance,orientation:orientation,quality:quality,seconds:seconds,
      refs:refs,video:refVideo,audio:refAudio,savedAt:Date.now()
    }));
  }catch(e){}
}
(function restoreDraft(){
  try{
    var s=JSON.parse(localStorage.getItem('seedgen_gen_draft')||'null');
    if(!s) return;
    restoring=true;
    if(s.model&&MODELS[s.model]) modelKey=s.model;
    if(s.style&&STYLES[s.style]) styleKey=s.style;
    if(typeof s.enhance==='boolean') enhance=s.enhance;
    if(s.orientation) orientation=s.orientation;
    if(s.seconds) seconds=s.seconds;
    if(s.quality) quality=s.quality;
    fixQuality();
    refs=s.refs||[];
    refVideo=s.video||null;
    refAudio=s.audio||null;
    restoring=false;
    if(s.prompt){ promptBox.textContent=s.prompt; }
    renderTiles();
  }catch(e){ restoring=false; renderTiles(); }
})();
promptBox.addEventListener('input',function(){ updateSteps(); updateSend(); saveDraft(); toggleExamples(); });
window.addEventListener('beforeunload',saveDraft);

(function applyUrlStyle(){
  var st=new URLSearchParams(window.location.search).get('style');
  if(st&&STYLES[st]){ styleKey=st; saveDraft(); }
})();

function callGenerate(pid){
  stage='gen';
  updateSteps(); updateSend();
  tape.unshift({id:tapeUid(),status:'gen',url:'',aspect:orientation,prompt:promptText().slice(0,60),name:promptText().slice(0,40)||'видео',date:new Date().toLocaleDateString('ru-RU'),ts:Date.now()});
  tapeSave(); renderTape();
  if(rz) RZ.work(rz,{aspect:orientation});
  setStatus('');
  fetch('/api/generate',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({
    service:'text2video', paymentId:pid, prompt:promptText(),
    model:modelKey, style:styleKey, enhancePrompt:enhance,
    seconds:seconds, quality:quality, aspect:orientation,
    refs:refs, video:refVideo?refVideo.url:null, audio:refAudio?refAudio.url:null
  })})
    .then(function(r){ return r.json(); })
    .then(function(d){
      if(d.error){ throw new Error(d.error); }
      var prov=d.provider||'cometapi';
      try{ localStorage.setItem('seedgen_gen_task_'+pid,JSON.stringify({taskId:d.taskId,provider:prov})); }catch(e){}
      poll(d.taskId,prov);
    })
    .catch(function(e){ if(rz) RZ.error(rz,e.message); setStatus(''); stage='setup'; updateSteps(); updateSend(); });
}
function poll(taskId,provider){
  var timer=setInterval(function(){
    var url='/api/status?taskId='+encodeURIComponent(taskId);
    if(provider) url+='&provider='+encodeURIComponent(provider);
    fetch(url)
      .then(function(r){ return r.json(); })
      .then(function(d){
        if(d.status==='succeeded'){
          clearInterval(timer);
          if(rz) RZ.done(rz,'<video controls playsinline src="'+d.videoUrl+'"></video>');
          setStatus('Готово! ✅ Видео сохранено в твои работы — смотри и скачивай когда угодно.');
          histPush(d.videoUrl,promptText().slice(0,40)||'видео');
          stage='done'; updateSteps(); updateSend();
          try{ localStorage.removeItem('seedgen_gen_draft'); }catch(e){}
        }else if(d.status==='failed'){
          clearInterval(timer);
          for(var i=tape.length-1;i>=0;i--){ if(tape[i].status==='gen'){ tape.splice(i,1); break; } }
          tapeSave(); renderTape();
          if(rz) RZ.error(rz,d.error||'попробуй другой промпт'); setStatus('');
          stage='setup'; updateSteps(); updateSend();
        }else{
          /* съёмка идёт — экран говорит сам */
        }
      })
      .catch(function(){});
  },5000);
}

function payClick(){
  if(!requireAuth()) return;
  if(paidSeen&&activePaymentId&&promptText()&&stage!=='gen'&&stage!=='done'){ callGenerate(activePaymentId); return; }
  if(!promptText()){ alert('Опиши сцену словами в поле выше'); return; }
  var accO=document.getElementById('accOffer'), accP=document.getElementById('accPd');
  if(!(accO&&accO.checked)||!(accP&&accP.checked)){
    setStatus('Отметь обе галочки: оферта и согласие на обработку данных');
    return;
  }
  sendBtn.disabled=true;
  setStatus('Создаём платёж...');
  saveDraft();
  fetch('/api/pay',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({
    service:'text2video', prompt:promptText(),
    model:modelKey, enhancePrompt:enhance,
    seconds:seconds, quality:quality, accept:true, pd:true
  })})
    .then(function(r){ return r.json(); })
    .then(function(data){
      if(data.error){ throw new Error(data.error); }
      activePaymentId=data.paymentId;
      saveDraft();
      window.location.href=data.confirmationUrl;
    })
    .catch(function(e){ setStatus('Ошибка: '+e.message); sendBtn.disabled=false; });
}
sendBtn.addEventListener('click',payClick);

(function(){
  var q=new URLSearchParams(window.location.search);
  if(q.get('payfail')==='1'){ setStatus('Оплата не завершена, черновик сохранён.'); saveDraft(); return; }
  var order=q.get('order');
  var pid=q.get('paymentId')||order;
  if(!pid) return;
  activePaymentId=pid; paidSeen=true;
  var savedRaw=localStorage.getItem('seedgen_gen_task_'+pid);
  if(savedRaw){
    try{
      var saved=JSON.parse(savedRaw);
      stage='gen'; updateSteps(); updateSend(); if(rz) RZ.work(rz,{aspect:orientation});
      poll(saved.taskId,saved.provider||'cometapi');
      return;
    }catch(e){
      // старый формат — пробуем как строку
      stage='gen'; updateSteps(); updateSend(); if(rz) RZ.work(rz,{aspect:orientation});
      poll(savedRaw,'cometapi');
      return;
    }
  }
  setStatus('Проверяем оплату...');
  fetch('/api/check-payment?paymentId='+encodeURIComponent(pid)+(order?'&order='+encodeURIComponent(order):''))
    .then(function(r){ return r.json(); })
    .then(function(data){
      if(data.paid){
        saveDraft();
        if(promptText()){ setStatus('Оплата прошла! Запускаем генерацию...'); callGenerate(pid); }
        else{ setStatus('Оплата прошла! ✅ Опиши сцену и нажми ↑ ещё раз.'); updateSteps(); updateSend(); }
      }else{
        paidSeen=false; activePaymentId=null;
        setStatus('Оплата не завершена, черновик сохранён.');
        updateSteps(); updateSend();
      }
    })
    .catch(function(e){ paidSeen=false; setStatus('Ошибка: '+e.message); updateSteps(); updateSend(); });
})();

function syncUserMenu(){
  document.getElementById('rmAcc').textContent=token?'Мой кабинет':'Войти в кабинет';
  document.getElementById('rmOut').style.display=token?'flex':'none';
}
var rbUser=document.getElementById('rbUser'), rmenu=document.getElementById('rmenu');
rbUser.addEventListener('click',function(){ rmenu.classList.toggle('open'); syncUserMenu(); });
rmenu.querySelectorAll('button').forEach(function(b){
  b.addEventListener('click',function(){
    var act=b.getAttribute('data-act');
    rmenu.classList.remove('open');
    if(act==='account') location.href='/account.html';
    if(act==='help'){ var hf=document.getElementById('hwFloat'); if(hf) hf.click(); }
    if(act==='settings') alert('Настройки откроются после запуска: звук, язык интерфейса, уведомления.');
    if(act==='logout'){
      try{ localStorage.removeItem('seedgen_token'); localStorage.removeItem('yk_token'); }catch(e){}
      location.reload();
    }
  });
});
document.getElementById('rbToken').addEventListener('click',function(){ document.getElementById('shopMask').classList.add('open'); });
document.getElementById('shopClose').addEventListener('click',function(){ document.getElementById('shopMask').classList.remove('open'); });
document.getElementById('shopMask').addEventListener('click',function(e){ if(e.target===this) this.classList.remove('open'); });
document.getElementById('shopBuy').addEventListener('click',function(){ alert('Палыч открывает лавку в день запуска. Сейчас он только точит весы 🐭'); });

fixQuality();
renderTiles();
tape=tapeLoad();
tapeSave();
renderTape();
updateSteps();
updateSend();
syncUserMenu();
