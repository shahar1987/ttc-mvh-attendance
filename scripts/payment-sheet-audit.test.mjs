import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const b=fs.readFileSync(new URL('../part-b.js',import.meta.url),'utf8');
const s=fs.readFileSync(new URL('./status_sheet.mjs',import.meta.url),'utf8');
const helpers=b.slice(b.indexOf('const SHEET_PAYMENT_STATUS ='),b.indexOf('function OwnerBoard('));
const snap=s.slice(s.indexOf('export function paymentSheetSnapshot('),s.indexOf('// rows: [{ id, status, mirrored }]')).replace('export function','function');
const context=vm.createContext({Date,Map,Set,Number,console});
vm.runInContext('const PAID="✓ רשום ושילם",UNPAID="◐ רשום, לא שילם",NOT_REGISTERED="✗ לא רשום",CHECK="⏳ לבדיקה",OFF="— לא במעקב";\n'+snap+'\n'+helpers+'\nthis.snapshot=paymentSheetSnapshot;this.reconcile=ownerPaymentReconcile;',context);
const {snapshot,reconcile}=context;
const groups=[{id:'g1',name:'קבוצה א'},{id:'g2',name:'קבוצה ב'},{id:'g3',name:'קבוצה ג'}];
const player=(id,groupId='g1',p={})=>({id,groupId,isActive:true,...p});
const row=(id,status,tab='קבוצה א',p={})=>({id,status,tab,...p});
const when=new Date('2026-12-25T05:00:00Z');
const statuses={paid:'✓ רשום ושילם',unpaid:'◐ רשום, לא שילם',notReg:'✗ לא רשום',check:'⏳ לבדיקה',off:'— לא במעקב'};
const rows=[
 row('p1',statuses.paid,'קבוצה א',{name:'SYNTHETIC_NAME',phone:'SYNTHETIC_PHONE'}),
 row('p2',statuses.unpaid),row('p3',statuses.notReg),row('p4',statuses.check),
 row('p5',statuses.off),row('p6',statuses.paid),row('p6',statuses.unpaid),
 row('p7',statuses.paid,'קבוצה ב'),row('p9',statuses.paid),
 row('p10',statuses.unpaid),row('p11','פגום'),row('p12',statuses.paid,'קבוצה ג'),
 row('p13',statuses.paid),row('p14',statuses.paid),row('extra',statuses.paid),row('p15',statuses.paid,'קבוצה א',{mirrored:true}),
 row('p16','','קבוצה א'),row('p17',statuses.paid),row('p18',statuses.off)
];
const players=[
 player('p1','g1',{notPaying:false}),player('p2','g1',{notPaying:true}),player('p3','g1',{notPaying:true}),
 player('p4'),player('p5'),player('p6'),player('p7'),player('p8'),player('p9','g1',{notPaying:true}),
 player('p10','g1',{notPaying:false}),player('p11'),player('p12','g3'),
 player('p13','g1',{deleted:true}),player('p14','g1',{isActive:false}),player('p15'),
 player('p16'),player('p17','g1',{trial:true}),player('p18')
];
const result=snapshot(rows,{'קבוצה א':{},'קבוצה ב':{}},[{name:'SYNTHETIC_DRAFT',phone:'SYNTHETIC_PHONE'}],when);
assert.ok(!JSON.stringify(result).includes('SYNTHETIC_'),'no personal payloads');
assert.equal(result.rows.length,19);
assert.equal(result.unlinked,1);
assert.equal(result.rows.find(r=>r.id==='p11').status,'לא ידוע');
assert.equal(result.rows.find(r=>r.id==='p15').mirrored,true);
let a=reconcile(result,players,groups);
const get=id=>Object.keys(a.cats).find(k=>a.cats[k].some(r=>r.p.id===id));
const expectations={p1:'paid',p2:'unpaid',p3:'notReg',p4:'check',p5:'off',p6:'check',p7:'check',p8:'missing',p9:'check',p10:'check',p11:'check',p12:'check',p13:undefined,p14:undefined,p15:'paid',p16:'check',p17:'paid',p18:'off'};
for(const [id,k] of Object.entries(expectations))assert.equal(get(id),k,id);
assert.equal(a.activeCount,16);
assert.equal(Object.values(a.cats).flat().length,a.activeCount);
assert.equal(a.sheetOnly,3);
assert.equal(a.unlinked,1);
assert.equal(a.sourcePaid,10);
assert.equal(reconcile(null,players,groups),null);
assert.equal(reconcile({...result,checkedAt:'bad'},players,groups),null);
assert.equal(reconcile({...result,rows:null},players,groups),null);
// Component smoke: verify exact requested section, owner only, timestamps and label.
const ownerSource=b.slice(b.indexOf('const SHEET_FIELD_HE ='),b.indexOf('function Q()'));
const stub={createElement:(type,props,...children)=>({type,props,children}),Fragment:'fragment'};
const render=(doc,owner,key)=>{
 let i=0;
 const c=vm.createContext({Date,Map,Set,Number,console,e:stub,b:(v)=>[i++===0?doc:key,()=>{}],j:()=>{},E:d=>d.toISOString().slice(0,10),ReportsIcon:'reports',PlayerSearch:'search'});
 vm.runInContext(ownerSource+'\nthis.component=OwnerBoard;',c);
 return JSON.stringify(c.component({players,groups,owner,onEditPlayer:()=>{},onOpenPayments:()=>{},onOpenReports:()=>{}}));
};
const menu=render({paymentReport:result},true,'menu');
for(const label of ['בשבילך','שילמו לפי גיליון טל','רשומים, לא שילמו לפי הגיליון','לא רשומים לפי הגיליון','חסרים בגיליון','פערים / לבדיקה','לא במעקב תשלום','מקור: הגיליון המשותף עם טל']) assert.ok(menu.includes(label),label);
assert.ok(!render({paymentReport:result},false,null).includes('בשבילך'));
assert.ok(render(null,true,'menu').includes('ממתין להצלבה מלאה'));
assert.ok(render({paymentReport:result},true,'paid').includes('שילמו לפי גיליון טל'));
assert.ok(render({paymentReport:result},true,'missing').includes('אין להסיק שלא שילם'));
console.log('PASS: 43 synthetic assertions including source evidence, duplicate identifiers, unmatched/group conflicts, missing/inactive/archived, owner-only UI, stale/missing status and privacy.');
