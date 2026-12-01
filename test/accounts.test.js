'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {createGameServer,rooms}=require('../server');

function mockSupabase(){
  const accounts=new Map(),sessions=new Map();
  const json=(status,data)=>new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json'}});
  return async function fetchImpl(input,init={}){
    const url=new URL(input);const table=url.pathname.split('/').pop();const method=String(init.method||'GET').toUpperCase();
    const body=init.body?JSON.parse(init.body):null;
    const eq=(name)=>{const raw=url.searchParams.get(name)||'';return raw.startsWith('eq.')?decodeURIComponent(raw.slice(3)):null};
    if(table==='nzo_accounts'){
      if(method==='GET'){
        const id=eq('id');const row=id?accounts.get(id):null;return json(200,row?[row]:[]);
      }
      if(method==='POST'){
        if(accounts.has(body.id))return json(409,{message:'duplicate key'});accounts.set(body.id,{...body});return json(201,[{...body}]);
      }
      if(method==='PATCH'){
        const id=eq('id'),prev=accounts.get(id);if(!prev)return json(200,[]);const row={...prev,...body};accounts.set(id,row);return json(200,[{...row}]);
      }
    }
    if(table==='nzo_sessions'){
      if(method==='GET'){
        const hash=eq('token_hash');const row=hash?sessions.get(hash):null;return json(200,row?[row]:[]);
      }
      if(method==='POST'){sessions.set(body.token_hash,{...body});return json(201,[{...body}]);}
      if(method==='DELETE'){
        const hash=eq('token_hash');if(hash)sessions.delete(hash);else{
          const lt=url.searchParams.get('expires_at');if(lt&&lt.startsWith('lt.')){const cutoff=new Date(decodeURIComponent(lt.slice(3))).getTime();for(const [k,v] of sessions)if(new Date(v.expires_at).getTime()<cutoff)sessions.delete(k)}
        }return new Response(null,{status:204});
      }
    }
    return json(404,{message:'not found'});
  };
}
async function start(){
  const app=createGameServer({port:0,host:'127.0.0.1',supabaseUrl:'http://127.0.0.1',supabaseSecretKey:'test-key',fetchImpl:mockSupabase()});
  await new Promise(resolve=>app.server.once('listening',resolve));
  return {app,base:`http://127.0.0.1:${app.server.address().port}`};
}
function cookiePair(response){return String(response.headers.get('set-cookie')||'').split(';')[0]}
async function close(app){await new Promise(resolve=>app.server.close(resolve));rooms.clear()}

test('contas opcionais usam Supabase, hash scrypt, sessão HttpOnly e isolamento de perfil',async t=>{
  const {app,base}=await start();t.after(async()=>{try{await close(app)}catch{}});
  const password='SenhaSegura-123!';
  const preview=await fetch(base+'/api/account/id-preview');assert.equal(preview.status,200);const previewBody=await preview.json();assert.match(previewBody.id,/^[A-Za-z]+#[0-9]{4}$/);assert.ok(previewBody.token);
  const created=await fetch(base+'/api/account/create',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({password,idPreviewToken:previewBody.token,profile:{name:'Piloto',color:'verde',cosmetics:{hat:'antenna_lunar'},personalSettings:{volume:1.4,keys:{map:'KeyM'},streamerMode:true,language:'ja',uiSize:80},roomSettings:{mode:'mimica',privacy:'public',region:'asia',language:'ru',mapId:'nexus',size:10,bots:0,cfg:{kill:40,speed:210}}}})});
  assert.equal(created.status,201);const createdBody=await created.json();assert.equal(createdBody.account.id,previewBody.id);assert.match(createdBody.account.id,/^[A-Za-z]+#[0-9]{4}$/);assert.equal(createdBody.account.profile.name,'Piloto');assert.equal(createdBody.account.profile.personalSettings.streamerMode,true);assert.equal(createdBody.account.profile.personalSettings.language,'ja');assert.equal(createdBody.account.profile.personalSettings.uiSize,80);
  assert.equal(createdBody.account.profile.roomSettings.mode,'mimica');assert.equal(createdBody.account.profile.roomSettings.privacy,'public');assert.equal(createdBody.account.profile.roomSettings.region,'asia');assert.equal(createdBody.account.profile.roomSettings.language,'ru');assert.equal(createdBody.account.profile.roomSettings.bots,0);const cookie=cookiePair(created);assert.match(cookie,/^nz_session=/);assert.match(String(created.headers.get('set-cookie')),/HttpOnly/);assert.match(String(created.headers.get('set-cookie')),/SameSite=Strict/);
  const me=await fetch(base+'/api/account/me',{headers:{cookie}});assert.equal(me.status,200);assert.equal((await me.json()).account.id,createdBody.account.id);
  const unauthorized=await fetch(base+'/api/account/profile',{method:'PATCH',headers:{'content-type':'application/json'},body:JSON.stringify({profile:{name:'Intruso'}})});assert.equal(unauthorized.status,401);
  const updated=await fetch(base+'/api/account/profile',{method:'PATCH',headers:{'content-type':'application/json',cookie},body:JSON.stringify({profile:{name:'ContaNova',color:'azul',cosmetics:{hat:'none',pet:'drone_pingo'},personalSettings:{volume:.6,keys:{map:'KeyN',killMark:null},streamerMode:false,language:'en',uiSize:101},roomSettings:{mapId:'nave',size:8,bots:2,cfg:{kill:20,actionDistance:2}}}})});
  assert.equal(updated.status,200);const updatedBody=await updated.json();assert.equal(updatedBody.account.profile.name,'ContaNova');assert.equal(updatedBody.account.profile.roomSettings.cfg.kill,20);assert.equal(updatedBody.account.profile.personalSettings.streamerMode,false);assert.equal(updatedBody.account.profile.personalSettings.language,'en');assert.equal(updatedBody.account.profile.personalSettings.uiSize,100);
  // Two clients changed distinct preferences from the same original profile.
  const baseProfile=updatedBody.account.profile,first=structuredClone(baseProfile),second=structuredClone(baseProfile);first.personalSettings.language='ja';second.roomSettings.cfg.kill=45;
  const patch=profile=>fetch(base+'/api/account/profile',{method:'PATCH',headers:{'content-type':'application/json',cookie},body:JSON.stringify({profile,baseProfile})});
  await Promise.all([patch(first),patch(second)]);const merged=(await(await fetch(base+'/api/account/me',{headers:{cookie}})).json()).account.profile;assert.equal(merged.personalSettings.language,'ja');assert.equal(merged.roomSettings.cfg.kill,45);assert(!JSON.stringify(merged).includes(password));
  const bad=await fetch(base+'/api/account/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({id:createdBody.account.id,password:'senha-errada'})});assert.equal(bad.status,401);assert.equal((await bad.json()).message,'ID ou senha incorretos.');
  const login=await fetch(base+'/api/account/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({id:createdBody.account.id,password})});assert.equal(login.status,200);const loginCookie=cookiePair(login);
  const logout=await fetch(base+'/api/account/logout',{method:'POST',headers:{'content-type':'application/json',cookie:loginCookie},body:'{}'});assert.equal(logout.status,200);
  const after=await fetch(base+'/api/account/me',{headers:{cookie:loginCookie}});assert.equal(after.status,401);
});

test('três espaços personalizados são sanitizados e sincronizados no perfil de conta',async t=>{
  const {app,base}=await start();t.after(async()=>{try{await close(app)}catch{}});
  const preview=await (await fetch(base+'/api/account/id-preview')).json(),password='SenhaSegura-123!';
  const created=await fetch(base+'/api/account/create',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({password,idPreviewToken:preview.token,profile:{roomSettings:{mode:'mimica',privacy:'public'},customPresets:[
    {name:'Meu espaço',description:'D'.repeat(65),snapshot:{mapId:'nexus',size:12,bots:4,region:'asia',language:'ja',mode:'mimica',privacy:'public',cfg:{kill:45,speed:210}}},
    {name:'Segundo',description:'Duplas',snapshot:{mapId:'kryos',size:8,bots:1,cfg:{kill:30}}},
    null
  ]}})});
  assert.equal(created.status,201);const createdBody=await created.json(),slots=createdBody.account.profile.customPresets,cookie=cookiePair(created);
  assert.equal(slots.length,3);assert.equal(slots[0].name,'Meu espaço');assert.equal(slots[0].description.length,50);
  assert.equal(slots[0].snapshot.mapId,'nexus');assert.equal(slots[0].snapshot.size,12);assert.equal(slots[0].snapshot.cfg.kill,45);
  assert.equal(Object.hasOwn(slots[0].snapshot,'mode'),false);assert.equal(Object.hasOwn(slots[0].snapshot,'privacy'),false);assert.equal(slots[2],null);
  assert.equal(createdBody.account.profile.roomSettings.mode,'mimica');assert.equal(createdBody.account.profile.roomSettings.privacy,'public');
  const patch=await fetch(base+'/api/account/profile',{method:'PATCH',headers:{'content-type':'application/json',cookie},body:JSON.stringify({profile:{...createdBody.account.profile,customPresets:[slots[1],null,slots[0]]}})});
  assert.equal(patch.status,200);
  const login=await fetch(base+'/api/account/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({id:createdBody.account.id,password})});
  assert.equal(login.status,200);const secondDevice=cookiePair(login),restored=await fetch(base+'/api/account/me',{headers:{cookie:secondDevice}});
  assert.equal(restored.status,200);const synced=(await restored.json()).account.profile.customPresets;
  assert.equal(synced.length,3);assert.equal(synced[0].name,'Segundo');assert.equal(synced[1],null);assert.equal(synced[2].name,'Meu espaço');
});

test('interface de conta mostra nome somente leitura, alterna senha e mantém redes sociais no fim da tela inicial',()=>{
  const fs=require('node:fs');const path=require('node:path');
  const html=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
  assert.match(html,/id="accountCreateName"[^>]*readonly/);
  assert.match(html,/id="accountCreateIdPreview"[^>]*readonly/);
  assert.match(html,/accountLoadIdPreview/);
  assert.match(html,/idPreviewToken:ACCOUNT\.pendingCreateToken/);
  assert.match(html,/id="btnAccountCreatePasswordToggle"/);
  assert.match(html,/id="btnAccountLoginPasswordToggle"/);
  assert.match(html,/function accountSetPasswordVisible\(/);
  assert.match(html,/\.menuSocial\{position:static/);
  assert.doesNotMatch(html,/leaderboard|ranking|líderes/i);
});

test('interface de espaços oferece três slots, persistência de convidado e proteção de modo e privacidade ao carregar',()=>{
  const fs=require('node:fs');const path=require('node:path');
  const html=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
  assert.match(html,/const CUSTOM_SPACE_COUNT=3/);
  assert.match(html,/id="customSpacesGrid"/);
  assert.match(html,/Gerenciar espaços/);
  assert.match(html,/descInput\.maxLength=50/);
  assert.match(html,/count\.textContent=descInput\.value\.length\+'\/50'/);
  assert.match(html,/window\.confirm\(`Substituir/);
  assert.match(html,/window\.confirm\(`Apagar/);
  assert.match(html,/localStorage\.setItem\('navezero_custom_presets_v1'/);
  assert.match(html,/localStorage\.getItem\('navezero_custom_presets_v1'/);
  const load=html.slice(html.indexOf('function applyCustomPreset(index)'),html.indexOf('function accountReadGuestCfg()'));
  assert.match(load,/Object\.assign\(CFG,snapshot\.cfg\)/);
  assert.doesNotMatch(load,/snapshot\.(?:mode|privacy)|HNS\.selectMode|NET\.room\.privacy\s*=|NET\.room\.mode\s*=/);
  assert.match(html,/img\.src=CUSTOM_SPACE_ART/);
});


test('inicialização prioriza sessão da conta antes do armazenamento local e modais de conta não fecham por toque de fundo',()=>{
  const fs=require('node:fs');const path=require('node:path');
  const html=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
  assert.match(html,/sessionResolved:false/);
  assert.match(html,/function loadPlayerName\(\)\{if\(!ACCOUNT\.sessionResolved\)return'Você'/);
  assert.match(html,/function loadPlayerColor\(\)\{if\(!ACCOUNT\.sessionResolved\)return'azul'/);
  assert.match(html,/function loadPlayerCosmetics\(\)\{if\(!ACCOUNT\.sessionResolved\)return cloneCosmetics\(DEFAULT_COSMETICS\)/);
  assert.match(html,/function loadKeyBindings\(\)\{if\(!ACCOUNT\.sessionResolved\)return \{\.\.\.DEFAULT_KEYS\}/);
  assert.match(html,/function loadGameVolume\(\)\{if\(!ACCOUNT\.sessionResolved\)return 1/);
  assert.match(html,/function accountReadGuestRoomDraft\(\)\{if\(!ACCOUNT\.sessionResolved\)return \{size:10,bots:3\}/);
  const restore=html.match(/async function accountRestoreSession\(\)\{[\s\S]*?\n\}/)?.[0]||'';
  assert.match(restore,/\/api\/account\/me/);
  assert.match(restore,/if\(err\.status===401\)\{[\s\S]*accountApplyProfile\(accountGuestProfile\(\)\)/);
  assert.ok(restore.indexOf("/api/account/me")<restore.indexOf("accountGuestProfile()"),'sessão precisa ser verificada antes do perfil local');
  assert.doesNotMatch(html,/accountOverlay'\)\.addEventListener\('pointerdown'/);
  assert.match(html,/if\(!\$\('accountOverlay'\)\.hidden\)\{if\(e\.code===KEY_BINDINGS\.back\|\|e\.code==='Escape'\)\{if\(typing\(\)\)return;/);
});
