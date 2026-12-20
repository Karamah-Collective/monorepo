import { verifyFirebaseIdToken } from '../../../shared/firebase-verify.mjs';
import { websiteDataRequest, WebsiteDataError } from '../_website-data.js';
import { validateWebsiteContent, publicWebsiteContent } from '../../../Website/assets/js/content-schema.mjs';
import { actionDescriptor, descriptorIsAllowed, ROLE_PERMISSIONS } from '../../../shared/admin-access.mjs';
import { mcpActorFromAssertion, verifyMcpAssertion } from '../../../shared/mcp-internal.mjs';

const origins=['https://admin.karamahcollective.com','https://admin.maps.karamahcollective.com','http://localhost:5173','http://127.0.0.1:5173'];
export const WEBSITE_READ_ACTIONS=new Set(['admin-team','admin-subscribers','admin-content','my-profile','maps-admin']);
export const WEBSITE_WRITE_ACTIONS=new Set(['save-person','delete-person','save-my-profile','unsubscribe','delete-subscriber','save-content','maps-admin']);
const mapsAdminOrigin=env=>String(env.MAPS_ADMIN_ORIGIN||'https://maps.karamahcollective.com').replace(/\/$/,'');
const initialAdminEmail='moontasir@karamahcollective.com';
async function currentRolePermissions(env,actor){
  if(actor.email?.toLowerCase()===initialAdminEmail)return ['*'];
  if(!env?.DB?.prepare)return [];
  const row=await env.DB.prepare("SELECT m.role_id,r.permissions FROM admin_role_members m LEFT JOIN admin_roles r ON r.id=m.role_id WHERE lower(m.email)=lower(?)").bind(actor.email).first();
  if(!row)return [];
  let permissions=[]; try{permissions=JSON.parse(row.permissions||'[]');}catch{}
  if(row.role_id==='contact-agent')permissions.push('inbox.contact.read','inbox.contact.write','inbox.manarah.read','inbox.manarah.write');
  return permissions.length?permissions:(ROLE_PERMISSIONS[row.role_id]||[]);
}
function allowedOrigins(env={}) {
  return [...origins,...(env.ADMIN_ALLOWED_ORIGINS||'').split(',').map(value=>value.trim()).filter(value=>/^https:\/\/[^/]+$/.test(value))];
}
function respond(request,body,status=200,env={}) {
  const origin=request.headers.get('Origin');
  return new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','Vary':'Origin',...(allowedOrigins(env).includes(origin)?{'Access-Control-Allow-Origin':origin}:{}),'Access-Control-Allow-Methods':'GET, POST, OPTIONS','Access-Control-Allow-Headers':'Content-Type, Authorization'}});
}
async function proxyMapsAdmin(request,env,token,data){
  const incoming=new URL(request.url),target=new URL(`${mapsAdminOrigin(env)}/api/admin`);
  const mapAction=request.method==='GET'?incoming.searchParams.get('mapAction'):data.mapAction;
  if(!mapAction||mapAction.length>100)return respond(request,{error:'Missing map administration action.'},400,env);
  if(request.method==='GET'){
    for(const [key,value] of incoming.searchParams)if(!['action','mapAction'].includes(key))target.searchParams.append(key,value);
    target.searchParams.set('action',mapAction);
  }
  const headers={'Authorization':`Bearer ${token}`};
  let init={method:request.method,headers};
  if(request.method==='POST'){headers['Content-Type']='application/json';init={...init,body:JSON.stringify({action:mapAction,...(data.payload||{})})};}
  try{
    const upstream=await fetch(target,init);
    return new Response(upstream.body,{status:upstream.status,headers:{'Content-Type':upstream.headers.get('Content-Type')||'application/json','Cache-Control':'no-store','Vary':'Origin',...(allowedOrigins(env).includes(request.headers.get('Origin'))?{'Access-Control-Allow-Origin':request.headers.get('Origin')}:{}),'Access-Control-Allow-Methods':'GET, POST, OPTIONS','Access-Control-Allow-Headers':'Content-Type, Authorization'}});
  }catch{return respond(request,{error:'The map administration service is temporarily unavailable.'},502,env);}
}
function validateWrite(action,data) {
  if(action==='save-my-profile') {
    if(!Number.isInteger(data.revision)||data.revision<0)return 'Reload your profile before saving.';
    if(!data.profile||typeof data.profile!=='object'||Array.isArray(data.profile))return 'Missing profile.';
    if(!String(data.profile.fullName||'').trim())return 'Enter your full name.';
    if(!Array.isArray(data.publicFields))return 'Choose which fields to publish.';
    return null;
  }
  if(!Number.isInteger(data.revision)||data.revision<0)return 'Reload this record before saving.';
  if(action!=='save-content' && action!=='save-person' && !data.id)return 'Missing record ID.';
  if(data.id && (typeof data.id!=='string'||data.id.length>100))return 'Invalid record ID.';
  if(action==='save-content')return validateWebsiteContent(data.content);
  if(action==='save-person') {
    const person=data.person;
    if(!person||typeof person!=='object')return 'Missing team member.';
    for(const [field,max] of Object.entries({name:120,email:254,position:160,description:1200,location:160}))if(typeof person[field]!=='string'||person[field].length>max)return `Check the ${field} field.`;
    if(!person.name.trim())return 'Enter a name.';
    if(person.email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(person.email))return 'Enter a valid email address.';
    if(!['active','inactive'].includes(person.status))return 'Choose active or inactive.';
    if(!Number.isInteger(person.order)||person.order<0||person.order>10000)return 'Display order must be between 0 and 10000.';
  }
  return null;
}
export async function onRequest(context) {
  const {request,env}=context;
  const response=(request,body,status=200)=>respond(request,body,status,env);
  if(request.method==='OPTIONS')return response(request,null,200);
  if(!['GET','POST'].includes(request.method))return response(request,{error:'Method not allowed'},405);
  const origin=request.headers.get('Origin');
  if(origin&&!allowedOrigins(env).includes(origin))return response(request,{error:'Origin not allowed'},403);
  const assertion=await verifyMcpAssertion(request.headers.get('X-MCP-Assertion'),env.MCP_INTERNAL_SIGNING_KEY);
  const match=/^Bearer ([^\s]+)$/.exec(request.headers.get('Authorization')||'');
  if(!assertion&&!match||match?.[1].length>4096)return response(request,{error:'Sign in to access website administration.'},401);
  try {
    const actor=assertion?mcpActorFromAssertion(assertion):await verifyFirebaseIdToken(match[1],env);
    if(!actor)return response(request,{error:'Your session expired. Sign in again.'},401);
    if(!assertion&&(!actor.emailVerified||!actor.email?.toLowerCase().endsWith('@karamahcollective.com')))return response(request,{error:'A verified Karamah team account is required.'},403);
    const rolePermissions=await currentRolePermissions(env,actor);
    if(!rolePermissions.length)return response(request,{error:'Your role does not allow website administration.'},403);
    let data,action;
    if(request.method==='GET'){data={};action=new URL(request.url).searchParams.get('action');if(!WEBSITE_READ_ACTIONS.has(action))return response(request,{error:'Unknown read action'},400);}
    else {
      const raw=await request.text();if(raw.length>150000)return response(request,{error:'Request too large'},413);
      try{data=JSON.parse(raw);}catch{return response(request,{error:'Invalid JSON'},400);}
      if(!data||typeof data!=='object'||Array.isArray(data))return response(request,{error:'Invalid request'},400);
      action=data.action;if(!WEBSITE_WRITE_ACTIONS.has(action))return response(request,{error:'Unknown write action'},400);
      const error=action==='maps-admin'?null:validateWrite(action,data);if(error)return response(request,{error},400);
      if(action==='save-content')data.content=publicWebsiteContent(data.content);
    }
    if(action==='maps-admin')return assertion?response(request,{error:'Maps operations must use the Maps MCP gateway.'},403):proxyMapsAdmin(request,env,match[1],data);
    const descriptor=actionDescriptor(action,'website');
    if(!descriptor)return response(request,{error:'Unknown website action'},400);
    if(!descriptorIsAllowed(descriptor,rolePermissions,assertion?assertion.permissions:null))return response(request,{error:'Your role does not allow this website action.'},403);
    if(action==='my-profile'||action==='save-my-profile') {
      return response(request,await websiteDataRequest(env,action,{...data,actor:{uid:actor.uid,email:actor.email,name:actor.name||''}}));
    }
    const payload={id:data.id,revision:data.revision,person:data.person,content:data.content,actor:{email:actor.email,name:actor.name||''}};
    return response(request,await websiteDataRequest(env,action,payload));
  } catch(error) { return response(request,{error:error instanceof WebsiteDataError?error.message:'Website administration is temporarily unavailable.'},error instanceof WebsiteDataError?error.status:502); }
}
