'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createGameServer, rooms } = require('../server');

function waitMessage(client, predicate, timeout=3000){
  return new Promise((resolve,reject)=>{
    const started=Date.now();
    const timer=setInterval(()=>{
      const index=client.messages.findIndex(predicate);
      if(index>=0){clearInterval(timer);resolve(client.messages.splice(index,1)[0]);return}
      if(Date.now()-started>timeout){clearInterval(timer);reject(new Error('Timeout aguardando mensagem WebSocket'))}
    },10);
  });
}
async function connect(url,name,clientKey){
  const ws=new WebSocket(url),client={ws,messages:[],id:null};
  ws.addEventListener('message',event=>{try{client.messages.push(JSON.parse(event.data))}catch{}});
  await new Promise((resolve,reject)=>{ws.addEventListener('open',resolve,{once:true});ws.addEventListener('error',reject,{once:true})});
  ws.send(JSON.stringify({type:'hello',name,color:'azul',clientKey,checkpointProtocol:1}));
  const welcome=await waitMessage(client,message=>message.type==='welcome');
  client.id=welcome.id;client.welcome=welcome;return client;
}
const send=(client,message)=>client.ws.send(JSON.stringify(message));
async function close(client){if(!client)return;try{client.ws.close()}catch{}await new Promise(resolve=>setTimeout(resolve,40))}

test('reconecta em até 10 segundos sem duplicar jogador nem perder o snapshot',async t=>{
  const app=createGameServer({port:0,host:'127.0.0.1',lobbySweepMs:100});
  await new Promise(resolve=>app.server.once('listening',resolve));
  const url=`ws://127.0.0.1:${app.server.address().port}`,opened=[];
  t.after(async()=>{for(const client of opened)await close(client);await new Promise(resolve=>app.server.close(resolve));rooms.clear()});

  const host=await connect(url,'Host','stable-host-key-001');opened.push(host);
  send(host,{type:'create_room',name:'Host',color:'azul',size:4,bots:0,region:'north-america',language:'pt-BR'});
  const created=await waitMessage(host,message=>message.type==='room_state');
  const code=created.room.code;
  const guest=await connect(url,'Convidado','stable-guest-key-001');opened.push(guest);
  send(guest,{type:'join_room',code,name:'Convidado',color:'verde'});
  await waitMessage(guest,message=>message.type==='room_state'&&message.room.code===code);

  const room=rooms.get(code);
  room.status='playing';
  room.lastSnapshot={seq:17,state:'playing',chars:room.players.map(player=>({id:player.id,name:player.name,role:'crew',function:null,alive:true}))};
  const originalGuestId=guest.id;
  await close(guest);
  await waitMessage(host,message=>message.type==='player_disconnected'&&message.playerId===originalGuestId);
  assert.equal(room.players.length,2);
  const disconnectedState=await waitMessage(host,message=>message.type==='room_state'&&message.room.players.some(player=>player.id===originalGuestId&&player.connected===false));
  assert.equal(disconnectedState.room.players.find(player=>player.id===originalGuestId).connected,false);
  assert.ok(Number.isFinite(room.players.find(player=>player.id===originalGuestId).disconnectedAt));

  const resumedGuest=await connect(url,'Convidado','stable-guest-key-001');opened.push(resumedGuest);
  assert.equal(resumedGuest.welcome.resumed,true);
  assert.equal(resumedGuest.id,originalGuestId);
  const resumedRoom=await waitMessage(resumedGuest,message=>message.type==='room_state'&&message.room.code===code);
  const snapshot=await waitMessage(resumedGuest,message=>message.type==='snapshot');
  assert.equal(resumedRoom.room.players.length,2);
  assert.equal(resumedRoom.room.players.filter(player=>player.id===originalGuestId).length,1);
  assert.equal(resumedRoom.room.players.find(player=>player.id===originalGuestId).connected,true);
  assert.equal(snapshot.snapshot.seq,17);
  assert.ok(snapshot.snapshot.chars.some(player=>player.id===originalGuestId));

  const originalHostId=host.id;
  await close(host);
  await waitMessage(resumedGuest,message=>message.type==='player_disconnected'&&message.playerId===originalHostId);
  const resumedHost=await connect(url,'Host','stable-host-key-001');opened.push(resumedHost);
  assert.equal(resumedHost.welcome.resumed,true);
  assert.equal(resumedHost.id,originalHostId);
  await waitMessage(resumedHost,message=>message.type==='room_state'&&message.room.code===code);
  await waitMessage(resumedHost,message=>message.type==='snapshot');
  assert.notEqual(rooms.get(code).hostId,originalHostId,'a autoridade permanece com o jogador eleito enquanto o host original estava desconectado');
  assert.equal(rooms.get(code).players.length,2);

  // A sessão que ultrapassa o prazo de 10 segundos deve ser removida normalmente.
  await close(resumedGuest);
  await waitMessage(resumedHost,message=>message.type==='player_disconnected'&&message.playerId===resumedGuest.id);
  const disconnected=room.players.find(player=>player.id===resumedGuest.id);
  disconnected.disconnectedAt=Date.now()-10001;
  await waitMessage(resumedHost,message=>message.type==='player_left'&&message.playerId===resumedGuest.id,2000);
  assert.equal(room.players.some(player=>player.id===resumedGuest.id),false);
});

test('o texto de apresentação do Juiz remove ícones repetidos, inclusive com espaço e variação Unicode',()=>{
  const html=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
  const helper=html.match(/function dedupeRoleEmoji\(text\)\{[\s\S]*?\n\}/)?.[0];
  assert.ok(helper,'helper de normalização de emoji do cargo não encontrado');
  const dedupe=new Function(`${helper}; return dedupeRoleEmoji;`)();
  assert.equal(dedupe('👨‍⚖️ Juiz — decisão'), '👨‍⚖️ Juiz — decisão');
  assert.equal(dedupe('👨‍⚖️ Juiz — decisão'), '👨‍⚖️ Juiz — decisão');
  const stripSource=html.match(/function stripLeadingRoleEmojis\(text\)\{[\s\S]*?\n\}/)?.[0];
  assert.ok(stripSource,'helper de origem única do emoji não encontrado');
  const strip=new Function(`${stripSource}; return stripLeadingRoleEmojis;`)();
  assert.equal(strip('👨‍⚖️ Juiz — decisão'), 'Juiz — decisão');
  assert.equal(strip('👨‍⚖️Juiz — decisão'), 'Juiz — decisão');
  assert.match(html, /NET\.reconnectUntil=Date\.now\(\)\+10000/);
  assert.match(fs.readFileSync(path.join(__dirname,'..','server.js'),'utf8'), /const RECONNECT_GRACE_MS=10000/);
});
