import {initializeApp} from 'https://www.gstatic.com/firebasejs/10.12.5/firebase-app.js';
import {initializeAuth,inMemoryPersistence,signInWithEmailAndPassword,signOut,multiFactor,
 getMultiFactorResolver,TotpMultiFactorGenerator as TOTP} from 'https://www.gstatic.com/firebasejs/10.12.5/firebase-auth.js';
export async function access(kind,lock){
 const get=async path=>(await fetch(path,{cache:'no-store'})).json();
 const expected=await get('/project.json');
 const config=await get('/__/firebase/init.json');
 const target=kind==='tournament';
 if(!expected.attendance||!expected.tournaments||expected.attendance===expected.tournaments||
    expected.tournaments==='ttcmh-2a752'||config.projectId!==(target?expected.tournaments:expected.attendance)||
    location.origin!==(target?'https://'+expected.tournaments+'.web.app':expected.rosterOrigin)||
    !config.appId||!config.apiKey)throw Error('unconfigured');
 const auth=initializeAuth(initializeApp(config,kind),{persistence:inMemoryPersistence});
 async function login(email,password){
   let result;
   try{result=await signInWithEmailAndPassword(auth,email,password)}
   catch(e){
     if(e.code!=='auth/multi-factor-auth-required')throw e;
     const resolver=getMultiFactorResolver(auth,e);
     const hint=resolver.hints.find(h=>h.factorId===TOTP.FACTOR_ID);
     if(!hint)throw Error('totp');
     const code=prompt('קוד בן שש ספרות מאפליקציית האימות');
     if(!/^\d{6}$/.test(code))throw Error('cancel');
     result=await resolver.resolveSignIn(TOTP.assertionForSignIn(hint.uid,code));
   }
   try{
     const user=result.user;
     if(!user.emailVerified)throw Error('verify');
     const m=multiFactor(user);
     if(!m.enrolledFactors.length){
       if(!confirm('להגדיר אימות דו־שלבי לחשבון זה באמצעות אפליקציית אימות?'))throw Error('cancel');
       const secret=await TOTP.generateSecret(await m.getSession());
       const code=prompt('באפליקציית האימות הוסיפו מפתח לפי זמן. הקלידו שם את המפתח הבא וכתבו כאן את הקוד בן שש הספרות. אין לשתף את המפתח.\n'+secret.secretKey);
       if(!/^\d{6}$/.test(code))throw Error('cancel');
       await m.enroll(TOTP.assertionForEnrollment(secret,code),'Authenticator');
       alert('הקוד הוגדר. יש להיכנס שוב עם הסיסמה והקוד.');
       return null;
     }
     const claims=(await user.getIdTokenResult()).claims;
     if(claims.firebase?.sign_in_second_factor!=='totp'||claims.aud!==config.projectId)throw Error('totp');
     return user;
   }finally{
     if(auth.currentUser&&(await auth.currentUser.getIdTokenResult().catch(()=>null))?.claims?.firebase?.sign_in_second_factor!=='totp')await signOut(auth);
   }
 }
 async function api(action,data={}){
   const user=auth.currentUser;
   const headers={'Content-Type':'application/json'};
   if(action!=='public'){
     if(!user)throw Error('signed out');
     headers.Authorization='Bearer '+await user.getIdToken();
   }
   const res=await fetch('/api/'+action,{method:'POST',headers,body:JSON.stringify(data),cache:'no-store',redirect:'error',signal:AbortSignal.timeout(18000)});
   if(auth.currentUser!==user)throw Error('changed');
   if(!res.ok){
     if(action!=='public'&&[401,403].includes(res.status))await logout();
     throw Error('request '+res.status);
   }
   return res.json();
 }
 async function logout(){lock();await signOut(auth)}
 return {api,login,signOut:logout};
}
