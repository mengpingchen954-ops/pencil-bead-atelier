// @ts-nocheck
// Rules and narrative retained from the original game; engine-independent.
import { BEADS, MATERIALS, CHARMS, ORDERS, RETURN_ORDERS, FURNITURE, STORIES, CLEAN_SPOTS, REPAIRS } from "./content.ts";
import { levelConfig } from "./levels.ts";
export { levelConfig } from "./levels.ts";
import { storyUnlocked } from "./story.ts";
import { freshSeaHeart, normalizeSeaHeart } from "./heart.ts";
import { freshCompetitions, normalizeCompetitions } from "./competition.ts";
import { normalizeMusic } from "./music-settings.ts";
import { freshCommerce, normalizeCommerce, salesProgress, workName, freshCustomers, normalizeCustomers } from "./commerce.ts";
import { materialPalette, MATERIAL_DROPS, craftMaterialStock, materialUnlockOrder, validMaterial, normalizeBeadSizes, normalizeBeadFacings, CRAFT_LIMIT } from './materials.ts';
import { freshDaily, normalizeDaily } from './daily.ts';
export const SAVE_KEY = "pencil-bead-atelier-v1";
export function rng(seed = 1) {
  let a = seed >>> 0;
  return () => {
    a += 0x6d2b79f5;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const total = (a) => a.reduce((s, n) => s + n, 0);
export function matches(board) {
  const hit = new Set();
  for (let y = 0; y < 8; y++)
    for (let x = 0; x < 8; x++) {
      const i = y * 8 + x,
        t = board[i];
      if (t < 0) continue;
      if (x < 7 && y < 7 && board[i + 1] === t &&
          board[i + 8] === t && board[i + 9] === t) {
        for (const index of [i, i + 1, i + 8, i + 9]) hit.add(index);
      }
      if (x < 6 && board[i + 1] === t && board[i + 2] === t) {
        for (let k = x; k < 8 && board[y * 8 + k] === t; k++)
          hit.add(y * 8 + k);
      }
      if (y < 6 && board[i + 8] === t && board[i + 16] === t) {
        for (let k = y; k < 8 && board[k * 8 + x] === t; k++)
          hit.add(k * 8 + x);
      }
    }
  // Creator's loose ES5 spread transform assumes arrays; Set needs Array.from.
  return Array.from(hit);
}
export function adjacent(a, b) {
  return (
    Number.isInteger(a) &&
    Number.isInteger(b) &&
    a >= 0 &&
    a < 64 &&
    b >= 0 &&
    b < 64 &&
    (Math.abs(a - b) === 8 ||
      (Math.floor(a / 8) === Math.floor(b / 8) && Math.abs(a - b) === 1))
  );
}
export function findMove(board, specials = [], obstacles = []) {
  for (let i = 0; i < 64; i++)
    for (const j of [i + 1, i + 8]) {
      if (!adjacent(i, j)) continue;
      if (specials[i] || specials[j]) return [i, j];
      if (board[i] === board[j]) continue;
      const b = [...board];
      [b[i], b[j]] = [b[j], b[i]];
      if (matches(b).length) return [i, j];
    }
  return null;
}
function drawMaterial(random,dropPool) {
  return dropPool?dropPool[Math.floor(random()*dropPool.length)]:Math.floor(random()*6);
}
export function createBoard(seed = 1,dropPool=null,minimumTypes=[]) {
  const random = rng(seed);
  for (let attempt = 0; attempt < 1000; attempt++) {
    const board = [];
    for (let i = 0; i < 64; i++) {
      let t;
      do {
        t = drawMaterial(random,dropPool);
      } while (
        (i % 8 >= 2 && board[i - 1] === t && board[i - 2] === t) ||
        (i >= 16 && board[i - 8] === t && board[i - 16] === t) ||
        (i >= 8 && i % 8 >= 1 && board[i - 1] === t &&
          board[i - 8] === t && board[i - 9] === t)
      );
      board.push(t);
    }
    if (findMove(board)&&(!dropPool||new Set(board).size===6)&&minimumTypes.every(type=>board.filter(t=>t===type).length>=6)) return board;
  }
  throw new Error("Unable to create a playable board");
}
export const targetForLevel = (level) => levelConfig(level).target;
export function newSession(seed = 1, level = 1, order = null, save = null) {
  const config = levelConfig(level, order);
  const supply = save && order ? supplyGoals(save, order) : [];
  const targets=(supply.length?supply:config.objectives).filter(g=>g.kind==='color').map(g=>g.type);
  const basePool=order?[0,1,2,3,4,5]:MATERIAL_DROPS;
  const dropPool=targets.length?[...basePool,...basePool,...basePool.filter(type=>targets.includes(type))]:order?null:[...MATERIAL_DROPS];
  let board = createBoard(seed,dropPool,targets);
  if (supply.length) {
    for (let attempt=0;attempt<64&&!findSupplyMove(board,supply);attempt++) board=createBoard(seed+attempt+1,dropPool,targets);
  }
  const early = level <= 3 && supply.length > 0;
  return {
    board,
    freeGather: !order,
    materialTypes: order ? [0,1,2,3,4,5] : materialPalette(level),
    dropPool,
    seed,
    moves: config.moves,
    target: config.target,
    title: early ? '为这条手串备料' : config.title,
    tip: early ? '先消除缺少的颜色；通关获得13～14颗珠材，未过关保留六成奖励。' : config.tip,
    objectives: early ? supply : config.objectives,
    supplyGoals: supply,
    supplyOnly: early,
    specials: Array(64).fill(''),
    obstacles: early ? Array(64).fill('') : [...config.obstacles],
    initialObstacles: early ? Array(64).fill('') : [...config.obstacles],
    cleared: { paper: 0, thread: 0 },
    rewardOrder: order ? { id: order.id, customer: order.customer, main: order.main, accent: order.accent,
      mainNeed: order.mainNeed, accentNeed: order.accentNeed, palette: [...(order.palette || [])] } : null,
    collected: [0, 0, 0, 0, 0, 0],
    score: 0,
    tools: early ? { hammer: 2, shuffle: 2, bloom: 1 } : {
      hammer: 2 + (config.obstacles.includes('thread') ? 1 : 0),
      shuffle: 2,
      bloom: 1 + (config.obstacles.includes('paper') ? 1 : 0),
    },
    status: "playing",
    level,
  };
}
export function materialDeficits(save,order=currentOrder(save)) {
  const need=draftCounts(save.draft);
  need[order.main]=Math.max(need[order.main],order.mainNeed);
  need[order.accent]=Math.max(need[order.accent],order.accentNeed);
  return need.map((n,i)=>Math.max(0,n-save.inventory[i]));
}
export function supplyGoals(save,order=currentOrder(save)) {
  const deficits=materialDeficits(save,order);
  const goals=deficits.flatMap((target,type)=>target?[{kind:'color',type,target}]:[]);
  const missing=Math.max(0,12-total(save.inventory));
  if(missing>total(deficits))goals.push({kind:'total',target:missing});
  return goals;
}
export function findSupplyMove(board,goals) {
  const types=goals.filter(g=>g.kind==='color').map(g=>g.type);
  for(let i=0;i<64;i++)for(const j of [i+1,i+8]){
    if(!adjacent(i,j)||board[i]===board[j])continue;
    const next=[...board];[next[i],next[j]]=[next[j],next[i]];
    const hit=matches(next);if(hit.length&&(!types.length||hit.some(n=>types.includes(next[n]))))return [i,j];
  }
  return null;
}
export function gatherRewardRange(session) {
  const bonus=session.supplyOnly?0:Math.floor(((session.level-1)%15)/5)*2;
  return {min:13+bonus,max:14+bonus};
}
export function gatheredMaterials(session) {
  const reward=Array(6).fill(0);
  if(!session||!total(session.collected)||!(session.status==='won'||session.status==='lost'&&session.moves<=0))return reward;
  const seed=Math.abs(Math.trunc(session.seed||0)),kinds=3+seed%2;
  const base=gatherRewardRange(session).min+Math.floor(seed/2)%2;
  const quantity=session.status==='won'?base:Math.max(kinds,Math.floor(base*.6));
  const types=[0,1,2,3,4,5].sort((a,b)=>session.collected[b]-session.collected[a]||(a+seed)%6-(b+seed)%6).slice(0,kinds);
  types.forEach((type,i)=>reward[type]=Math.floor(quantity/kinds)+(i<quantity%kinds?1:0));
  return reward;
}
export function bankEarlyCollection(save,session) {
  if(!session||session.level>3&&!session.freeGather)return {save,session};
  const gathered=gatheredMaterials(session),previous=session.banked||Array(6).fill(0);
  if(gathered.every((n,i)=>n<=previous[i]))return {save,session};
  const inventory=Array.from({length:MATERIALS.length},(_,i)=>save.inventory[i]||0), gatheredStock=Array.from({length:MATERIALS.length},(_,i)=>save.gatheredStock?.[i]||0), materialUnlocked=Array.from({length:MATERIALS.length},(_,i)=>save.materialUnlocked?.[i]===true);
  const unlockOrder=materialUnlockOrder(materialUnlocked,save.materialUnlockOrder);
  gathered.forEach((n,i)=>{const amount=Math.max(0,n-previous[i]),type=(session.materialTypes||[0,1,2,3,4,5])[i];
    if(amount&&MATERIALS[type]){inventory[type]+=amount;gatheredStock[type]+=amount;if(!materialUnlocked[type])unlockOrder.push(type);materialUnlocked[type]=true;}
  });
  return {save:{...save,inventory,gatheredStock,materialUnlocked,materialUnlockOrder:unlockOrder},session:{...session,banked:[...gathered]}};
}
export function goalProgress(session) {
  const objectives = session.objectives || [{ kind: 'total', target: session.target }];
  return objectives.map(goal => {
    const target = goal.kind === 'total' ? session.target : goal.target;
    const current = goal.kind === 'total' ? total(session.collected) : goal.kind === 'color'
      ? session.collected[goal.type] : session.cleared?.[goal.kind] || 0;
    const label = goal.kind === 'total' ? '消除珠子' : goal.kind === 'color'
      ? MATERIALS[(session.materialTypes||[0,1,2,3,4,5])[goal.type]].short : goal.kind === 'paper' ? '打开纸袋' : '解开线结';
    return { ...goal, target, current, label, done: current >= target };
  });
}
function statusFor(session) {
  return goalProgress(session).every(goal => goal.done) ? 'won' : session.moves <= 0 ? 'lost' : 'playing';
}
function specialArea(index, kind) {
  const row = Math.floor(index / 8), column = index % 8;
  return Array.from({ length: 64 }, (_, i) => i).filter(i => kind === 'row'
    ? Math.floor(i / 8) === row : kind === 'column' ? i % 8 === column
      : Math.abs(Math.floor(i / 8) - row) <= 1 && Math.abs(i % 8 - column) <= 1);
}
function specialCreations(board, naturalHit, specials, preferred = []) {
  const candidates = [];
  for (let i = 0; i < 64; i++) {
    for (const step of [1, 8]) {
      const limit = step === 1 ? 8 - i % 8 : 8 - Math.floor(i / 8);
      if (limit < 4 || board[i] < 0) continue;
      if (step === 1 ? i % 8 > 0 && board[i - 1] === board[i] : i >= 8 && board[i - 8] === board[i]) continue;
      const run = [];
      for (let k = 0; k < limit && board[i + k * step] === board[i]; k++) run.push(i + k * step);
      if (run.length >= 4 && run.every(n => naturalHit.includes(n)))
        candidates.push({ run, kind: run.length >= 5 ? 'burst' : step === 1 ? 'row' : 'column' });
    }
  }
  // Crossed long lines form a single stronger special, rather than stacking survivors.
  candidates.sort((a, b) => b.run.length - a.run.length);
  const covered = new Set(), created = [];
  for (const candidate of candidates) {
    if (candidate.run.some(i => covered.has(i))) continue;
    candidate.run.forEach(i => covered.add(i));
    const index = [...preferred, candidate.run[Math.floor(candidate.run.length / 2)], ...candidate.run]
      .find(i => candidate.run.includes(i) && !specials[i]);
    if (index !== undefined) created.push({ index, kind: candidate.kind });
  }
  return created;
}
function reshape(board, specials, seed,dropPool=null) {
  // Refill a dead board without silently losing any earned specials or fixed obstacles.
  const next = createBoard(seed,dropPool);
  return { board: next, specials: [...specials] };
}
function resolve(board, first, seed, initialSpecials = [], initialObstacles = [], preferred = [], create = true,dropPool=null) {
  const random = rng(seed);
  const collected = [0, 0, 0, 0, 0, 0],
    frames = [];
  let specials = Array.from({ length: 64 }, (_, i) => initialSpecials[i] || '');
  const obstacles = Array.from({ length: 64 }, (_, i) => initialObstacles[i] || '');
  const cleared = { paper: 0, thread: 0 };
  let naturalHit = first;
  for (let chain = 0; naturalHit.length && chain < 40; chain++) {
    const before = [...board], specialsBefore = [...specials], obstaclesBefore = [...obstacles];
    const hitSet = new Set(naturalHit), activated = [], specialHit = new Set();
    const queue = [...naturalHit];
    for (let cursor = 0; cursor < queue.length; cursor++) {
      const index = queue[cursor], kind = specials[index];
      if (!kind || activated.some(item => item.index === index)) continue;
      activated.push({ index, kind });
      for (const i of specialArea(index, kind)) {
        specialHit.add(i);
        if (!hitSet.has(i)) { hitSet.add(i); queue.push(i); }
      }
    }
    const created = (chain > 0 || create ? specialCreations(board, naturalHit, specials, chain === 0 ? preferred : []) : [])
      .filter(item => !specialHit.has(item.index));
    created.forEach(item => { hitSet.delete(item.index); specials[item.index] = item.kind; });
    const hit = Array.from(hitSet), frameCleared = { paper: 0, thread: 0 };
    for (let i = 0; i < 64; i++) {
      const kind = obstacles[i];
      if (kind && (hitSet.has(i) || kind === 'paper' && hit.some(j => adjacent(i, j)))) {
        obstacles[i] = ''; cleared[kind]++; frameCleared[kind]++;
      }
    }
    for (const i of hit) {
      if (board[i] >= 0) collected[board[i]]++;
      board[i] = -1;
      specials[i] = '';
    }
    const falls = [];
    for (let x = 0; x < 8; x++) {
      const col = [];
      for (let y = 7; y >= 0; y--)
        if (board[y * 8 + x] >= 0)
          col.push({ type: board[y * 8 + x], from: y * 8 + x, special: specials[y * 8 + x] });
      const missing = 8 - col.length;
      for (let y = 7; y >= 0; y--) {
        const retained = col[7 - y];
        const type = retained?.type ?? drawMaterial(random,dropPool);
        board[y * 8 + x] = type;
        specials[y * 8 + x] = retained?.special || '';
        falls.push({
          from: retained?.from ?? null,
          fromRow: retained ? Math.floor(retained.from / 8) : y - missing,
          to: y * 8 + x,
          type,
          special: specials[y * 8 + x],
        });
      }
    }
    frames.push({ before, hit, after: [...board], falls, specialsBefore, specialsAfter: [...specials],
      obstaclesBefore, obstaclesAfter: [...obstacles], activated, created, cleared: frameCleared });
    naturalHit = matches(board);
  }
  let reshuffled = false;
  if (matches(board).length || !findMove(board, specials)) {
    const shuffled = reshape(board, specials, seed + 17,dropPool); board = shuffled.board; specials = shuffled.specials; reshuffled = true;
  }
  return { board, specials, obstacles, cleared, collected, frames, reshuffled };
}
function finishMove(session, result, moves, tools = session.tools) {
  const next = { ...session, board: result.board, specials: result.specials, obstacles: result.obstacles,
    cleared: { paper: (session.cleared?.paper || 0) + result.cleared.paper,
      thread: (session.cleared?.thread || 0) + result.cleared.thread },
    moves, tools, collected: session.collected.map((v, i) => v + result.collected[i]),
    score: session.score + total(result.collected) * 10 };
  next.status = statusFor(next);
  return { valid: true, frames: result.frames, reshuffled: result.reshuffled, session: next };
}
export function move(session, a, b) {
  if (session.status !== "playing" || session.moves <= 0 || !adjacent(a, b))
    return { valid: false, session };
  const board = [...session.board];
  const specials = Array.from({ length: 64 }, (_, i) => session.specials?.[i] || '');
  [board[a], board[b]] = [board[b], board[a]];
  [specials[a], specials[b]] = [specials[b], specials[a]];
  const hit = matches(board);
  if (specials[a]) hit.push(a);
  if (specials[b]) hit.push(b);
  if (!hit.length) return { valid: false, session };
  const result = resolve(board, Array.from(new Set(hit)), session.seed + session.moves * 997, specials, session.obstacles, [b, a],true,session.dropPool);
  return finishMove(session, result, session.moves - 1);
}
export function activateSpecial(session, index) {
  if (session.status !== 'playing' || session.moves <= 0 || !Number.isInteger(index) || index < 0 || index >= 64 || !session.specials?.[index])
    return { valid: false, session };
  const result = resolve([...session.board], [index], session.seed + session.moves * 997, session.specials, session.obstacles, [], false,session.dropPool);
  return finishMove(session, result, session.moves - 1);
}
export function useTool(session, tool, index = 0) {
  if (
    session.status !== "playing" || session.moves <= 0 ||
    !session.tools[tool] ||
    !Number.isInteger(index) ||
    index < 0 ||
    index >= 64
  )
    return { valid: false, session };
  const tools = { ...session.tools, [tool]: session.tools[tool] - 1 };
  if (tool === "shuffle") {
    const shuffled = reshape(session.board, session.specials || Array(64).fill(''), session.seed + session.score + session.tools.shuffle * 31,session.dropPool);
    return {
      valid: true,
      session: {
        ...session,
        tools,
        ...shuffled,
      },
      frames: [],
    };
  }
  if (!["hammer", "bloom"].includes(tool)) return { valid: false, session };
  const hit =
    tool === "bloom"
      ? Array.from({ length: 64 }, (_, i) => i).filter(
          (i) =>
            Math.floor(i / 8) === Math.floor(index / 8) || i % 8 === index % 8,
        )
      : [index];
  const result = resolve(
    [...session.board],
    hit,
    session.seed + session.score + 22,
    session.specials,
    session.obstacles,
    [],
    false,
    session.dropPool,
  );
  return finishMove(session, result, session.moves, tools);
}
export function sessionRewards(session, save = null) {
  if (session?.status !== 'won') return [0, 0, 0, 0, 0, 0];
  return gatheredMaterials(session);
}
export function freshSave() {
  return {
    version: 1,
    commerce: freshCommerce(),
    customers: freshCustomers(),
    daily: freshDaily(),
    seaHeart: freshSeaHeart(),
    competitions: freshCompetitions(),
    started: false,
    coins: 80,
    rep: 0,
    energy: 10,
    energyAt: Date.now(),
    level: 1,
    inventory: Array(MATERIALS.length).fill(0),
    gatheredStock: Array(MATERIALS.length).fill(0),
    materialUnlocked: Array(MATERIALS.length).fill(false),
    materialUnlockOrder: [],
    beadSize: 8,
    draftName: '',
    draftSizes: Array(12).fill(8),
    draftFacings: Array(12).fill('out'),
    starterKit: true,
    firstWorkFree: false,
    firstSteps: {},
    completed: [],
    collection: [],
    repeatOrders: 0,
    repeatCollection: [],
    deliveryReceipt: null,
    upgrades: { chair: 0, display: 0, desk: 0 },
    draft: Array(12).fill(null),
    charm: "none",
    orderId: "daisy",
    sound: true,
    music: normalizeMusic(null),
    reduced: false,
    lastStory: -1,
    seenStories: [],
    renovation: { cleared: [], repairs: { wall: false, floor: false, window: false } },
  };
}
const bounded = (v, max = 100000) =>
  Number.isFinite(v) ? Math.max(0, Math.min(max, Math.floor(v))) : 0;
const validWork = (x) => x && ORDERS.some((o) => o.id === x.id) &&
  Array.isArray(x.beads) && x.beads.length === 12 &&
  Array.from(x.beads).every((n) => Number.isInteger(n) && n >= 0 && n < 6) &&
  ["daisy", "moon", "heart"].includes(x.charm);
export function currentOrder(save) {
  if (save.completed.length === ORDERS.length) return RETURN_ORDERS[bounded(save.repeatOrders) % RETURN_ORDERS.length];
  return ORDERS.find((o) => o.id === save.orderId && !save.completed.includes(o.id)) || ORDERS.find((o) => !save.completed.includes(o.id));
}
export function pendingDelivery(save) {
  const receipt=save.deliveryReceipt;
  if(!receipt||typeof receipt.repeat!=='boolean'||!Number.isInteger(receipt.number))return null;
  const order=(receipt.repeat?RETURN_ORDERS:ORDERS).find(o=>o.id===receipt.id);
  if(!order)return null;
  const work=receipt.repeat
    ? receipt.number===save.repeatOrders && save.repeatCollection?.find(w=>w.number===receipt.number&&w.id===receipt.id)
    : receipt.number===save.completed.length && save.completed[save.completed.length-1]===receipt.id && save.collection.find(w=>w.id===receipt.id);
  return work?{order,work,repeat:receipt.repeat,number:receipt.number}:null;
}
export function normalizeSave(input) {
  const s = freshSave();
  if (!input || input.version !== 1) return s;
  s.commerce = normalizeCommerce(input.commerce);
  s.customers = normalizeCustomers(input.customers,s.commerce);
  s.daily = normalizeDaily(input.daily);
  for (const k of ["coins", "rep", "level"]) s[k] = bounded(input[k]);
  s.level = Math.max(1, s.level);
  s.started = !!input.started;
  s.sound = input.sound !== false;
  s.music = normalizeMusic(input.music);
  s.reduced = !!input.reduced;
  s.energy = bounded(input.energy, 10);
  s.energyAt = Number.isFinite(input.energyAt)
    ? Math.min(Date.now(), Math.max(0, input.energyAt))
    : Date.now();
  s.inventory = Array.from({ length: MATERIALS.length }, (_, i) =>
    bounded(input.inventory?.[i]),
  );
  s.gatheredStock = s.inventory.map((n,i)=>Math.min(n,bounded(input.gatheredStock?.[i])));
  s.materialUnlocked = s.inventory.map((_,i)=>input.materialUnlocked?.[i]===true||s.gatheredStock[i]>0);
  s.materialUnlockOrder = materialUnlockOrder(s.materialUnlocked,input.materialUnlockOrder);
  s.beadSize = [6,7,8,9,10,11,12].includes(input.beadSize)?input.beadSize:8;
  s.completed = Array.from(
    new Set(
      (Array.isArray(input.completed) ? input.completed : []).filter((id) =>
        ORDERS.some((o) => o.id === id),
      ),
    ),
  );
  s.starterKit = true;
  s.firstWorkFree = input.firstWorkFree===true && s.started && !s.commerce.works.length && !s.completed.length;
  s.firstSteps = Object.fromEntries(['craft','firstDelivery','secondOrder','firstGather','secondDelivery'].flatMap(key=>
    Number.isFinite(input.firstSteps?.[key])&&input.firstSteps[key]>0?[[key,Math.min(Date.now(),input.firstSteps[key])]]:[]));
  for (const f of FURNITURE)
    s.upgrades[f.id] = bounded(input.upgrades?.[f.id], f.prices.length-1);
  s.renovation.cleared = input.renovation === undefined && Object.values(s.upgrades).some((tier) => tier > 0)
    ? CLEAN_SPOTS.map((spot) => spot.id)
    : Array.from(new Set((Array.isArray(input.renovation?.cleared) ? input.renovation.cleared : [])
      .filter((id) => CLEAN_SPOTS.some((spot) => spot.id === id))));
  for (const item of REPAIRS)
    s.renovation.repairs[item.id] = isShopClean(s) && input.renovation?.repairs?.[item.id] === true;
  s.draft = Array.from({ length: Array.isArray(input.draft)?input.draft.length:12 }, (_, i) =>
    Number.isInteger(input.draft?.[i]) &&
    input.draft[i] >= 0 &&
    input.draft[i] < MATERIALS.length
      ? input.draft[i]
      : null,
  );
  s.draftName = workName(input.draftName);
  s.draftSizes = normalizeBeadSizes(s.draft,input.draftSizes,s.beadSize);
  s.draftFacings = normalizeBeadFacings(s.draft,input.draftFacings);
  s.charm = Object.prototype.hasOwnProperty.call(CHARMS,input.charm)
    ? input.charm
    : "none";
  s.repeatOrders = s.completed.length === ORDERS.length ? bounded(input.repeatOrders) : 0;
  s.orderId = currentOrder({ ...s, orderId: input.orderId }).id;
  s.collection = (Array.isArray(input.collection) ? input.collection : [])
    .filter(validWork)
    .slice(0, 6);
  s.repeatCollection = (Array.isArray(input.repeatCollection) ? input.repeatCollection : [])
    .filter((x) => validWork(x) && Number.isInteger(x.number) && x.number > 0 && x.number <= s.repeatOrders)
    .slice(-6).map((x) => ({ id:x.id, beads:[...x.beads], charm:x.charm, number:x.number }));
  s.seaHeart = normalizeSeaHeart(input.seaHeart, s.completed);
  s.competitions = normalizeCompetitions(input.competitions, Array(Math.max(s.completed.length,Math.min(6,salesProgress(s)))).fill("sale"));
  s.collection = s.collection.map(item => ({id:item.id, beads:[...item.beads], charm:item.charm,
    ...(item.id === 'sea' ? { gift:{...normalizeSeaHeart({facts:s.seaHeart.facts,gift:item.gift || s.seaHeart.gift},s.completed).gift},
      ...(s.seaHeart.visited ? {travelCharm:s.seaHeart.travelCharm} : {}) } : {})}));
  const receipt=pendingDelivery({...s,deliveryReceipt:input.deliveryReceipt});
  s.deliveryReceipt=receipt?{id:receipt.order.id,repeat:receipt.repeat,number:receipt.number}:null;
  s.lastStory = Number.isInteger(input.lastStory)
    ? Math.max(-1, Math.min(6, input.lastStory))
    : -1;
  s.seenStories = Array.from(new Set(
    (Array.isArray(input.seenStories) ? input.seenStories : []).filter((id) =>
      storyUnlocked(s, STORIES.find((scene) => scene.id === id)),
    ),
  ));
  return s;
}
export function draftCounts(draft) {
  const a = Array(Math.max(6,...draft.filter(validMaterial).map(n=>n+1))).fill(0);
  for (const n of draft) if (validMaterial(n)) a[n]++;
  return a;
}
export function canPlace(save, type, index) {
  if (
    !Number.isInteger(type) ||
    type < 0 ||
    type >= MATERIALS.length ||
    MATERIALS[type]?.retired ||
    !Number.isInteger(index) ||
    index < 0 ||
    index >= CRAFT_LIMIT ||
    index > Math.max(12,save.draft.length)
  )
    return false;
  const counts = draftCounts(save.draft);
  if (save.draft[index] === type) counts[type]--;
  return (counts[type]||0) < craftMaterialStock(save,type);
}
export function craftTarget(draft, selected = -1, random = Math.random, unlimited = false) {
  if (Number.isInteger(selected) && selected >= 0 && selected < Math.min(CRAFT_LIMIT,draft.length))
    return selected;
  const empty = Array.from({ length: Math.min(CRAFT_LIMIT,draft.length) }, (_, i) => i).filter((i) => draft[i] === null);
  return empty.length ? empty[Math.min(empty.length - 1, Math.max(0, Math.floor(random() * empty.length)))] : unlimited&&draft.length<CRAFT_LIMIT?draft.length:-1;
}
export function checkOrder(
  save,
  order = currentOrder(save),
) {
  const counts = draftCounts(save.draft);
  return {
    full: save.draft.every((n) => n !== null),
    main: counts[order.main] >= order.mainNeed,
    accent: counts[order.accent] >= order.accentNeed,
    charm: save.charm === order.charm,
    stock: counts.every((n, i) => n <= save.inventory[i]),
  };
}
export function deliver(save) {
  const order = currentOrder(save), repeat = save.completed.length === ORDERS.length;
  const checks = checkOrder(save, order);
  if (
    (!repeat && save.completed.includes(order.id)) ||
    !Object.values(checks).every(Boolean)
  )
    return null;
  const counts = draftCounts(save.draft);
  const completed = repeat ? save.completed : [...save.completed, order.id];
  const repeatOrders = bounded(save.repeatOrders) + (repeat ? 1 : 0);
  const next = {
    ...save,
    coins: save.coins + order.reward,
    rep: save.rep + order.rep,
    inventory: save.inventory.map((n, i) => n - (counts[i]||0)),
    completed,
    repeatOrders,
    deliveryReceipt: {id:order.id,repeat,number:repeat?repeatOrders:completed.length},
    orderId: currentOrder({ ...save, completed, repeatOrders }).id,
    repeatCollection: repeat ? [...(save.repeatCollection || []), { id:order.id, beads:[...save.draft], charm:save.charm, number:repeatOrders }].slice(-6) : save.repeatCollection,
    collection: repeat ? save.collection : [
      ...save.collection,
      { id: order.id, beads: [...save.draft], charm: save.charm, ...(order.id === 'sea' ? {gift:{...save.seaHeart.gift}} : {}) },
    ],
    draft: Array(12).fill(null),
  };
  return !repeat&&completed.length<=2?recordFirstStep(next,completed.length===1?'firstDelivery':'secondDelivery'):next;
}
export function recordFirstStep(save,key,now=Date.now()) {
  if(!['craft','firstDelivery','secondOrder','firstGather','secondDelivery'].includes(key)||save.firstSteps?.[key])return save;
  return {...save,firstSteps:{...save.firstSteps,[key]:now}};
}
export function purchase(save, id, tier) {
  const item = FURNITURE.find((f) => f.id === id);
  if (!item || !Number.isInteger(tier) || tier < 0 || tier >= item.prices.length) return null;
  const owned = save.upgrades[id];
  if (tier <= owned) return { ...save };
  if (!isShopClean(save)) return null;
  if (tier !== owned + 1 || save.coins < item.prices[tier]) return null;
  return {
    ...save,
    coins: save.coins - item.prices[tier],
    upgrades: { ...save.upgrades, [id]: tier },
  };
}
export function isShopClean(save) {
  return CLEAN_SPOTS.every((spot) => save.renovation.cleared.includes(spot.id));
}
export function cleanSpot(save, id) {
  if (!CLEAN_SPOTS.some((spot) => spot.id === id) || save.renovation.cleared.includes(id)) return null;
  return { ...save, renovation: { ...save.renovation, cleared: [...save.renovation.cleared, id] } };
}
export function repairShop(save, id) {
  const item = REPAIRS.find((repair) => repair.id === id);
  if (!item || !isShopClean(save)) return null;
  if (save.renovation.repairs[id]) return save;
  if (save.coins < item.price) return null;
  return { ...save, coins: save.coins - item.price,
    renovation: { ...save.renovation, repairs: { ...save.renovation.repairs, [id]: true } } };
}
export function shopProgress(save) {
  const cleaned = save.renovation.cleared.length;
  const furnished = Object.values(save.upgrades).reduce((sum, tier) => sum + tier, 0);
  const repaired = REPAIRS.filter((item) => save.renovation.repairs[item.id]).length;
  const tiers=FURNITURE.reduce((sum,item)=>sum+item.prices.length-1,0);
  const percent = Math.round(cleaned/CLEAN_SPOTS.length*30+repaired/REPAIRS.length*30+furnished/tiers*40);
  return { cleaned, repaired, furnished, percent,
    stage: !isShopClean(save) ? "破败小店 · 等你打扫" : repaired === REPAIRS.length && furnished === tiers ? "焕然一新 · 我们的家" : "干净小店 · 一点点添置" };
}
export function refreshEnergy(save, now = Date.now()) {
  const recovered = Math.max(0, Math.floor((now - save.energyAt) / 180000));
  return {
    ...save,
    energy: Math.min(10, save.energy + recovered),
    energyAt: save.energy >= 10 ? now : save.energyAt + recovered * 180000,
  };
}
