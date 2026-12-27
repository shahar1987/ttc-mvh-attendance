import {initializeApp} from 'firebase-admin/app';
import {getAuth} from 'firebase-admin/auth';
import {getFirestore} from 'firebase-admin/firestore';
import {onRequest} from 'firebase-functions/v2/https';
import {defineSecret,defineString} from 'firebase-functions/params';
import {check,endpoint} from './common.mjs';
import {exporter as build} from './service.mjs';
initializeApp();
const src=defineString('ATTENDANCE_PROJECT'),dst=defineString('TOURNAMENT_PROJECT');
const secret=defineSecret('SIGNING_PEM'),peer=defineSecret('PEER_PUBLIC_PEM'),mapping=defineSecret('ROSTER_MAPPING');
const project=()=>process.env.GCLOUD_PROJECT;
async function handle(action,b,uid){
 const s=src.value(),d=dst.value();
 check(project()===s&&s!==d&&d!=='ttcmh-2a752'&&/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(d),503);
 return build({db:getFirestore(),src:s,dst:d,secret:()=>secret.value(),peer:()=>peer.value(),mapping:()=>mapping.value()})(action,b,uid);
}
export const rosterApi=onRequest({region:'europe-west1',cors:false,secrets:[secret,peer,mapping],maxInstances:5},endpoint(handle,getAuth,project));
