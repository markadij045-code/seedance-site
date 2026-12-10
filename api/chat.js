/* Чат с моделями через CometAPI (OpenAI-совместимый).
   ЦЕНЫ И МОДЕЛИ — правятся одним блоком здесь и в public/chat.html
   ЗАМОК ЗАПУСКА: пока оплаты нет, пишет только владелец по ADMIN_SECRET.
   На боевом запуске заменим этот блок на проверку paymentId через ЮKassa, по домовому образцу. */
var MICE={
  'claude-sonnet-5-5':6,
  'claude-opus-5-5':15,
  'gpt-5.1':5,
  'gpt-5.4':8,
  'qwen3.8-omni-flash':3,
  'qwen4-max':6
};
var SYSTEM='Ты — помощник студии «Ёшкин кот». Помогаешь писать промты и сценарии для генерации видео, картинок, аватаров и музыки, разбираешь описания референсов и отвечаешь на общие вопросы. Отвечай по-русски, кратко и по делу, без воды. Если просят промт — давай готовый промт блоком без лишних пояснений.';

function key(){
  return process.env.COMETAPI_KEY||process.env.COMET_API_KEY||process.env.COMET_KEY||process.env.API_KEY||process.env.COMETAPI_TOKEN||'';
}

export default async function handler(req,res){
  if(req.method!=='POST'){res.status=405;return res.json({error:'Метод не поддерживается'});}
  var K=key();
  if(!K){res.status=500;return res.json({error:'На сервере нет ключа CometAPI — добавь COMETAPI_KEY в .env'});}
  var body={};
  try{body=typeof req.body==='string'?JSON.parse(req.body):(req.body||{});}catch(e){}
  var isAdmin=!!process.env.ADMIN_SECRET&&body.adminPassword===process.env.ADMIN_SECRET;
  if(!isAdmin){
    res.status=403;
    return res.json({code:'owner-only',error:'Чат пока в тестовом режиме: пишет только владелец. Запуск совсем скоро — тогда оплата откроется для всех.'});
  }
  var model=MICE[body.model]?body.model:'claude-sonnet-5-5';
  var raw=Array.isArray(body.messages)?body.messages:[];
  var msgs=raw.slice(-24).map(function(m){return {role:m.role==='user'?'user':'assistant',content:String(m.content||'').slice(0,8000)};});
  if(!msgs.length){res.status=400;return res.json({error:'Пустой запрос'});}
  var payload={model:model,messages:[{role:'system',content:SYSTEM}].concat(msgs),max_tokens:1200,temperature:0.8};
  var ctrl=new AbortController();
  var t=setTimeout(function(){ctrl.abort();},60000);
  try{
    var r=await fetch('https://api.cometapi.com/v1/chat/completions',{
      method:'POST',
      headers:{'Content-Type':'application/json','Authorization':'Bearer '+K},
      body:JSON.stringify(payload),
      signal:ctrl.signal
    });
    var d=await r.json();
    if(!r.ok||d.error){throw new Error((d.error&&(d.error.message||d.error))||('HTTP '+r.status));}
    var reply=(d.choices&&d.choices[0]&&d.choices[0].message&&d.choices[0].message.content)||'';
    if(!reply)throw new Error('Пустой ответ модели');
    res.status=200;
    return res.json({reply:reply,model:model,mice:MICE[model]});
  }catch(e){
    res.status=502;
    return res.json({error:String(e.message||e)});
  }finally{
    clearTimeout(t);
  }
}
