import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {freshSave,findMove,total} from '../cocos/assets/scripts/model.ts';

import {MATERIALS} from '../cocos/assets/scripts/content.ts';

const base=process.env.GAME_URL||'http://127.0.0.1:8337/pencil-bead-atelier/';
const dir=process.env.WELCOME_ARTIFACTS||'artifacts/welcome';
const key='pencil-bead-atelier-v1',errors=[],cases=[];
fs.mkdirSync(dir,{recursive:true});
const browser=await chromium.launch({headless:true});
async function fixture(save,width=390){
 const context=await browser.newContext({viewport:{width,height:width===390?844:900},isMobile:width===390,hasTouch:width===390});
 const page=await context.newPage();
 page.on('pageerror',e=>errors.push(e.message));
 page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
 page.on('response',r=>{if(r.status()>=400)errors.push(r.status()+' '+r.url());});
 if(save)await page.addInitScript(({key,save})=>{if(!localStorage.getItem(key))localStorage.setItem(key,JSON.stringify(save));},{key,save});
 const ready=()=>page.waitForFunction(()=>typeof window.render_game_to_text==='function');
 const state=async()=>JSON.parse(await page.evaluate(()=>window.render_game_to_text()));
 const tap=async(x,y)=>{
  const b=await page.locator('#GameCanvas').boundingBox(),scale=Math.min(b.width/720,b.height/1280);
  const px=b.x+b.width/2+(x-360)*scale,py=b.y+b.height/2+(y-640)*scale;
  if(width===390)await page.touchscreen.tap(px,py);else await page.mouse.click(px,py);
 };
 const button=async name=>{
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  const p=await page.evaluate(async name=>{
   const cc=await System.import('cc'),g=cc.director.getScene().getChildByName('AtelierGame').getComponent('AtelierGame');
   const find=n=>{if(!n.active)return null;if(n.name==='Button: '+name)return n;for(const child of n.children){const result=find(child);if(result)return result;}return null;};
   const n=find(g.modal?g.overlay:g.page);if(!n)throw Error('Missing native button '+name);
   const t=n.getComponent(cc.UITransform),p=t.convertToWorldSpaceAR(new cc.Vec3(t.contentSize.width/2,-t.contentSize.height/2));return {x:p.x+360,y:640-p.y};
  },name);
  await tap(p.x,p.y);
 };
 const escape=async()=>{await page.locator('#GameCanvas').focus();await page.keyboard.press('Escape');};
 await page.goto(base,{waitUntil:'networkidle'});await ready();
 return {context,page,state,button,escape,ready,tap};
}
try{
 for(const width of [390,1440])for(const existing of [false,true])for(const route of ['close','escape','free']){
  const initial={...freshSave(),sound:false,music:{enabled:false,track:'glimmer',volume:0},firstSteps:existing?{craft:100}:{}};
  const ui=await fixture(initial,width),{page,state,button,escape}=ui;
  assert.equal((await state()).screen,'cover');await button('打开小店  →');assert.equal((await state()).modal,'welcome-diy');
  const before=(await state()).save;
  if(!existing&&route==='close')await page.screenshot({path:`${dir}/welcome-${width}.png`});
  if(route==='escape')await escape();else await button(route==='close'?'×':'自由做一条');
  const s=await state();assert.equal(s.screen,'craft');assert.equal(s.modal,'');assert.ok(s.save.firstSteps.craft);assert.ok(s.save.firstWorkFree);
  assert.equal(s.save.firstSteps.secondOrder,undefined);assert.deepEqual({...s.save,firstSteps:{}},{...before,firstSteps:{}});
  if(existing)assert.equal(s.save.firstSteps.craft,100);
  const stored=await page.evaluate(key=>JSON.parse(localStorage.getItem(key)),key);assert.equal(stored.firstSteps.craft,s.save.firstSteps.craft);
  if(!existing)await page.screenshot({path:`${dir}/craft-${route}-${width}.png`});
  await page.reload({waitUntil:'networkidle'});await ui.ready();assert.equal((await state()).screen,'craft');assert.equal((await state()).save.firstSteps.craft,s.save.firstSteps.craft);
  cases.push({width,existing,route,craft:s.save.firstSteps.craft,persistedAfterReload:true});await ui.context.close();
 }
 const {context,page,state,button,ready,tap}=await fixture();
 const settled=()=>page.waitForFunction(()=>!JSON.parse(render_game_to_text()).busy);
 await button('打开小店  →');await button('自由做一条');
 const initial=(await state()).save;
 assert.equal(total(initial.inventory),0);
 assert.equal(initial.firstSteps.firstGather,undefined);
 await button('返回小店');await button('消除采珠');
 assert.equal((await state()).screen,'craft');
 assert.equal((await state()).save.energy,initial.energy);
 const types=[];
 for(const category of ['珠宝','水晶','木质','饰品']){
  await button(category);
  const material=(await state()).crafting.materials.find(m=>m.visible&&m.unlocked);
  assert.ok(material);types.push(material.type);
  await tap(material.x,material.y);
  await page.waitForFunction(n=>JSON.parse(render_game_to_text()).save.draft.filter(t=>t!==null).length===n,types.length);
 }
 await page.reload({waitUntil:'networkidle'});await ready();
 let s=await state();assert.equal(s.screen,'craft');assert.ok(s.save.firstWorkFree);
 assert.deepEqual(s.save.draft.filter(t=>t!==null).sort((a,b)=>a-b),types.sort((a,b)=>a-b));
 await button('完成制作');await button('保存作品');s=await state();
 assert.equal(s.modal,'first-work-saved');assert.equal(s.save.firstWorkFree,false);
 assert.equal(s.save.commerce.works.length,1);assert.equal(total(s.save.inventory),0);assert.equal(s.save.energy,initial.energy);
 assert.deepEqual(s.save.commerce.works[0].beads.slice().sort((a,b)=>a-b),types);
 await page.screenshot({path:dir+'/first-work-saved.png'});
 await button('去三消采珠');assert.equal((await state()).modal,'intro');
 await button(await page.getByRole('button',{name:/^开始采珠/}).textContent());await settled();
 assert.ok((await state()).save.firstSteps.firstGather);
 for(let turn=0;turn<25;turn++){
  s=await state();if(s.modal==='result')break;
  const pair=findMove(s.session.board,s.session.specials,s.session.obstacles);assert.ok(pair);
  const {x,y,step,cell}=s.coordinates.board;
  for(const i of pair)await tap(x+(i%8)*step+cell/2,y+Math.floor(i/8)*step+cell/2);
  await settled();
 }
 s=await state();assert.equal(s.modal,'result');assert.ok(total(s.save.inventory)>0);
 const earned=s.save.inventory;
 await button(s.session.status==='won'?'去串手串':'带着珠材回制作');
 await page.reload({waitUntil:'networkidle'});await ready();s=await state();
 assert.equal(s.screen,'home');assert.deepEqual(s.save.inventory,earned);assert.equal(s.save.commerce.works.length,1);
 await button('自由 DIY');s=await state();
 const unlocked=s.crafting.materials.find(m=>m.unlocked&&m.stock>0);
 const locked=s.crafting.materials.find(m=>m.visible&&!m.unlocked);
 assert.ok(unlocked&&locked);await tap(locked.x,locked.y);
 assert.equal((await state()).save.draft.filter(t=>t!==null).length,0);
 if(unlocked.category!==s.crafting.category)await button(['珠宝','水晶','木质','饰品'][unlocked.category]);
 const bead=(await state()).crafting.materials[unlocked.type];assert.ok(bead.visible,MATERIALS[unlocked.type].name);
 await tap(bead.x,bead.y);await page.waitForFunction(()=>JSON.parse(render_game_to_text()).save.draft.some(t=>t!==null));
 await context.close();
 assert.deepEqual(errors,[]);fs.writeFileSync(dir+'/report.json',JSON.stringify({base,cases,firstFreeWork:true,gatheringRewards:total(earned),errors},null,2));
 console.log('Welcome, free first work, reload, and the full match-3 material loop passed.');
}finally{await browser.close();}
