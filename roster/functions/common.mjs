import {sign,verify,createPrivateKey,createPublicKey,randomBytes} from 'node:crypto';
export class Refused extends Error { constructor(status=400){super('request refused');this.status=status} }
export function check(x,status){if(!x)throw new Refused(status)}
export const id=x=>typeof x==='string'&&/^[a-zA-Z0-9_-]{1,100}$/.test(x)&&!/^__.*__$/.test(x);
export const nonce=()=>randomBytes(24).toString('base64url');
export function fields(obj,keys){
 check(obj&&typeof obj==='object'&&!Array.isArray(obj)&&Object.keys(obj).sort().join('|')===keys.slice().sort().join('|')&&keys.every(k=>Object.hasOwn(obj,k)));
}
export function token(data,key){
 const body=Buffer.from(JSON.stringify(data)).toString('base64url');
 const privateKey=createPrivateKey(key);check(privateKey.asymmetricKeyType==='ed25519');
 return body+'.'+sign(null,Buffer.from(body),privateKey).toString('base64url');
}
export function decode(value,key){
 check(typeof value==='string'&&value.length<=240000&&/^[\w-]+\.[\w-]+$/.test(value));
 const [body,sig]=value.split('.');
 const publicKey=createPublicKey(key);
 check(publicKey.asymmetricKeyType==='ed25519'&&verify(null,Buffer.from(body),publicKey,Buffer.from(sig,'base64url')),403);
 return JSON.parse(Buffer.from(body,'base64url').toString());
}
export function ticket(t,src,dst){
 fields(t,['src','dst','event','batch','expires']);
 check(src!==dst&&t.src===src&&t.dst===dst&&id(t.event)&&id(t.batch)&&t.batch.length===32&&Number.isSafeInteger(t.expires)&&t.expires>Date.now()&&t.expires<=Date.now()+610000,403);
 return t;
}
export function rows(list){
 check(Array.isArray(list)&&list.length>0&&list.length<=256);
 const seen=new Set();
 for(const row of list){
   fields(row,['entryRef','displayName','drawGroup']);
   const {entryRef,displayName:n,drawGroup:g}=row;
   check(id(entryRef)&&entryRef.length===32&&!seen.has(entryRef)&&id(g)&&g.length===16);
   check(typeof n==='string'&&n===n.trim()&&n.length>0&&n.length<=80&&!/[\p{Cc}\p{Cf}<>]/u.test(n)&&!/^[-=+@]/.test(n));
   seen.add(entryRef);
 }
 return list;
}
export function staff(c,project){
 check(c&&c.aud===project&&c.iss==='https://securetoken.google.com/'+project&&id(c.uid)&&c.email_verified===true&&c.firebase?.sign_in_second_factor==='totp'&&c.firebase.sign_in_provider==='password'&&!c.firebase.tenant,403);
 return c.uid;
}
export function endpoint(handler,auth,project){
 return async(req,res)=>{
  res.set('Cache-Control','no-store, private');
  try{
    check(req.method==='POST'&&req.is('application/json')&&req.rawBody?.length<=1050000,400);
    const action=req.path.split('/').pop();
    let uid=null;
    if(!['deliver','public'].includes(action)){
      const a=req.get('Authorization')||'';
      check(a.startsWith('Bearer '),401);
      let c;
      try{c=await auth().verifyIdToken(a.slice(7),true)}catch{throw new Refused(401)}
      uid=staff(c,project());
    }
    const result=await handler(action,req.body,uid);
    res.json(result);
  }catch(e){res.status(e instanceof Refused?e.status:500).json({error:'refused'})}
 };
}
