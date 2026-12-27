import {check,id,token,ticket,decode,rows} from './common.mjs';
import {createHmac} from 'node:crypto';
export function exporter({db,src,dst,secret,peer,mapping,send=fetch}){
 return async(action,b,uid)=>{
   check(id(uid)&&id(src)&&id(dst)&&src!==dst,403);
   check(['groups','players','send'].includes(action));
   const t=ticket(decode(b.request,peer()),src,dst);
   const data=await db.runTransaction(async tx=>{
     const read=async path=>(await tx.get(db.doc(path))).data();
     const p=await read('users/'+uid),grant=await read('rosterGrants/'+uid);
     check(p&&p.disabled!==true&&p.active!==false&&grant?.active===true,403);
     const role=String(p.role).trim().toLowerCase();
     check(['admin','coach'].includes(role)&&Array.isArray(grant.groups),403);
     const allowed=[];
     for(const k of grant.groups){
       check(id(k));
       const g=await read('groups/'+k);
       if(g&&!g.deleted&&g.isActive!==false&&(role==='admin'||g.coachId===uid||(Array.isArray(g.coachIds)&&g.coachIds.includes(uid))))allowed.push({key:k,name:g.name});
     }
     if(action==='groups')return allowed;
     check(allowed.some(x=>x.key===b.group),403);
     const key=mapping();check(key.length>=32,503);
     const ref=(type,k,n=32)=>createHmac('sha256',key).update(JSON.stringify([dst,t.event,type,k])).digest('base64url').slice(0,n);
     const snap=await tx.get(db.collection('players').where('groupId','==',b.group));
     const list=snap.docs.flatMap(d=>{
       const x=d.data();
       if(x.deleted||x.isActive===false||typeof x.name!=='string'||!x.name.trim())return [];
       return [{displayName:x.name.trim(),entryRef:ref('player',d.id),drawGroup:ref('group',b.group,16)}];
     });
     if(action==='players')return list;
     check(Array.isArray(b.selected)&&b.selected.length<=256);
     const picked=list.filter(x=>b.selected.includes(x.entryRef));
     check(picked.length===b.selected.length,409);
     return rows(picked);
   });
   if(action!=='send')return data;
   const envelope=token({ticket:t,rows:data},secret());
   const response=await send('https://'+dst+'.web.app/api/deliver',{method:'POST',redirect:'error',signal:AbortSignal.timeout(15000),headers:{'Content-Type':'application/json'},body:JSON.stringify({envelope})});
   check(response.ok&&(await response.json()).delivered===true,409);
   await db.collection('rosterHistory').add({uid,event:t.event,batch:t.batch,count:data.length,at:Date.now()});
   return {count:data.length};
 };
}
