// J Music • Apenas Sandbox. Configure PAGBANK_TOKEN e TEST_PIN nos segredos do Worker.
const api='https://sandbox.api.pagseguro.com/orders';
const amount=999;
const item='jmusic-pro-beta9';
const validPin=p=>typeof p==='string'&&/^[a-zA-Z0-9_-]{12,48}$/.test(p);
const reply=(data,status=200)=>Response.json(data,{status,headers:{'cache-control':'no-store'}});
export default {
 async fetch(req,env){
  if(req.method==='GET')return reply({app:'J Music',mode:'sandbox',configured:!!env.PAGBANK_TOKEN&&validPin(env.TEST_PIN)});
  if(req.method!=='POST'||!env.PAGBANK_TOKEN||!validPin(env.TEST_PIN))return reply({error:'config'},503);
  if(req.headers.get('Authorization')!=='Bearer '+env.TEST_PIN)return reply({error:'access'},403);
  try{
   const {order,ref}=await req.json();
   if(!/^[a-f0-9]{32}$/.test(ref)||typeof order!=='string'||(order&&!/^ORDE_[A-Fa-f0-9-]{32,40}$/.test(order)))return reply({error:'input'},400);
   const key='jm-'+ref;
   const headers={'Content-Type':'application/json',Authorization:'Bearer '+env.PAGBANK_TOKEN};
   const init={headers,redirect:'error',signal:AbortSignal.timeout(11000)};
   if(!order){
    init.method='POST';headers['x-idempotency-key']=key;
    init.body=JSON.stringify({reference_id:key,
      customer:{name:'Cliente Teste',email:'comprador@example.com',tax_id:'12345678909'},
      items:[{reference_id:item,name:'J Music Pro (teste)',quantity:1,unit_amount:amount}],
      charges:[{reference_id:key,description:'J Music Pro',amount:{value:amount,currency:'BRL'},
        payment_method:{type:'PIX',pix:{expiration_date:new Date(Date.now()+1800000).toISOString().replace(/\.\d{3}Z/,'Z')}}}]
    });
   }
   const r=await fetch(api+(order?'/'+order:''),init);
   if(!r.ok)return reply({error:'pagbank',code:r.status},502);
   const data=await r.json();
   const c=data.charges?.[0],a=c?.amount;
   if(!data.id||order&&data.id!==order||data.charges?.length!==1||c?.reference_id!==key||c.payment_method?.type!=='PIX'||a?.value!==amount||a.currency!=='BRL')return reply({error:'mismatch'},409);
   let state='pending';
   if(a.summary?.refunded>0||['CANCELED','DECLINED','EXPIRED'].includes(c.status))state='closed';
   else if(order&&c.status==='PAID'&&a.summary?.paid===amount&&a.summary.refunded===0)state='paid';
   else if(c.status==='WAITING'&&Date.parse(c.payment_method.pix?.expiration_date)<Date.now())state='closed';
   return reply({mode:'sandbox',order:data.id,ref,state,pix:state==='pending'?c.qr_code?.text||'':''});
  }catch{return reply({error:'upstream'},502);}
 }
};
