'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

class FakeElement{
  constructor(tag='div',className='',text=''){
    this.tagName=tag.toUpperCase();this.className=className;this.textContent=text;this.children=[];this.dataset={};this.listeners={};this.value='';this.hidden=true;
    Object.defineProperty(this,'innerHTML',{get:()=>this._html||'',set:value=>{this._html=value;this.children=[]}});
  }
  append(...children){this.children.push(...children)}
  appendChild(child){this.children.push(child);return child}
  addEventListener(type,handler){this.listeners[type]=handler}
  setAttribute(){}
  setCustomValidity(){}
  reportValidity(){}
  focus(){}
}
function descendants(element){return [element,...element.children.flatMap(descendants)]}

test('espaços salvam, carregam, substituem, editam, apagam e persistem para convidado/conta',()=>{
  const html=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8'),start=html.indexOf('function normalizeCustomPresetSnapshot(raw){'),end=html.indexOf('function accountReadGuestCfg()',start);
  assert.ok(start>=0&&end>start,'helpers de espaços precisam existir no cliente');
  const storage=new Map(),elements=new Map(),state={confirm:true,guestWrites:0,syncs:0,remembered:0};
  const context={
    ACCOUNT:{authenticated:false,sessionResolved:true,customPresets:[null,null,null],roomProfile:{mode:'mimica',privacy:'public'}},
    CUSTOM_SPACE_COUNT:3,CUSTOM_SPACE_ART:'assets/presets/custom-preset-space.png',CUSTOM_SPACE_EDITING:-1,
    CFG_DEF:{kill:25,speed:180},CFG_LIM:{kill:[10,60],speed:[100,280]},CFG:{kill:30,speed:150},
    MAP_LIBRARY:{nave:{},nexus:{}},ROOM_REGIONS:{asia:'Ásia'},GAME_LANGUAGES:{ja:'日本ês'},
    G:{cfgOpen:false,freePlay:false},NET:{inRoom:false,isHost:false},
    clamp:(value,min,max)=>Math.min(max,Math.max(min,value)),normalizeCfgCaps:()=>{},
    accountActive:()=>context.ACCOUNT.authenticated,accountScheduleSync:()=>{state.syncs++},accountPersistGuestSnapshot:()=>context.localStorage.setItem('navezero_custom_presets_v1',JSON.stringify(context.ACCOUNT.customPresets)),
    accountCaptureCurrentRoomSettings:()=>({mapId:'nave',size:10,bots:3,region:'asia',language:'ja',cfg:{...context.CFG}}),
    accountRememberRoomSettings:()=>{state.remembered++},cfgEditingLocked:()=>false,activateMapData:()=>{},buildCfgUI:()=>{},toast:()=>{},
    netEnsureRoomDraft:()=>({}),netSyncRoomControlsFromCFG:()=>{},netSaveRoomSettings:()=>{},netAnnounceConfigChange:()=>{},NET_SETTING_KEYS:[],
    Snd:{click:()=>{},open:()=>{}},window:{confirm:()=>state.confirm},
    localStorage:{setItem:(key,value)=>{storage.set(key,String(value));if(key==='navezero_custom_presets_v1')state.guestWrites++},getItem:key=>storage.get(key)||null},
    document:{createElement:tag=>new FakeElement(tag)},
    el:(tag,className='',text='')=>new FakeElement(tag,className,text),
    $:id=>{if(!elements.has(id))elements.set(id,new FakeElement());return elements.get(id)}
  };
  vm.createContext(context);vm.runInContext(html.slice(start,end),context);
  context.accountProfileSnapshot=()=>({name:'Piloto',color:'azul',cosmetics:{},personalSettings:{volume:1,keys:{}},roomSettings:{mapId:'nave',size:10,bots:3,cfg:{...context.CFG}},customPresets:context.ACCOUNT.customPresets});
  const run=expression=>vm.runInContext(expression,context);

  run('renderCustomSpacesManager()');
  assert.equal(elements.get('customSpacesGrid').children.length,3,'o menu sempre mostra três espaços');
  elements.set('customSpacesOverlay',new FakeElement());
  elements.get('customSpacesOverlay').hidden=false;
  run('saveCustomSpace(0)');
  assert.equal(context.ACCOUNT.customPresets[0].snapshot.cfg.kill,30);
  assert.equal(JSON.parse(storage.get('navezero_custom_presets_v1')).length,3,'convidado persiste os três espaços no localStorage');

  run(`editCustomSpace(0,'Meu espaço','${'D'.repeat(60)}')`);
  assert.equal(context.ACCOUNT.customPresets[0].name,'Meu espaço');
  assert.equal(context.ACCOUNT.customPresets[0].description.length,50);

  context.CFG.kill=45;state.confirm=false;
  assert.equal(run('saveCustomSpace(0)'),false,'cancelar confirmação não substitui');
  assert.equal(context.ACCOUNT.customPresets[0].snapshot.cfg.kill,30);
  state.confirm=true;assert.equal(run('saveCustomSpace(0)'),true);
  assert.equal(context.ACCOUNT.customPresets[0].snapshot.cfg.kill,45);

  context.CFG.kill=12;run('applyCustomPreset(0)');
  assert.equal(context.CFG.kill,45,'carregar restaura a cópia completa das configurações');
  assert.equal(context.ACCOUNT.roomProfile.mode,'mimica');assert.equal(context.ACCOUNT.roomProfile.privacy,'public');
  assert.equal(Object.hasOwn(context.ACCOUNT.customPresets[0].snapshot,'mode'),false);
  assert.equal(Object.hasOwn(context.ACCOUNT.customPresets[0].snapshot,'privacy'),false);

  state.confirm=false;assert.equal(run('deleteCustomSpace(0)'),false,'cancelar confirmação mantém o espaço');
  state.confirm=true;assert.equal(run('deleteCustomSpace(0)'),true);assert.equal(context.ACCOUNT.customPresets[0],null);

  context.ACCOUNT.authenticated=true;run('saveCustomSpace(1)');
  assert.equal(state.syncs,1,'conta sincroniza pelo perfil existente');assert.equal(state.guestWrites,4,'conta não grava espaços no armazenamento de convidado');
});
