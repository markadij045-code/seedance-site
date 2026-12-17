/* Чат с моделями через CometAPI.
   ЦЕНЫ И МОДЕЛИ — правятся одним блоком здесь и в public/chat.js
   ЗАМОК ЗАПУСКА: пока оплаты нет, пишет только владелец по ADMIN_SECRET. */
var MICE={
  "claude-sonnet-5-5":6,
  "claude-opus-5-5":15,
  "gpt-5.1":5,
  "gpt-5.4":8,
  "gpt-6.3-astra":6,
  "qwen3.8-omni-flash":3,
  "qwen4-max":6
};
var SYSTEM="Ты — помощник студии «Ёшкин кот». Помогаешь писать промты и сценарии для генерации видео, картинок, аватаров и музыки, разбираешь прикреплённые картинки и описания референсов, отвечаешь на общие вопросы. Отвечай по-русски, кратко и по делу, без воды. Если просят промт — давай готовый промт блоком без лишних пояснений.";
var WEB_SYSTEM="Ты — помощник студии «Ёшкин кот» с доступом в интернет. Отвечай по-русски, кратко и по делу. Если вопрос требует свежей информации (цены, новости, погода, курсы, события), используй поиск. В ответе указывай источники ссылками.";

function key(){return process.env.COMETAPI_KEY||process.env.COMET_API_KEY||process.env.COMET_KEY||process.env.API_KEY||process.env.COMETAPI_TOKEN||"";}

function toContent(m){
  if(Array.isArray(m.content)){
    var parts=[],imgs=0;
    for(var i=0;i<m.content.length&&parts.length<10;i++){
      var p=m.content[i]||{};
      if(p.type==="text"){var t=String(p.text||"").slice(0,8000);if(t)parts.push({type:"text",text:t});}
      else if(p.type==="image_url"&&imgs<4){
        var u=String((p.image_url&&p.image_url.url)||p.url||"");
        if(u.indexOf("http")===0||u.indexOf("data:image")===0){parts.push({type:"image_url",image_url:{url:u}});imgs++;}
      }
    }
    return parts.length?parts:"";
  }
  return String(m.content||"").slice(0,8000);
}

function extractSources(reply){
  if(!reply)return{reply:reply,sources:[]};
  var urls=reply.match(/https?:\/\/[^\s<>\")\]]+/g)||[];
  var seen={};var list=[];
  urls.forEach(function(u){u=u.replace(/[.,;:)\]]+$/,"");if(!seen[u]){seen[u]=1;list.push(u);}});
  return{reply:reply,sources:list.slice(0,8)};
}

export default async function handler(req,res){
  if(req.method!=="POST"){res.status(405);return res.json({error:"Метод не поддерживается"});}
  var K=key();
  if(!K){res.status(500);return res.json({error:"На сервере нет ключа CometAPI — добавь COMETAPI_KEY в .env"});}
  var body={};
  try{body=typeof req.body==="string"?JSON.parse(req.body):(req.body||{});}catch(e){}
  var isAdmin=!!process.env.ADMIN_SECRET&&body.adminPassword===process.env.ADMIN_SECRET;
  if(!isAdmin){res.status(403);return res.json({code:"owner-only",error:"Чат пока в тестовом режиме: пишет только владелец. Запуск совсем скоро — тогда оплата откроется для всех."});}
  var withWeb=!!body.withWeb;
  var model=withWeb?"gemini-2.5-pro-deepsearch":(MICE[body.model]?body.model:"claude-sonnet-5-5");
  var sys=withWeb?WEB_SYSTEM:SYSTEM;
  var raw=Array.isArray(body.messages)?body.messages:[];
  var msgs=[];
  for(var i=Math.max(0,raw.length-24);i<raw.length;i++){
    var c=toContent(raw[i]);if(!c||(Array.isArray(c)&&!c.length))continue;
    msgs.push({role:raw[i].role==="user"?"user":"assistant",content:c});
  }
  if(!msgs.length){res.status(400);return res.json({error:"Пустой запрос"});}
  var payload={model:model,messages:[{role:"system",content:sys}].concat(msgs),max_tokens:2000};
  if(!withWeb&&model!=="claude-opus-5-5")payload.temperature=0.8;
  var ctrl=new AbortController();var t=setTimeout(function(){ctrl.abort();},90000);
  try{
    var r=await fetch("https://api.cometapi.com/v1/chat/completions",{
      method:"POST",
      headers:{"Content-Type":"application/json","Authorization":"Bearer "+K},
      body:JSON.stringify(payload),
      signal:ctrl.signal
    });
    var d=await r.json();
    if(!r.ok||d.error){throw new Error((d.error&&(d.error.message||d.error))||("HTTP "+r.status));}
    var reply=(d.choices&&d.choices[0]&&d.choices[0].message&&d.choices[0].message.content)||"";
    if(!reply)throw new Error("Пустой ответ модели");
    var parsed=extractSources(reply);
    var outModel=withWeb?body.model:model;
    res.status(200);
    return res.json({reply:parsed.reply,model:outModel,mice:MICE[outModel]||0,withWeb:withWeb,sources:parsed.sources});
  }catch(e){res.status(502);return res.json({error:String(e.message||e)});}
  finally{clearTimeout(t);}
}
