/* Чат с моделями через CometAPI. v2: интернет-руки сервера.
   Отвечает ВСЕГДА выбранная модель; сервер лишь читает страницы и поисковую выдачу.
   ЦЕНЫ И МОДЕЛИ — здесь и в public/chat.html. ЗАМОК: owner-only до запуска оплат. */
var MICE={
  'claude-sonnet-5-5':6,
  'claude-opus-5-5':15,
  'gpt-5.1':5,
  'gpt-5.4':8,
  'gpt-6.3-astra':6,
  'qwen3.8-omni-flash':3,
  'qwen4-max':6
};
var SYSTEM='Ты — помощник студии «Ёшкин кот». Помогаешь писать промты и сценарии для генерации видео, картинок и музыки, разбираешь прикреплённые картинки, отвечаешь на общие вопросы. Отвечай по-русски, кратко и по делу, без воды. Если просят промт — давай готовый промт блоком без лишних пояснений.';
var WEB_ADD=' К запросу приложены блоки ИСТОЧНИК — данные, прочитанные сервером из интернета только что. Опирайся на них, оценивай критически, отмечай противоречия и устаревшие данные. В конце ответа перечисли использованные источники ссылками. Если данных не хватает — скажи прямо.';
var WEB_FAIL=' Поиск в интернете сейчас недоступен. Ответь по памяти и первой строкой честно напиши: «Интернет сейчас недоступен, отвечаю по памяти.»';
var UA='Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36';

function key(){return process.env.COMETAPI_KEY||process.env.COMET_API_KEY||process.env.COMET_KEY||process.env.API_KEY||process.env.COMETAPI_TOKEN||'';}
function toContent(m){
  if(Array.isArray(m.content)){
    var parts=[],imgs=0;
    for(var i=0;i<m.content.length&&parts.length<10;i++){
      var p=m.content[i]||{};
      if(p.type==='text'){var t=String(p.text||'').slice(0,8000);if(t)parts.push({type:'text',text:t});}
      else if(p.type==='image_url'&&imgs<4){var u=String((p.image_url&&p.image_url.url)||p.url||'');if(u.indexOf('http')===0||u.indexOf('data:image')===0){parts.push({type:'image_url',image_url:{url:u}});imgs++;}}
    }
    return parts.length?parts:'';
  }
  return String(m.content||'').slice(0,8000);
}
function stripHtml(h){
  return String(h).replace(/<script[\s\S]*?<\/script>/gi,' ').replace(/<style[\s\S]*?<\/style>/gi,' ').replace(/<!--[\s\S]*?-->/g,' ').replace(/<[^>]+>/g,' ').replace(/&nbsp;/g,' ').replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/\s+/g,' ').trim();
}
async function fetchText(url,ms){
  var c=new AbortController();var t=setTimeout(function(){c.abort();},ms||8000);
  try{
    var r=await fetch(url,{headers:{'User-Agent':UA,'Accept-Language':'ru,en;q=0.8'},signal:c.signal,redirect:'follow'});
    var ct=r.headers.get('content-type')||'';
    if(!r.ok||(ct.indexOf('text/html')===-1&&ct.indexOf('text/plain')===-1))return null;
    var h=await r.text();
    return stripHtml(h).slice(0,4500);
  }catch(e){return null;}finally{clearTimeout(t);}
}
async function bing(q){
  var c=new AbortController();var t=setTimeout(function(){c.abort();},8000);
  try{
    var r=await fetch('https://www.bing.com/search?q='+encodeURIComponent(q)+'&setlang=ru',{headers:{'User-Agent':UA,'Accept-Language':'ru,en;q=0.8'},signal:c.signal});
    var h=await r.text();var out=[];var re=/<li class="b_algo"[\s\S]*?<h2[^>]*><a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g;var m;
    while((m=re.exec(h))&&out.length<4){
      var u=m[1];
      if(u.indexOf('bing.com/ck/')!==-1){var mm=u.match(/[?&]u=a1([^&]+)/);if(mm){try{var b=mm[1];while(b.length%4)b+='=';u=Buffer.from(b,'base64').toString('utf8');}catch(e){}}}
      if(u.indexOf('http')===0&&u.indexOf('bing.com')===-1&&u.indexOf('microsoft.com')===-1)out.push({url:u,title:stripHtml(m[2]).slice(0,120)});
    }
    return out;
  }catch(e){return [];}finally{clearTimeout(t);}
}
export default async function handler(req,res){
  if(req.method!=='POST'){res.status(405);return res.json({error:'Метод не поддерживается'});}
  var K=key();
  if(!K){res.status(500);return res.json({error:'На сервере нет ключа CometAPI — добавь COMETAPI_KEY в .env'});}
  var body={};
  try{body=typeof req.body==='string'?JSON.parse(req.body):(req.body||{});}catch(e){}
  var isAdmin=!!process.env.ADMIN_SECRET&&body.adminPassword===process.env.ADMIN_SECRET;
  if(!isAdmin){res.status(403);return res.json({code:'owner-only',error:'Чат пока в тестовом режиме: пишет только владелец. Запуск совсем скоро — тогда оплата откроется для всех.'});}
  var withWeb=!!body.withWeb;
  var model=MICE[body.model]?body.model:'claude-sonnet-5-5';
  var raw=Array.isArray(body.messages)?body.messages:[];
  var msgs=[];
  for(var i=Math.max(0,raw.length-24);i<raw.length;i++){
    var c=toContent(raw[i]);if(!c||(Array.isArray(c)&&!c.length))continue;
    msgs.push({role:raw[i].role==='user'?'user':'assistant',content:c});
  }
  if(!msgs.length){res.status(400);return res.json({error:'Пустой запрос'});}
  var sources=[],webFailed=false;
  if(withWeb){
    var lastUser='';
    for(var j=msgs.length-1;j>=0;j--){if(msgs[j].role==='user'){lastUser=typeof msgs[j].content==='string'?msgs[j].content:msgs[j].content.filter(function(p){return p.type==='text';}).map(function(p){return p.text;}).join(' ');break;}}
    var blocks=[];
    var mentioned=(lastUser.match(/https?:\/\/[^\s<>"')]+/g)||[]).slice(0,2);
    for(var a=0;a<mentioned.length;a++){
      var tx=await fetchText(mentioned[a]);
      if(tx){sources.push(mentioned[a]);blocks.push('ИСТОЧНИК '+sources.length+' — '+mentioned[a]+'\n'+tx);}
    }
    var q=lastUser.replace(/https?:\/\/[^\s<>"')]+/g,' ').trim().slice(0,200);
    if(q){
      var res=await bing(q);
      for(var b2=0;b2<res.length&&sources.length<4;b2++){
        var tx2=await fetchText(res[b2].url);
        if(tx2){sources.push(res[b2].url);blocks.push('ИСТОЧНИК '+sources.length+' — '+res[b2].url+' ('+res[b2].title+')\n'+tx2);}
      }
    }
    if(blocks.length)msgs.unshift({role:'system',content:'ДАННЫЕ ИЗ ИНТЕРНЕТА, прочитанные сервером только что:\n\n'+blocks.join('\n\n')});
    else webFailed=true;
  }
  var sys=SYSTEM+(withWeb?(webFailed?WEB_FAIL:WEB_ADD):'');
  var payload={model:model,messages:[{role:'system',content:sys}].concat(msgs),max_tokens:withWeb?2500:1200};
  if(model!=='claude-opus-5-5')payload.temperature=0.8;
  var ctrl=new AbortController();var t=setTimeout(function(){ctrl.abort();},120000);
  try{
    var r=await fetch('https://api.cometapi.com/v1/chat/completions',{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+K},body:JSON.stringify(payload),signal:ctrl.signal});
    var d=await r.json();
    if(!r.ok||d.error)throw new Error((d.error&&(d.error.message||d.error))||('HTTP '+r.status));
    var reply=(d.choices&&d.choices[0]&&d.choices[0].message&&d.choices[0].message.content)||'';
    if(!reply)throw new Error('Пустой ответ модели');
    res.status(200);
    return res.json({reply:reply,model:model,mice:MICE[model],withWeb:withWeb,sources:sources});
  }catch(e){res.status(502);return res.json({error:String(e.message||e)});}
  finally{clearTimeout(t);}
}
