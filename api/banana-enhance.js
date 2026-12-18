/* ✨ Улучшение промпта текстовой моделью для студии картинок. */
function key(){return process.env.COMETAPI_KEY||process.env.COMET_API_KEY||process.env.COMET_KEY||process.env.API_KEY||'';}
export default async function handler(req,res){
  if(req.method!=='POST'){res.status(405);return res.json({error:'Метод не поддерживается'});}
  const K=key();if(!K){res.status(500);return res.json({error:'Нет ключа CometAPI'});}
  let body={};try{body=typeof req.body==='string'?JSON.parse(req.body):(req.body||{});}catch(e){}
  const p=String(body.prompt||'').slice(0,2000);
  if(!p){res.status(400);return res.json({error:'Пустой промпт'});}
  try{
    const r=await fetch('https://api.cometapi.com/v1beta/models/gemini-2.0-flash:generateContent',{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+K},body:JSON.stringify({contents:[{parts:[{text:'Улучши промпт для генерации изображения: добавь свет, композицию, фактуры и стиль, сохрани замысел. Верни только готовый промпт по-русски, без пояснений и кавычек: '+p}]}]})});
    const d=await r.json();if(!r.ok||d.error)throw new Error((d.error&&(d.error.message||d.error))||('HTTP '+r.status));
    const ps=(d.candidates&&d.candidates[0]&&d.candidates[0].content&&d.candidates[0].content.parts)||[];
    const t=ps.map(x=>x.text||'').join('').trim();
    if(!t)throw new Error('Пустой ответ');
    res.status(200);return res.json({prompt:t});
  }catch(e){res.status(502);return res.json({error:String(e.message||e)});}
}
