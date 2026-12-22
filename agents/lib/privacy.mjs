// Explicit outbound AI data contracts; no identifiers, raw reports or arbitrary strings.
export const PRIVACY_MESSAGE = "מטעמי פרטיות, נתונים אישיים וקבצים אינם מועברים למודל AI. סימון נוכחות ודוחות מזוהים זמינים באפליקציית הנוכחות. לסיכום מספרי בלבד כתבו: סיכום נוכחות.";
export const MIN_COHORT=10, MIN_CELL=5;
const number=n=>Number.isSafeInteger(n)&&n>=0?n:0;
const band=n=>Math.floor(number(n)/10)*10;
export function privateAttendanceStats(rows,{activePlayers=null,risk=null}={}){
 const unique=new Set(), yesPlayers=new Set(), noPlayers=new Set();
 let yes=0,no=0;
 for(const r of Array.isArray(rows)?rows:[]){
  if(!r||typeof r.playerId!=="string"||!r.playerId||!["Present","Absent"].includes(r.status)) continue;
  unique.add(r.playerId);
  if(r.status==="Present"){yes++;yesPlayers.add(r.playerId);}else{no++;noPlayers.add(r.playerId);}
 }
 if(unique.size<MIN_COHORT)return {suppressed:true};
 const pct=yesPlayers.size>=MIN_CELL&&noPlayers.size>=MIN_CELL?Math.floor(100*yes/(yes+no)/10)*10:null;
 return {suppressed:false,participantBand:band(unique.size),attendancePercentBand:pct,
 ...(activePlayers!==null?{activePlayerBand:band(activePlayers)}:{}),
 ...(risk&&typeof risk==="object"?{dropoutRiskBand:number(risk.atRiskHigh)+number(risk.atRiskMedium)>=MIN_CELL?Math.floor((number(risk.atRiskHigh)+number(risk.atRiskMedium))/MIN_CELL)*MIN_CELL:null}:{})};
}
const GROUPS=new Set(["מתחילים","מתקדמים","נבחרת תחרותית","בוגרים"]);
const VENUES=new Set(["שאר ישוב","רמת כורזים","דפנה"]);
const HOURS=/^(?:[01]\d|2[0-3]):[0-5]\d-(?:[01]\d|2[0-3]):[0-5]\d$/;
const TIME=/^(?:[01]\d|2[0-3]):[0-5]\d$/;
const DATE=/^\d{4}-\d{2}-\d{2}$/;
const safeTraining=t=>Array.isArray(t)&&t.length===3&&GROUPS.has(t[0])&&VENUES.has(t[1])&&typeof t[2]==="string"&&HOURS.test(t[2]);
export function publicSchedule(input){
 return Object.fromEntries(Object.entries(input||{}).filter(([d])=>/^[0-6]$/.test(d)).map(([d,ts])=>[d,(Array.isArray(ts)?ts:[]).filter(safeTraining)]));
}
export function publicPostMetrics(rows){
 return (Array.isArray(rows)?rows:[]).slice(0,15).map(r=>({platform:r?.platform==="instagram"?"instagram":r?.platform==="facebook"?"facebook":"unknown",reach:band(r?.reach),likes:band(r?.likes??r?.reactions),comments:band(r?.comments),shares:band(r?.shares),saves:band(r?.saves)}));
}
const ALERT_TYPES=new Map([["attendance","attendance"],["scan","attendance"],["absence","attendance"],["parent-nag","attendance"],["weekly","weekly"],["coach-note","coaching"],["morning","coaching"],["content","marketing"],["ideas","marketing"],["dashboard","marketing"],["posts","marketing"],["post-reminder","marketing"],["github","technical"],["bugcheck","technical"],["webhook","technical"],["health","technical"],["supervisor","technical"],["inbox","tasks"],["scheduled","tasks"],["tasks","tasks"],["unanswered","tasks"]]);
const LABELS={attendance:"עדכון נוכחות",weekly:"דוח שבועי",coaching:"עדכון אימונים או צוות",marketing:"עדכון שיווק",technical:"עדכון טכני",tasks:"עדכון משימות",other:"עדכון נוסף"};
export const publicAlertType=k=>ALERT_TYPES.get(k)||"other";
export function externalFeedSummary(feed,now=Date.now()){
 const counts=new Map();
 for(const r of Array.isArray(feed)?feed.slice(-60):[]){
  if(!r||!Number.isFinite(Date.parse(r.at))||Date.parse(r.at)<now-7*86400000||Date.parse(r.at)>now)continue;
  const key=publicAlertType(r.key);counts.set(key,(counts.get(key)||0)+1);
 }
 return [...counts].map(([key,count])=>({id:"privacy-"+key,key,count,text:LABELS[key]+" – פרטים במערכת המועדון"}));
}
const approved=new WeakSet();
function request(system,user){const x=Object.freeze({system,user});approved.add(x);return x;}
export function requireApprovedAIRequest(x){if(!approved.has(x))throw Error("AI request rejected: approved data contract required");return x;}
const IDEA_SYSTEM="אתה יועץ למועדון טניס שולחן קהילתי. למועדון מערכת נוכחות, דוחות והרשאות. כתוב בעברית בדיוק שלושה רעיונות קצרים לשבוע, כולל שימור שחקנים ושיפור האפליקציה. אם הנתונים הוסתרו מטעמי פרטיות, הצע רעיונות כלליים בלי להמציא מספרים.";
export function ideasAIRequest(rows,context={}){return request(IDEA_SYSTEM,"נתונים מצטברים בלבד: "+JSON.stringify(privateAttendanceStats(rows,context)));}
const DAYS=["ראשון","שני","שלישי","רביעי","חמישי","שישי","שבת"];
const PUBLIC_MARKETING_SYSTEM=`את כותבת התוכן של מועדון טניס שולחן מבואות החרמון ע"ש רוני גלבוע. קהל: הורים לילדים ומבוגרים. דגש על מתחילים ברמת כורזים. עברית חמה, קצרה ופשוטה. 3–6 שורות, אימוג׳י אחד או שניים. בלי @, האשטגים, קרדיט או טלפון. כל פוסט מקדם אימון אחד מהרשימה באותו מועד. ימים, שעות ומקומות רק מהרשימה. כל פוסט שונה באופי. החזירי JSON בלבד: מערך באורך מספר המועדים, לכל מועד {"topic":"...","text":"...","training":1,"image":"תמונה אמיתית מתיקיית המדיה בדרייב" או "פלייר מהתבנית בלי תמונה"}. בלי תמונות AI.`;
export function marketingAIRequest(slots,metrics){
 if(!Array.isArray(slots)||slots.length>7)throw Error("Invalid public schedule");
 const schedule=slots.map(s=>{
  if(!s||typeof s.date!=="string"||!DATE.test(s.date)||typeof s.time!=="string"||!TIME.test(s.time)||!Number.isInteger(s.dow)||s.dow<0||s.dow>6||!Array.isArray(s.options)||!s.options.length||s.options.length>15||!s.options.every(safeTraining))throw Error("Unapproved public schedule label");
  return `${s.date} ${s.time} (יום ${DAYS[s.dow]}) — מחר: ${s.options.map((t,i)=>`${i+1}. ${t.join(" | ")}`).join(", ")}`;
 });
 return request(PUBLIC_MARKETING_SYSTEM,"מועדי פרסום ואימוני מחר:\n"+schedule.join("\n")+"\nביצועים מצטברים: "+JSON.stringify(publicPostMetrics(metrics)));
}
