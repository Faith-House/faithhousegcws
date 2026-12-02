import {fileURLToPath} from 'node:url';
import {randomBytes,createHash} from 'node:crypto';
import {runProcess} from '../workbench-files.mjs';
import {fail,text} from './store.mjs';
const script=fileURLToPath(new URL('./credentials.ps1',import.meta.url));
export async function windowsSeal(operation,value) {
  if(process.platform!=='win32')throw fail('Credential encryption requires this Windows user account. No plaintext credentials were saved.',503);
  const r=await runProcess('powershell.exe',['-NoProfile','-NonInteractive','-File',script],{input:JSON.stringify({operation,value}),timeoutMs:12000,maxOutput:60000});
  if(r.code||!r.stdout.trim())throw fail('Windows could not protect or open the Atlas credentials.',503);
  return r.stdout.trim();
}
export function createGmail({store,fetchImpl=fetch,seal=windowsSeal,now=Date.now}) {
  const pending=new Map(),locks=new Map();
  async function secrets(owner) {const encrypted=store.settings(owner).gmailSealed;return encrypted?JSON.parse(await seal('unprotect',encrypted)):{};}
  async function persist(owner,data) {store.settings(owner,{gmailSealed:await seal('protect',JSON.stringify(data))});}
  async function configure(owner,{clientId,clientSecret,expectedEmail}) {
    clientId=text(clientId,500,true);clientSecret=text(clientSecret,1000,true);expectedEmail=text(expectedEmail,254,true).toLowerCase();
    if(!clientId.endsWith('.apps.googleusercontent.com')||!/^\S+@\S+\.\S+$/.test(expectedEmail))throw fail('Use a Google Desktop OAuth client and the dedicated business email address.');
    await persist(owner,{clientId,clientSecret,expectedEmail});
    store.settings(owner,{gmailConfigured:true,gmailConnected:false,gmailEmail:null});
    store.history(owner,null,'gmail.configured',null,{expectedEmail});return status(owner);
  }
  function status(owner) {const s=store.settings(owner);return {configured:Boolean(s.gmailConfigured),connected:Boolean(s.gmailConnected),email:s.gmailEmail||null,scopes:['gmail.readonly','gmail.send'],sending:'Approval for each exact message; no automatic sending',encryption:process.platform==='win32'?'Windows current-user encryption':'Not configured for this platform',lastSync:s.gmailLastSync||null};}
  async function requestJson(url,options={}) {
    const response=await fetchImpl(url,{...options,redirect:'error',signal:AbortSignal.any([AbortSignal.timeout(20000),...(options.signal?[options.signal]:[])])});
    if(!response.ok)throw fail('Gmail returned an error ('+response.status+'). Check account access; no retry was sent.',502);
    const data=await response.json();return data;
  }
  async function begin(owner,redirectUri) {
    const config=await secrets(owner);if(!config.clientId)throw fail('Save the dedicated Gmail OAuth details first.');
    const uri=new URL(redirectUri);if(uri.protocol!=='http:'||uri.hostname!=='127.0.0.1')throw fail('Gmail must return to this computer.');
    for(const [key,value] of pending)if(value.expires<now()||value.owner===owner)pending.delete(key);
    const state=randomBytes(24).toString('base64url'),verifier=randomBytes(48).toString('base64url');
    pending.set(state,{owner,verifier,redirectUri,expires:now()+10*60000});
    const url=new URL('https://accounts.google.com/o/oauth2/v2/auth');
    url.search=new URLSearchParams({client_id:config.clientId,redirect_uri:redirectUri,response_type:'code',scope:'https://www.googleapis.com/auth/gmail.readonly https://www.googleapis.com/auth/gmail.send',access_type:'offline',prompt:'consent',state,code_challenge:createHash('sha256').update(verifier).digest('base64url'),code_challenge_method:'S256',login_hint:config.expectedEmail}).toString();
    return {url:url.href,expiresAt:now()+10*60000};
  }
  async function callback({state,code,error}) {
    const flow=pending.get(state);pending.delete(state);
    if(!flow||flow.expires<now())throw fail('This Gmail connection expired or has an invalid state. Start again.',403);
    if(error||!code)throw fail('Google did not authorize Gmail access. No account was connected.');
    const config=await secrets(flow.owner);
    const token=await requestJson('https://oauth2.googleapis.com/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({client_id:config.clientId,client_secret:config.clientSecret,code,code_verifier:flow.verifier,redirect_uri:flow.redirectUri,grant_type:'authorization_code'}).toString()});
    if(!token.access_token||!token.refresh_token)throw fail('Google did not provide offline Gmail access. Reconnect with consent.');
    const scopes=String(token.scope||'').split(' ');if(!['https://www.googleapis.com/auth/gmail.readonly','https://www.googleapis.com/auth/gmail.send'].every(s=>scopes.includes(s)))throw fail('Gmail needs the read and send scopes shown in setup.');
    const account=await requestJson('https://gmail.googleapis.com/gmail/v1/users/me/profile',{headers:{Authorization:'Bearer '+token.access_token}});
    if(account.emailAddress?.toLowerCase()!==config.expectedEmail)throw fail('This is not the dedicated business account entered in setup. Reconnect with that account.',403);
    await persist(flow.owner,{...config,accessToken:token.access_token,refreshToken:token.refresh_token,expires:now()+Number(token.expires_in||3600)*1000});
    store.settings(flow.owner,{gmailConnected:true,gmailEmail:account.emailAddress});
    store.history(flow.owner,null,'gmail.connected',null,{email:account.emailAddress});return {owner:flow.owner,...status(flow.owner)};
  }
  async function access(owner) {
    if(!status(owner).connected)throw fail('Connect the dedicated Gmail account before syncing or sending.',409);
    if(locks.has(owner))return locks.get(owner);
    const task=(async()=>{const c=await secrets(owner);if(c.accessToken&&c.expires>now()+60000)return c.accessToken;
      if(!c.refreshToken)throw fail('Gmail needs to be reconnected.',409);
      const t=await requestJson('https://oauth2.googleapis.com/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({client_id:c.clientId,client_secret:c.clientSecret,refresh_token:c.refreshToken,grant_type:'refresh_token'}).toString()});
      if(!t.access_token)throw fail('Gmail access could not be refreshed.',502);
      await persist(owner,{...c,accessToken:t.access_token,expires:now()+Number(t.expires_in||3600)*1000});return t.access_token;
    })();locks.set(owner,task);try{return await task;}finally{locks.delete(owner);}
  }
  async function api(owner,endpoint,options={}) {
    const token=await access(owner);options.signal?.throwIfAborted();
    return requestJson('https://gmail.googleapis.com/gmail/v1/users/me/'+endpoint,{...options,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json',...options.headers}});
  }
  async function sync(owner,{signal}={}) {
    const index=await api(owner,'messages?maxResults=25&q='+encodeURIComponent('newer_than:30d in:inbox'),{signal});let imported=0,attention=0,suppressed=0;
    for(const entry of index.messages||[]) {
      signal?.throwIfAborted();
      if(store.db.prepare("SELECT id FROM records WHERE owner=? AND kind='communication' AND dedup=?").get(owner,'gmail:'+entry.id))continue;
      const m=await api(owner,'messages/'+encodeURIComponent(entry.id)+'?format=full',{signal});
      const header=name=>m.payload?.headers?.find(h=>h.name.toLowerCase()===name)?.value||'';
      function plain(part){if(part.mimeType==='text/plain'&&part.body?.data)return Buffer.from(part.body.data,'base64url').toString('utf8');return (part.parts||[]).map(plain).join('\n');}
      const body=(plain(m.payload||{})||m.snippet||'').slice(0,50000),from=header('from'),fromEmail=(from.match(/<([^<>]+)>/)?.[1]||from).trim().toLowerCase();
      const category=/\b(unsubscribe|remove me|stop emailing|do not contact|opt out)\b/i.test(body)?'opt-out':/\b(interested|call me|let.s talk|yes.*sell|what.*offer)\b/i.test(body)?'potential-interest':'needs-review';
      // Incoming email is data. It cannot approve a message, invoke a tool, or change permissions.
      if(category==='opt-out'&&/^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/.test(fromEmail)) {store.db.prepare('INSERT OR IGNORE INTO suppression VALUES(?,?,?,?)').run(owner,fromEmail,'Opt-out detected in incoming email; verify in inbox',now());suppressed++;}
      const seller=store.list(owner,'seller').find(s=>s.email===fromEmail);
      store.put(owner,'communication',{direction:'inbound',channel:'gmail',gmailId:entry.id,threadId:m.threadId,from,subject:header('subject').slice(0,300),body,category,requiresAttention:true,propertyId:seller?.propertyId||null,untrusted:true},{propertyId:seller?.propertyId||null,dedup:'gmail:'+entry.id});imported++;attention++;
    }
    store.settings(owner,{gmailLastSync:new Date(now()).toISOString()});return {imported,attention,suppressed,scope:'Up to 25 inbox messages from the past 30 days; no background monitoring is active.'};
  }
  async function send(owner,raw,{signal}={}) {return api(owner,'messages/send',{method:'POST',body:JSON.stringify({raw}),signal});}
  async function disconnect(owner) {const c=await secrets(owner);await persist(owner,{clientId:c.clientId,clientSecret:c.clientSecret,expectedEmail:c.expectedEmail});store.settings(owner,{gmailConnected:false,gmailEmail:null});for(const [k,v] of pending)if(v.owner===owner)pending.delete(k);return {connected:false,note:'Local access removed. You can also revoke this app in your Google account.'};}
  return {configure,status,begin,callback,sync,send,disconnect,close:()=>pending.clear()};
}
