// Firebase SDK adapter for TOTP sign-in only. This module never
// logs, transmits to any third party, or persists secrets/codes. Only Firebase
// SDK receives a verification code. No live MFA setting or user flag here.
const codeOk = code => typeof code==='string' && /^\d{6}$/.test(code);
export function getTotpChallenge(auth,error,sdk) {
 if(error?.code!=='auth/multi-factor-auth-required')return null;
 const resolver=sdk.getMultiFactorResolver(auth,error);
 const factors=resolver.hints.filter(h=>h.factorId===sdk.TotpMultiFactorGenerator.FACTOR_ID);
 if(!factors.length)throw Error('no-supported-totp-factor');
 return {factors:factors.map((h,i)=>({id:h.uid,label:'מאמת '+(i+1)})),
   verify:async(id,code)=>{
    if(!factors.some(h=>h.uid===id)||!codeOk(code))throw Error('invalid-factor-or-code');
    return resolver.resolveSignIn(sdk.TotpMultiFactorGenerator.assertionForSignIn(id,code));
   }};
}
