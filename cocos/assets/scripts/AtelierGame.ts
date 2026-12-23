import {
  _decorator, director, Director, Component, Node, UITransform, Graphics, Color, Label, Sprite,
  SpriteFrame, resources, Canvas, Camera, Layers, view, ResolutionPolicy,
  Vec3, tween, Tween, AudioSource, AudioClip, BlockInputEvents, EventTouch,
  input, Input, KeyCode, sys, game, Game, EditBox, JsonAsset, VideoPlayer,
  VideoClip, UIOpacity, Mask, ScrollView, screen as displayScreen,
} from 'cc';
import { BEADS, MATERIALS, ORDERS, RETURN_ORDERS, CHAPTERS, STORIES, JOURNEY, FURNITURE, CHARMS, CLEAN_SPOTS, REPAIRS } from './content';
import * as rules from './model';
import { DAILY_REWARDS, ENERGY_EXCHANGE, dailyStatus, claimDaily } from './daily';
import { materialStock, craftMaterialStock, charmType, normalizeBeadSizes, normalizeBeadFacings, ringMaterials, materialPlacement, canRotateMaterial, materialTurn, ringAngle, ringRadius, CRAFT_LIMIT, categoryMaterials } from './materials';
import { craftChecks, finishWork, listWork, withdrawWork, settleSales, collectSale, collectAllSales, suggestedPrice, priceBounds, saleDuration, salesProgress, randomWorkName, renameWork, CUSTOM_STYLES, customerFit, updateCustomers, acceptCustomer, declineCustomer, deliverCustomer } from './commerce';
import { pendingStory, storyUnlocked, finishStory, STORY_STOPS, storyRoute } from './story';
import { BrowserAccessibility } from './BrowserAccessibility';
import { AtelierLayout } from './AtelierLayout';
import { layoutKey } from './layout-key';
import { MUSIC_TRACKS } from './music-settings';
import { BackgroundMusic } from './BackgroundMusic';
import { COMPETITIONS, beginCompetition, submitCompetition, evaluateCompetition, competitionPalette } from './competition';
import { SEA_QUESTIONS, SEA_BLESSINGS, SEA_PAPERS, SEA_RIBBONS, askSea, chooseSeaGift, seaVisitReady, finishSeaVisit, seaResponse } from './heart';
import { characterMemories } from './memories';
import { THEME, actionText, wrapText } from './theme';
import { ART_PATHS } from './asset-paths';
import { installAssetPacks } from './AssetPacks';

const { ccclass } = _decorator;
const { paper:PAPER, ink:INK, sage:SAGE, muted:MUTED, gold:GOLD } = THEME;
const BOARD_Y = 340, CELL = 78;
const MATERIAL_TOP=834, MATERIAL_STEP=100, SIZE_Y=1141;
const color = (hex: string) => new Color().fromHEX(hex);
// A damped spring reaches the wire, recoils, and settles without rotating the artwork.
export function craftSpring(t:number) {
  if(t<=0)return 0;if(t>=1)return 1;
  const seconds=t*.64;
  return 1-Math.exp(-11*seconds)*(Math.cos(17*seconds)+11/17*Math.sin(17*seconds));
}
type Page = 'cover' | 'home' | 'orders' | 'orderArrival' | 'craft' | 'match' | 'decor' | 'album' | 'journal' | 'contest' | 'contestCraft' | 'delivery' | 'dialogue' | 'memories' | 'packing' | 'storyMap';

@ccclass('AtelierGame')
export class AtelierGame extends Component {
  private save: any;
  private page: Node;
  private overlay: Node;
  private notices: Node;
  private screen: Page = 'cover';
  private returnScreen: Page = 'home';
  private craftFrom: Page = 'home';
  private contestGhost = false;
  private guideNode: Node | null = null;
  private repUpgrade = '';
  private gatherUnlocks: number[] = [];
  private textures = new Map<string, SpriteFrame>();
  private sounds = new Map<string, AudioClip>();
  private sound: AudioSource;
  private music: BackgroundMusic;
  private session: any = null;
  private selected = -1;
  private slot = -1;
  private craftMaterial = 0;
  private craftCategory = 0;
  private craftScroll = [0,0,0,0];
  private inventoryScroll = [0,0,0,0];
  private craftToolsOpen = false;
  private inventoryCategory = 0;
  private craftTap: {index:number;at:number} | null = null;
  private craftMotion: Node;
  private coinEffects: Node;
  private gatherEffects: Node;
  private uiEffects: Node;
  private uiPresses = new Map<Node,{position:Vec3;scale:Vec3;wash:Node;held:boolean;time:number}>();
  private craftFlights = new Map<number,{node:Node;type:number}>();
  private craftFlows = new Map<Node,{rest:Vec3;x:number;y:number;vx:number;vy:number;tx:number;ty:number}>();
  private tool = '';
  private hint: number[] = [];
  private busy = false;
  private undo: any[] = [];
  private contestUndo: any[] = [];
  private boardNodes: Node[] = [];
  private obstacleNodes: Node[] = [];
  private goalLabels: Label[] = [];
  private movesLabel: Label | null = null;
  private slotNodes: Node[] = [];
  private modal = '';
  private musicFromPause = false;
  private musicTap: (()=>void) | null = null;
  private orderGuide = true;
  private storyIndex = 0;
  private storyLine = 0;
  private dialogueState: { title:string; speaker:string; text:string } | null = null;
  private recordReturn: (()=>void) | null = null;
  private journalPage = 0;
  private ordersPage = 0;
  private salesTab = 'ready';
  private galleryPage = 0;
  private legacyAlbum = false;
  private memoryId = 'grandma';
  private memoryIndex = -1;
  private albumRepeat = false;
  private albumChapter = -1;
  private albumSearch = '';
  private albumQuery = '';
  private selectedCollection: {id:string;repeat:boolean} | null = null;
  private media: any = {};
  private video: VideoPlayer | null = null;
  private videoSubtitle: Label | null = null;
  private captions: { start: number; end: number; text: string }[] = [];
  private queued: number[] | null = null;
  private keyboardCursor = 0;
  private keyboardArmed = -1;
  private storageFailed = false;
  private dailyCalendarDay = -1;
  private toastGeneration = 0;
  private accessibility: BrowserAccessibility;
  private camera: Camera;
  @_decorator.property({ visible: false }) productionLayouts = '';
  private layoutData: Record<string, any> = {};
  private frameRequests = new Map<string, Promise<SpriteFrame | null>>();
  private textureBytes = 0;
  private frameQueue: Array<() => void> = [];
  private activeFrameLoads = 0;
  private disposed = false;
  private failedImages = new Set<string>();
  private audioRequests = new Set<string>();
  private firstSceneDrawn = false;

  private layouts = new Map<string, Node>();
  private layoutCounts = new Map<string, number>();
  private layoutKeys = new Map<Node, string>();

  async onLoad() {
    installAssetPacks();
    if(this.productionLayouts)this.layoutData=JSON.parse(this.productionLayouts);
    if(sys.isMobile)game.frameRate=30;
    const templates = this.node.getChildByPath('Canvas/Atelier/EditableLayouts');
    if (templates) {
      const collect = (node: Node) => {
        const layout = node.getComponent(AtelierLayout);
        if (layout) this.layouts.set(layout.key, node);
        node.children.forEach(collect);
      };
      collect(templates);
      templates.active = false;
    }
    view.setDesignResolutionSize(720, 1280, ResolutionPolicy.SHOW_ALL);
    const canvas = this.node.getChildByName('Canvas') || new Node('Canvas');
    canvas.layer = Layers.Enum.UI_2D;
    canvas.parent = this.node;
    (canvas.getComponent(UITransform) || canvas.addComponent(UITransform)).setContentSize(720, 1280);
    const cameraNode = canvas.getChildByName('UI Camera') || new Node('UI Camera');
    cameraNode.parent = canvas;
    cameraNode.setPosition(0, 0, 1000);
    const camera = cameraNode.getComponent(Camera) || cameraNode.addComponent(Camera);
    this.camera=camera;
    camera.projection = Camera.ProjectionType.ORTHO;
    camera.orthoHeight = 640;
    camera.near = 0.1;
    camera.far = 2000;
    camera.visibility = Layers.Enum.UI_2D;
    camera.clearColor = color('#e8dfca');
    const c = canvas.getComponent(Canvas) || canvas.addComponent(Canvas);
    c.alignCanvasWithScreen=false;
    c.cameraComponent = camera;
    this.fitCamera();
    view.on('canvas-resize',this.fitCamera,this);
    const root = canvas.getChildByName('Atelier') || new Node('Atelier');
    root.layer = Layers.Enum.UI_2D;
    root.parent = canvas;
    root.setPosition(-360, 640);
    (root.getComponent(UITransform) || root.addComponent(UITransform)).setContentSize(720, 1280);
    this.page = this.container('Page', root);
    this.craftMotion = this.container('Rolling beads', root);
    this.overlay = this.container('Dialogs', root);
    this.notices = this.container('Notices', root);
    this.coinEffects = this.container('Coin receipts', root);
    this.gatherEffects = this.container('Gather receipts', root);
    this.uiEffects = this.container('UI feedback', root);
    this.accessibility = new BrowserAccessibility();
    this.sound = this.node.addComponent(AudioSource);
    this.rect('Paper', 0, 0, 720, 1280, PAPER);
    this.text('正在打开奶奶的旧珠盒…', 70, 590, 580, 70, 30, SAGE, this.page, true);
    try { this.save = rules.refreshEnergy(rules.normalizeSave(JSON.parse(sys.localStorage.getItem(rules.SAVE_KEY) || 'null'))); }
    catch { this.save = rules.freshSave(); }
    this.music=new BackgroundMusic(this.node.addComponent(AudioSource),undefined,()=>this.toast('这首音乐暂时没有加载成功，请选择另一首。'),track=>{
      this.save.music.track=track;this.persist();if(this.modal==='music')this.musicDialog(this.musicFromPause);
    });
    this.screen = this.savedPage();
    const critical=this.screen==='cover'?['pencil-cover']:this.screen==='home'?['pencil-home-page']:this.screen==='craft'?['pencil-diy-stage','pencil-diy-plate']:['pencil-paper','pencil-frame'];
    const loaded=await Promise.all(critical.filter(key=>ART_PATHS[key]).map(key=>this.loadFrame(key)));
    // Sound effects load lazily on first use so startup never waits on audio decoding.
    if(this.disposed)return;
    if(loaded.some(frame=>!frame)){
      (globalThis as any).atelierLoadFailure?.();
      this.text('素材未能加载，请检查网络后重试。',60,600,600,120,28);
      return;
    }
    resources.load('story-media', JsonAsset, (err, json) => { if (!this.disposed&&!err) this.media = json.json || {}; });
    this.save=settleSales(this.save);this.persist();
    this.screen = this.savedPage();
    this.render();
    director.once(Director.EVENT_AFTER_DRAW,()=>{
      if(this.disposed)return;
      this.firstSceneDrawn=true;
      const host=globalThis as any;
      host.__atelierPerformance=host.__atelierPerformance||{};
      host.__atelierPerformance.sceneFrame=performance.now();
      host.atelierLoadReady?.();
    });
    input.on(Input.EventType.KEY_DOWN, this.onKey, this);
    game.on(Game.EVENT_HIDE, this.onHide, this);
    game.on(Game.EVENT_SHOW, this.onShow, this);
    this.schedule(this.tickEnergy, 15);
    this.schedule(this.tickSales, 1);
    this.schedule(this.tickCustomers, 1);
    this.tickCustomers();
    // Read-only automation/QA interface; all gameplay input uses Cocos events.
    if (typeof window !== 'undefined') (window as any).render_game_to_text = () => JSON.stringify(this.snapshot());
  }

  onDestroy() {
    this.disposed=true;
    this.cancelMusicTap();
    this.clearCraftFlights();
    if(this.coinEffects)this.clear(this.coinEffects);
    if(this.gatherEffects)this.clear(this.gatherEffects);
    this.releaseInputs(this.node);
    input.off(Input.EventType.KEY_DOWN, this.onKey, this);
    game.off(Game.EVENT_HIDE, this.onHide, this);
    game.off(Game.EVENT_SHOW, this.onShow, this);
    this.stopVideo();
    this.music?.dispose();
    this.textures.forEach(frame=>frame.decRef());
    this.textures.clear();
    this.frameQueue.splice(0).forEach(start=>start());
    this.sounds.forEach(clip=>clip.decRef());
    this.sounds.clear();
    this.accessibility?.destroy();
    view.off('canvas-resize',this.fitCamera,this);
    if (typeof window !== 'undefined') delete (window as any).render_game_to_text;
  }

  private snapshot() {
    const cells=new Map([0,1,2,3].flatMap(c=>categoryMaterials(c,!!this.contestEntry,this.save).map((type,cell)=>[type,cell] as [number,number])));
    return { engine: 'Cocos Creator 3.8.2', screen: this.screen, modal: this.modal, busy: this.busy,
      coordinates: { origin:'top-left', width:720, height:1280, board:{x:48,y:BOARD_Y,step:CELL,cell:72} },
      goals: this.session ? rules.goalProgress(this.session) : [],
      supply: this.session ? rules.goalProgress({...this.session,objectives:this.session.supplyGoals||[]}):[],
      save: this.save, session: this.session, selected: this.selected, slot: this.slot,
      daily:dailyStatus(this.save),
      customers:{...this.save.customers,style:CUSTOM_STYLES.find(style=>style.id===this.save.customers?.active?.style)||null,draft:this.save.customers?.active?customerFit(this.save.customers.active.style,this.save.draft,this.save.charm):null},
      sales:{tab:this.salesTab,page:this.ordersPage,works:this.save.commerce.works},
      delivery: rules.pendingDelivery(this.save),
      dialogue: this.dialogueState,
      incomingOrder: this.screen==='orderArrival'?{...this.currentOrder(),guide:this.orderGuide,repeatNumber:this.repeatOrder?this.save.repeatOrders+1:null,stock:this.save.inventory,deficits:this.orderMaterialDeficits(),materialNote:this.materialNeed()}:null,
      album: this.screen==='album'?(this.legacyAlbum?this.albumView():{series:'我的 DIY 作品',items:this.save.commerce.works,page:this.galleryPage}):null,
      collectionDetail: this.selectedCollection&&['collection','collection-story','collection-remake','dialogue-record'].includes(this.modal)?this.collectionView():null,
      memory: this.screen==='memories'?this.memoryView():null,
      packing: this.screen==='packing'?{beads:this.save.draft,beadSizes:normalizeBeadSizes(this.save.draft,this.save.draftSizes,this.save.beadSize),beadFacings:normalizeBeadFacings(this.save.draft,this.save.draftFacings),charm:this.save.charm,price:suggestedPrice(this.save.draft),checks:craftChecks(this.save)}:null,
      storyRoute: this.screen==='storyMap'?storyRoute(this.save):null,
      pause: this.modal==='pause'||this.modal==='pause-restart'||this.modal==='pause-leave'||this.musicFromPause?{context:this.screen,music:this.save.music.enabled,sound:this.save.sound,reduced:this.save.reduced}:null,
      crafting: ['craft','contestCraft'].includes(this.screen)?{orderId:null,contestId:this.contestEntry?.id||null,material:this.craftMaterial,beads:this.workingDraft,beadSizes:this.workingSizes,beadFacings:this.workingFacings,charm:this.workingCharm,flights:Array.from(this.craftFlights.entries()).map(([index,f])=>({index,type:f.type,x:f.node.position.x+41,y:-f.node.position.y+41,angle:f.node.angle,scale:f.node.scale.x})),slots:this.slotNodes.map(n=>{const size=n.getComponent(UITransform)!.contentSize;return {x:n.position.x+size.width/2,y:-n.position.y+size.height/2};}),category:this.craftCategory,scrollOffset:this.contestEntry?0:this.craftScroll[this.craftCategory],maxScroll:Math.max(0,Math.ceil(categoryMaterials(this.craftCategory,!!this.contestEntry).length/4)*MATERIAL_STEP-300),materials:MATERIALS.map((m,i)=>({type:i,x:146+((cells.get(i)??m.cell)%4)*140,y:MATERIAL_TOP+34+Math.floor((cells.get(i)??m.cell)/4)*MATERIAL_STEP-(this.contestEntry?0:this.craftScroll[this.craftCategory]),visible:!m.retired&&m.category===this.craftCategory&&(!this.contestEntry||i<48)&&Math.floor((cells.get(i)??m.cell)/4)*MATERIAL_STEP+.5>=(this.contestEntry?0:this.craftScroll[this.craftCategory])&&Math.floor((cells.get(i)??m.cell)/4)*MATERIAL_STEP+93.5<=(this.contestEntry?0:this.craftScroll[this.craftCategory])+294,category:m.category,unlocked:this.save.firstWorkFree&&!m.retired||this.save.materialUnlocked[i],stock:craftMaterialStock(this.save,i)}))}:null,
      music:this.music?.snapshot(),
      story: this.modal === 'story' ? { id: STORIES[this.storyIndex].id, line: this.storyLine } : null };
  }
  private savedPage():Page {
    return rules.pendingDelivery(this.save)?'delivery':this.save.started?'home':'cover';
  }
  private onHide() { this.cancelMusicTap();this.persist(); this.video?.pause(); this.sound.pause(); this.music?.setHidden(true); }
  private onShow() { this.tickEnergy(); this.tickSales();this.tickCustomers();this.music?.setHidden(false); }
  private tickSales() {
    if(this.screen==='orders'&&this.salesTab==='listing')for(const work of this.save.commerce.works.filter(w=>w.status==='listing')){
      const label=this.page.getChildByName('Sale work '+work.id)?.getChildByName('Sale countdown '+work.id)?.getComponent(Label);
      if(label)label.string='售价 '+work.price+' 金 · 约 '+Math.max(1,Math.ceil((work.sellAt-Date.now())/1000))+' 秒售出';
    }
    const next=settleSales(this.save);
    if(next===this.save)return;
    const count=next.commerce.works.filter(w=>w.status==='sold').length-this.save.commerce.works.filter(w=>w.status==='sold').length;
    const beforeRep=this.save.rep;this.save=next;this.recordSaleSteps();this.persist();
    if(!this.busy&&!this.modal&&['home','orders','album','contest'].includes(this.screen))this.render();
    this.toast(this.reputationMessage(beforeRep)||count+' 件作品已售出，去「售珠 → 已售」点击收钱。');
  }
  private recordSaleSteps() {
    const count=salesProgress(this.save);
    if(count>=1)this.save=rules.recordFirstStep(this.save,'firstDelivery');
    if(count>=2)this.save=rules.recordFirstStep(this.save,'secondDelivery');
  }
  private reputationMessage(before:number) {
    const rep=Math.min(300,this.save.rep);
    return Math.floor(rep/50)>Math.floor(Math.min(300,before)/50)?'口碑升级 · 售价上限增至建议价的 '+(120+Math.floor(rep/10))+'%':'';
  }
  private tickCustomers() {
    if(this.busy||this.modal||this.save.firstWorkFree||!['home','orders'].includes(this.screen))return;
    const before=this.save,next=updateCustomers(before);if(next===before)return;
    if(!this.commitCustomer(next))return;
    if(next.customers.active){this.render();this.play('land');this.toast('叮铃！'+next.customers.active.buyer+'进店了，想定制一条手串。');}
  }
  private commitCustomer(next:any) {
    if(!next)return false;
    const before=this.save;this.save=next;if(salesProgress(next)>salesProgress(before))this.recordSaleSteps();this.persist();
    if(this.storageFailed){this.save=before;this.toast('未能保存定制进度，请检查存储空间后重试。');return false;}
    this.repUpgrade=this.reputationMessage(before.rep);return true;
  }
  private fitCamera() {
    const size=view.getFrameSize();
    if(this.camera&&size.width>0)this.camera.orthoHeight=Math.max(640,360*size.height/size.width);
  }
  private tickEnergy() {
    const energy = this.save.energy,day=dailyStatus(this.save).today;
    const newDay=day!==this.dailyCalendarDay;this.dailyCalendarDay=day;
    this.save = rules.refreshEnergy(this.save);
    if(energy!==this.save.energy)this.persist();
    if(!this.busy&&(energy!==this.save.energy||newDay)){
      if(this.modal==='daily')this.dailyDialog();else if(!this.modal)this.render();
    }
  }
  private persist() {
    try { sys.localStorage.setItem(rules.SAVE_KEY, JSON.stringify(this.save)); this.storageFailed = false; }
    catch { if (!this.storageFailed) this.toast('当前设备无法保存，请先导出进度。'); this.storageFailed = true; }
  }
  private async prepareSounds() {
    if(!this.save.sound)return;
    const names=['tap','land','clear','special','success','chain-1','chain-2','chain-3','bead-glass-1','bead-glass-2','bead-glass-3','bead-metal-1','bead-wood-1'];
    await Promise.all(names.map(name=>new Promise<void>(resolve=>{
      resources.load('audio/'+name,AudioClip,(error,clip)=>{
        if(!this.disposed&&!error&&clip){clip.addRef();this.sounds.set(name,clip);}
        else if(error)console.warn('Sound unavailable: '+name);
        resolve();
      });
    })));
  }
  private play(name = 'tap', volume = .7) {
    this.music?.update(this.save.music);
    if(!this.save.sound)return;
    const clip=this.sounds.get(name);
    if(clip){this.sound.playOneShot(clip,volume);return;}
    if(this.audioRequests.has(name))return;
    this.audioRequests.add(name);
    resources.load('audio/'+name,AudioClip,(error,asset)=>{
      this.audioRequests.delete(name);if(this.disposed)return;
      if(error||!asset){console.warn('Sound unavailable: '+name);return;}
      asset.addRef();this.sounds.set(name,asset);
      if(this.save.sound)this.sound.playOneShot(asset,volume);
    });
  }

  private toggleSound() {
    this.save.sound=!this.save.sound;
    if(this.save.sound)this.play('clear',.6);
  }

  private loadFrame(key:string):Promise<SpriteFrame|null> {
    const cached=this.textures.get(key);
    if(cached){this.textures.delete(key);this.textures.set(key,cached);return Promise.resolve(cached);}
    const pending=this.frameRequests.get(key);if(pending)return pending;
    const assetPath=ART_PATHS[key];if(!assetPath||this.disposed)return Promise.resolve(null);
    const request=new Promise<SpriteFrame|null>(resolve=>{
      this.frameQueue.push(()=>{
        if(this.disposed){resolve(null);return;}
        this.activeFrameLoads++;
        resources.load(assetPath+'/spriteFrame',SpriteFrame,(error,frame)=>{
          this.activeFrameLoads--;this.frameRequests.delete(key);
          if(error||!frame||this.disposed){
            if(error&&!this.disposed){this.failedImages.add(key);console.warn('Image unavailable: '+key);(globalThis as any).atelierLoadFailure?.();}
            resolve(null);
          }else{
            frame.addRef();this.textures.set(key,frame);
            this.textureBytes+=frame.originalSize.width*frame.originalSize.height*4;
            this.trimTextures(key);resolve(frame);
          }
          this.pumpFrames();
        });
      });
    });
    this.frameRequests.set(key,request);this.pumpFrames();return request;
  }
  private pumpFrames() { while(!this.disposed&&this.activeFrameLoads<4&&this.frameQueue.length)this.frameQueue.shift()!(); }
  private trimTextures(protectedKey='') {
    const budget=(sys.isMobile?32:64)*1024*1024;
    for(const [key,frame] of this.textures){
      if(this.textureBytes<=budget)break;
      if(key===protectedKey||frame.refCount>1)continue;
      this.textures.delete(key);this.textureBytes-=frame.originalSize.width*frame.originalSize.height*4;frame.decRef();
    }
  }
  private retainFrame(node:Node,frame:SpriteFrame) { frame.addRef?.();node.once?.(Node.EventType.NODE_DESTROYED,()=>frame.decRef?.()); }
  private applyImage(n:Node,frame:SpriteFrame) {
    if(n.isValid===false||!n.parent)return;
    this.retainFrame(n,frame);
    const s=n.getComponent(Sprite)||n.addComponent(Sprite);s.sizeMode=Sprite.SizeMode.CUSTOM;s.spriteFrame=frame;
    const transform=n.getComponent(UITransform)!,size=transform.contentSize,source=frame.originalSize;
    if(source?.width>0&&source?.height>0){
      const scale=Math.min(size.width/source.width,size.height/source.height),width=source.width*scale,height=source.height*scale;
      const anchor=transform.anchorPoint;
      n.setPosition(n.position.x+(size.width-width)*(.5-anchor.x),n.position.y+(size.height-height)*(.5-anchor.y),n.position.z);
      transform.setContentSize(width,height);
    }
  }

  private container(name: string, parent: Node) {
    const n = new Node(name); n.layer = Layers.Enum.UI_2D; n.parent = parent;
    const t = n.addComponent(UITransform); t.setAnchorPoint(0, 1); t.setContentSize(720, 1280);
    return n;
  }
  private releaseInputs(parent: Node) {
    // Creator 3.8.2 leaves the web EditBox resize listener registered after disposal.
    parent.getComponentsInChildren(EditBox).forEach(edit=>{const impl=(edit as any)._impl;if(impl)view.targetOff(impl);});
  }
  private clear(parent: Node) {
    this.releaseInputs(parent);
    parent.children.slice().forEach(n => { n.active=false; n.removeFromParent(); n.destroy(); });
    if(parent===this.page||parent===this.overlay)this.accessibility?.clear(parent===this.overlay);
  }
  private isDialog(parent:Node) { for(let p:Node|null=parent;p;p=p.parent)if(p===this.overlay)return true;return false; }
  private accessibleButton(name:string,action:()=>void,parent=this.page,enabled=true) { this.accessibility?.button(name,()=>{if(!this.busy)action();},this.isDialog(parent),enabled); }
  private setBusy(value:boolean) { this.busy=value;this.accessibility?.busy(value); }
  private box(name: string, x: number, y: number, w: number, h: number, parent = this.page) {
    const n = new Node(name); n.layer = Layers.Enum.UI_2D; n.parent = parent; n.setPosition(x, -y);
    const t = n.addComponent(UITransform); t.setAnchorPoint(0, 1); t.setContentSize(w, h);
    if (parent === this.page || this.layoutKeys.has(parent)) {
      const key = layoutKey(this.layoutKeys.get(parent) || this.screen, x, y, w, h, this.layoutCounts);
      this.layoutKeys.set(n, key);
      const data=this.layoutData[key];
      if(data){if(data.p)n.setPosition(data.p[0],data.p[1],data.p[2]);if(data.s)n.setScale(data.s[0],data.s[1],data.s[2]);if(data.r)n.setRotation(data.r);if(data.a!==undefined)n.active=data.a;if(data.z)t.setContentSize(data.z[0],data.z[1]);if(data.o)t.setAnchorPoint(data.o[0],data.o[1]);}
      const template = this.layouts.get(key);
      if (template) {
        n.setPosition(template.position); n.setScale(template.scale); n.setRotation(template.rotation);
        n.active = template.active;
        const transform = template.getComponent(UITransform)!;
        t.setContentSize(transform.contentSize); t.setAnchorPoint(transform.anchorPoint);
      }
    }
    return n;
  }
  private rect(name: string, x: number, y: number, w: number, h: number, fill: string, parent = this.page, radius = 16, stroke = '') {
    const n = this.box(name, x, y, w, h, parent), g = n.addComponent(Graphics);
    const size=n.getComponent(UITransform)!.contentSize; w=size.width; h=size.height;
    g.fillColor = color(fill); g.roundRect(0, -h, w, h, radius); g.fill();
    if (stroke) { g.lineWidth = 1.5; g.strokeColor = color(stroke); g.roundRect(1, -h+1, w-2, h-2, radius); g.stroke(); }
    return n;
  }
  private polygon(name: string, points: number[][], fill: string, parent=this.page, stroke='#a88b66') {
    const n=this.box(name,0,0,720,1280,parent),g=n.addComponent(Graphics);
    g.fillColor=color(fill);g.strokeColor=color(stroke);g.lineWidth=2;
    g.moveTo(points[0][0],-points[0][1]);
    for(let i=1;i<points.length;i++)g.lineTo(points[i][0],-points[i][1]);
    g.close();g.fill();g.stroke();return n;
  }
  private ellipse(name:string,cx:number,cy:number,rx:number,ry:number,fill:string,parent=this.page,stroke='') {
    const n=this.box(name,cx-rx,cy-ry,rx*2,ry*2,parent),g=n.addComponent(Graphics);
    g.fillColor=color(fill);g.ellipse(rx,-ry,rx,ry);g.fill();
    if(stroke){g.strokeColor=color(stroke);g.lineWidth=2;g.ellipse(rx,-ry,rx,ry);g.stroke();}return n;
  }
  private text(value: string, x: number, y: number, w: number, h: number, size = 24, fill = INK, parent = this.page, center = false) {
    const n = this.box(value.slice(0, 26), x, y, w, h, parent), label = n.addComponent(Label);
    const multiline=value.includes('\n')||h>=size*2.8&&size>=20;
    label.string = multiline?wrapText(value,Math.max(1,w-8),size+2):value; label.fontSize = size; label.lineHeight = Math.round(size * 1.5);
    label.color = color(fill); label.fontFamily = size>=32?THEME.titleFont:THEME.bodyFont; label.enableWrapText = multiline;
    label.overflow = Label.Overflow.SHRINK;
    label.horizontalAlign = Label.HorizontalAlign.CENTER;
    label.verticalAlign = Label.VerticalAlign.CENTER;
    if(!parent.name.startsWith('Button:')&&parent!==this.notices)this.accessibility?.text(value,this.isDialog(parent));
    const template = this.layouts.get(this.layoutKeys.get(n) || '');
    const style = template?.getComponent(Label), baseline = template?.getComponent(AtelierLayout);
    if (style && baseline?.originalLabel) {
      const original = JSON.parse(baseline.originalLabel);
      for (const field of ['fontSize','lineHeight','fontFamily','horizontalAlign','verticalAlign','overflow','enableWrapText','string']) {
        if ((style as any)[field] !== original[field]) (label as any)[field] = (style as any)[field];
      }
      if (style.color.toHEX('#rrggbbaa') !== original.color) label.color = style.color;
    }
    const data=this.layoutData[this.layoutKeys.get(n)||''];
    if(data?.label)for(const [field,value] of Object.entries(data.label)){if(field==='color')label.color=color(value as string);else(label as any)[field]=value;}
    const compactMaterial=/^Bead material /.test(parent.name);
    const compactStatus=/^(Collection|DIY collection) /.test(parent.name)&&size<=20;
    label.isBold=true;
    label.fontSize=compactMaterial?Math.min(20,Math.max(18,label.fontSize+1)):compactStatus?Math.min(19,Math.max(16,label.fontSize)):Math.max(18,label.fontSize+2);
    label.lineHeight=compactMaterial||compactStatus?24:Math.max(label.lineHeight,Math.round(label.fontSize*1.25));
    const bounds=n.getComponent(UITransform)!;
    if(bounds.contentSize.height<label.lineHeight)bounds.setContentSize(bounds.contentSize.width,label.lineHeight);
    return label;
  }
  private image(key: string, x: number, y: number, w: number, h: number, parent = this.page) {
    const n=this.box(key,x,y,w,h,parent);
    const template=this.layouts.get(this.layoutKeys.get(n)||''),artwork=template?.getComponent(Sprite),baseline=template?.getComponent(AtelierLayout);
    if(artwork?.spriteFrame&&artwork.spriteFrame.name!==baseline?.originalImage){this.applyImage(n,artwork.spriteFrame);return n;}
    const resolved=this.layoutData[this.layoutKeys.get(n)||'']?.image || (/^(bead-|charm-)/.test(key)?key:ART_PATHS['pencil-'+key]?'pencil-'+key:key);
    const frame=this.textures.get(resolved);
    if(frame)this.applyImage(n,frame);else if(ART_PATHS[resolved]){n.addComponent(Sprite).sizeMode=Sprite.SizeMode.CUSTOM;void this.loadFrame(resolved).then(asset=>{if(asset&&!this.disposed)this.applyImage(n,asset);});}
    return n;
  }
  private emptyArt(kind:'showcase'|'album'|'journal'|'customer',x:number,y:number,size:number,parent=this.page) {
    const n=this.box('Illustration '+kind,x,y,size,size,parent),scale=size/160;
    n.getComponent(UITransform)!.setContentSize(160,160);n.setScale(scale,scale,1);
    this.ellipse('Paper wash',80,84,75,65,'#eee4d0',n);
    this.ellipse('Grounding',80,140,60,7,'#8d765a20',n);
    if(kind==='showcase'){
      this.rect('Empty display',18,35,124,96,'#fdf8eb',n,12,'#b79d75');this.rect('Display shelf',25,97,110,4,'#c8b28e',n,2);
      this.rect('Left display foot',30,131,7,15,'#b79d75',n,2);this.rect('Right display foot',123,131,7,15,'#b79d75',n,2);
      this.ellipse('Little bracelet wire',80,73,27,24,'#00000000',n,'#c6b492');this.text('✦',69,59,22,26,24,GOLD,n,true);
    }else if(kind==='album'){
      this.polygon('Left album',[[15,42],[79,51],[79,132],[15,123]],'#faf7ed',n,'#b79d75');this.polygon('Right album',[[79,51],[145,42],[145,123],[79,132]],'#fffbed',n,'#b79d75');
      this.rect('Photo frame',26,62,42,44,'#dce6d5',n,4,'#b8c6ac');this.ellipse('Photo sun',38,75,5,5,'#d3b66f',n);this.text('♡',94,66,38,44,33,'#b38b7e',n,true);
    }else if(kind==='journal'){
      this.rect('Notebook cover',35,25,97,117,'#b9c3a3',n,10,'#80916a');this.rect('Notebook paper',43,29,83,105,'#fff9e9',n,6,'#c8b38e');
      for(let i=0;i<4;i++)this.rect('Journal line '+i,57,55+i*17,54,2,'#d5c4a2',n,1);
      this.polygon('Pencil',[[116,92],[126,97],[94,145],[86,151],[87,141]],'#d3aa72',n,'#94734d');
    }else{
      this.ellipse('Customer shoulders',80,125,43,23,'#9ba98c',n,'#7e8d70');this.ellipse('Customer hair',80,67,31,37,'#90745e',n);this.ellipse('Customer face',80,76,25,29,'#f5dfbf',n);
      this.ellipse('Left eye',71,75,2,2,INK,n);this.ellipse('Right eye',89,75,2,2,INK,n);this.rect('Kind smile',73,90,14,2,'#b2806a',n,1);
      this.text('♡',115,23,34,42,28,'#b58670',n,true);
    }return n;
  }
  private button(label: string, x: number, y: number, w: number, h: number, action: () => void, parent = this.page, primary = false, enabled = true, icon = '') {
    const n = this.rect('Button: ' + label, x, y, w, h, enabled ? primary ? SAGE : '#eee5d2' : THEME.disabled, parent, THEME.buttonRadius, !enabled?THEME.disabledBorder:primary ? '' : '#d9cab0');
    if(primary&&enabled){const g=n.getComponent(Graphics)!;g.strokeColor=color('#d8c591');g.lineWidth=1.5;g.roundRect(5,-h+5,w-10,h-10,10);g.stroke();}
    if(enabled)this.skin(n,primary?'pencil-ui-primary':'pencil-ui-neutral','#ffffff',THEME.buttonRadius);
    const leading=icon.startsWith('leading-');
    const inset=leading?82:Math.min(10,Math.floor(w/8));
    this.text(actionText(label),inset,icon&&!leading?h*.46:0,w-inset-(leading?12:inset),icon&&!leading?h*.5:h,icon&&!leading&&h<60?16:23,enabled?primary?PAPER:INK:MUTED,n,true);
    if(leading){
      const sprite=this.image('pencil-ui-'+icon.slice(8),48,(h-38)/2,38,38,n).getComponent(Sprite);
      if(sprite)sprite.color=color(enabled&&primary?PAPER:INK);
    }else if(icon==='preview'){
      this.ellipse('Preview eye',w/2,h*.23,20,11,'#e7eadb',n,INK);
      this.ellipse('Preview pupil',w/2,h*.23,7,9,SAGE,n,INK);
    }else if(icon)this.image(icon,(w-32)/2,3,32,h*.43,n);
    this.accessibleButton(label,action,parent,enabled);
    if (enabled) this.bindTap(n, (e: EventTouch) => { e.propagationStopped = true; if(this.busy)return; this.play(); action(); });
    return n;
  }
  private skin(node:Node,key:string,tint='#ffffff',clipRadius=0) {
    const frame=this.textures.get(key);
    if(!frame){if(ART_PATHS[key])void this.loadFrame(key).then(asset=>{if(asset&&!this.disposed&&node.isValid&&node.parent)this.skin(node,key,tint,clipRadius);});return;}
    node.getComponent(Graphics)?.clear();
    const size=node.getComponent(UITransform)!.contentSize;
    const surface=this.box('Painted surface',0,0,size.width,size.height,node);surface.setSiblingIndex(0);
    let art=surface;
    if(clipRadius>0){
      const mask=surface.addComponent(Mask);mask.type=Mask.Type.GRAPHICS_STENCIL;
      const stencil=surface.getComponent(Graphics)||surface.addComponent(Graphics);
      stencil.clear();stencil.roundRect(0,-size.height,size.width,size.height,clipRadius);stencil.fill();
      art=this.container('Clipped paint',surface);art.getComponent(UITransform)!.setContentSize(size);
    }
    this.retainFrame(art,frame);
    const sprite=art.addComponent(Sprite);
    sprite.sizeMode=Sprite.SizeMode.CUSTOM;sprite.type=Sprite.Type.SLICED;sprite.spriteFrame=frame;sprite.color=color(tint);
  }
  private hitButton(name:string,x:number,y:number,w:number,h:number,action:()=>void,enabled=true) {
    const node=this.box('Button: '+name,x,y,w,h);
    this.accessibleButton(name,action,this.page,enabled);
    if(enabled)this.bindTap(node,(e:EventTouch)=>{e.propagationStopped=true;if(this.busy)return;this.play();action();});
    return node;
  }
  private bindTap(node:Node,action:(e:EventTouch)=>void) {
    let origin:Vec3|null=null,cancelled=false;
    const restore=()=>this.releaseUIPress(node);
    node.on(Node.EventType.TOUCH_START,(e:EventTouch)=>{
      if(this.busy)return;origin=this.localPoint(e);cancelled=false;
      this.beginUIPress(node);
    });
    node.on(Node.EventType.TOUCH_MOVE,(e:EventTouch)=>{if(origin&&Vec3.distance(origin,this.localPoint(e))>12){cancelled=true;restore();}});
    node.on(Node.EventType.TOUCH_CANCEL,()=>{origin=null;cancelled=true;restore();});
    node.on(Node.EventType.TOUCH_END,(e:EventTouch)=>{
      const accepted=!cancelled&&(!origin||Vec3.distance(origin,this.localPoint(e))<=12);origin=null;restore();
      if(!accepted||this.busy)return;
      if(this.uiEffects){
        const p=this.localPoint(e),pulse=this.ellipse('Tap feedback',p.x,-p.y,23,23,'#bfa36c24',this.uiEffects);
        this.scheduleOnce(()=>{if(pulse.isValid){pulse.removeFromParent();pulse.destroy();}},.16);
      }
      action(e);
    });
  }
  private beginUIPress(node:Node) {
    const old=this.uiPresses.get(node);if(old){node.setPosition(old.position);node.setScale(old.scale);old.wash.removeFromParent();old.wash.destroy();}
    const size=node.getComponent(UITransform)!.contentSize;
    const baked=this.screen==='home'&&node.parent===this.page&&!node.children.length;
    const wash=this.box('Press feedback',0,0,size.width,size.height,node);
    if(baked){
      const mask=wash.addComponent(Mask);mask.type=Mask.Type.GRAPHICS_STENCIL;
      const g=wash.getComponent(Graphics)||wash.addComponent(Graphics);g.roundRect(0,-size.height,size.width,size.height,14);g.fill();
      this.image('pencil-home-page',-node.position.x,node.position.y,720,1280,wash);
    }
    this.rect('Press tint',0,0,size.width,size.height,'#bfa36c26',wash,Math.min(18,size.height/2));
    this.uiPresses.set(node,{position:node.position.clone(),scale:node.scale.clone(),wash,held:true,time:0});
    this.drawUIPress(node,this.uiPresses.get(node)!,this.save.reduced?1:.96);
  }
  private releaseUIPress(node:Node) {const press=this.uiPresses.get(node);if(press&&press.held){press.held=false;press.time=0;}}
  private drawUIPress(node:Node,press:{position:Vec3;scale:Vec3},factor:number) {
    const t=node.getComponent(UITransform)!,size=t.contentSize,a=t.anchorPoint;
    node.setScale(press.scale.x*factor,press.scale.y*factor,press.scale.z);
    node.setPosition(press.position.x+size.width*(.5-a.x)*press.scale.x*(1-factor),press.position.y+size.height*(.5-a.y)*press.scale.y*(factor-1),press.position.z);
  }
  private title(eyebrow: string, title: string, subtitle = '') {
    this.text(eyebrow, 38, 108, 644, 32, 18, MUTED);
    this.text(title, 38, 144, 644, 60, 36);
    if (subtitle) this.text(subtitle, 38, 207, 644, 60, 21, MUTED);
  }
  private toast(message: string) {
    this.accessibility?.announce(message);
    this.clear(this.notices);
    const id = ++this.toastGeneration;
    const y=88,h=72;
    this.rect('Toast', 40, y, 640, h, '#594d3ff2', this.notices);
    this.text(wrapText(message,582,24), 66, y+4, 588, h-8, 22, PAPER, this.notices, true);
    this.scheduleOnce(() => { if (this.toastGeneration === id) this.clear(this.notices); }, 2.8);
  }
  private navigate(page: Page) {
    if (this.busy) return;
    if (page === 'match') { this.matchIntro(); return; }
    if (page === 'orderArrival') page='craft';
    if(page==='craft'&&['home','orders','album','storyMap','memories','journal','decor','contest'].includes(this.screen))this.craftFrom=this.screen;
    this.clear(this.notices);this.toastGeneration++;
    if(page==='craft'&&this.migrateDraftCharm())this.persist();
    this.clearCraftFlights();if(this.coinEffects)this.clear(this.coinEffects);this.craftToolsOpen=false;
    if(this.gatherEffects)this.clear(this.gatherEffects);
    if (page === 'orderArrival') this.orderGuide = true;
    if (page === 'orders') {this.ordersPage=0;this.tickSales();}
    if(this.save.firstSteps?.craft&&salesProgress(this.save)===1&&['craft','orderArrival'].includes(page)){this.save=rules.recordFirstStep(this.save,'secondOrder');this.persist();}
    this.closeModal(); this.screen = page; this.slot = -1; this.craftTap=null; this.selected = -1; this.hint = []; this.render();
  }
  private render() {
    const flowing=new Map(Array.from(this.craftFlows,([node,flow])=>[node.parent?.name+'/'+node.name,flow]));
    const oldSlots=new Map(this.slotNodes.map(node=>{const t=node.getComponent(UITransform)!.contentSize;return [node.name,{x:node.position.x+t.width/2,y:node.position.y-t.height/2}];}));
    this.craftFlows.clear();
    if(this.guideNode){if(this.guideNode.parent)this.guideNode.removeFromParent();this.guideNode.destroy();this.guideNode=null;}
    this.cancelMusicTap();
    this.craftFlights.forEach((flight,index)=>{if(!['craft','contestCraft'].includes(this.screen)||this.save.reduced||this.workingDraft[index]!==flight.type)this.clearCraftFlight(index);});
    this.layoutCounts.clear(); this.layoutKeys.clear();
    this.clear(this.page);
    this.trimTextures();
    this.boardNodes = []; this.slotNodes = [];
    this.rect('Paper', 0, 0, 720, 1280, PAPER);
    const painted=['cover','home','orders','craft','contestCraft','orderArrival','album','storyMap','memories','packing'].includes(this.screen);
    if(!painted)for(let y=0;y<1280;y+=720*112/680)this.image('pencil-paper',0,y,720,720*112/680);
    if(['delivery','dialogue'].includes(this.screen))this.image('pencil-frame',0,0,720,1280);
    if(this.screen==='packing'){
      this.rect('Packing border',24,24,672,1232,'#00000000',this.page,2,'#b49673');
      this.rect('Packing border lining',30,30,660,1220,'#00000000',this.page,2,'#d8c6ad');
    }
    // Subtle stationary paper grain, generated once per page instead of every frame.
    if(painted)layoutKey(this.screen,0,0,720,1280,this.layoutCounts);
    if(!painted){
    const grain = this.box('Paper fibres', 0, 0, 720, 1280).addComponent(Graphics);
    grain.strokeColor = color('#b6a17b14'); grain.lineWidth = 1;
    for (let i=0;i<180;i++) { const x=(i*173)%720,y=(i*97)%1280; grain.moveTo(x,-y); grain.lineTo(x+3,-y-1); } grain.stroke();
    }
    if (!['cover','home','orders','delivery','dialogue','memories','packing','storyMap','craft','contestCraft','orderArrival','album'].includes(this.screen)) this.chrome();
    switch (this.screen) {
      case 'cover': this.cover(); break;
      case 'home': this.home(); break;
      case 'orders': this.orders(); break;
      case 'orderArrival': this.orderArrival(); break;
      case 'craft': this.craft(); break;
      case 'match': this.match(); break;
      case 'decor': this.decor(); break;
      case 'album': this.album(); break;
      case 'journal': this.journal(); break;
      case 'contest': this.contest(); break;
      case 'contestCraft': this.craft(); break;
      case 'delivery': this.delivery(); break;
      case 'dialogue': this.storyText(); break;
      case 'memories': this.memories(); break;
      case 'packing': this.packing(); break;
      case 'storyMap': this.storyMap(); break;
    }
    this.layoutKeys.forEach((key,node) => {
      const source=this.layouts.get(key)?.getComponent(AtelierLayout), drawing=node.getComponent(Graphics);
      if(source && drawing && source.drawing !== source.originalDrawing) source.redraw(drawing);
      const override=this.layoutData[key]?.drawing;
      if(override&&drawing){const layout=new AtelierLayout();layout.drawing=override;layout.redraw(drawing);}
    });
    this.slotNodes.forEach(slot=>slot.children.forEach(child=>{
      if(this.save.reduced||!(/^(bead-|charm-)/.test(child.name)||child.name==='Bead contact shadow'))return;
      const previous=flowing.get(slot.name+'/'+child.name),old=oldSlots.get(slot.name),t=slot.getComponent(UITransform)!.contentSize,dx=old?old.x-slot.position.x-t.width/2:0,dy=old?old.y-slot.position.y+t.height/2:0;
      if(!previous&&Math.abs(dx)+Math.abs(dy)<.01)return;
      const flow={rest:child.position.clone(),x:(previous?.x||0)+dx,y:(previous?.y||0)+dy,vx:previous?.vx||0,vy:previous?.vy||0,tx:previous?.tx||0,ty:previous?.ty||0};this.craftFlows.set(child,flow);
      child.setPosition(flow.rest.x+flow.x,flow.rest.y+flow.y,flow.rest.z);
    }));
    this.firstGuide();
  }
  private guide(target:Node|undefined,message:string) {
    if(!target||this.modal)return;
    let x=target.position.x,y=-target.position.y;
    const t=target.getComponent(UITransform)!,size=t.contentSize;
    if(t.getBoundingBoxToWorld){
      const bounds=t.getBoundingBoxToWorld(),point=this.overlay.getComponent(UITransform)!.convertToNodeSpaceAR(new Vec3(bounds.x,bounds.y+bounds.height));x=point.x;y=-point.y;
    }
    const stage=this.container('First steps guide',this.overlay);this.guideNode=stage;
    this.rect('Guide outline',x-5,y-5,size.width+10,size.height+10,'#00000000',stage,16,'#a16d2c');
    const top=this.screen==='craft'&&target.name.startsWith('Bead material ')?700:this.screen==='match'?1206:y>650?Math.max(180,y-76):Math.min(1050,y+size.height+12);
    this.rect('Guide note',70,top,580,60,'#fff5dcf5',stage,14,'#c49c58');this.text(message,85,top+4,550,52,22,INK,stage,true);
    this.accessibility?.text(message,false);
  }
  private firstGuide() {
    if(this.modal)return;
    const find=(name:string)=>this.page.children.find(n=>n.name===name),steps=this.save.firstSteps||{};

    if(this.screen==='match'&&this.session?.level===1&&this.session.moves===rules.levelConfig(1).moves)this.hint=rules.findMove(this.session.board)||[];
    if(this.screen==='craft'&&!this.save.commerce.works.length){
      if(this.workingDraft.every(t=>t===null)){
        const offset=this.craftScroll[this.craftCategory],type=categoryMaterials(this.craftCategory,false,this.save).find((i,cell)=>craftMaterialStock(this.save,i)>0&&Math.floor(cell/4)*MATERIAL_STEP>=offset&&Math.floor(cell/4)*MATERIAL_STEP+94<=offset+294);
        this.guide(find('Material viewport')?.getChildByName('Material content')?.getChildByName('Bead material '+type),(this.save.firstWorkFree||this.availableMaterials)?'点珠材放入 · 长按拖动':'先去采珠，获得材料后就能开始。');
      }
      else if(this.slot<0&&!this.craftToolsOpen)this.guide(find('Button: 完成制作'),'搭配好后点完成制作');
    }
    if(this.screen==='orders'&&this.save.commerce.works.length===1&&this.save.commerce.works[0].status==='ready')this.guide(find('Button: 上架橱窗 · '+this.save.commerce.works[0].id),'上架出售');
    if(this.screen==='decor'&&this.save.renovation.cleared.length<3){const spot=CLEAN_SPOTS.find(s=>!this.save.renovation.cleared.includes(s.id));if(spot)this.guide(find('Clean '+spot.id),'先收好三处杂物，再擦窗、扫灰。打扫免费。');}
  }
  private get availableMaterials() { return MATERIALS.reduce((sum,_,i)=>sum+materialStock(this.save,i),0); }
  private chrome() {
    const names = { home:'珠光小店', orders:'售珠橱窗', craft:'手串工坊', match:'珠材花园', decor:'小店焕新', album:'作品图鉴', journal:'我们的故事', contest:'参加比赛', contestCraft:'参赛手作',storyMap:'我们的故事' };
    if(this.screen==='match'){
      this.rect('Immersive header',0,0,720,84,PAPER,this.page,0);
      this.button('暂停',24,16,100,50,()=>this.pauseMatch());
      this.text('珠材花园',218,18,284,48,30,INK,this.page,true);
      this.button('♪',620,16,76,50,()=>this.musicDialog());return;
    }
    const home=this.screen==='home';
    this.accessibility?.text('珠材 '+this.availableMaterials+'，金币 '+this.save.coins+'，体力 '+this.save.energy,false);
    if(home){
      this.hitButton('珠 '+rules.total(this.save.inventory),111,145,155,50,()=>this.inventory());
      this.hitButton('♥ '+this.save.energy,459,145,153,50,()=>this.info('体力','每 3 分钟恢复一点，上限 10。\n采珠消耗 1 点；手作、装修与阅读不耗体力。'));
      this.hitButton('⚙',40,210,75,90,()=>this.settings());
    }else{
      this.rect('Shared header',0,0,720,84,PAPER,this.page,0);
      this.button('‹',24,16,44,50,()=>this.navigate('home'));
      this.text(names[this.screen],76,18,162,48,26).isBold=true;
      this.hitButton('珠 '+rules.total(this.save.inventory),248,16,112,52,()=>this.inventory());
      this.hitButton('♥ '+this.save.energy,484,16,112,52,()=>this.info('体力','每 3 分钟恢复一点，上限 10。\n采珠消耗 1 点；手作、装修与阅读不耗体力。'));
      this.image('icon-settings',604,19,42,42);this.hitButton('⚙',600,16,48,52,()=>this.settings());
    }
    ['beads','coins','energy'].forEach((kind,i)=>{
      const x=home?[112,286,459][i]:248+i*118,y=home?145:18,w=home?156:112,h=home?54:44;
      const pill=this.box('Resource '+kind,x,y,w,h);
      this.image('pencil-resource-'+kind,0,0,w,h,pill);
      this.text(String([this.availableMaterials,this.save.coins,this.save.energy][i]),w*.35,0,w*.56,h,home?32:23,INK,pill,true);
      if(kind==='coins'){
        const explain=()=>this.info('金币','出售作品、完成委托与签到可以获得金币，用来装修小店。');
        this.bindTap(pill,()=>{this.play();explain();});this.accessibleButton('金币 '+this.save.coins,explain);
      }
    });
    const music=this.screen==='home'?this.box('Music shortcut',610,210,78,95):this.rect('Music shortcut',647,16,53,52,'#eee5d2',this.page,14,'#d9cab0');
    if(!home){music.getComponent(Graphics)?.clear();this.image('icon-music',6,5,41,41,music);}
    this.bindTap(music,()=>{if(!this.modal){this.play();this.headerMusicTap();}});
    this.accessibleButton('下一首背景音乐',()=>this.toast('正在播放 · '+this.nextMusic()));
    this.accessibleButton('调整背景音乐音量',()=>this.musicDialog());
    if (this.screen === 'match') return;
    this.navigation();
  }
  private navigation() {
    const y=1140,h=140;
    this.image('pencil-navigation',0,y,720,h).name='Navigation';
    (['home','orders','craft','decor','album'] as Page[]).forEach((p,i) => {
      const labels=['小店','售珠','手作','装修','图鉴'], icons=['home','orders','craft','chair','album'];
      const n=this.box('Navigate '+p,i*144,y,144,h);
      if(this.screen===p){const frame=this.rect('Selected navigation',12,7,120,126,'#e5e8d3',n,20,'#8b9b7b'),g=frame.getComponent(Graphics)!;g.lineWidth=3;g.strokeColor=color('#fff9e9');g.roundRect(5,-121,110,116,16);g.stroke();}
      this.image('icon-'+icons[i],31,14,82,76,n);
      this.text(labels[i],0,89,144,43,28,INK,n,true);
      this.bindTap(n,()=>{this.play();this.navigate(p);});
      this.accessibleButton(labels[i],()=>this.navigate(p));
    });
  }
  private cover() {
    this.image('pencil-cover',0,0,720,1280);
    this.accessibility?.text('AH HE’S LITTLE ATELIER。珠光小店物语。一间小店，两代人的手作时光。与奶奶一起，把日子慢慢串成光。消除采珠，手串定制，小店经营。',false);
    // The supplied cover includes the button artwork; keep its native hit area and accessible action live.
    const open=()=>{
      this.save.firstWorkFree=!this.save.started&&!this.save.completed.length&&!this.save.commerce.works.length&&!this.save.firstSteps?.firstGather&&!this.availableMaterials;
      this.save.started=true;this.persist();this.navigate('home');if(this.save.firstWorkFree)this.firstOrder();
    };
    const button=this.box('Button: 打开小店  →',183,1042,354,84);
    this.bindTap(button,(e:EventTouch)=>{e.propagationStopped=true;if(this.busy)return;this.play();open();});
    this.accessibleButton('打开小店  →',open);
  }
  private firstOrder() {
    this.dialog('welcome-diy','从一颗珠子，开始自己的作品');
    this.text('第一件作品的材料免费。\n选你喜欢的珠子和饰品，随心搭配。\n\n保存作品后，就可以玩三消收集珠材。',105,350,510,260,32,INK,this.overlay,true);
    this.button('自由做一条',130,756,460,66,()=>this.leaveWelcome(),this.overlay,true);
  }

  private leaveWelcome() {
    if(this.busy)return;
    this.save=rules.recordFirstStep(this.save,'craft');
    this.persist();
    this.navigate('craft');
  }

  private get repeatOrder() { return this.save.completed.length===ORDERS.length; }
  private currentOrder() { return rules.currentOrder(this.save); }
  private home() {
    this.image('pencil-home-page',0,0,720,1280);
    this.accessibility?.text('奶奶的珠宝小店。一颗珠子，一段新生活。',false);
    this.chrome();
    const daily=dailyStatus(this.save);this.dailyCalendarDay=daily.today;
    this.hitButton(daily.canClaim?'每日签到':'今日已签到',590,311,103,104,()=>this.dailyDialog());
    if(daily.canClaim)this.ellipse('Daily reward dot',672,323,6,6,'#b97665');
    const chapter=CHAPTERS[Math.min(2,Math.floor(salesProgress(this.save)/2))];
    const works=this.save.commerce.works,ready=works.filter(w=>w.status==='ready').length,listing=works.filter(w=>w.status==='listing').length,sold=works.filter(w=>w.status==='sold').length;
    this.accessibility?.text(works.length?'待上架 '+ready+' 件 · 在售 '+listing+' 件 · 已售 '+sold+' 件':'第一件作品，等你来设计',false);
    this.hitButton('查看售珠橱窗',73,730,278,114,()=>this.navigate('orders'));
    this.hitButton('作品展示',369,730,278,114,()=>this.navigate('album'));
    this.hitButton('自由 DIY',73,862,278,114,()=>this.navigate('craft'));
    this.hitButton('消除采珠',369,862,278,114,()=>this.matchIntro(true));

    const pending=pendingStory(this.save);
    const storyLabel=seaVisitReady(this.save)?'小满回来了 · 看旅行留影':this.save.orderId==='sea'&&!this.save.completed.includes('sea')?'听听她的故事 · 小满的第一次旅行':pending?'继续剧情 · '+pending.title:'翻阅我们的故事';
    const storyAction=()=>seaVisitReady(this.save)?this.seaVisit():this.save.orderId==='sea'&&!this.save.completed.includes('sea')?this.seaChat():pending?this.startStory(STORIES.indexOf(pending)):this.navigate('journal');
    this.text('继续剧情 ▶',206,1021,193,45,33,'#fff8e4',this.page,true);
    const story=this.box('Story invitation',194,1010,217,92);
    this.bindTap(story,storyAction);this.accessibleButton(storyLabel,storyAction);
    this.hitButton('故事与手账',69,1010,115,123,()=>this.storyJournal());
    if(this.save.customers?.active)this.ellipse('Customer available dot',515,1020,6,6,SAGE);
    this.hitButton('顾客定制',428,1010,105,123,()=>this.customerDialog());
    this.hitButton('参加比赛',545,1010,105,123,()=>this.navigate('contest'));
  }
  private storyJournal() {
    this.dialog('story-journal','故事与手账');
    this.emptyArt('journal',291,355,138,this.overlay);
    this.text('一间小店，两代人的手作时光。\n故事进度与日常记录，都收在这里。',105,517,510,113,27,INK,this.overlay,true);
    this.button('故事解锁',130,697,460,72,()=>this.navigate('storyMap'),this.overlay,true);
    this.button('手账',130,804,460,72,()=>this.navigate('journal'),this.overlay);
    this.button('回到小店',130,945,460,54,()=>this.closeModal(),this.overlay);
  }
  private dailyDialog() {
    const status=dailyStatus(this.save);
    this.dialog('daily','每日签到 · 小店的心意');
    // Keep the reference's proportions; all rewards and claim states are native nodes.
    this.clear(this.overlay);this.accessibility?.clear(true);
    const shade=this.rect('Modal backdrop',0,0,720,1280,'#403a2c9e',this.overlay,0);shade.addComponent(BlockInputEvents);
    const panel=this.box('Daily floral panel',18,180,684.32,916.5,this.overlay);
    this.image('daily-panel',0,0,684.32,916.5,panel);
    const scale=.47,px=(x:number)=>(x-24)*scale,py=(y:number)=>(y-390)*scale;
    const label=(value:string,x:number,y:number,w:number,h:number,size:number,fill=INK)=>this.text(value,px(x),py(y),w*scale,h*scale,size*scale,fill,panel,true);
    label('每日签到',510,443,505,124,92,'#fff4d7');
    label('小店的心意',600,593,320,66,43,'#69745f');
    label(status.canClaim?'今天也来小店坐坐，收一份小心意。':'今日心意已收好，明天再来。',320,679,890,66,38,'#69745f');
    label(status.canClaim?'今日可领第 '+status.day+' 天奖励':'已连续签到 '+status.streak+' 天',360,749,810,57,35);
    DAILY_REWARDS.forEach((reward,i)=>{
      const day=i+1,last=i===6,x=last?189:182+(i%3)*393,y=last?1644:835+Math.floor(i/3)*406,w=last?1143:373,h=last?295:383;
      const received=day<=status.completed,current=day===status.day&&status.canClaim;
      const card=this.box('Daily day '+day,px(x),py(y),w*scale,h*scale,panel);
      this.image(last?'daily-seventh':current?'daily-current':'daily-card',0,0,w*scale,h*scale,card);
      if(current&&!last){
        this.rect('Today outline',0,0,w*scale,h*scale,'#00000000',card,17,'#d7b778');
        this.rect('Today badge',31*scale,282*scale,312*scale,73*scale,'#c7a15a',card,20);
      }
      if(last&&current)this.rect('Today outline',0,0,w*scale,h*scale,'#00000000',card,18,'#c7a566');
      this.text(last?'第七天 · 满满心意':'第 '+day+' 天',(last?335:32)*scale,(last?26:27)*scale,(last?650:309)*scale,65*scale,42*scale,INK,card,true);
      this.text(reward.coins+' 金币',(last?444:20)*scale,(last?115:196)*scale,(last?207:160)*scale,54*scale,35*scale,current?'#ad8146':'#69745f',card,true);
      this.text(reward.energy+' 体力',(last?724:201)*scale,(last?115:196)*scale,(last?207:160)*scale,54*scale,35*scale,'#4f5948',card,true);
      if(received)this.rect('Claimed badge',(last?367:31)*scale,(last?187:282)*scale,(last?403:312)*scale,73*scale,'#dce5d1',card,20);
      this.text(received?'已领取':current?'今日奖励':'待签到',(last?367:31)*scale,(last?187:282)*scale,(last?403:312)*scale,73*scale,35*scale,current?'#fff9e5':'#56634d',card,true);
    });
    label('北京时间每日 00:00 更新 · 七日循环',330,1997,860,51,29,'#a47a61');
    label('漏签后从第 1 天开始 · 满额体力每点折合 '+ENERGY_EXCHANGE+' 金币',277,2053,970,51,29,'#a47a61');
    const claim=status.canClaim?'领取今日奖励':'今日已领取';
    const claimNode=this.box('Button: '+claim,px(318),py(2135),884*scale,151*scale,panel);
    if(!status.canClaim)this.rect('Disabled claim',4,4,884*scale-8,151*scale-8,'#e6e2d39a',claimNode,35);
    this.text(claim+(status.canClaim?'  ›':''),12,0,884*scale-24,151*scale,52*scale,'#fff8df',claimNode,true);
    if(status.canClaim)this.bindTap(claimNode,()=>{if(!this.busy){this.play();this.collectDaily();}});
    this.accessibleButton(claim,()=>this.collectDaily(),panel,status.canClaim);
    const close=this.box('Button: ×',px(1284),py(474),151*scale,151*scale,panel);
    this.bindTap(close,()=>this.dismiss());this.accessibleButton('×',()=>this.dismiss(),panel);
  }
  private collectDaily() {
    const now=Date.now(),before=this.save,refreshed=rules.refreshEnergy(this.save,now);
    const next=claimDaily(refreshed,now);
    if(!next){this.dailyDialog();return;}
    this.save=next;this.persist();
    if(this.storageFailed){this.save=before;this.dailyDialog();return this.toast('未能保存签到记录，请检查存储空间后重试。');}
    this.closeModal();this.render();this.dailyDialog();this.play('success');
    const reward=dailyStatus(refreshed,now).reward,overflow=Math.max(0,refreshed.energy+reward.energy-10);
    this.toast('签到成功 · +'+(next.coins-refreshed.coins)+' 金币'+(overflow?'（满额体力折合 '+overflow*ENERGY_EXCHANGE+' 金币）':'')+(next.energy>refreshed.energy?' · +'+(next.energy-refreshed.energy)+' 体力':'')+' · 连续 '+next.daily.streak+' 天');
  }
  private orders() {
    this.image('showcase-background',0,84,720,1056);this.chrome();
    const paintedButton=(name:string,x:number,y:number,w:number,h:number,art:string,action:()=>void,primary=false)=>{
      const node=this.box('Button: '+name,x,y,w,h);
      if(art)this.image(art,0,0,w,h,node);
      this.text(name,12,0,w-24,h,25,primary?'#fff9eb':INK,node,true);
      this.bindTap(node,()=>{if(!this.busy){this.play();action();}});this.accessibleButton(name,action);return node;
    };
    this.text('MY LITTLE SHOWCASE',82,112,382,32,18,MUTED);
    this.text('让喜欢，遇见喜欢的人',48,157,620,57,36,INK);
    this.text('采珠 → 手作 → 上架',78,221,this.salesTab==='sold'?340:560,35,22,SAGE);
    paintedButton('顾客定制',480,111,188,45,'',()=>this.customerDialog(),true);
    ['ready','listing','sold'].forEach((tab,i)=>{
      const names={ready:'待上架',listing:'在售',sold:'已售'},count=this.save.commerce.works.filter(w=>w.status===tab).length;
      paintedButton(names[tab]+' '+count,44+i*216,278,204,54,this.salesTab===tab?'showcase-tab-active':'showcase-tab',()=>{this.salesTab=tab;this.ordersPage=0;this.render();},this.salesTab===tab);
    });
    const works=this.save.commerce.works.filter(w=>w.status===this.salesTab).slice().reverse().sort((a,b)=>this.salesTab==='sold'?Number(a.claimed!==false)-Number(b.claimed!==false):0),pages=Math.max(1,Math.ceil(works.length/3));
    const due=this.save.commerce.works.filter(w=>w.status==='sold'&&w.claimed===false);
    if(this.salesTab==='sold'&&due.length)this.button('全部收款 · '+due.length+' 件',446,221,222,43,()=>this.collectReceipts(),this.page,true);
    this.ordersPage=Math.max(0,Math.min(this.ordersPage,pages-1));
    if(!works.length){
      this.text(this.salesTab==='ready'?'先做一条，属于你的手串':this.salesTab==='listing'?'橱窗正等着你的作品':'第一位顾客，也许就在下一刻',75,684,570,65,31,INK,this.page,true);
      this.text(this.salesTab==='ready'?'采到什么，就搭配什么。\n种类和颗数自由决定，保存后就能上架。':this.salesTab==='listing'?'在「待上架」选择作品，设好售价放入橱窗。':'上架后顾客会来选购，售出后在这里点击收钱。',90,755,540,93,25,MUTED,this.page,true);
      const diy=paintedButton('去自由 DIY',109,851,459,90,'showcase-diy',()=>this.navigate('craft'),true);
      const diyLabel=diy.children.find(n=>n.getComponent(Label))!.getComponent(Label)!;diyLabel.string='去自由 DIY ›';diyLabel.node.setPosition(diyLabel.node.position.x+20,diyLabel.node.position.y);
      paintedButton('去三消采珠',152,962,407,62,'showcase-gather',()=>this.matchIntro());
    }
    works.slice(this.ordersPage*3,this.ordersPage*3+3).forEach((work,i)=>{
      const y=356+i*221,n=this.rect('Sale work '+work.id,40,y,640,204,'#fffaf0e8',this.page,20,'#d8c7ae');
      this.bracelet(work.beads,100,89,62,n,work.beadSize,work.beadSizes,work.charm,work.beadFacings);
      this.text(wrapText(work.name,418,26),193,9,426,65,24,INK,n);
      this.text((work.beads.length+(charmType(work.charm)>=0?1:0))+' 件串珠与饰品',193,77,426,29,20,MUTED,n);
      const status=this.text(work.status==='ready'?'建议售价 '+suggestedPrice(work.beads)+' 金':work.status==='listing'?'售价 '+work.price+' 金 · 约 '+Math.max(1,Math.ceil((work.sellAt-Date.now())/1000))+' 秒售出':work.buyer+(work.commission?' 定制已交付 · ':' 已购 · ')+work.price+(work.claimed===false?' 金待收款':' 金已收款'),193,109,426,31,20,SAGE,n);
      if(work.status==='listing')status.node.name='Sale countdown '+work.id;
      if(work.status==='ready')this.button('上架橱窗 · '+work.id,255,y+146,257,43,()=>this.listingDialog(work.id),this.page,true);
      if(work.status==='listing')this.button('下架作品 · '+work.id,255,y+146,257,43,()=>{this.tickSales();const next=withdrawWork(this.save,work.id);if(!next){this.render();return;}this.save=next;this.salesTab='ready';this.ordersPage=0;this.persist();this.render();},this.page);
      this.hitButton('欣赏作品 · '+work.id,52,y+18,176,173,()=>this.freeWorkPreview(work.id));
      this.button('改名 · '+work.id,531,y+146,127,43,()=>this.renameWorkDialog(work.id),this.page);
      if(work.status==='sold'&&work.claimed===false)this.button('收钱 · '+work.id,255,y+146,257,43,()=>this.collectReceipt(work.id,383,y+167),this.page,true);
      if(work.status==='sold'&&work.claimed!==false)this.text('已收款 · 谢谢你的喜欢',249,y+151,270,35,20,MUTED);
    });
    if(pages>1){
      this.button('← 前页',58,1045,154,56,()=>{this.ordersPage--;this.render();},this.page,false,this.ordersPage>0);
      this.text((this.ordersPage+1)+' / '+pages,236,1053,248,40,23,MUTED,this.page,true);
      this.button('后页 →',508,1045,154,56,()=>{this.ordersPage++;this.render();},this.page,false,this.ordersPage<pages-1);
    }
  }
  private customerDialog() {
    const active=this.save.customers?.active,style=CUSTOM_STYLES.find(item=>item.id===active?.style);
    if(!active||!style){
      this.dialog('customer','等一位有缘的顾客');
      this.emptyArt('customer',280,363,160,this.overlay);
      this.text('顾客会在小店营业时随机来访。\n每次带来一种手串风格心愿，接单后可慢慢制作。',106,560,508,134,26,INK,this.overlay,true);
      this.text('已完成 '+this.save.commerce.works.filter(work=>work.commission).length+' 份定制\n自由 DIY、橱窗售卖照常进行。',106,731,508,84,23,SAGE,this.overlay,true);
      this.button('先去自由 DIY',130,899,460,64,()=>this.navigate('craft'),this.overlay,true);return;
    }
    this.dialog('customer','一份手作心愿');
    this.customerSpeech(active.buyer,style.wish,344);
    this.text(style.name,105,578,510,46,31,SAGE,this.overlay,true);
    this.text(style.rule+'\n本单报酬 '+style.reward+' 金币 · +12 口碑',104,637,512,90,24,INK,this.overlay,true);
    const fit=customerFit(style.id,this.save.draft,this.save.charm);
    this.text(active.status==='accepted'?'当前草稿：'+fit.total+' 件 · 风格珠材 '+fit.matching+'/'+fit.required+' 件\n'+(fit.ok?'已符合要求，完成制作后可保存并交付。':'按风格自由搭配，满足要求即可交付。'):'接受后自由选珠搭配，没有交付时限。',104,738,512,70,22,SAGE,this.overlay,true);
    if(active.status==='offered'){
      this.button('接受定制',130,836,460,64,()=>{if(this.commitCustomer(acceptCustomer(this.save,active.id))){this.navigate('craft');this.toast('已接单：'+style.name+'，可以慢慢搭配。');}},this.overlay,true);
      this.button('婉拒这位顾客',130,965,460,52,()=>{if(this.commitCustomer(declineCustomer(this.save,active.id))){this.closeModal();this.render();this.toast('顾客道别了，稍后会有新的来客。');}},this.overlay);
    }else{
      this.button('去制作定制',130,836,460,60,()=>this.navigate('craft'),this.overlay,true);
      this.button('挑选已有作品',130,912,460,52,()=>this.customerWorks(),this.overlay);
      this.button('取消这份定制',196,986,328,42,()=>{
        this.dialog('customer-cancel','暂时放下这份心愿？');
        this.text('取消后，草稿、成品和库存都会保留。\n稍后会有另一位顾客带来新的心愿。',105,443,510,160,28,INK,this.overlay,true);
        this.button('继续这份定制',130,755,460,62,()=>this.customerDialog(),this.overlay,true);
        this.button('确认取消定制',130,855,460,62,()=>{if(this.commitCustomer(declineCustomer(this.save,active.id))){this.closeModal();this.render();}},this.overlay);
      },this.overlay);
    }
  }
  private customerSpeech(buyer:string,line:string,y:number,compact=false) {
    const id=({'林阿姨':'lin','花店小满':'xiaoman','许老师':'teacher','隔壁邻居':'neighbor'} as Record<string,string>)[buyer]||'neighbor';
    const size=compact?102:128;
    this.ellipse('Customer portrait paper',170,y+size/2,size/2+4,size/2+4,'#e9dfcd',this.overlay);
    this.image('pencil-customer-'+id,170-size/2,y,size,size,this.overlay).name='Customer portrait '+id;
    this.text(buyer,compact?246:260,y-4,compact?350:340,39,25,SAGE,this.overlay);
    const x=compact?246:260,top=y+43,w=compact?370:356,h=compact?94:145;
    this.rect('Customer speech bubble',x,top,w,h,'#f4eddf',this.overlay,18);
    const tail=this.box('Customer speech tail',x-18,top+21,18,22,this.overlay).addComponent(Graphics);
    tail.fillColor=color('#f4eddf');tail.moveTo(18,0);tail.lineTo(0,-10);tail.lineTo(18,-22);tail.close();tail.fill();
    this.text(line,x+18,top+8,w-36,h-16,compact?21:23,INK,this.overlay);
  }
  private customerWorks(page=0) {
    const active=this.save.customers?.active;if(active?.status!=='accepted')return this.customerDialog();
    const works=this.save.commerce.works.filter(work=>work.status==='ready').slice().reverse(),pages=Math.max(1,Math.ceil(works.length/3));
    page=Math.max(0,Math.min(pages-1,page));this.dialog('customer-works','挑一份手作，回应心愿');
    const style=CUSTOM_STYLES.find(item=>item.id===active.style)!;
    this.text(style.name+' · '+style.rule,102,341,516,71,23,SAGE,this.overlay,true);
    if(!works.length)this.text('还没有待上架的作品。\n先做一条喜欢的手串吧。',110,515,500,126,28,INK,this.overlay,true);
    works.slice(page*3,page*3+3).forEach((work,i)=>{
      const y=434+i*151,fit=customerFit(active.style,work.beads,work.charm);
      this.rect('Custom work '+work.id,100,y,520,140,'#fffaf0',this.overlay,16,'#d8c7ae');
      this.bracelet(work.beads,174,y+68,48,this.overlay,work.beadSize,work.beadSizes,work.charm,work.beadFacings);
      this.text(work.name,246,y+10,348,35,24,INK,this.overlay);
      this.text(fit.ok?'符合风格 · 可交付':fit.total+' 件 · 风格 '+fit.matching+'/'+fit.required,246,y+48,348,33,20,fit.ok?SAGE:MUTED,this.overlay);
      this.button('选这件 · '+work.id,354,y+88,230,38,()=>this.customerConfirm(work.id),this.overlay,fit.ok,fit.ok);
    });
    const footer=works.length?444+Math.min(3,works.length-page*3)*151:670;
    if(pages>1){this.button('上一批',105,footer,135,44,()=>this.customerWorks(page-1),this.overlay,false,page>0);this.text((page+1)+' / '+pages,253,footer+4,214,38,22,MUTED,this.overlay,true);this.button('下一批',480,footer,135,44,()=>this.customerWorks(page+1),this.overlay,false,page<pages-1);}
    this.button('返回定制心愿',130,footer+(pages>1?74:0),460,52,()=>this.customerDialog(),this.overlay);
  }
  private customerConfirm(id:number) {
    const active=this.save.customers?.active,work=this.save.commerce.works.find(work=>work.id===id),style=CUSTOM_STYLES.find(item=>item.id===active?.style);
    if(active?.status!=='accepted'||!work||work.status!=='ready'||!style)return;
    if(!customerFit(style.id,work.beads,work.charm).ok){this.customerDialog();return this.toast('这件作品尚不符合定制风格。');}
    this.dialog('customer-confirm','把心愿交到顾客手中');
    this.bracelet(work.beads,360,502,133,this.overlay,work.beadSize,work.beadSizes,work.charm,work.beadFacings);
    this.text(work.name,105,682,510,47,30,INK,this.overlay,true);
    this.text(active.buyer+' · '+style.name+'\n交付后收取 '+style.reward+' 金币，增加12口碑。\n作品会保存在已售记录和图鉴中。',105,755,510,121,24,SAGE,this.overlay,true);
    this.button('交付并收款',130,931,460,66,()=>{
      const next=deliverCustomer(this.save,active.id,id);if(!this.commitCustomer(next))return;
      this.salesTab='sold';this.navigate('orders');this.customerReceipt(next.commerce.works.find(work=>work.id===id));
    },this.overlay,true);
  }
  private customerReceipt(work:any) {
    const style=CUSTOM_STYLES.find(style=>style.id===work.commission.style)!;
    this.dialog('customer-receipt','这正是我想要的手串');
    this.bracelet(work.beads,360,500,130,this.overlay,work.beadSize,work.beadSizes,work.charm,work.beadFacings);
    this.customerSpeech(work.buyer,'谢谢你，把'+style.name+'串得这么好看。',661,true);
    this.text('定制已交付 · +'+style.reward+' 金币 · +12 口碑\n'+(this.repUpgrade||'成品与收款记录已保存'),105,822,510,81,25,SAGE,this.overlay,true);this.repUpgrade='';
    this.button('收好这份心意',130,951,460,64,()=>this.closeModal(),this.overlay,true);
    this.play('success');this.flySaleCoins(360,886);
  }

  private collectReceipt(id:number,x:number,y:number) {
    const before=this.save,next=collectSale(before,id);if(!next)return;
    this.save=next;this.persist();
    if(this.storageFailed){this.save=before;this.render();return this.toast('未能保存收款记录，请检查存储空间后重试。');}
    this.render();this.flySaleCoins(x,y);this.play('success');this.toast('收款成功 · +'+(next.coins-before.coins)+' 金币');
  }
  private collectReceipts() {
    const before=this.save,next=collectAllSales(before);if(!next)return;
    this.save=next;this.persist();
    if(this.storageFailed){this.save=before;this.render();return this.toast('未能保存收款记录，请检查存储空间后重试。');}
    this.render();this.flySaleCoins(555,242);this.play('success');this.toast('全部收款 · +'+(next.coins-before.coins)+' 金币');
  }
  private flySaleCoins(x:number,y:number) {
    if(this.save.reduced)return;
    if(!this.coinEffects)this.coinEffects=this.container('Coin receipts',this.page.parent||this.node);
    for(let i=0;i<7;i++){
      const n=this.box('Sale coin '+i,x-14,y-14,28,28,this.coinEffects);
      this.ellipse('Coin rim',14,14,12,12,'#d6a044',n,'#99702f');
      this.ellipse('Coin center',14,14,9,9,'#f9dc8a',n,'#edbf5a');
      this.rect('Coin glint',10,7,3,8,'#fff0b6',n,1);
      tween(n).delay(i*.045).to(.16,{position:new Vec3(x-14+(i-3)*13,40-y,0)},{easing:'quadOut'})
        .to(.48,{position:new Vec3(386,-29,0),scale:new Vec3(.55,.55,1)},{easing:'quadIn'})
        .call(()=>{n.removeFromParent();n.destroy();}).start();
    }
  }
  private listingDialog(id:number,price?:number) {
    const work=this.save.commerce.works.find(w=>w.id===id);if(!work||work.status!=='ready')return;
    const bounds=priceBounds(work.beads,this.save.rep);price=price===undefined?suggestedPrice(work.beads):Math.max(bounds.min,Math.min(bounds.max,price));
    this.dialog('listing','上架作品');
    this.text('为这份手作，等一位有缘人',112,315,496,30,22,MUTED,this.overlay,true);
    const preview=this.box('Listing work',0,0,0,0,this.overlay);
    this.bracelet(work.beads,0,0,119,preview,work.beadSize,work.beadSizes,work.charm,work.beadFacings);this.fitBracelet(preview,165,354,390,260);
    this.text(work.name,112,639,496,42,29,INK,this.overlay,true);
    this.text(work.beads.length+' 件珠材 · 建议 '+suggestedPrice(work.beads)+' 金币',112,684,496,30,21,MUTED,this.overlay,true);
    this.rect('Listing divider',112,733,496,1,'#d8c6ad',this.overlay,0);
    this.text('设置售价',112,752,496,32,23,SAGE,this.overlay,true);
    const priceLabel=this.text('',241,791,220,70,54,GOLD,this.overlay,true);priceLabel.node.name='Listing price';
    this.text('金币',468,817,65,34,21,MUTED,this.overlay);
    const duration=this.text('',112,1044,496,32,22,SAGE,this.overlay,true),slider=this.box('Listing price slider',120,873,480,48,this.overlay);
    const presets:{node:Node,label:Label,value:number}[]=[];
    let accessible:HTMLInputElement|null=null;
    const change=(value:number)=>{
      price=Math.round(Math.max(bounds.min,Math.min(bounds.max,value)));const percent=(price-bounds.min)/Math.max(1,bounds.max-bounds.min);
      priceLabel.string=String(price);duration.string='预计 '+Math.ceil(saleDuration(work.beads,price)/1000)+' 秒售出';
      this.clear(slider);this.rect('Price rail',14,20,452,6,'#e0d3bf',slider,3);this.rect('Price value',14,20,452*percent,6,SAGE,slider,3);this.ellipse('Price handle',14+452*percent,23,13,13,PAPER,slider,SAGE);
      presets.forEach(p=>{const active=price===p.value,g=p.node.getComponent(Graphics)!;g.clear();g.fillColor=color(active?SAGE:'#efe8dc');g.roundRect(0,-50,160,50,14);g.fill();p.label.color=color(active?PAPER:INK);});
      if(accessible){accessible.value=String(Math.round(percent*100));accessible.setAttribute('aria-valuetext',price+' 金币，预计 '+Math.ceil(saleDuration(work.beads,price)/1000)+' 秒售出');}
    };
    const slide=(e:EventTouch)=>change(bounds.min+(bounds.max-bounds.min)*Math.max(0,Math.min(1,(this.localPoint(e).x-slider.position.x-14)/452)));
    slider.on(Node.EventType.TOUCH_START,slide);slider.on(Node.EventType.TOUCH_MOVE,slide);slider.on(Node.EventType.TOUCH_END,slide);
    accessible=this.accessibility?.range?.('作品售价',Math.round((price-bounds.min)/Math.max(1,bounds.max-bounds.min)*100),value=>change(bounds.min+(bounds.max-bounds.min)*value/100))||null;
    const adjust=(name:string,glyph:string,x:number,amount:number)=>{
      const n=this.rect('Button: '+name,x,798,64,64,'#efe8dc',this.overlay,32);this.text(glyph,0,0,64,64,38,INK,n,true);
      const action=()=>change(price!+amount);this.bindTap(n,()=>{this.play();action();});this.accessibleButton(name,action,this.overlay);
    };adjust('降价 10','−',120,-10);adjust('加价 10','+',536,10);
    this.text(bounds.min+' 金',120,924,130,28,19,MUTED,this.overlay);
    this.text(bounds.max+' 金',470,924,130,28,19,MUTED,this.overlay,true);
    [['快卖',bounds.min],['建议价',suggestedPrice(work.beads)],['高价',bounds.max]].forEach(([name,value],i)=>{
      const n=this.rect('Button: '+name,112+i*168,974,160,50,'#efe8dc',this.overlay,14),label=this.text(name as string,0,0,160,50,23,INK,n,true);
      const action=()=>change(value as number);this.bindTap(n,()=>{this.play();action();});this.accessibleButton(name as string,action,this.overlay);presets.push({node:n,label,value:value as number});
    });
    change(price);
    this.button('确认上架',112,1100,496,70,()=>{
      const next=listWork(this.save,id,price!);if(!next)return;this.save=next;this.persist();this.salesTab='listing';this.ordersPage=0;this.navigate('orders');this.toast('作品已上架，售出后到「已售」点击收钱。');
    },this.overlay,true);
  }
  private freeWorkPreview(id:number) {
    const work=this.save.commerce.works.find(w=>w.id===id);if(!work)return;
    this.dialog('free-work',work.name);this.clear(this.overlay);this.accessibility?.clear(true);
    const shade=this.rect('Modal backdrop',0,0,720,1280,'#403a2c8c',this.overlay,0);shade.addComponent(BlockInputEvents);
    this.image('work-preview-panel',58,222,604,849,this.overlay);
    this.text(work.name,116,254,430,68,48,'#788366',this.overlay);
    const preview=this.box('Enlarged work',0,0,720,1280,this.overlay);
    this.bracelet(work.beads,360,542,166,preview,work.beadSize,work.beadSizes,work.charm,work.beadFacings);
    this.fitBracelet(preview,160,350,400,382);
    const paintedButton=(name:string,x:number,y:number,w:number,h:number,action:()=>void,primary=false,printed=false)=>{
      const n=this.box('Button: '+name,x,y,w,h,this.overlay);
      if(!printed)this.text(name,8,0,w-16,h,primary?33:27,primary?'#fff9e9':INK,n,true);
      this.bindTap(n,()=>{if(!this.busy){this.play();action();}});this.accessibleButton(name,action,this.overlay);return n;
    };
    paintedButton('×',579,242,58,54,()=>this.dismiss(),false,true);
    const materials=rules.draftCounts(ringMaterials(work.beads,work.beadSizes,work.charm).beads).flatMap((n,i)=>n?[MATERIALS[i].name+' ×'+n]:[]).join(' · ');
    this.accessibility?.text(materials,true);
    paintedButton('编辑名称',195,773,330,67,()=>this.renameWorkDialog(id));
    paintedButton('再做一条',137,885,447,79,()=>{this.remember();this.workingDraft=[...work.beads];this.workingSizes=normalizeBeadSizes(work.beads,work.beadSizes,work.beadSize);this.workingFacings=normalizeBeadFacings(work.beads,work.beadFacings);this.save.charm=work.charm;this.persist();this.navigate('craft');},true);
    this.text(work.status==='sold'?'已售给'+work.buyer:work.status==='listing'?'橱窗在售':'待上架',155,970,410,28,20,SAGE,this.overlay,true);
    if(work.status==='ready'&&this.save.customers?.active?.status==='accepted')this.button('交付给顾客',160,1005,400,42,()=>this.customerConfirm(id),this.overlay);
    else this.text('沿用配色作为草稿，仍需准备实际珠材。',105,1004,510,35,18,MUTED,this.overlay,true);
  }

  private orderArrival() { this.craft(); }

  private nameField(value:string,y:number,parent:Node,onChange:(value:string)=>void) {
    const field=this.rect('Work name',100,y,360,62,'#fffaf2',parent,12,'#b6977e');
    field.active=false;const edit=field.addComponent(EditBox);
    edit.textLabel=this.text('',14,4,332,54,26,INK,field,true);
    edit.placeholderLabel=this.text('为作品取个名字',14,4,332,54,24,MUTED,field,true);
    // Assign labels first to avoid defaults, then undo multiline mode's forced top alignment.
    edit.inputMode=EditBox.InputMode.SINGLE_LINE;
    edit.textLabel.verticalAlign=edit.placeholderLabel.verticalAlign=Label.VerticalAlign.CENTER;
    edit.maxLength=24;edit.placeholder='为作品取个名字';edit.string=value;field.active=true;
    const accessible=this.accessibility?.workName?.(value,value=>{edit.string=value;onChange(value);},parent===this.overlay);
    field.on(EditBox.EventType.TEXT_CHANGED,()=>{if(accessible)accessible.value=edit.string;onChange(edit.string);});
    this.button('随机名称',480,y,140,62,()=>{edit.string=randomWorkName(edit.string,this.save.commerce.works.map(w=>w.name));if(accessible)accessible.value=edit.string;onChange(edit.string);},parent);
  }
  private renameWorkDialog(id:number) {
    const work=this.save.commerce.works.find(w=>w.id===id);if(!work)return;
    let name=work.name;this.dialog('work-name','给作品起个名字');
    this.bracelet(work.beads,360,433,80,this.overlay,work.beadSize,work.beadSizes,work.charm,work.beadFacings);
    this.nameField(name,580,this.overlay,value=>{name=value;});
    this.text('最多 24 个字，也可以试试随机名称。',100,675,520,56,24,MUTED,this.overlay,true);
    this.button('取消改名',130,807,460,62,()=>this.freeWorkPreview(id),this.overlay);
    this.button('保存名称',130,913,460,66,()=>{
      const next=renameWork(this.save,id,name);if(!next)return this.toast('请先输入作品名称，或点随机名称。');
      this.save=next;this.persist();this.render();this.freeWorkPreview(id);this.toast('作品名称已保存。');
    },this.overlay,true);
  }

  private get contestEntry() { return this.screen==='contestCraft'?this.save.competitions.draft:null; }
  private get workingDraft() { return this.contestEntry?.beads || this.save?.draft || Array(12).fill(null); }
  private set workingDraft(beads:(number|null)[]) { if(this.contestEntry){this.contestEntry.beads=beads;this.contestEntry.beadSizes=normalizeBeadSizes(beads,null);}else{this.save.draft=beads;this.save.draftSizes=normalizeBeadSizes(beads,null);this.save.draftFacings=normalizeBeadFacings(beads,null);} }
  private get workingSizes():number[] { return normalizeBeadSizes(this.workingDraft,this.contestEntry?this.contestEntry.beadSizes:this.save?.draftSizes,this.contestEntry?8:this.save?.beadSize); }
  private set workingSizes(sizes:number[]) { if(this.contestEntry)this.contestEntry.beadSizes=sizes;else this.save.draftSizes=sizes; }
  private get workingFacings():string[] { return normalizeBeadFacings(this.workingDraft,this.contestEntry?null:this.save?.draftFacings); }
  private set workingFacings(facings:string[]) { if(!this.contestEntry)this.save.draftFacings=normalizeBeadFacings(this.workingDraft,facings); }
  private get workingCharm() { return this.contestEntry?.charm || this.save.charm; }
  private set workingCharm(charm:string) { if(this.contestEntry)this.contestEntry.charm=charm;else this.save.charm=charm; }
  private get workingUndo() { return this.contestEntry?this.contestUndo:this.undo; }
  private remember() { this.craftTap=null;this.workingUndo.push({draft:[...this.workingDraft],sizes:this.workingSizes,facings:this.workingFacings,charm:this.workingCharm}); if(this.workingUndo.length>60)this.workingUndo.shift(); }
  private craftRadius() {return ringRadius(this.workingDraft,this.workingSizes,76,!this.contestEntry&&this.workingDraft.length&&!this.workingDraft.includes(null)?Math.max(40,Math.min(80,this.workingDraft.length*8)):150,1,this.workingFacings);}
  private craftPlateRadius() {
    const radius=this.craftRadius();let extent=0;
    this.workingDraft.forEach((type,i)=>{
      if(type===null)return;const d=this.craftDiameter(i);
      if(!MATERIALS[type]?.id&&!MATERIALS[type]?.threaded){extent=Math.max(extent,radius+d/2+6);return;}
      const a=ringAngle(this.workingDraft,i,this.workingSizes,this.workingFacings),p=materialPlacement(type,a,this.workingFacings[i]),r=p.angle*Math.PI/180;
      const bounds=MATERIALS[type]?.bounds||[0,0,1,1];
      for(const x of [(bounds[0]-p.anchorX)*d,(bounds[2]-p.anchorX)*d])for(const y of [(1-bounds[3]-p.anchorY)*d,(1-bounds[1]-p.anchorY)*d]){
        extent=Math.max(extent,Math.hypot(Math.cos(a)*radius+x*Math.cos(r)-y*Math.sin(r),-Math.sin(a)*radius+x*Math.sin(r)+y*Math.cos(r))+6);
      }
    });return Math.max(316,extent/.89);
  }
  private craftCenterY() {return Math.max(451,this.craftPlateRadius()+86);}
  private slotPos(i: number) {
    const a=this.contestEntry?i*Math.PI*2/12-Math.PI/2:ringAngle(this.workingDraft,i,this.workingSizes,this.workingFacings),radius=this.craftRadius(),x=360+Math.cos(a)*radius,y=this.craftCenterY()+Math.sin(a)*radius;
    return {x,y};
  }
  private bracelet(beads: (number|null)[], cx: number, cy: number, r: number, parent=this.page, beadSize=8, beadSizes?:number[],charm='none',beadFacings?:string[]) {
    const ring=ringMaterials(beads,beadSizes,charm,beadSize,beadFacings);beads=ring.beads;const sizes=ring.sizes;
    const wire=this.box('Bracelet wire',cx-r,cy-r,r*2,r*2,parent).addComponent(Graphics);
    wire.lineWidth=4;wire.strokeColor=color(GOLD);wire.ellipse(r,-r,r,r*.95);wire.stroke();
    const diameter=r*76/150,layoutRadius=ringRadius(beads,sizes,76,150,.95,ring.facings),fit=150/layoutRadius;
    beads.forEach((t,i)=>{const a=ringAngle(beads,i,sizes,ring.facings),x=cx+Math.cos(a)*r,y=cy+Math.sin(a)*r*.95;
      if(t!==null){const d=diameter*sizes[i]/8*fit,p=materialPlacement(t,Math.atan2(Math.sin(a)*.95,Math.cos(a)),ring.facings[i]);this.materialOnWire(t,x,y,d,p,parent);}
    });
  }
  private fitBracelet(work:Node,x:number,y:number,width:number,height:number) {
    const bounds=work.children.map(n=>n.getComponent(UITransform)!.getBoundingBox());
    const left=Math.min(...bounds.map(b=>b.xMin)),right=Math.max(...bounds.map(b=>b.xMax)),bottom=Math.min(...bounds.map(b=>b.yMin)),top=Math.max(...bounds.map(b=>b.yMax));
    const fit=Math.min(width/(right-left),height/(top-bottom),1);
    work.setScale(fit,fit,1);work.setPosition(x+width/2-(left+right)*fit/2,-y-height/2-(bottom+top)*fit/2);
  }
  private materialArt(type:number) { const m=MATERIALS[type];return m?.id?'charm-'+m.id:'bead-'+type; }
  private materialOnWire(type:number,x:number,y:number,diameter:number,pose:ReturnType<typeof materialPlacement>,parent:Node) {
    const art=this.image(this.materialArt(type),x-diameter/2,y-diameter/2,diameter,diameter,parent);
    art.getComponent(UITransform)!.setAnchorPoint(pose.anchorX,pose.anchorY);art.setPosition(x,-y);art.angle=pose.angle;
    return art;
  }
  private craftPose(index:number) { const p=this.slotPos(index);return materialPlacement(this.workingDraft[index],Math.atan2(p.y-this.craftCenterY(),p.x-360),this.workingFacings[index]); }
  private boardType(type:number) {return (this.session?.materialTypes||[0,1,2,3,4,5])[type];}
  private craftSlotSize() {
    // Close three-piece arrangements need hit areas that do not cover a neighboring spacer.
    return this.workingDraft.length===3&&this.workingDraft.some(type=>MATERIALS[type]?.id&&MATERIALS[type]?.threaded)?76:92;
  }
  private craftDiameter(index:number) {
    return 76*this.workingSizes[index]/8;
  }
  private refreshCraftRing() {
    this.slotNodes.forEach((node,i)=>{const p=this.slotPos(i),size=node.getComponent(UITransform)!.contentSize.width;node.setPosition(p.x-size/2,size/2-p.y);this.drawCraftSlot(node,i);});
    const plate=this.page.getChildByName('pencil-diy-plate'),r=this.craftPlateRadius();
    if(plate){plate.setPosition(360-r,r-this.craftCenterY());plate.getComponent(UITransform)!.setContentSize(r*2,r*2);}
    const wire=this.page.getChildByName('Bracelet string');if(!wire)return;
    const radius=this.craftRadius(),g=wire.getComponent(Graphics)!;wire.setPosition(360-radius,radius-this.craftCenterY());wire.getComponent(UITransform)!.setContentSize(radius*2,radius*2);
    g.clear();g.strokeColor=color('#ae9678');g.lineWidth=2;g.ellipse(radius,-radius,radius,radius);g.stroke();
  }
  private craftImage(type:number,parent:Node,index:number) {
    const size=parent.getComponent(UITransform)!.contentSize.width;
    const diameter=this.craftDiameter(index);
    const art=this.materialOnWire(type,size/2,size/2,diameter,this.craftPose(index),parent);
    if(MATERIALS[type]?.id)this.bindCraftDrag(parent,index,art);
  }
  private craftShadow(parent:Node,index:number) {
    const size=parent.getComponent(UITransform)!.contentSize.width;
    const diameter=this.craftDiameter(index);
    const p=this.craftPose(index);
    this.ellipse('Bead contact shadow',size/2+diameter*p.offsetX+2,size/2+diameter*p.offsetY+diameter*.23,diameter*.4,diameter*.15,'#82634230',parent);
  }
  private drawCraftSlot(n:Node,index:number) {
    this.clear(n);
    const size=n.getComponent(UITransform)!.contentSize.width,type=this.workingDraft[index];
    if(this.slot===index){const diameter=type===null?0:this.craftDiameter(index),p=this.craftPose(index),r=Math.max(size*.48,diameter/2+5);this.ellipse('Selected groove',size/2+diameter*p.offsetX,size/2+diameter*p.offsetY,r,r,'#dfe8cf55',n,'#627351');}
    if(type!==null&&!this.craftFlights.has(index)){this.craftShadow(n,index);this.craftImage(type,n,index);}
    else if(type===null)this.text('·',0,0,size,size,Math.min(22,size/2),'#bca28d',n,true);
  }
  private chooseCharm(id:string) {
    const type=charmType(id);
    if(this.workingCharm!==id&&!this.contestEntry&&craftMaterialStock(this.save,type)<1)return this.toast('先通过三消获得'+CHARMS[id]+'，才能使用。');
    this.remember();this.workingCharm=this.workingCharm===id?'none':id;this.persist();this.render();
  }
  private migrateDraftCharm() {
    if(charmType(this.save.charm)>=0){
      const ring=ringMaterials(this.save.draft,this.save.draftSizes,this.save.charm,this.save.beadSize,this.save.draftFacings);
      this.save.draft=ring.beads;this.save.draftSizes=ring.sizes;this.save.draftFacings=ring.facings;this.save.charm='none';
      return true;
    }
    return false;
  }
  private craft() {
    const event=this.contestEntry&&COMPETITIONS.find(e=>e.id===this.contestEntry.id);
    const checks=craftChecks(this.save),counts=rules.draftCounts(this.workingDraft);
    const ready=event?!this.workingDraft.includes(null):Object.values(checks).every(Boolean);
    this.image('pencil-diy-stage',0,0,720,1280);
    const plateRadius=this.craftPlateRadius();this.image('pencil-diy-plate',360-plateRadius,this.craftCenterY()-plateRadius,plateRadius*2,plateRadius*2);
    const back=event?'返回比赛':({home:'返回小店',orders:'返回售珠',album:'返回图鉴',storyMap:'返回故事',memories:'返回人物',journal:'返回手账',decor:'返回装修'}[this.craftFrom]||'返回小店');
    this.text(back,66,25,115,42,24,'#80543e',this.page,true);
    this.hitButton(back,20,14,178,64,()=>this.navigate(event?'contest':this.craftFrom));
    this.text('手串工坊',243,14,235,54,38,'#986f58',this.page,true);
    this.text('菜单',604,24,85,44,24,'#995548',this.page,true);
    this.hitButton('菜单',558,13,139,65,()=>this.pauseMatch());
    const labels=['珠宝','水晶','木质','饰品'];
    const placed=this.workingDraft.filter(t=>t!==null).length;
    if(!event&&this.save.customers?.active?.status==='accepted'){
      const active=this.save.customers.active,style=CUSTOM_STYLES.find(style=>style.id===active.style)!,fit=customerFit(active.style,this.save.draft,this.save.charm);
      this.text('定制：'+style.name+' · 查看要求',181,84,358,35,23,'#fffaf0',this.page,true);
      this.hitButton('定制：'+style.name+' · 查看要求',179,82,362,40,()=>this.customerDialog());
      this.accessibility?.text('至少6件 · 风格珠材 '+fit.matching+'/'+fit.required+' · '+(fit.ok?'已达标':'自由搭配中'),false);
    }else if(!event)this.text(this.save.firstWorkFree?'首作免费 · 材料任搭':'自由搭配 · 随心创作',181,84,358,35,23,'#fffaf0',this.page,true);
    if(event){
      const scored=evaluateCompetition(event.id,this.workingDraft.map(t=>t===null?35:t),this.workingCharm)!;
      const main=this.workingDraft.filter(t=>t===event.main).length,accent=this.workingDraft.filter(t=>t===event.accent).length;
      this.text(BEADS[event.main].short+' '+main+'/8 · '+BEADS[event.accent].short+' '+accent+'/3 · '+CHARMS[event.charm],179,84,362,35,20,'#fffaf0',this.page,true);
      this.text(placed+'/12 颗 · 预计 '+scored.score+' 分 · '+scored.medal,130,121,460,26,18,MUTED,this.page,true);
      const echo=this.box('Opposing slot guide',0,0,720,1280).addComponent(Graphics);echo.strokeColor=color('#a28f7470');echo.lineWidth=1.5;
      for(let i=0;i<6;i++){const a=this.slotPos(i),b=this.slotPos(i+6);for(let d=0;d<16;d+=2){echo.moveTo(a.x+(b.x-a.x)*d/16,-a.y-(b.y-a.y)*d/16);echo.lineTo(a.x+(b.x-a.x)*(d+1)/16,-a.y-(b.y-a.y)*(d+1)/16);}echo.stroke();}
      if(this.contestGhost){const palette=competitionPalette(event.id)!;palette.forEach((type,i)=>{if(this.workingDraft[i]!==null)return;const p=this.slotPos(i);this.image(this.materialArt(type),p.x-26,p.y-26,52,52).addComponent(UIOpacity).opacity=75;});}
    }
    if(this.contestEntry&&this.workingCharm!=='none')this.image('charm-'+this.workingCharm,339,467,42,42);
    if(!event)this.ellipse('Bracelet string',360,this.craftCenterY(),this.craftRadius(),this.craftRadius(),'#00000000',this.page,'#ae9678');
    this.workingDraft.forEach((type:number|null,i:number)=>{
      const p=this.slotPos(i),size=this.craftSlotSize(),n=this.box('Slot '+i,p.x-size/2,p.y-size/2,size,size);
      this.drawCraftSlot(n,i);
      this.slotNodes.push(n);this.bindCraftDrag(n,i);
      this.accessibleButton('第'+(i+1)+'槽：'+(type===null?'空槽':MATERIALS[type].name),()=>this.selectCraftSlot(i));
    });
    if(!event){
      if(!placed)this.text('点下方珠材，串到线上',200,416,320,70,25,'#8d5e43',this.page,true);
      if(!this.save.firstWorkFree&&!this.availableMaterials)this.button('去三消采珠吧',220,650,280,48,()=>this.matchIntro(),this.page,true);
    }
    this.hitButton('前一材料分类',57,768,48,51,()=>{this.craftCategory=(this.craftCategory+3)%4;this.render();});
    this.hitButton('后一材料分类',613,768,48,51,()=>{this.craftCategory=(this.craftCategory+1)%4;this.render();});
    [81,637].forEach((x,i)=>{this.ellipse('Material page arrow',x,793,21,21,'#f5ede4',this.page,'#d4c3b0');this.text(i?'›':'‹',x-20,768,40,49,36,'#947c68',this.page,true);});
    labels.forEach((name,i)=>{
      const active=this.craftCategory===i,n=this.rect('Material category '+i,111+i*125,770,121,53,active?'#f8f5f0':'#eee4da',this.page,12,active?'#9aaa9f':'#d8c5b7');
      this.text(name,0,0,121,53,25,active?'#4b544b':'#937967',n,true);
      this.hitButton(name,111+i*125,770,121,53,()=>{this.craftCategory=i;this.render();});
    });
    const panel=this.box('Material tray',50,826,620,307);
    const category=this.craftCategory,types=categoryMaterials(category,!!event,this.save),offset=event?0:this.craftScroll[category],materialImages:Array<()=>void>=[];
    const list=this.materialList('Material',83,MATERIAL_TOP,548,294,Math.ceil(types.length/4)*MATERIAL_STEP-6,offset,
      value=>{if(!event)this.craftScroll[category]=value;materialImages.forEach(show=>show());});
    this.accessibility?.text('上下滑动浏览珠材，轻点放入；手机长按后可拖入盘中。',false);
    types.forEach((i,cell)=>{
      const m=MATERIALS[i],x=(cell%4)*140,y=Math.floor(cell/4)*MATERIAL_STEP;
      const unlocked=!!event||this.save.firstWorkFree||this.save.materialUnlocked[i],stock=craftMaterialStock(this.save,i),available=Math.max(0,stock-(counts[i]||0));
      const selected=event&&m.id?this.workingCharm===m.id:this.craftMaterial===i;
      const n=this.rect('Bead material '+i,x,y,128,94,selected?'#e9ded1':'#f0e8e1',list.content,9,selected?'#9aab99':'#f0e8e1');
      let art:Node|null=null;
      const show=()=>{const top=list.content.position.y;if(art||y+94<top||y>top+294)return;
        art=this.image(this.materialArt(i),30,0,68,68,n);art.setSiblingIndex(0);
        if(!unlocked)art.addComponent(UIOpacity).opacity=85;
      };
      materialImages.push(show);show();
      this.text(m.name,1,65,126,27,18,unlocked?'#59463c':'#93867b',n,true);
      this.text(event?'练习':this.save.firstWorkFree?'免费':!unlocked?'未解锁':available>0?'×'+available:'已用尽',73,1,53,25,17,unlocked&&available>0?'#627968':'#95887c',n,true);
      const choose=()=>{if(!unlocked)return this.toast('未解锁：通过三消获得'+m.name+'后可使用。');if(event&&m.id)this.chooseCharm(m.id);else{this.craftMaterial=i;this.place(i);}};
      this.bindMaterialDrag(n,i,unlocked,choose,list.scroll.enabled?list.scroll:undefined);this.accessibleButton((m.id?'选择':'放入')+m.name,choose);
    });
    const selected=this.slot>=0&&this.workingDraft[this.slot]!=null;
    if(selected){
      const p=this.slotPos(this.slot),a=Math.atan2(p.y-this.craftCenterY(),p.x-360),inset=this.craftDiameter(this.slot)/2+38;
      const small=this.craftRadius()<130,x=small?360:p.x-Math.cos(a)*inset,y=small?this.craftCenterY()+this.craftRadius()+this.craftDiameter(this.slot)/2+42:p.y-Math.sin(a)*inset;
      const remove=this.button('×',x-34,y-34,68,68,()=>this.removeCraftBead());
      remove.name='Button: 删除选中材质';this.accessibleButton('删除选中材质',()=>this.removeCraftBead());
    }
    if(selected&&!this.craftToolsOpen){
      const type=this.workingDraft[this.slot],rotate=!event&&canRotateMaterial(type),face=!event&&!rotate&&!!MATERIALS[type]?.id;
      const width=rotate?450:face?398:554,rail=width-265;
      this.rect('Size paper',83,SIZE_Y,width,39,'#f7f2ec',this.page,12,'#e0d2c7');
      this.text('单珠',94,SIZE_Y+3,61,33,22,INK);
      const resize=(value:number)=>{
        if(this.slot<0||this.workingDraft[this.slot]==null)return this.toast('先点选要调整尺寸的那颗珠子。');
        const sizes=this.workingSizes,next=Math.max(6,Math.min(12,value));if(next===sizes[this.slot])return;
        this.clearCraftFlights();this.remember();sizes[this.slot]=next;this.workingSizes=sizes;this.persist();this.render();
      };
      this.button('−',151,SIZE_Y,42,39,()=>resize(this.workingSizes[this.slot]-1));
      const size=this.workingSizes[this.slot];
      const meter=this.box('Single bead size slider',193,SIZE_Y-2,rail+24,44),readout=this.text(size+' mm',width+12,SIZE_Y+2,73,34,22,INK,this.page,true);
      const drawSize=(value:number)=>{
        this.clear(meter);
        this.rect('Size rail',12,19,rail,6,'#e6dad0',meter,3);
        this.rect('Size value',12,19,rail*(value-6)/6,6,'#99a89e',meter,3);
        this.ellipse('Size handle',12+rail*(value-6)/6,22,12,12,'#faf7f2',meter,'#99a89e');
      };
      drawSize(size);
      let before:number[]|null=null,target=-1;
      const slide=(e:EventTouch)=>{
        if(!before)return;
        const value=6+Math.max(0,Math.min(6,Math.round((this.localPoint(e).x-meter.position.x-12)/rail*6))),sizes=this.workingSizes;
        if(sizes[target]===value)return;
        sizes[target]=value;this.workingSizes=sizes;this.refreshCraftRing();drawSize(value);readout.string=value+' mm';
      };
      meter.on(Node.EventType.TOUCH_START,(e:EventTouch)=>{
        if(this.modal)return;
        if(!selected)return this.toast('先点选要调整尺寸的那颗珠子。');
        this.clearCraftFlights();this.slotNodes.forEach((n,i)=>this.drawCraftSlot(n,i));this.craftTap=null;target=this.slot;before=this.workingSizes;slide(e);
      });
      meter.on(Node.EventType.TOUCH_MOVE,slide);
      meter.on(Node.EventType.TOUCH_END,(e:EventTouch)=>{
        if(!before)return;slide(e);
        const original=before,after=this.workingSizes;before=null;
        if(original[target]!==after[target]){this.workingSizes=original;this.remember();this.workingSizes=after;this.persist();}
        this.render();
      });
      meter.on(Node.EventType.TOUCH_CANCEL,()=>{if(!before)return;this.workingSizes=before;before=null;this.render();});
      [6,7,8,9,10,11,12].forEach(value=>this.accessibleButton('选中珠子设为'+value+'毫米',()=>resize(value),this.page,selected));
      this.button('+',width-45,SIZE_Y,42,39,()=>resize(this.workingSizes[this.slot]+1));
      if(rotate){
        this.button('旋转',545,SIZE_Y,92,39,()=>{
          this.clearCraftFlights();this.remember();const facings=this.workingFacings,turn=(materialTurn(facings[this.slot])+90)%360;
          facings[this.slot]=turn?'turn'+turn:'out';this.workingFacings=facings;this.persist();this.render();
        });
      }else if(face){
        const facing=this.workingFacings[this.slot];
        for(const [i,value] of ['in','out'].entries())this.button(value==='in'?'朝内':'朝外',493+i*74,SIZE_Y,70,39,()=>{
          if(this.workingFacings[this.slot]===value)return;
          this.clearCraftFlights();this.remember();const facings=this.workingFacings;facings[this.slot]=value;this.workingFacings=facings;this.persist();this.render();
        },this.page,facing===value);
      }
    }
    const undo=()=>{this.craftTap=null;const state=this.workingUndo.pop();if(!state)return this.toast('还没有可撤销的操作。');this.clearCraftFlights();this.workingDraft=state.draft;this.workingSizes=normalizeBeadSizes(state.draft,state.sizes,this.save.beadSize);this.workingFacings=state.facings;this.workingCharm=state.charm;if(!this.contestEntry)this.migrateDraftCharm();this.slot=-1;this.persist();this.render();};
    const tools=[['撤销',undo],['移除',()=>this.removeCraftBead()],['替换',()=>this.slot<0?this.toast('先点选要替换的珠子。'):this.place(this.craftMaterial)],['预览',()=>this.previewCraft()],['参考配色',()=>this.sample()],[event?'评分规则':'采珠',()=>event?this.contestRules():this.matchIntro()]];
    if(!event&&this.save.firstWorkFree)tools.pop();
    tools.forEach(([name,action],i)=>{
      const run=()=>{this.craftToolsOpen=false;this.render();(action as ()=>void)();};
      const enabled=i===0?this.workingUndo.length>0:i===1?selected:true;
      if(this.craftToolsOpen)this.button(name as string,77+i*95,1141,90,34,run,this.page,false,enabled);
      else this.accessibleButton(name as string,run,this.page,enabled);
    });
    this.text(this.craftToolsOpen?'收起工具':'工具',565,1195,116,44,27,'#80543e',this.page,true);
    this.hitButton(this.craftToolsOpen?'收起工具':'工具',565,1193,116,48,()=>{this.craftToolsOpen=!this.craftToolsOpen;this.render();});
    this.text(event?'提交参赛作品':'完成制作',202,1182,315,57,29,ready?'#80543e':'#a7937a',this.page,true);
    this.hitButton(event?'提交参赛作品':'完成制作',202,1182,315,57,()=>{
      if(event){if(this.workingDraft.includes(null))return this.toast('先串满十二颗珠子，再提交作品。');this.contestConfirm();return;}
      if(!Object.values(craftChecks(this.save)).every(Boolean))return this.toast(!checks.full?'先放入喜欢的珠子，再完成制作。':'材料需通过三消获得，且库存足够；可移除已用尽的饰品。');
      this.confirmDelivery();
    },ready);
  }
  private selectCraftSlot(index:number) {
    if(this.modal)return;
    const at=Date.now(),last=this.craftTap;
    if(this.workingDraft[index]!==null&&last?.index===index&&at-last.at>=0&&at-last.at<=320){this.slot=index;this.removeCraftBead();return;}
    this.slot=this.slot===index?-1:index;this.craftTap={index,at};this.render();
  }
  private removeCraftBead() {
    if(this.modal||this.busy)return;
    if(this.slot<0||this.workingDraft[this.slot]==null)return this.toast('先点选一颗珠子。');
    this.clearCraftFlights();this.remember();
    if(this.contestEntry)this.workingDraft[this.slot]=null;
    else {
      const sizes=this.workingSizes,facings=this.workingFacings,kept=this.workingDraft.map((type,i)=>i).filter(i=>i!==this.slot&&this.workingDraft[i]!==null);
      const beads=kept.map(i=>this.workingDraft[i]);
      // Keep each survivor's previous position when indices change, so the existing spring closes the gap.
      const nodes=kept.map(i=>this.slotNodes[i]).filter(Boolean);
      this.craftFlows.forEach((_,node)=>{if(!nodes.includes(node.parent!))this.craftFlows.delete(node);});
      this.slotNodes=nodes;nodes.forEach((node,i)=>node.name='Slot '+i);
      this.workingDraft=beads;this.workingSizes=kept.map(i=>sizes[i]);this.workingFacings=kept.map(i=>facings[i]);
    }
    this.slot=-1;this.persist();this.render();
  }
  private previewCraft() {
    this.dialog('craft-preview','作品预览');
    this.bracelet(this.workingDraft.filter(t=>t!==null),360,525,158,this.overlay,8,this.workingSizes.filter((_,i)=>this.workingDraft[i]!==null),'none',this.workingFacings.filter((_,i)=>this.workingDraft[i]!==null));
    if(this.contestEntry)this.image('charm-'+this.workingCharm,337,695,46,46,this.overlay);
    this.text(`${this.workingDraft.filter(t=>t!==null).length} 件串珠与饰品\n${this.contestEntry?'参赛作品 · 免费练习珠材':'自由 DIY · 完成后保存并上架橱窗'}`,105,762,510,82,24,INK,this.overlay,true);
    this.button('继续制作',130,875,460,64,()=>this.closeModal(),this.overlay,true);
    this.button('参考配色',130,962,460,56,()=>this.sample(),this.overlay);
  }
  private materialList(name:string,x:number,y:number,w:number,h:number,height:number,offset:number,onScroll:(offset:number)=>void,parent=this.page) {
    const viewport=this.box(name+' viewport',x,y,w,h,parent),mask=viewport.addComponent(Mask);mask.type=Mask.Type.GRAPHICS_STENCIL;
    const stencil=viewport.getComponent(Graphics)||viewport.addComponent(Graphics);stencil.clear();stencil.rect(0,-h,w,h);stencil.fill();
    const content=this.box(name+' content',0,0,w,Math.max(h,height),viewport),maximum=Math.max(0,height-h);
    content.setPosition(0,Math.max(0,Math.min(maximum,offset)));
    const scroll=viewport.addComponent(ScrollView);scroll.content=content;scroll.horizontal=false;scroll.vertical=true;
    scroll.inertia=!this.save.reduced;scroll.elastic=!this.save.reduced;scroll.brake=.75;scroll.cancelInnerEvents=false;scroll.enabled=maximum>0;
    viewport.on(ScrollView.EventType.SCROLLING,()=>{
      onScroll(Math.max(0,Math.min(maximum,content.position.y)));
      if(parent===this.page&&this.guideNode){this.guideNode.removeFromParent();this.guideNode.destroy();this.guideNode=null;}
    });
    return {content,scroll};
  }
  private bindMaterialDrag(n:Node,type:number,unlocked:boolean,choose:()=>void,scroll?:ScrollView) {
    let start:Vec3|null=null,dragged=false,scrolled=false,armed=false,ghost:Node|null=null,origin:Vec3|null=null;
    const mobile=!!sys?.isMobile&&!!scroll;
    const arm=()=>{if(!start||scrolled||this.modal||this.busy||scroll?.node.activeInHierarchy===false)return;armed=true;if(scroll){scroll.stopAutoScroll();scroll.enabled=false;if(origin)scroll.content!.setPosition(origin);}};
    const clear=()=>{if(mobile)this.unschedule(arm);if(scroll?.node.active)scroll.enabled=true;if(ghost?.parent){ghost.removeFromParent();ghost.destroy();}ghost=null;start=null;dragged=false;scrolled=false;armed=false;};
    n.on(Node.EventType.TOUCH_START,(e:EventTouch)=>{
      e.propagationStopped=true;clear();if(this.modal||this.busy)return;start=this.localPoint(e);origin=scroll?.content?.position.clone()||null;this.beginUIPress(n);if(mobile)this.scheduleOnce(arm,.32);
    });
    n.on(Node.EventType.TOUCH_MOVE,(e:EventTouch)=>{
      e.propagationStopped=true;if(!start||this.modal||this.busy)return;
      const p=this.localPoint(e);
      if(Vec3.distance(start,p)>14){
        if(mobile&&!armed){scrolled=true;this.unschedule(arm);this.releaseUIPress(n);return;}
        if(!armed)arm();dragged=true;
      }
      if(dragged)this.releaseUIPress(n);
      if(!dragged||!unlocked||!this.contestEntry&&!rules.canPlace(this.save,type,this.workingDraft.length))return;
      if(!ghost){ghost=this.image(this.materialArt(type),p.x-41,-p.y-41,82,82);ghost.name='Dragged material';ghost.addComponent(UIOpacity).opacity=220;}
      ghost.setPosition(p.x-41,p.y+41);
    });
    const finish=(e:EventTouch)=>{
      e.propagationStopped=true;this.releaseUIPress(n);if(!start)return;
      const p=this.localPoint(e),wasDragged=dragged,wasScrolled=scrolled;clear();if(this.modal||this.busy||wasScrolled)return;
      if(!wasDragged){choose();return;}
      if(Math.hypot(p.x-360,p.y+this.craftCenterY())>this.craftPlateRadius()+2)return;
      if(!unlocked){this.toast('未解锁：通过三消获得'+MATERIALS[type].name+'后可使用。');return;}
      if(this.contestEntry&&MATERIALS[type].id){choose();return;}
      let target=-1,nearest=Infinity;
      this.workingDraft.forEach((value,i)=>{if(value!==null)return;const s=this.slotPos(i),distance=Math.hypot(p.x-s.x,p.y+s.y);if(distance<nearest){nearest=distance;target=i;}});
      if(target<0&&!this.contestEntry&&this.workingDraft.length<CRAFT_LIMIT)target=this.workingDraft.length;
      if(target<0){this.toast('手串已满，可拖动换位，或点选一颗后替换。');return;}
      this.craftMaterial=type;this.place(type,target);
    };
    n.on(Node.EventType.TOUCH_END,finish);
    n.on(Node.EventType.TOUCH_CANCEL,(e?:EventTouch)=>{
      // Creator reports a release outside the material tile as CANCEL.
      if(e?.getEventCode?.()==='touch-end'){finish(e);return;}
      if(e)e.propagationStopped=true;this.releaseUIPress(n);clear();
    });
  }
  private place(type: number, dropTarget?:number) {
    if(this.modal||!Number.isInteger(type)||type<0||type>=(this.contestEntry?BEADS.length:MATERIALS.length))return;
    this.craftTap=null;
    const index=dropTarget===undefined?rules.craftTarget(this.workingDraft,this.slot,Math.random,!this.contestEntry):dropTarget;
    if(!this.contestEntry&&(index>=CRAFT_LIMIT||index<0)){this.render();return this.toast('最多放入 20 件珠子与饰品，可点选替换或移除。');}
    if(index<0){this.render();return this.toast('手串已满，可拖动换位，或点选一颗后替换。');}
    if(this.workingDraft[index]===type){this.render();return;}
    if(!this.contestEntry&&!rules.canPlace(this.save,type,index)){this.render();return this.toast(MATERIALS[type].name+'不足，点工具栏「采珠」获取。');}
    if(index===this.workingDraft.length)this.clearCraftFlights();else this.clearCraftFlight(index);
    this.remember();const sizes=this.workingSizes,facings=this.workingFacings;if(this.workingDraft[index]==null){sizes[index]=8;facings[index]='out';}this.workingDraft[index]=type;this.workingSizes=sizes;this.workingFacings=facings;this.slot=-1;this.persist();
    if(dropTarget===undefined&&!this.save.reduced)this.launchCraftBead(index,type);
    else this.playBeadImpact(type);
    this.render();if(dropTarget!==undefined)this.bumpCraftNeighbors(index);
  }
  private playBeadImpact(type:number,volume=.55) {
    const material=MATERIALS[type];if(!material)return;
    const kind=material.category===2?'wood':material.category===3?'metal':'glass';
    this.play('bead-'+kind+'-'+(kind==='glass'?1+Math.floor(Math.random()*3):1),volume);
  }
  private clearCraftFlight(index:number) {
    const flight=this.craftFlights.get(index);if(!flight)return;
    Tween.stopAllByTarget(flight.node);flight.node.removeFromParent();flight.node.destroy();this.craftFlights.delete(index);
  }
  private clearCraftFlights() {this.craftFlights.forEach((flight,index)=>this.clearCraftFlight(index));}
  private launchCraftBead(index:number,type:number) {
    const cell=categoryMaterials(MATERIALS[type].category,!!this.contestEntry,this.save).indexOf(type),offset=this.contestEntry?0:this.craftScroll[MATERIALS[type].category];
    const n=this.box('Bouncing bead '+index,105+(cell%4)*140,MATERIAL_TOP+Math.floor(cell/4)*MATERIAL_STEP-offset,82,82,this.craftMotion);
    const pose=this.craftPose(index);
    this.ellipse('Flight shadow',43+82*pose.offsetX,66+82*pose.offsetY,29,10,'#82634235',n);this.materialOnWire(type,41,41,82,pose,n);
    n.setScale(.72,.72,1);this.craftFlights.set(index,{node:n,type});
    const position=this.slotPos(index),diameter=this.craftDiameter(index),p=new Vec3(position.x-diameter/2,diameter/2-position.y,0);
    const center=new Vec3(319,41-this.craftCenterY(),0),radius=Vec3.distance(center,p);let touched=false;
    tween(n).to(.22,{position:center,scale:Vec3.ONE},{easing:'quadOut'})
      .call(()=>this.playBeadImpact(type))
      .delay(.035)
      .to(.64,{position:p,scale:new Vec3(diameter/82,diameter/82,1)},{easing:craftSpring,onUpdate:()=>{
        if(!touched&&Vec3.distance(center,n.position)>=radius){touched=true;this.bumpCraftNeighbors(index);this.playBeadImpact(type,.2);}
      }})
      .call(()=>{
        if(this.craftFlights.get(index)?.node!==n)return;this.clearCraftFlight(index);
        const target=this.slotNodes[index];
        target.children.filter(child=>child.getComponent(Label)).forEach(child=>{child.removeFromParent();child.destroy();});
        this.craftShadow(target,index);this.craftImage(type,target,index);
      }).start();
  }
  private bumpCraftNeighbors(index:number) {
    if(this.save.reduced)return;
    this.slotNodes.forEach((slot,i)=>{
      const count=this.slotNodes.length,gap=Math.min((i-index+count)%count,(index-i+count)%count);
      if(gap<1||this.craftFlights.has(i))return;
      const p=this.slotPos(i),side=(i-index+count)%count<count/2?1:-1,amount=22*Math.exp(-gap*.48);
      slot.children.filter(child=>/^(bead-|charm-)/.test(child.name)||child.name==='Bead contact shadow').forEach(child=>{
        const flow=this.craftFlows.get(child)||{rest:child.position.clone(),x:0,y:0,vx:0,vy:0,tx:0,ty:0};
        flow.vx+=(-(p.y-this.craftCenterY())*side+(p.x-360)*.3)/this.craftRadius()*amount*13;
        flow.vy+=(-(p.x-360)*side-(p.y-this.craftCenterY())*.3)/this.craftRadius()*amount*13;
        this.craftFlows.set(child,flow);
      });
    });
  }
  private dragCraftNeighbors(index:number,dx:number,dy:number) {
    if(this.save.reduced)return;
    this.slotNodes.forEach((slot,i)=>{
      if(i===index||this.craftFlights.has(i))return;
      const count=this.slotNodes.length,gap=Math.min((i-index+count)%count,(index-i+count)%count),weight=Math.exp(-gap*.6);
      slot.children.filter(child=>/^(bead-|charm-)/.test(child.name)||child.name==='Bead contact shadow').forEach(child=>{
        const flow=this.craftFlows.get(child)||{rest:child.position.clone(),x:0,y:0,vx:0,vy:0,tx:0,ty:0};
        flow.tx=Math.max(-28,Math.min(28,dx*.35))*weight;flow.ty=Math.max(-28,Math.min(28,dy*.35))*weight;
        this.craftFlows.set(child,flow);
      });
    });
  }
  private releaseCraftFlow() {this.craftFlows.forEach(flow=>{flow.tx=0;flow.ty=0;});}
  private localPoint(e: EventTouch) {
    // getUILocation already accounts for SHOW_ALL letterboxing; page origin is top left.
    const p=e.getUILocation();return new Vec3(p.x,p.y-1280,0);
  }
  private bindCraftDrag(n: Node,index: number,hitNode=n) {
    let start: Vec3|null=null, original: Vec3|null=null, dragged=false;
    let baseFacing='out',shownFacing='out';
    const dragFacing=(p:Vec3)=>{
      if(this.contestEntry||!MATERIALS[this.workingDraft[index]]?.id||canRotateMaterial(this.workingDraft[index]))return null;
      const half=n.getComponent(UITransform)!.contentSize.width/2,rx=original.x+half-360,ry=original.y-half+this.craftCenterY(),dx=p.x-start.x,dy=p.y-start.y;
      const radius=this.craftRadius(),radial=(dx*rx+dy*ry)/radius,tangent=(-dx*ry+dy*rx)/radius,change=Math.hypot(rx+dx,ry+dy)-radius;
      return Math.abs(change)>18&&Math.abs(radial)>Math.abs(tangent)?change<0?'in':'out':null;
    };
    const previewFacing=(facing:string)=>{
      if(facing===shownFacing||!MATERIALS[this.workingDraft[index]]?.id)return;
      const p=this.slotPos(index),angle=Math.atan2(p.y-this.craftCenterY(),p.x-360),type=this.workingDraft[index],before=materialPlacement(type,angle,shownFacing),after=materialPlacement(type,angle,facing),diameter=this.craftDiameter(index);
      n.children.forEach(child=>{
        if(child.name.startsWith('charm-'))child.angle=after.angle;
        if(child.name==='Bead contact shadow'||child.name==='Selected groove')child.setPosition(child.position.x+(after.offsetX-before.offsetX)*diameter,child.position.y-(after.offsetY-before.offsetY)*diameter);
      });shownFacing=facing;
    };
    hitNode.on(Node.EventType.TOUCH_START,(e: EventTouch)=>{
      if(hitNode!==n)e.propagationStopped=true;
      if(this.modal)return;
      if(this.craftFlights.has(index)){this.clearCraftFlight(index);this.craftImage(this.workingDraft[index],n,index);}
      start=this.localPoint(e);original=n.position.clone();dragged=false;Tween.stopAllByTarget(n);n.setScale(1,1,1);
      baseFacing=shownFacing=this.workingFacings[index];
    });
    hitNode.on(Node.EventType.TOUCH_MOVE,(e: EventTouch)=>{
      if(hitNode!==n)e.propagationStopped=true;
      if(!start||this.workingDraft[index]===null)return;
      const p=this.localPoint(e);if(Vec3.distance(start,p)>14){dragged=true;this.craftTap=null;}
      if(dragged){this.dragCraftNeighbors(index,p.x-start.x,p.y-start.y);const facing=dragFacing(p);previewFacing(facing||baseFacing);n.setSiblingIndex(this.page.children.length-1);if(facing)n.setPosition(original);else n.setPosition(original.x+p.x-start.x,original.y+p.y-start.y);}
    });
    const finishDrag=(e: EventTouch)=>{
      this.releaseCraftFlow();
      if(hitNode!==n)e.propagationStopped=true;
      if(!start||this.modal)return;
      if(dragged){const p=this.localPoint(e);
        // Match the illustrated tray rim; only a completed outward drop removes a piece.
        if(Math.hypot(p.x-360,p.y+this.craftCenterY())>this.craftPlateRadius()+2){start=null;this.slot=index;this.removeCraftBead();return;}
        const facing=dragFacing(p);
        if(facing){if(facing!==baseFacing){this.remember();const facings=this.workingFacings;facings[index]=facing;this.workingFacings=facings;this.persist();}this.slot=index;start=null;this.render();return;}
      }
      if(dragged){const half=n.getComponent(UITransform)?.contentSize.width/2||46,p={x:n.position.x+half,y:n.position.y-half};let target=-1,nearest=Infinity;
        for(let i=0;i<this.slotNodes.length;i++){const s=this.slotPos(i),d=Math.hypot(s.x-p.x,-s.y-p.y);if(d<nearest){target=i;nearest=d;}}
        // Any drop inside the tray snaps to its nearest groove; dropping back on the source is a no-op.
        if(target>=0&&target!==index){this.remember();const sizes=this.workingSizes,facings=this.workingFacings;[sizes[index],sizes[target]]=[sizes[target],sizes[index]];[facings[index],facings[target]]=[facings[target],facings[index]];[this.workingDraft[index],this.workingDraft[target]]=[this.workingDraft[target],this.workingDraft[index]];this.workingSizes=sizes;this.workingFacings=facings;this.slot=target;this.persist();this.playBeadImpact(this.workingDraft[target]);}
      }else{start=null;this.selectCraftSlot(index);return;}
      start=null;this.render();
    };
    hitNode.on(Node.EventType.TOUCH_END,finishDrag);
    hitNode.on(Node.EventType.TOUCH_CANCEL,(e?:EventTouch)=>{
      this.releaseCraftFlow();
      // Creator renames an outside release to CANCEL; its original input code still identifies a real release.
      if(e?.getEventCode?.()==='touch-end'){finishDrag(e);return;}
      if(hitNode!==n&&e)e.propagationStopped=true;if(original)n.setPosition(original);previewFacing(baseFacing);start=null;dragged=false;this.craftTap=null;
    });
  }
  private sample() {
    if(this.contestEntry){this.contestSample();return;}
    const o=this.currentOrder();this.dialog('sample','参考配色');
    this.bracelet(o.palette,360,500,160,this.overlay);
    this.text('一份配色灵感，可以改成自己的喜欢。\n'+BEADS[o.main].name+'搭配'+BEADS[o.accent].name+'\n颜色、数量和吊坠都不作限制。',105,710,510,120,25,INK,this.overlay,true);
    this.button('按参考排珠',130,874,460,64,()=>{
      if(rules.draftCounts(o.palette).some((n,i)=>n>craftMaterialStock(this.save,i)))return this.toast('珠材还未采到或数量不足，先去采珠。');
      this.remember();this.workingDraft=[...o.palette];this.workingCharm=craftMaterialStock(this.save,charmType(o.charm))>0?o.charm:'none';this.migrateDraftCharm();this.slot=-1;this.persist();this.closeModal();this.render();
    },this.overlay,true);
  }
  private contest() {
    this.image('contest-background',0,84,720,1056);
    this.text('A SMALL OCCASION, A LITTLE COURAGE',38,112,390,32,17,MUTED);
    this.text('偶尔，去参加一场比赛',38,153,400,49,32,INK);
    this.text('街坊主题赛 · 累计售出 1、3、5 件作品后收到邀请。',38,222,644,37,21,MUTED);
    this.text('赛事提供练习珠材 · 免费参加 · 尽情尝试配色',96,305,528,42,21,SAGE,this.page,true);
    COMPETITIONS.forEach((event,i)=>{
      const y=[380,615,854][i],entry=this.save.competitions.entries.find((e:any)=>e.id===event.id);
      const unlocked=salesProgress(this.save)>=event.unlock,resuming=this.save.competitions.draft?.id===event.id;
      this.box('Competition '+event.id,31,y,658,217);
      this.text(event.title,237,y+19,432,43,30,INK);
      this.text(event.description,200,y+68,469,38,20,MUTED);
      this.text(`${BEADS[event.main].short}≥8 · ${BEADS[event.accent].short}≥3 · ${CHARMS[event.charm]}`,200,y+111,469,34,20,SAGE);
      this.text(entry?entry.medal+' · '+entry.score+' 分':unlocked?'邀请已送达 · 金奖 '+event.reward+' 金':'累计售出 '+event.unlock+' 件作品后邀请',202,y+157,236,42,19,MUTED,this.page,true);
      const name=entry?'查看参赛作品':unlocked?resuming?'继续参赛':'报名参加':'等待下一次邀请';
      if(!unlocked)this.rect('Locked invitation '+event.id,472,y+154,200,49,'#eee9e0ed',this.page,14,'#d8cbb9');
      this.text(name,476,y+154,191,49,24,!unlocked?MUTED:i===0?INK:'#fff9eb',this.page,true);
      this.hitButton(name,472,y+154,200,49,()=>entry?this.contestResult(event.id):this.enterCompetition(event.id),unlocked);
    });
  }
  private enterCompetition(id:string,replace=false) {
    const old=this.save.competitions.draft,next=beginCompetition(this.save,id,replace);
    if(!next){
      if(old&&old.id!==id&&!replace){
        this.dialog('contest-switch','换一个主题参加？');
        this.text('切换主题会放下这份未提交的参赛草稿。\n自由制作的手串草稿会继续保留。',105,412,510,180,28,INK,this.overlay,true);
        this.button('继续当前作品',135,722,450,62,()=>{this.closeModal();this.navigate('contestCraft');},this.overlay,true);
        this.button('放下参赛草稿并换题',135,814,450,60,()=>this.enterCompetition(id,true),this.overlay);
      }
      return;
    }
    if(old?.id!==id){this.contestUndo=[];this.contestGhost=false;}
    this.save=next;this.persist();this.navigate('contestCraft');
  }
  private contestRules() {
    this.info('街坊评审 · 100 分制','主题色：6颗得30分，8颗得45分。\n辅助色：3颗得20分。主题吊坠：10分。\n相对珠槽呼应：共25分。\n1与7、2与8，依次到6与12；每对同色加分。\n90分金奖、75分银奖、60分铜奖。\n金奖限定纪念挂饰会陈列在小店。\n已提交作品保留原评审成绩。');
  }
  private contestSample() {
    const event=COMPETITIONS.find(e=>e.id===this.contestEntry?.id);if(!event)return;
    const palette=competitionPalette(event.id)!;
    this.dialog('contest-sample','一点配色灵感');this.bracelet(palette,360,500,145,this.overlay);
    this.text('先从主题色与辅助色开始，\n再调整排列，寻找相对珠槽的呼应。\n这只是起点，也可以做自己的设计。',105,715,510,130,26,INK,this.overlay,true);
    this.button(this.contestGhost?'隐藏参考虚影':'显示参考虚影',135,918,450,62,()=>{this.contestGhost=!this.contestGhost;this.closeModal();this.render();},this.overlay,true);
  }
  private contestConfirm() {
    const draft=this.contestEntry,event=COMPETITIONS.find(e=>e.id===draft?.id);
    if(!event||!evaluateCompetition(event.id,draft.beads,draft.charm))return;
    this.dialog('contest-submit','把作品交给街坊评审');
    this.bracelet(draft.beads,360,520,140,this.overlay,8,draft.beadSizes);
    this.text(event.title+'\n'+event.theme,105,720,510,85,26,SAGE,this.overlay,true);
    this.text('提交后本场作品定稿，不能再次改动。\n免费参赛，不扣珠材或体力。',105,817,510,86,24,MUTED,this.overlay,true);
    this.button('提交评审',135,946,450,62,()=>{
      const next=submitCompetition(this.save);if(!next)return this.toast('作品尚未完成，或本场已提交。');
      this.save=next;this.contestUndo=[];this.persist();this.play('success');this.navigate('contest');this.contestResult(event.id);
    },this.overlay,true);
  }
  private contestResult(id:string) {
    const entry=this.save.competitions.entries.find((e:any)=>e.id===id);if(!entry)return;
    const event=COMPETITIONS.find(e=>e.id===id)!;
    this.dialog('contest-result',event.title+' · 评审结果');
    const medal=entry.score>=90?'#d2b566':entry.score>=75?'#b7bdb4':entry.score>=60?'#bf9777':'#a4b08e';
    this.ellipse('Contest medal',360,373,45,45,medal,this.overlay,'#9c8766');
    this.text('✦',318,334,84,78,48,PAPER,this.overlay,true);
    this.text(entry.medal,105,428,510,50,32,SAGE,this.overlay,true);
    this.bracelet(entry.beads,360,577,85,this.overlay,8,entry.beadSizes);this.image('charm-'+entry.charm,340,655,40,45,this.overlay);
    this.text('总分 '+entry.score+' / 100',105,706,510,44,29,INK,this.overlay,true);
    this.text(`主题色 ${entry.theme}/45 · 辅助色 ${entry.accent}/20\n吊坠 ${entry.detail}/10 · 珠槽呼应 ${entry.echo}/25`,105,759,510,82,24,MUTED,this.overlay,true);
    this.text(entry.score>=90?'“配色与细节都很完整，愿你继续做喜欢的作品。”':entry.score>=60?'“我们看见你的心意了，下次试试让相对珠子呼应。”':'“谢谢你把第一步交给我们，继续自由尝试吧。”',105,846,510,70,24,SAGE,this.overlay,true);
    this.text('本场奖励 '+entry.reward+' 金币 · 已入账'+(entry.score>=90?' · 限定挂饰已陈列':''),105,921,510,32,22,GOLD,this.overlay,true);
    this.button('收好这份纪念',135,970,450,56,()=>this.closeModal(),this.overlay,true);
  }
  private confirmDelivery() {
    if(!Object.values(craftChecks(this.save)).every(Boolean))return this.toast('先放入喜欢的珠子，并备齐当前作品的珠材。');
    this.navigate('packing');
  }
  private packing() {
    const price=suggestedPrice(this.save.draft);
    this.text('我的手作 · 成品确认',100,49,520,62,38,INK,this.page,true);
    this.button('返回修改',566,119,122,48,()=>this.navigate('craft'));
    this.image('pencil-packing-box',40,190,640,540);
    const work=this.box('Packed work',0,0,0,0);
    this.bracelet(this.save.draft.filter(t=>t!==null),0,0,119,work,8,normalizeBeadSizes(this.save.draft,this.save.draftSizes,this.save.beadSize).filter((_,i)=>this.save.draft[i]!==null),this.save.charm,normalizeBeadFacings(this.save.draft,this.save.draftFacings).filter((_,i)=>this.save.draft[i]!==null));
    // Fit the entire preview, including rotated charms, inside the box cushion.
    this.fitBracelet(work,238,430,244,180);
    this.text('给这份手作起个名字',140,750,440,55,32,INK,this.page,true);
    this.nameField(this.save.draftName||'',824,this.page,value=>{this.save.draftName=value;this.persist();});
    this.text(this.save.draft.filter(t=>t!==null).length+' 件材质 · 建议 '+price+' 金币',100,960,520,40,25,SAGE,this.page,true);
    if(this.save.customers?.active?.status==='accepted'){
      const fit=customerFit(this.save.customers.active.style,this.save.draft,this.save.charm);
      this.button(fit.ok?'保存并交付定制':'查看定制要求',100,1030,520,64,()=>fit.ok?this.completeCustomerPacking():this.customerDialog(),this.page,fit.ok);
    }
    this.button('保存作品',62,1130,284,82,()=>this.completePacking(),this.page);
    this.button('保存并上架',374,1130,284,82,()=>this.completePacking(true),this.page,true);
  }
  private completePacking(list=false) {
    if(this.screen!=='packing')return;
    const before=this.save,next=finishWork(before);if(!next)return this.toast('珠材不足或作品尚未完成，请返回修改。');
    const id=next.commerce.nextId-1;this.save=next;this.persist();
    if(this.storageFailed){this.save=before;return this.toast('作品未能保存，请检查存储空间后重试。');}
    this.undo=[];this.play('success');this.salesTab='ready';this.navigate('orders');
    if(list){
      this.listingDialog(id);
      if(before.firstWorkFree)this.toast('首作已保存！下件作品的材料可通过三消获得。');
    }else if(before.firstWorkFree){
      this.dialog('first-work-saved','第一件作品完成！');
      this.text('作品已保存。接下来玩三消，收集下一件作品的珠材。',105,360,510,130,30,INK,this.overlay,true);
      this.button('去三消采珠',130,579,460,66,()=>this.matchIntro(),this.overlay,true);
      this.button('查看已保存的作品',130,675,460,54,()=>this.closeModal(),this.overlay);
    }else this.toast('作品已保存，可在「待上架」中放进橱窗。');
  }

  private completeCustomerPacking() {
    const active=this.save.customers?.active;if(this.screen!=='packing'||active?.status!=='accepted')return;
    const crafted=finishWork(this.save);if(!crafted)return this.toast('珠材不足，请返回修改。');
    const id=crafted.commerce.nextId-1,next=deliverCustomer(crafted,active.id,id);
    if(!next){this.customerDialog();return this.toast('作品尚未符合定制要求，用料未扣除。');}
    if(!this.commitCustomer(next))return;
    this.undo=[];this.salesTab='sold';this.navigate('orders');this.customerReceipt(next.commerce.works.find(work=>work.id===id));
  }

  private deliverOrder() {
    if(rules.pendingDelivery(this.save))return;
    const next=rules.deliver(this.save);
    if(!next)return this.toast('交付条件尚未满足。');
    this.save=next;this.undo=[];
    this.persist();this.play('success');this.closeModal();this.clear(this.notices);this.toastGeneration++;
    this.screen='delivery';this.render();
  }
  private delivery() {
    const receipt=rules.pendingDelivery(this.save);
    if(!receipt){this.screen='home';this.home();return;}
    const {order:o,work,repeat}=receipt,history=repeat?this.save.repeatCollection:this.save.collection;
    this.image('pencil-handover',0,0,720,768);
    this.rect('Delivery complete seal',264,112,192,36,'#718366ed',this.page,18);
    this.text('委托已交付',269,112,182,36,21,PAPER,this.page,true);
    const thanks=this.rect('Thank you note',514,752,174,70,'#fff8e8',this.page,3,'#b9946b');
    this.rect('Thank you note lining',6,6,162,58,'#fff8e8',thanks,1,'#d6bb92');
    this.text('感谢您的光临！',10,13,154,43,20,INK,thanks,true);
    this.text(o.customer+' · '+o.name,38,785,466,39,23,INK,this.page,true);
    this.rect('Delivery receipt shadow',30,840,660,300,'#b99b72',this.page,12);
    this.rect('Delivery receipt',27,831,666,300,'#fff9ec',this.page,12,'#9b7a55');
    this.rect('Delivery receipt lining',38,842,644,278,'#fff9ec',this.page,8,'#d4bea0');
    this.text('交付作品',54,853,202,38,29,INK,this.page,true);
    const preview=this.rect('Delivered work',52,901,204,194,'#efe6d4',this.page,14,'#c9b292');
    this.bracelet(work.beads,102,89,76,preview);
    this.image('charm-'+work.charm,88,147,28,34,preview);
    this.text((work.beads.length+(charmType(work.charm)>=0?1:0))+' 件珠材 · '+CHARMS[work.charm],53,1098,202,22,16,MUTED,this.page,true);
    const lines=this.box('Receipt dividers',0,0,720,1280).addComponent(Graphics);
    lines.strokeColor=color('#d4bea0');lines.lineWidth=2;
    lines.moveTo(273,-856);lines.lineTo(273,-1107);lines.moveTo(289,-976);lines.lineTo(662,-976);lines.stroke();
    this.text('金币',290,854,155,37,27,INK,this.page,true);
    this.ellipse('Reward coin',309,924,20,20,'#e5c278',this.page,'#b28c45');
    this.ellipse('Reward coin inner',309,924,15,15,'#f3d494',this.page,'#cba75c');
    this.text('✦',291,904,36,38,27,'#b38b3c',this.page,true);
    this.text('+'+o.reward,336,898,113,48,33,INK,this.page,true);
    this.text('信誉',476,854,173,37,27,INK,this.page,true);
    this.text('★',472,895,45,51,38,'#d9b35f',this.page,true);
    this.text('+'+o.rep,521,897,128,45,30,SAGE,this.page,true);
    const milestone=Math.max(50,Math.ceil(this.save.rep/50)*50),progress=Math.min(1,this.save.rep/milestone);
    this.rect('Reputation track',484,945,168,12,'#d4c7b2',this.page,6);
    this.rect('Earned reputation',484,945,Math.max(4,168*progress),12,'#dfba6b',this.page,6);
    this.text('累计 '+this.save.rep+' / '+milestone,478,958,180,20,15,MUTED,this.page,true);
    this.text(repeat?'回头客收藏 · 第 '+receipt.number+' 单':'收藏解锁 · '+this.save.collection.length+' / '+ORDERS.length,286,982,375,37,25,INK,this.page,true);
    for(let i=0;i<6;i++){
      const item=history[i],x=287+i*62;
      const n=this.rect('Receipt collection '+i,x,1030,56,70,item?'#f6ecda':'#ede4d4',this.page,9,item&&item===work?'#a58e55':'#d0bca0');
      if(item){
        this.bracelet(item.beads,28,30,20,n);
        this.image('charm-'+item.charm,22,48,12,14,n);
      }else{
        const g=this.box('Locked collection',0,0,56,70,n).addComponent(Graphics);
        g.strokeColor=color('#c1ac8f');g.lineWidth=3;g.ellipse(28,-28,8,12);g.stroke();
        this.rect('Lock body',16,28,24,23,'#d3c1a5',n,5,'#bea78a');
        this.ellipse('Lock keyhole',28,39,2,4,'#b49a78',n);
      }
    }
    const button=this.button('继续营业',163,1163,394,78,()=>this.continueDelivery(),this.page,true);
    button.children.find(n=>n.getComponent(Label))!.getComponent(Label)!.fontSize=34;
  }
  private continueDelivery() {
    if(this.screen!=='delivery')return;
    const receipt=rules.pendingDelivery(this.save);if(!receipt)return;
    const {order:o,repeat}=receipt;
    this.save.deliveryReceipt=null;this.persist();this.navigate('home');
    if(repeat){this.toast(o.customer+'收到了手串，下一份委托已送达。');return;}
    const invitation=COMPETITIONS.find(event=>event.unlock===this.save.completed.length);
    if(invitation)this.toast('收到比赛邀请：'+invitation.title+'，首页可参加。');
    if(o.id==='daisy'){
      const receive=()=>{this.save=rules.recordFirstStep(this.save,'secondOrder');this.persist();this.navigate('orderArrival');},counts=rules.draftCounts(receipt.work.beads);
      const feedback=counts[0]>=8?'这些珍珠的颜色真温柔，妈妈一定会喜欢这朵小花。':'绿玉衬着这朵小花，清清淡淡的，正是妈妈喜欢的样子。';
      const show=()=>{const stage=this.dialogueStage('first-feedback','林阿姨收到了手串','林阿姨',feedback,[['林阿姨',feedback]],show,receive);
        this.button('领取下一份委托',344,1180,294,56,receive,stage,true);};show();return;
    }
    const nextStory=()=>this.startStory(STORIES.findIndex(story=>story.afterOrder===o.id));
    if(o.id!=='sea'){nextStory();return;}
    const gift=this.save.collection.find((item:any)=>item.id==='sea').gift;
    const blessing=SEA_BLESSINGS.find(b=>b.id===gift.blessing)!.text;
    const response=seaResponse(this.save).replace(/^小满：/,'');
    const depart=()=>{this.closeModal();nextStory();};
    const show=()=>{
      const stage=this.dialogueStage('sea-response','小满把祝福读了两遍','小满',response,
        [['祝福卡',blessing],['小满',response]],show,depart);
      this.text('祝福卡 · '+blessing,82,1138,556,35,20,SAGE,stage);
      this.button('目送她出发',396,1180,242,56,depart,stage,true);
    };show();
  }
  private seaChat(questionId='') {
    if(!this.save.completed.includes('daisy'))return;
    const question=SEA_QUESTIONS.find(q=>q.id===questionId);
    const leave=()=>{this.closeModal();this.render();};
    const records=[['小满','我想要蓝色。第一次自己出远门，有点怕。'],
      ...this.save.seaHeart.facts.flatMap((id:string)=>{const q=SEA_QUESTIONS.find(q=>q.id===id)!;return [['阿禾',q.ask],['小满',q.answer],['阿禾',q.follow.replace(/^阿禾：/,'')]];})];
    const stage=this.dialogueStage('sea-chat','听听小满的故事','小满',question?question.answer+'\n'+question.follow:records[0][1],records,()=>this.seaChat(questionId),leave,true);
    SEA_QUESTIONS.forEach((q,i)=>this.button((this.save.seaHeart.facts.includes(q.id)?'✓ ':'')+q.ask,82,1002+i*61,556,53,()=>{
      const next=askSea(this.save,q.id);if(next){this.save=next;this.persist();}this.seaChat(q.id);
    },stage,this.save.seaHeart.facts.includes(q.id)));
    this.button('把这份心意记住',246,1191,392,52,leave,stage,true);
  }
  private seaPacking() {
    this.dialog('sea-packing','亲手写一句祝福');
    const state=this.save.seaHeart,gift=state.gift;
    this.rect('Sea wrapping paper',100,340,520,184,gift.paper==='sky'?'#dce9ec':'#fff8e8',this.overlay,14,'#ccb99a');
    this.rect('Sea wrapping ribbon',112,496,496,13,gift.ribbon==='blue'?'#91b6c4':'#9bad87',this.overlay,3);
    this.ellipse('Ribbon bow left',340,499,23,9,gift.ribbon==='blue'?'#91b6c4':'#9bad87',this.overlay);
    this.ellipse('Ribbon bow right',382,499,23,9,gift.ribbon==='blue'?'#91b6c4':'#9bad87',this.overlay);
    this.bracelet(this.save.draft,360,432,72,this.overlay);
    const choose=(field:string,id:string)=>{const next=chooseSeaGift(this.save,field,id);if(!next)return;this.save=next;this.persist();this.seaPacking();};
    SEA_BLESSINGS.forEach((b,i)=>{
      const open=!b.requires||state.facts.includes(b.requires);
      this.button((gift.blessing===b.id?'✓ ':'')+b.text+(open?'':b.id==='slow'?'（聊聊担心）':'（聊聊家人）'),100,586+i*59,520,51,()=>choose('blessing',b.id),this.overlay,gift.blessing===b.id,open);
    });
    SEA_PAPERS.forEach((paper,i)=>this.button((gift.paper===paper.id?'✓ ':'')+paper.name,100+i*268,778,252,49,()=>choose('paper',paper.id),this.overlay,gift.paper===paper.id,!paper.requires||state.facts.includes(paper.requires)));
    SEA_RIBBONS.forEach((ribbon,i)=>this.button((gift.ribbon===ribbon.id?'✓ ':'')+ribbon.name,100+i*268,841,252,49,()=>choose('ribbon',ribbon.id),this.overlay,gift.ribbon===ribbon.id,!ribbon.requires||state.facts.includes(ribbon.requires)));
    this.button('再听听她的故事',100,909,252,45,()=>this.seaChat(),this.overlay);
    this.button('保存包装选择',368,909,252,65,()=>{this.closeModal();this.render();},this.overlay,true);
    this.text('蓝色纸与丝带：聊过想看的风景后可选。',100,991,520,32,18,MUTED,this.overlay,true);
  }
  private seaPhoto(y=348) {
    const photo=this.rect('Xiaoman travel photograph',105,y,510,260,'#fffbef',this.overlay,6,'#c9b995');
    this.rect('Dawn sky',14,14,482,192,'#dbe4df',photo,0);
    this.ellipse('Sunrise sun',342,88,32,32,'#ecd3a0',photo);
    this.rect('Morning sea',14,112,482,94,'#a8c5c5',photo,0);
    const waves=this.box('Pencil sea waves',14,112,482,94,photo).addComponent(Graphics);
    waves.lineWidth=2;waves.strokeColor=color('#e7e8cf');
    for(let i=0;i<9;i++){const x=23+(i*83)%400,wy=13+(i*19)%70;waves.moveTo(x,-wy);waves.bezierCurveTo(x+18,-wy-5,x+43,-wy+5,x+68,-wy);waves.stroke();}
    this.text('小满的第一次独行 · 海边日出',20,211,470,40,22,INK,photo,true);
  }
  private seaVisit() {
    if(!seaVisitReady(this.save)){this.seaRecord();return;}
    this.dialog('sea-visit','小满带回了一阵海风');this.seaPhoto();
    this.text('小满：这是我第一次自己看日出。\n我也坐错过车，可后来还是到了。\n\n她摊开旅行带回的小吊坠：\n“帮我把这次旅行，也留在手串上吧。”',105,638,510,225,26,INK,this.overlay);
    this.text('选一枚旅行纪念 · 不消耗库存',105,874,510,35,21,MUTED,this.overlay,true);
    const finish=(charm:string)=>{const next=finishSeaVisit(this.save,charm);if(!next)return;this.save=next;this.persist();this.closeModal();this.render();this.seaRecord();};
    this.button('添一朵小雏菊',105,940,246,58,()=>finish('daisy'),this.overlay,true);
    this.button('添一颗小爱心',369,940,246,58,()=>finish('heart'),this.overlay,true);
  }
  private seaRecord() {
    this.dialog('sea-memory','海风订单 · 心意手账');
    if(this.save.seaHeart.visited){
      this.seaPhoto();
      this.text('小满：“原来勇敢不一定是不害怕，\n也可以是害怕着，还是去看了日出。”\n\n旅行留影已收进手账，'+CHARMS[this.save.seaHeart.travelCharm]+'纪念挂件已添在作品上。',105,638,510,205,27,INK,this.overlay);
      this.button('看看后来这条手串',135,920,450,62,()=>this.collectionPreview('sea'),this.overlay,true);
    }else if(seaVisitReady(this.save)){
      this.text('门口的风铃响了。\n小满拿着一张旅行留影，站在阳光里。',105,390,510,210,29,SAGE,this.overlay,true);
      this.button('听听她后来的故事',135,885,450,65,()=>this.seaVisit(),this.overlay,true);
    }else{
      const facts=this.save.seaHeart.facts.map((id:string)=>SEA_QUESTIONS.find(q=>q.id===id)?.detail).join('\n\n');
      this.text(facts||'先完成第一份委托，再听小满聊聊她的第一次独自旅行。',105,360,510,300,27,INK,this.overlay);
      this.text(this.save.completed.includes('sea')?'她已经出发。完成“温柔也有力量”后，留意门口的风铃。':'听过的话、写下的祝福，都会留在这里。',105,720,510,120,24,MUTED,this.overlay,true);
      if(this.save.completed.includes('daisy'))this.button('重温出发前的聊天',135,928,450,60,()=>this.seaChat(),this.overlay);
    }
  }
  private matchIntro(fromHome=false) {
    if(this.busy)return;
    if(!fromHome&&this.save.firstWorkFree&&this.save.firstSteps?.craft){this.navigate('craft');return this.toast('完成并保存第一件作品后，就能玩三消采珠。');}

    const preview=rules.newSession(42,this.save.level);
    preview.materialTypes.forEach(type=>{void this.loadFrame(this.materialArt(type));});
    this.dialog('intro',`第 ${this.save.level} 关 · ${preview.title}`);
    this.text('通关 '+rules.gatherRewardRange(preview).min+'～'+rules.gatherRewardRange(preview).max+' 颗 · 未过关保留六成',100,340,520,50,25,SAGE,this.overlay,true);
    rules.goalProgress(preview).forEach((g:any,i:number)=>{
      this.rect('Level objective '+i,107,482+i*51,506,44,'#e7ebdb',this.overlay,12);
      this.text(g.label+'  '+g.target,125,482+i*51,470,44,25,INK,this.overlay,true);
    });
    this.text('通关或用完步数领取奖励\n提前退出不领奖',100,710,520,100,28,INK,this.overlay,true);
    this.button('开始采珠 · '+preview.moves+' 步',130,879,460,66,()=>this.startMatch(),this.overlay,true);
    this.button('返回自由手作',130,969,460,54,()=>this.navigate('craft'),this.overlay);
  }
  private materialNeed() {
    const stock=BEADS.map((_,i)=>materialStock(this.save,i));
    const missing=rules.total(stock)===0;
    const parts=this.orderMaterialDeficits().flatMap((n:number,i:number)=>n?[BEADS[i].short+' '+n+' 颗']:[]);
    return parts.length?'当前草稿还缺：'+parts.join(' · '):missing?'先采集喜欢的珠材，DIY 种类与颗数自由。':'可用珠材 '+rules.total(stock)+' 颗 · 配色与吊坠由你决定';
  }
  private orderMaterialDeficits() {
    return rules.draftCounts(this.save.draft).map((n:number,i:number)=>Math.max(0,n-materialStock(this.save,i)));
  }
  private async startMatch() {
    if(this.busy)return;


    if(rules.refreshEnergy(this.save).energy<1){this.toast('体力不足');return;}
    this.setBusy(true);
    const preview=rules.newSession(42,this.save.level);
    const frames=await Promise.all(preview.materialTypes.map(type=>this.loadFrame(this.materialArt(type))));
    this.setBusy(false);
    if(this.disposed)return;
    if(frames.some(frame=>!frame)){this.toast('珠子未加载完成，请重试。');return;}
    this.bankGather();
    this.save=rules.refreshEnergy(this.save);if(this.save.energy<1)return this.toast('体力不足，稍等一会儿，或先去做手串。');
    if(this.gatherEffects)this.clear(this.gatherEffects);
    this.returnScreen=this.screen==='match'?this.returnScreen:this.screen;const wasFull=this.save.energy>=10;this.save.energy--;if(wasFull)this.save.energyAt=Date.now();
    this.save=rules.recordFirstStep(this.save,'firstGather');this.persist();
    this.session=rules.newSession(Date.now()%1000000,this.save.level);this.selected=-1;this.tool='';this.hint=[];this.gatherUnlocks=[];this.closeModal();this.screen='match';this.render();
  }

  private boardPos(i: number, edited=true) {
    const x=48+(i%8)*CELL,y=BOARD_Y+Math.floor(i/8)*CELL;
    const template=edited?this.layouts.get(layoutKey('match',x,y,72,72,new Map())):null;
    return template?template.position.clone():new Vec3(x,-y,0);
  }
  private match() {
    const s=this.session;if(!s){this.screen='home';this.home();return;}
    if(s.level===1&&s.moves===rules.levelConfig(1).moves)this.hint=rules.findMove(s.board)||[];
    this.text(`第 ${s.level} 关 · ${s.title}`,38,105,644,46,30,INK,this.page,true);
    this.rect('Moves shadow',40,206,112,107,'#cfb98e',this.page,20);
    this.rect('Moves card',40,198,112,107,'#728467',this.page,20,'#c6b681');
    this.movesLabel=this.text(String(s.moves),45,198,102,67,43,PAPER,this.page,true);
    this.text('步数',45,265,102,33,26,PAPER,this.page,true);
    this.goalLabels=[];
    const goals=rules.goalProgress(s),width=510/goals.length;
    goals.forEach((g:any,i:number)=>{
      if(goals.length>3){
        const columns=goals.length>4?3:2,w=510/columns,x=167+(i%columns)*w,y=198+Math.floor(i/columns)*56;
        this.rect('Goal '+i,x,y,w-10,51,'#fffaf0',this.page,12,'#d6c6a5');
        if(g.kind==='color')this.image(this.materialArt(this.boardType(g.type)),x+5,y+7,34,34);
        else if(g.kind==='total')this.text('✦',x+5,y+4,34,39,25,GOLD,this.page,true);else this.obstacleArt(g.kind,x+5,y+6,34,this.page);
        this.text(g.label,x+42,y+1,w-57,23,17,MUTED);
        this.goalLabels.push(this.text(`${Math.min(g.current,g.target)}/${g.target}`,x+42,y+25,w-57,23,18,g.current>=g.target?SAGE:INK,this.page,true));
        return;
      }
      const x=167+i*width;
      this.rect('Goal '+i,x,198,width-10,107,'#fffaf0',this.page,17,'#d6c6a5');
      if(g.kind==='color')this.image(this.materialArt(this.boardType(g.type)),x+12,209,43,43);
      else if(g.kind==='total')this.text('✦',x+10,207,47,45,31,GOLD,this.page,true);else this.obstacleArt(g.kind,x+10,207,47,this.page);
      this.text(g.label,x+60,209,width-78,39,20,MUTED);
      this.goalLabels.push(this.text(`${Math.min(g.current,g.target)} / ${g.target}`,x+8,252,width-26,44,28,g.current>=g.target?SAGE:INK,this.page,true));
    });
    this.rect('Board shadow',33,326,654,646,'#cbb58e',this.page,22);
    this.rect('Board frame',35,324,650,648,'#d8c49f',this.page,22,'#ad8a60');
    this.rect('Board paper grid',48,340,624,624,'#fbf6ea',this.page,0,'#d7c5a5');
    for(let i=0;i<=8;i++){this.rect('Board grid vertical '+i,48+i*78,340,1,624,'#dfcfb4',this.page,0);this.rect('Board grid horizontal '+i,48,340+i*78,624,1,'#dfcfb4',this.page,0);}
    s.board.forEach((type: number,i: number)=>{
      const n=this.makeBoardBead(i,type,s.specials?.[i]||'');this.boardNodes.push(n);this.bindBoard(n,i);
      const special=s.specials?.[i],obstacle=s.obstacles?.[i];
      this.accessibleButton(`${this.hint.includes(i)?'提示格 ':''}第${Math.floor(i/8)+1}行第${i%8+1}列 ${MATERIALS[this.boardType(type)].name}${special?' '+(special==='burst'?'花束珠':'丝线珠'):''}${obstacle?' '+(obstacle==='paper'?'纸袋':'线结'):''}`,()=>this.boardClick(i));
    });
    this.drawObstacles(s.obstacles);
    this.rect('Match footer',42,976,636,172,'#fff9ef',this.page,10,'#c9b693');
    for(let i=1;i<6;i++)this.rect('Match collected divider '+i,50+i*106,985,2,65,'#d2c0a0',this.page,0);
    this.rect('Match footer row divider',50,1050,620,2,'#d2c0a0',this.page,0);
    for(let i=1;i<4;i++)this.rect('Match tool divider '+i,44+i*159,1058,2,77,'#d2c0a0',this.page,0);
    s.collected.forEach((count: number,i: number)=>{this.image(this.materialArt(this.boardType(i)),50+i*106,991,43,43);this.text(String(count),94+i*106,989,53,49,25,INK,this.page,true);});
    ['hammer','bloom','shuffle','hint'].forEach((id,i)=>{
      const names=['小木槌','花开十字','重新排珠','灵感提示'];
      const button=this.button(names[i]+(id==='hint'?'':` ${s.tools[id]}`),44+i*159,1063,143,64,()=>this.selectTool(id),this.page,this.tool===id,id==='hint'||s.tools[id]>0);
      const label=button.getComponentsInChildren(Label)[0];
      label.string=['敲珠','十字','重排','提示'][i]+(id==='hint'?'':` ${s.tools[id]}`);label.fontSize=30;label.lineHeight=38;
    });
    if(this.tool)this.text(this.tool==='hammer'?'点珠子敲掉':'点珠子消除整行整列',38,1146,644,53,28,INK,this.page,true);
  }
  private makeBoardBead(i:number,type:number,special='',row?:number) {
    const p=this.boardPos(i,false),active=this.selected===i||this.hint.includes(i);
    const n=this.box('Cell '+i,p.x,row===undefined?-p.y:BOARD_Y+row*CELL,72,72);
    if(active)this.ellipse('Selected bead',36,36,34,34,'#f5dfa530',n,GOLD);
    this.image(this.materialArt(this.boardType(type)),-1,-1,74,74,n);
    if(special)this.drawSpecial(n,special);
    return n;
  }
  private drawSpecial(n:Node,special:string) {
    const g=this.box('Special jewel '+special,0,0,72,72,n).addComponent(Graphics);
    const paint=(points:number[][],fill:string)=>{
      const p=points.map(([x,y])=>special==='column'?[72-y,x]:[x,y]);
      g.fillColor=color(fill);g.moveTo(p[0][0],-p[0][1]);p.slice(1).forEach(([x,y])=>g.lineTo(x,-y));g.close();g.fill();
    };
    if(special==='burst'){
      g.fillColor=color('#5d315f55');g.ellipse(37,-39,25,25);g.fill();
      for(let k=0;k<6;k++){
        const a=k*Math.PI/3,x=36+Math.cos(a)*15,y=36+Math.sin(a)*15;
        g.fillColor=color('#b472b0');g.strokeColor=color('#865c32');g.lineWidth=1.5;g.ellipse(x,-y,11,11);g.fill();g.stroke();
        g.fillColor=color('#efb8de');g.ellipse(x-2,-y+3,6,4);g.fill();
      }
    }else{
      const arrow=[[4,36],[21,21],[21,29],[51,29],[51,21],[68,36],[51,51],[51,43],[21,43],[21,51]];
      paint(arrow.map(([x,y])=>[x,y+3]),'#694c3470');paint(arrow,'#93713c');
      paint([[8,36],[19,26],[19,32],[53,32],[53,26],[64,36],[53,46],[53,40],[19,40],[19,46]],'#258faa');
      paint([[8,36],[19,26],[19,32],[53,32],[53,26],[64,36],[14,36]],'#7cdddf');
      paint([[19,40],[53,40],[53,46],[64,36],[59,36],[51,42],[21,42],[19,46]],'#1c617f');
    }
    paint([[36,23],[47,36],[36,49],[25,36]],'#9c642c');
    paint([[36,26],[44,36],[36,46],[28,36]],'#edb342');
    paint([[36,26],[36,36],[28,36]],'#ffe293');paint([[36,36],[44,36],[36,46]],'#bc792c');
  }
  private drawObstacles(obstacles:any[]=[]) {
    this.obstacleNodes.forEach(n=>{if(n?.isValid)n.destroy();});this.obstacleNodes=[];
    obstacles.forEach((kind,i)=>{
      if(!kind)return;
      const p=this.boardPos(i),n=this.obstacleArt(kind,p.x,-p.y,72,this.page);n.name='Obstacle '+i;
      // Obstacles decorate a fixed board cell; gestures pass through to its bead.
      this.obstacleNodes[i]=n;
    });
  }
  private obstacleArt(kind:string,x:number,y:number,size:number,parent:Node) {
    const n=this.box('Obstacle illustration '+kind,x,y,size,size,parent),g=n.addComponent(Graphics),scale=size/72;
    n.getComponent(UITransform)!.setContentSize(72,72);n.setScale(scale,scale,1);
      if(kind==='paper'){
        g.fillColor=color('#d9bd86');g.roundRect(5,-65,62,58,8);g.fill();
        g.strokeColor=color('#a3804e');g.lineWidth=2;g.roundRect(5,-65,62,58,8);g.stroke();
        g.moveTo(6,-21);g.lineTo(66,-21);g.moveTo(27,-21);g.bezierCurveTo(18,-7,38,-5,36,-20);g.bezierCurveTo(45,-4,57,-15,36,-21);g.stroke();
      }else{
        g.strokeColor=color('#a98456');g.lineWidth=4;g.moveTo(4,-15);g.bezierCurveTo(19,-63,53,-10,68,-57);g.moveTo(4,-57);g.bezierCurveTo(25,-7,50,-65,68,-15);g.stroke();
        g.strokeColor=color('#f9e4bd');g.lineWidth=1.5;g.ellipse(36,-36,10,7);g.stroke();
      }
    return n;
  }
  private bindBoard(n: Node,i: number) {
    let start: Vec3|null=null,didSwipe=false;
    n.on(Node.EventType.TOUCH_START,(e: EventTouch)=>{if(this.modal)return;start=this.localPoint(e);didSwipe=false;});
    n.on(Node.EventType.TOUCH_MOVE,(e: EventTouch)=>{
      if(!start||didSwipe||this.tool)return;const p=this.localPoint(e),dx=p.x-start.x,dy=p.y-start.y;
      if(Math.max(Math.abs(dx),Math.abs(dy))<28)return;didSwipe=true;
      const j=i+(Math.abs(dx)>Math.abs(dy)?dx>0?1:-1:dy>0?-8:8);if(rules.adjacent(i,j))this.swap(i,j);
    });
    n.on(Node.EventType.TOUCH_END,()=>{if(start&&!didSwipe)this.boardClick(i);start=null;});
    n.on(Node.EventType.TOUCH_CANCEL,()=>{start=null;});
  }
  private boardClick(i: number) {
    if(this.modal||this.session?.status!=='playing')return;
    if(this.busy){this.queued=[i];return;}
    if(this.tool){const id=this.tool;this.tool='';this.resolve(rules.useTool(this.session,id,i));return;}
    if(this.session.specials?.[i]){this.resolve(rules.activateSpecial(this.session,i));return;}
    if(this.selected>=0&&rules.adjacent(this.selected,i)){this.swap(this.selected,i);return;}
    this.selected=this.selected===i?-1:i;this.hint=[];this.render();this.play();
  }
  private selectTool(id: string) {
    if(this.busy||this.modal||this.session?.status!=='playing')return;
    if(id==='hint'){this.hint=rules.findMove(this.session.board,this.session.specials,this.session.obstacles)||[];this.selected=-1;this.render();return;}
    if(id==='shuffle'){this.resolve(rules.useTool(this.session,id));return;}
    this.tool=this.tool===id?'':id;this.render();
  }
  private async swap(a: number,b: number) {
    if(this.modal||!rules.adjacent(a,b)||this.session?.status!=='playing')return;
    if(this.busy){this.queued=[a,b];return;}
    const result=rules.move(this.session,a,b);
    if(!result.valid){
      this.setBusy(true);
      await Promise.all([this.animate(this.boardNodes[a],this.boardPos(b),.16),this.animate(this.boardNodes[b],this.boardPos(a),.16)]);
      await Promise.all([this.animate(this.boardNodes[a],this.boardPos(a),.16),this.animate(this.boardNodes[b],this.boardPos(b),.16)]);
      this.setBusy(false);this.selected=-1;this.render();this.toast('这两颗还不能消除，再试试其他相邻珠子。');this.consumeInput();return;
    }
    await this.resolve(result,[a,b]);
  }
  private animate(n: Node,position: Vec3,duration: number,scale?: Vec3) {
    return new Promise<void>(resolve=>{
      if(!n?.isValid){resolve();return;}
      if(this.save.reduced){n.setPosition(position);if(scale)n.setScale(scale);resolve();return;}
      tween(n).to(duration,scale?{position,scale}:{position},{easing:'quadInOut'}).call(resolve).start();
    });
  }
  private async resolve(result: any,pair?: number[]) {
    if(!result.valid)return this.toast('这个工具已经用完了。');
    const previous=rules.gatheredMaterials(this.session),gathered=rules.gatheredMaterials(result.session).map((n,i)=>n-previous[i]);
    this.setBusy(true);this.selected=-1;this.hint=[];
    if(pair){await Promise.all([this.animate(this.boardNodes[pair[0]],this.boardPos(pair[1]),.18),this.animate(this.boardNodes[pair[1]],this.boardPos(pair[0]),.18)]);
      [this.boardNodes[pair[0]],this.boardNodes[pair[1]]]=[this.boardNodes[pair[1]],this.boardNodes[pair[0]]];}
    const frames=result.frames||[];
    const visual={...this.session,moves:result.session.moves,collected:[...this.session.collected],cleared:{...this.session.cleared}};
    if(this.movesLabel)this.movesLabel.string=String(result.session.moves);
    for(let chain=0;chain<frames.length;chain++){
      const frame=frames[chain];
      this.play(frame.activated?.length?'special':chain?'chain-'+Math.min(3,chain):'clear',.6);
      if(frame.activated?.length){
        frame.activated.forEach((special:any)=>this.specialFlash(special.index,special.kind));
        if(!this.save.reduced)await new Promise<void>(done=>this.scheduleOnce(done,.16));
      }
      if(!this.save.reduced)await Promise.all(frame.hit.map((i:number)=>this.animate(this.boardNodes[i],this.boardPos(i),.07,new Vec3(1.1,1.1,1))));
      frame.hit.forEach((i:number)=>{
        visual.collected[frame.before[i]]++;
        if(!this.save.reduced)this.beadSpark(i,frame.before[i],chain);
      });
      await Promise.all(frame.hit.map((i:number)=>this.animate(this.boardNodes[i],this.boardPos(i),.13,new Vec3(.02,.02,1))));
      frame.hit.forEach((i:number)=>this.boardNodes[i].destroy());
      for(const kind of ['paper','thread'])visual.cleared[kind]=(visual.cleared[kind]||0)+(frame.cleared?.[kind]||0);
      this.updateGoals(visual);
      this.drawObstacles(frame.obstaclesAfter);
      (frame.created||[]).forEach((created:any)=>{
        const n=this.boardNodes[created.index];if(n?.isValid){this.drawSpecial(n,created.kind);if(!this.save.reduced){n.setScale(.85,.85,1);tween(n).to(.16,{scale:new Vec3(1.13,1.13,1)}).to(.12,{scale:Vec3.ONE}).start();}}
      });
      const next: Node[]=[], tasks: Promise<void>[]=[];
      frame.falls.forEach((fall:any)=>{
        let n=fall.from===null?null:this.boardNodes[fall.from];
        if(!n?.isValid){n=this.makeBoardBead(fall.to,fall.type,fall.special||'',0);n.setScale(.05,.05,1);this.bindBoard(n,fall.to);}
        else {n.off(Node.EventType.TOUCH_START);n.off(Node.EventType.TOUCH_MOVE);n.off(Node.EventType.TOUCH_END);n.off(Node.EventType.TOUCH_CANCEL);this.bindBoard(n,fall.to);}
        next[fall.to]=n;tasks.push(this.animate(n,this.boardPos(fall.to),.16+Math.max(0,Math.floor(fall.to/8)-Math.max(0,fall.fromRow))*.03,Vec3.ONE).then(async()=>{
          if(!this.save.reduced){n.setScale(1.015,.985,1);await this.animate(n,this.boardPos(fall.to),.09,Vec3.ONE);}
        }));
      });
      this.boardNodes=next;await Promise.all(tasks);this.drawObstacles(frame.obstaclesAfter);this.play('land',.4);
      if(chain>0)this.chainLabel(chain+1);
    }
    this.session=result.session;this.bankGather();this.setBusy(false);this.render();
    this.gatherFeedback(gathered,frames);
    if(this.session.status==='playing')this.consumeInput();else{this.queued=null;this.result();}
  }
  private gatherFeedback(gathered:number[],frames:any[]) {
    if(this.gatherEffects)this.clear(this.gatherEffects);
    const amount=rules.total(gathered);if(amount<=0)return;
    if(!this.gatherEffects)this.gatherEffects=this.container('Gather receipts',this.page.parent||this.node);
    const message='本关采集 +'+amount+' 颗';
    this.accessibility?.announce(message);
    const badge=this.rect('Gather count',38,153,644,39,PAPER,this.gatherEffects,12,'#d8c7ae');
    this.text(message,4,0,636,39,24,SAGE,badge,true);
    if(this.save.reduced){this.scheduleOnce(()=>{if(badge.isValid){badge.removeFromParent();badge.destroy();}},1.5);return;}
    const hits=frames.flatMap(frame=>frame.hit.map((index:number)=>({index,type:frame.before[index]})));
    const earned=gathered.flatMap((n,type)=>Array(n).fill(type)),count=Math.min(10,earned.length);
    for(let i=0;i<count;i++){
      const type=earned[Math.floor(i*earned.length/count)],hit=hits.find(hit=>hit.type===type);
      const p=this.boardPos(hit?.index??Math.max(0,this.session.board.indexOf(type)));
      const n=this.image(this.materialArt(this.boardType(type)),p.x+16,16-p.y,40,40,this.gatherEffects);
      n.name='Gather bead '+i;
      tween(n).delay(i*.035).to(.16,{position:new Vec3(p.x+16+(i%3-1)*20,54+p.y,0),scale:new Vec3(1.12,1.12,1)},{easing:'quadOut'})
        .to(.62,{position:new Vec3(278,-35,0),scale:new Vec3(.35,.35,1)},{easing:'quadIn'})
        .call(()=>{n.removeFromParent();n.destroy();}).start();
    }
    const opacity=badge.addComponent(UIOpacity);
    tween(opacity).delay(1.2).to(.25,{opacity:0}).call(()=>{badge.removeFromParent();badge.destroy();}).start();
  }
  private updateGoals(s:any) {
    rules.goalProgress(s).forEach((g:any,i:number)=>{
      const label=this.goalLabels[i];if(!label?.isValid)return;
      label.string=g.current>=g.target?'✓ 已完成':`${g.current} / ${g.target}`;
      label.color=color(g.current>=g.target?SAGE:INK);
    });
  }
  private beadSpark(index:number,type:number,chain:number) {
    const p=this.boardPos(index),cx=p.x+36,cy=-p.y+36;
    for(let k=0;k<3;k++){
      const n=this.ellipse('Pencil glint',cx,cy,3+k,3+k,k===0?'#fff9db':MATERIALS[this.boardType(type)].color),opacity=n.addComponent(UIOpacity);
      const a=(index*2.3+k*2.1),distance=18+k*9;
      tween(n).to(.27,{position:new Vec3(n.position.x+Math.cos(a)*distance,n.position.y+Math.sin(a)*distance,0),scale:new Vec3(.15,.15,1)},{easing:'quadOut'}).call(()=>n.destroy()).start();
      tween(opacity).to(.27,{opacity:0}).start();
    }
  }
  private specialFlash(index:number,kind:string) {
    if(this.save.reduced)return;
    const p=this.boardPos(index),cx=p.x+36,cy=-p.y+36;
    const n=kind==='burst'?this.ellipse('Flower burst',cx,cy,108,108,'#f8e4a86e',this.page,'#f5dc9e'):
      kind==='row'?this.rect('Thread row',44,cy-8,632,16,'#fff0c1dc',this.page,8):this.rect('Thread column',cx-8,BOARD_Y,16,618,'#fff0c1dc',this.page,8);
    const opacity=n.addComponent(UIOpacity);tween(opacity).to(.28,{opacity:0}).call(()=>n.destroy()).start();
  }
  private chainLabel(chain:number) {
    if(this.save.reduced){this.accessibility?.announce(chain+' 连消');return;}
    const n=this.rect('Chain paper',234,636,252,61,'#fff7e5ee',this.page,22,'#c4a46c');
    this.text(chain+' 连消 · '+(chain>2?'灵感盛放':'配色正好'),5,0,242,61,27,SAGE,n,true);
    const opacity=n.addComponent(UIOpacity);
    tween(n).to(.44,{position:new Vec3(234,-607,0)},{easing:'quadOut'}).call(()=>n.destroy()).start();
    tween(opacity).delay(.18).to(.26,{opacity:0}).start();
  }
  private consumeInput() { const q=this.queued;this.queued=null;if(q?.length===2)this.swap(q[0],q[1]);else if(q?.length===1)this.boardClick(q[0]); }
  private result() {
    this.bankGather();const won=this.session.status==='won';
    this.dialog('result',won?'珠盒又多了一点光':'这一趟，也有收获');if(won)this.play('success');
    this.text(won?'第 '+this.session.level+' 关完成':'本关未过关 · 保留六成奖励',100,337,520,46,28,SAGE,this.overlay,true);
    const reward=rules.gatheredMaterials(this.session),types=reward.flatMap((n:number,i:number)=>n?[i]:[]);
    this.text('获得 '+types.length+' 种珠材，共 '+rules.total(reward)+' 颗',100,394,520,44,25,INK,this.overlay,true);
    types.forEach((type:number,i:number)=>{const width=520/Math.max(1,types.length),x=100+i*width;this.image(this.materialArt(this.boardType(type)),x+(width-96)/2,479,96,96,this.overlay);this.text('+'+reward[type],x,581,width,42,28,SAGE,this.overlay,true);if(this.gatherUnlocks.includes(this.boardType(type)))this.text('新解锁',x,449,width,27,18,SAGE,this.overlay,true);});
    if(!won){const unfinished=rules.goalProgress(this.session).filter(g=>g.current<g.target).map(g=>g.label+' '+g.current+'/'+g.target);
      const lines=Array.from({length:Math.ceil(unfinished.length/2)},(_,i)=>unfinished.slice(i*2,i*2+2).join('   ·   '));
      this.text(lines.join('\n'),100,629,520,86,19,MUTED,this.overlay,true);}
    this.button(won?'去串手串':'带着珠材回制作',130,won?705:735,460,68,()=>won?this.claim():this.leaveGather(),this.overlay,true);
    if(!won)this.button('重新采珠 · 1 体力',130,824,460,56,()=>this.startMatch(),this.overlay);
  }
  private bankGather() {
    if(!this.session)return;
    const next=rules.bankEarlyCollection(this.save,this.session);this.gatherUnlocks.push(...MATERIALS.flatMap((_,i)=>!this.save.materialUnlocked[i]&&next.save.materialUnlocked[i]?[i]:[]));this.save=next.save;this.session=next.session;this.persist();
  }
  private leaveGather() {this.bankGather();this.session=null;this.save=rules.recordFirstStep(this.save,'craft');this.persist();this.navigate('craft');}
  private claim() {
    if(this.session?.status!=='won'||this.session.claimed)return;
    this.bankGather();this.session.claimed=true;this.save.level++;this.save=rules.recordFirstStep(this.save,'craft');this.persist();this.session=null;this.navigate('craft');this.toast('珠材已收好，自由做一条喜欢的手串吧。');
  }

  private pauseMatch() {
    if(this.busy||!['match','craft','contestCraft'].includes(this.screen)||this.screen==='match'&&this.session?.status!=='playing')return;
    this.stopVideo();this.clear(this.overlay);this.modal='pause';this.musicFromPause=false;this.dialogueState=null;
    this.clear(this.notices);this.toastGeneration++;
    this.accessibility?.showDialog('暂停游戏');
    for(const [node,key] of this.layoutKeys)if(key==='pause'||key.startsWith('pause/'))this.layoutKeys.delete(node);
    for(const key of this.layoutCounts.keys())if(key.startsWith('pause/'))this.layoutCounts.delete(key);
    const stage=this.container('Pause menu',this.overlay);this.layoutKeys.set(stage,'pause');
    this.rect('Pause backdrop',0,0,720,1280,'#40382d80',stage,0).addComponent(BlockInputEvents);
    this.image('pencil-pause-panel',24,182,660,868,stage);
    this.text('暂停游戏',230,309,275,67,46,'#674526',stage,true);
    const rows=[['音乐',this.save.music.enabled,()=>{this.save.music.enabled=!this.save.music.enabled;this.music?.update(this.save.music);}],['音效',this.save.sound,()=>this.toggleSound()],['减少动效',this.save.reduced,()=>{this.save.reduced=!this.save.reduced;}]] as const;
    rows.forEach(([label,enabled,change],i)=>{
      const y=421+i*78,row=this.box('Pause '+label,191,y,351,67,stage),icon=this.box('Pause icon '+i,5,13,40,40,row).addComponent(Graphics);
      icon.strokeColor=color('#94703e');icon.fillColor=color('#c3a06b');icon.lineWidth=2.5;
      if(i===0){this.text('♫',0,0,40,40,38,'#a4814e',icon.node,true);}
      else if(i===1){icon.moveTo(4,-16);icon.lineTo(12,-16);icon.lineTo(23,-7);icon.lineTo(23,-34);icon.lineTo(12,-25);icon.lineTo(4,-25);icon.close();icon.fill();icon.moveTo(29,-13);icon.bezierCurveTo(36,-17,36,-23,29,-29);icon.stroke();}
      else {icon.ellipse(19,-16,9,10);icon.stroke();icon.moveTo(6,-33);icon.lineTo(31,-33);icon.moveTo(3,-4);icon.lineTo(37,-38);icon.stroke();}
      this.text(label,54,0,183,62,31,'#674526',row);
      this.rect('Toggle border',241,9,94,46,'#ae8a58',row,23,'#8d6d43');
      this.rect('Toggle track',245,13,86,38,enabled?'#b6bf8a':'#c9bba6',row,19,'#ead2a3');
      this.ellipse('Toggle knob',enabled?310:266,32,18,18,'#fff6e5',row,'#e2c69a');
      this.text(enabled?'开':'关',enabled?249:291,15,34,33,17,enabled?'#526149':'#7e715d',row,true);
      const toggle=()=>{change();this.persist();this.pauseMatch();};
      this.bindTap(row,()=>{if(!this.busy){this.play();toggle();}});
      this.accessibleButton(label+'：'+(enabled?'开启':'关闭'),toggle,stage);
      this.rect('Pause row divider',195,y+66,339,1,'#d3bfa1',stage,0);
    });
    this.button('切歌 / 音量',235,658,250,43,()=>this.musicDialog(true),stage);
    this.pauseButton('继续游戏',157,720,407,103,()=>this.closeModal(),stage);
    this.button(this.screen==='match'?'重新开始':'清空本件',137,858,210,66,()=>this.pauseRestart(),stage);
    this.button('返回店铺',374,858,210,66,()=>this.pauseLeave(),stage);
    this.text(this.screen==='match'?'继续保留本局 · 重开消耗 1 体力':'当前作品草稿已保存',169,827,382,27,18,MUTED,stage,true);
    this.layoutKeys.forEach((key,node)=>{if(!key.startsWith('pause/'))return;const source=this.layouts.get(key)?.getComponent(AtelierLayout),drawing=node.getComponent(Graphics);if(source&&drawing&&source.drawing!==source.originalDrawing)source.redraw(drawing);});
  }
  private pauseButton(label:string,x:number,y:number,w:number,h:number,action:()=>void,parent:Node) {
    const n=this.box('Button: '+label,x,y,w,h,parent);
    this.image('pencil-pause-button',0,0,w,h,n);
    this.text(label,12,0,w-24,h,w>300?39:26,'#fff4d9',n,true);
    this.bindTap(n,(e:EventTouch)=>{e.propagationStopped=true;if(!this.busy){this.play();action();}});
    this.accessibleButton(label,action,parent);
  }
  private pauseRestart() {
    this.dialog('pause-restart',this.screen==='match'?'重新开始本关？':'重新制作当前作品？');
    this.text(this.screen==='match'?('重开会放下本局进度，不发放本关珠材。')+'\n重新开始消耗 1 体力，已有库存与作品不变。':'只清空正在制作的珠子。\n成品、吊坠和库存保留，可用撤销找回作品。',105,402,510,198,27,INK,this.overlay,true);
    this.button('继续当前游戏',130,711,460,66,()=>this.pauseMatch(),this.overlay,true);
    this.button(this.screen==='match'?'重开本关 · 1 体力':'清空本件',130,811,460,66,()=>{
      if(this.modal!=='pause-restart')return;
      if(this.screen==='match'){this.startMatch();return;}
      this.remember();this.workingDraft=Array(12).fill(null);this.slot=-1;this.persist();this.closeModal();this.render();
    },this.overlay);
  }
  private pauseLeave() {
    if(this.screen!=='match'){this.navigate('home');return;}
    this.dialog('pause-leave','返回店铺？');
    this.text(('提前退出不发放本关珠材，已有库存保留。')+'\n已消耗体力不会返还，作品草稿继续保留。',105,421,510,174,27,INK,this.overlay,true);
    this.button('继续当前游戏',130,711,460,66,()=>this.pauseMatch(),this.overlay,true);
    this.button('确认返回店铺',130,811,460,66,()=>{if(this.modal!=='pause-leave')return;this.session=null;this.navigate('home');},this.overlay);
  }
  private drawRoom() {
    const p=this.save.renovation.repairs;
    this.ellipse('Room contact shadow',360,625,293,58,'#846d4020');
    this.polygon('Left plaster wall',[[58,404],[360,282],[360,440],[58,562]],p.wall?'#eee1c8':'#d3c3a4');
    this.polygon('Right plaster wall',[[360,282],[662,404],[662,562],[360,440]],p.wall?'#e5d4b5':'#c4b494');
    this.polygon('Floor foundation',[[58,562],[360,440],[662,562],[662,576],[360,698],[58,576]],'#9b7e5d');
    this.polygon('Wood floor',[[58,562],[360,440],[662,562],[360,684]],p.floor?'#dbbf92':'#bba582');
    this.image('pencil-plaster',0,270,720,430);
    this.image('pencil-floor',58,440,604,244).getComponent(Sprite)!.color=color(p.floor?'#e5cba0':'#bda98b');
    this.polygon('Left wall coping',[[52,398],[360,273],[369,279],[61,404]],'#c6a580');
    this.polygon('Right wall coping',[[360,273],[668,398],[659,404],[351,279]],'#c6a580');
    const g=this.box('Pencil room grain',0,0,720,1280).addComponent(Graphics);
    g.strokeColor=color('#9f805558');g.lineWidth=1.3;
    for(let i=1;i<9;i++){
      const t=i/9;g.moveTo(58+302*t,-(562-122*t));g.lineTo(360+302*t,-(684-122*t));
      g.moveTo(58+302*t,-(562+122*t));g.lineTo(360+302*t,-(440+122*t));
    }g.stroke();
    g.strokeColor=color('#ac9375');g.lineWidth=4;
    g.moveTo(58,-551);g.lineTo(360,-429);g.lineTo(662,-551);g.moveTo(360,-283);g.lineTo(360,-429);g.stroke();
    if(!p.wall){g.strokeColor=color('#927959');g.lineWidth=2;g.moveTo(105,-405);g.lineTo(118,-432);g.lineTo(109,-458);g.lineTo(130,-480);g.moveTo(605,-419);g.lineTo(588,-443);g.lineTo(600,-478);g.stroke();}
    this.polygon('Window oak frame',[[153,385],[300,326],[300,432],[153,491]],'#b79b74');
    this.polygon('Window glass',[[162,390],[291,338],[291,424],[162,476]],p.window?'#caddd0':'#a7b6aa');
    this.polygon('Window mullion',[[224,365],[230,363],[230,450],[224,452]],'#b79b74');
    this.polygon('Window crossbar',[[162,429],[291,377],[291,383],[162,435]],'#b79b74');
    if(p.window){
      this.polygon('Curtain left',[[146,380],[170,370],[170,467],[153,489]],'#97ab87');
      this.polygon('Curtain right',[[282,325],[307,315],[307,424],[291,444]],'#97ab87');
      this.polygon('Afternoon sunlight',[[175,520],[281,478],[408,534],[301,578]],'#f9e8b750',this.page,'#f9e8b750');
    }else{const crack=this.box('Window crack',0,0,720,1280).addComponent(Graphics);crack.strokeColor=color('#778377');crack.lineWidth=2;crack.moveTo(191,-382);crack.lineTo(206,-410);crack.lineTo(190,-445);crack.stroke();}
    const deskTier=this.save.upgrades.desk,displayTier=this.save.upgrades.display;
    this.polygon('Display cabinet side',[[549,409],[575,397],[575,533],[549,545]],'#998363');
    this.polygon('Display cabinet face',[[427,360],[549,409],[549,545],[427,496]],displayTier?'#b4ad8a':'#a18c6e');
    this.polygon('Display cabinet top',[[427,360],[453,348],[575,397],[549,409]],'#cebd99');
    for(let i=0;i<2;i++){
      const y=377+i*60;
      this.polygon('Cabinet pane',[[438,y],[538,y+40],[538,y+82],[438,y+42]],displayTier?'#d1d9c7':'#bdac8d');
      if(displayTier){this.image('bead-'+i,454,y+5,23,23);this.image('charm-daisy',500,y+26,23,23);}
    }
    if(displayTier>=2)this.polygon('Cabinet crown',[[424,357],[485,368],[552,406],[552,415],[424,363]],'#d4bd83');
    if(displayTier===3){
      this.polygon('Cabinet gilded trim',[[435,369],[541,412],[541,527],[435,484]],'#00000000',this.page,'#c8a454');
      this.ellipse('Cabinet gold handle',531,472,4,6,'#d6b66a');
      this.image('charm-star',478,437,24,27);
    }
    this.ellipse('Desk shadow',300,567,107,30,'#6a59302a');
    for(const [x,y] of [[213,509],[299,546],[384,513]])this.polygon('Desk leg',[[x,y],[x+10,y+4],[x+8,y+72],[x,y+68]],'#9d805e');
    this.polygon('Desk front',[[194,494],[302,538],[302,554],[194,510]],'#b29570');
    this.polygon('Desk right',[[302,538],[401,498],[401,514],[302,554]],'#987c5b');
    this.polygon('Worktop',[[194,494],[293,454],[401,498],[302,538]],deskTier?'#dbc9a3':'#bda17c');
    if(deskTier){
      this.polygon('Beading mat',[[229,492],[285,469],[359,500],[303,522]],'#f2e5c7');
      this.ellipse('Desk bracelet',291,495,25,11,'#c7bd9e',this.page,'#9c956f');
      this.image('bead-0',268,480,21,21);this.image('bead-3',300,488,20,20);
    }
    if(deskTier>=2){this.image('charm-moon',342,492,22,26);this.polygon('Sketchbook',[[218,491],[244,481],[264,489],[238,500]],'#fcf5e6');}
    if(deskTier===3){
      this.ellipse('Desk lamp glow',361,483,30,14,'#ffe1a04d');
      this.ellipse('Desk lamp base',366,487,14,6,'#c6a464');
      this.rect('Desk lamp stem',363,449,5,37,'#b7965a');
      this.polygon('Desk lamp shade',[[355,432],[376,440],[385,460],[344,445]],'#f5ddb0');
    }
    this.ellipse('Chair shadow',168,586,49,17,'#66543025');
    this.image(FURNITURE[0].art[this.save.upgrades.chair],121,465,104,151);
    if(this.save.upgrades.chair===3){
      this.ellipse('Chair embroidered cushion',171,553,24,11,'#eee4cc',this.page,'#c7ab78');
      this.image('charm-daisy',160,541,22,22);
    }
    this.save.competitions.entries.filter(e=>e.score>=90).forEach((entry,i)=>{
      const event=COMPETITIONS.find(e=>e.id===entry.id)!;
      this.ellipse('Gold keepsake mount '+entry.id,475+i*44,354+i*18,20,24,'#f4e4b4',this.page,'#ae8544');
      this.image('charm-'+event.charm,459+i*44,335+i*18,32,37);
    });
    const spotPositions:Record<string,number[]>={
      'box-left':[148,585],'box-right':[531,585],'papers':[371,630],
      'glass-1':[195,391],'glass-2':[259,366],'glass-3':[195,436],'glass-4':[259,411],
      'dust-1':[103,563],'dust-2':[252,610],'dust-3':[451,620],'dust-4':[599,558],
    };
    CLEAN_SPOTS.forEach(spot=>{
      if(this.save.renovation.cleared.includes(spot.id))return;
      const [cx,cy]=spotPositions[spot.id],x=cx-31,y=cy-24;
      const n=this.rect('Clean '+spot.id,x,y,62,48,spot.kind==='clutter'?'#b89b6d':'#8d826797',this.page,spot.kind==='clutter'?4:23);
      this.text(spot.kind==='clutter'?'收':'擦',0,0,62,48,28,'#f8e7bb',n,true);
      let elapsed=0,done=false;
      const clean=()=>{if(done||this.modal)return;done=true;const next=rules.cleanSpot(this.save,spot.id);if(next){this.save=next;this.persist();this.play('land');n.active=false;this.scheduleOnce(()=>this.render(),0);}};
      const scrub=()=>{elapsed+=.1;if(elapsed>=.55){this.unschedule(scrub);clean();}};
      n.on(Node.EventType.TOUCH_START,()=>{elapsed=0;if(spot.kind!=='clutter')this.schedule(scrub,.1);});
      n.on(Node.EventType.TOUCH_MOVE,()=>{elapsed+=.14;if(elapsed>.45)clean();});
      n.on(Node.EventType.TOUCH_END,()=>{this.unschedule(scrub);clean();});
      n.on(Node.EventType.TOUCH_CANCEL,()=>{this.unschedule(scrub);});
      this.accessibleButton(spot.name,clean);
    });
  }
  private decor() {
    const progress=rules.shopProgress(this.save);
    this.title('A LITTLE HOME, A LITTLE AT A TIME','把小店，慢慢变成家',progress.stage+' · 焕新 '+progress.percent+'%');
    this.drawRoom();
    this.text(`打扫进度 ${progress.cleaned}/${CLEAN_SPOTS.length} · 点按收拾，滑动擦灰`,38,693,644,40,21,SAGE,this.page,true);
    REPAIRS.forEach((r,i)=>{
      const done=this.save.renovation.repairs[r.id];
      if(done){this.text('✓ '+r.result,38+i*219,753,206,66,22,SAGE,this.page,true);return;}
      this.button((!rules.isShopClean(this.save)?'先打扫 · ':'')+r.title+' · '+r.price+' 金',38+i*219,753,206,66,()=>{
        const next=rules.repairShop(this.save,r.id);if(!next)return this.toast(!rules.isShopClean(this.save)?'先把杂物与灰尘清理干净。':'金币还不够，上架作品赚取金币后再来吧。');
        this.revealRenovation(next,r.id);
      },this.page,false,rules.isShopClean(this.save));
    });
    FURNITURE.forEach((f,i)=>{
      const tier=this.save.upgrades[f.id],y=837+i*103;
      const card=this.rect('Furniture '+f.id,38,y,644,89,'#fffaf0',this.page,14,'#dfd1b6');
      this.text(f.title,58,y+6,400,34,26);
      this.text(f.names[tier]+' · '+(tier?'支线已解锁':'升级解锁支线'),58,y+45,392,30,18,MUTED);
      const details=()=>this.info(f.title,f.text+'\n每次升级提升约4.4%焕新进度。\n当前：'+f.names[tier]);this.bindTap(card,details);this.accessibleButton('了解'+f.title,details);
      if(tier===f.prices.length-1){this.text('✓ 已升满',484,y+20,178,50,24,SAGE,this.page,true);return;}
      this.button('升级 '+f.prices[tier+1]+' 金',484,y+20,178,50,()=>{
        const next=rules.purchase(this.save,f.id,tier+1);if(!next)return this.toast(!rules.isShopClean(this.save)?'先打扫干净，再把新家具请进来。':'金币不足，去售卖一件作品吧。');
        this.revealRenovation(next,f.id);
      },this.page,true,rules.isShopClean(this.save));
    });
    this.button('查看生活支线',488,212,194,54,()=>this.navigate('journal'));
  }
  private async revealRenovation(next:any,id:string) {
    if(this.busy)return;
    const previous=this.save;
    this.save=next;this.persist();this.render();this.setBusy(true);
    if(!this.save.reduced){
      // Overlay the old room, then reveal the already-saved renovation underneath.
      const priorChildren=new Set(this.page.children);this.save=previous;this.drawRoom();this.save=next;
      const oldRoom=this.container('Before renovation',this.page);
      this.page.children.filter(n=>n!==oldRoom&&!priorChildren.has(n)).forEach(n=>n.parent=oldRoom);
      const fade=oldRoom.addComponent(UIOpacity);
      tween(fade).delay(.2).to(.7,{opacity:0},{easing:'quadInOut'}).call(()=>oldRoom.destroy()).start();
      for(let k=0;k<14;k++){
        const x=100+(k*73)%530,y=350+(k*41)%300,n=this.ellipse('Renovation pencil dust',x,y,5+k%4,5+k%4,'#fff1cbd0'),opacity=n.addComponent(UIOpacity);
        tween(n).to(.8,{position:new Vec3(n.position.x+(k%2?24:-24),n.position.y+45,0),scale:new Vec3(.1,.1,1)},{easing:'quadOut'}).call(()=>n.destroy()).start();
        tween(opacity).to(.8,{opacity:0}).start();
      }
      await new Promise<void>(done=>this.scheduleOnce(done,1));
    }
    this.setBusy(false);this.play('success');
    const moments:any={
      window:{title:'阳光，又回到窗边',line:'奶奶：“这下看珠子的颜色，也更清楚了。”\n\n阿禾拉开窗帘。暖暖的光落在桌上，旧屋里多了一处可以慢慢坐下的地方。',art:'pencil-workshop'},
      wall:{title:'旧墙，也有了新气色',line:'阿禾退后看了看，手上还沾着一点墙灰。\n\n奶奶笑着递来毛巾：“慢慢来，咱们的小店会越来越好。”',art:'pencil-shop'},
      floor:{title:'走起来，心里也踏实了',line:'奶奶在新地板上走了两步，又回头招呼阿禾。\n\n“以后客人来，咱们就能放心请她们进门了。”',art:'pencil-shop'},
      chair:{title:'给奶奶，留一个舒服的位置',line:'奶奶坐下试了试，把旁边的珠盒推近一点。\n\n“你忙你的。我在这儿陪你。”',art:'pencil-workshop'},
      display:{title:'认真做过的，值得被看见',line:'阿禾把作品一条条摆好，给每条手串留出位置。\n\n奶奶：“再放一张小卡，写上是你做的。”',art:'pencil-shop'},
      desk:{title:'下一份心意，从这里开始',line:'珠盒归了位，桌面也宽敞起来。\n\n阿禾摊开新的设计稿。奶奶把茶放在手边：“先喝一口，再慢慢想。”',art:'pencil-workshop'},
    };
    const moment=moments[id]||moments.desk;
    const show=()=>{
      const stage=this.dialogueStage('renovation',moment.title,'小店日常',moment.line,[['小店日常',moment.line]],show,()=>this.closeModal());
      this.rect('Renovated room frame',70,326,580,463,PAPER,stage,22,'#c6ad83');
      const before=new Set(this.page.children),counts=new Map(this.layoutCounts),keys=new Map(this.layoutKeys);
      this.drawRoom();
      const room=this.container('Renovated real room',stage);room.setPosition(54,-95);room.setScale(.88,.88,1);
      this.page.children.filter(n=>!before.has(n)).forEach(n=>{n.removeFromParent();if(n.name.startsWith('Clean ')){n.destroy();return;}n.parent=room;});
      this.layoutCounts=counts;this.layoutKeys=keys;
      this.text('小店焕新 '+rules.shopProgress(this.save).percent+'%',82,1188,250,40,20,SAGE,stage);
      this.button('看看我们的新角落',344,1180,294,56,()=>this.closeModal(),stage,true);
    };show();
  }
  private albumView() {
    const collection=this.albumRepeat?this.save.repeatCollection:this.save.collection;
    const series=(this.albumRepeat?RETURN_ORDERS:ORDERS).filter((_,i)=>this.albumRepeat||this.albumChapter<0||Math.floor(i/2)===this.albumChapter);
    const works=series.map(o=>({...o,work:collection.find((item:any)=>item.id===o.id)||null}));
    const collected=works.filter(o=>o.work).length,query=this.albumQuery.toLocaleLowerCase();
    return {series:this.albumRepeat?'回头客 · 近六单':this.albumChapter<0?'全部剧情':['第一章','第二章','第三章'][this.albumChapter],collected,total:works.length,percent:Math.round(collected/works.length*100),query:this.albumQuery,
      items:works.filter(o=>!query||[o.name,o.customer,BEADS[o.main].name,BEADS[o.accent].name,CHARMS[o.charm]].join(' ').toLocaleLowerCase().includes(query))};
  }
  private album() {
    if(!this.legacyAlbum){this.freeAlbum();return;}
    const view=this.albumView();
    this.image('pencil-album-frame',0,-5,720,1290);
    this.text('时光珍藏 · 返回 DIY ›',220,31,280,32,23,INK,this.page,true);
    this.hitButton('回到我的 DIY 图鉴',220,27,280,40,()=>{this.legacyAlbum=false;this.render();});
    this.button('‹',43,75,48,48,()=>this.navigate('home'));
    const field=this.rect('Collection search',105,75,252,49,'#fffaf2',this.page,24,'#b6977e'),visible=field.active;
    // Assign our labels before activation so EditBox does not create default labels.
    field.active=false;const edit=field.addComponent(EditBox);
    edit.textLabel=this.text('',14,2,224,45,21,INK,field);
    edit.placeholderLabel=this.text('名称 / 顾客',14,2,224,45,20,MUTED,field);
    edit.inputMode=EditBox.InputMode.SINGLE_LINE;edit.maxLength=32;edit.placeholder='名称 / 顾客';edit.string=this.albumSearch;field.active=visible;
    const search=()=>{this.albumQuery=this.albumSearch.trim();this.render();};
    field.on(EditBox.EventType.TEXT_CHANGED,()=>{this.albumSearch=edit.string;});
    field.on(EditBox.EventType.EDITING_RETURN,search);
    this.accessibility?.search?.(this.albumSearch,value=>{this.albumSearch=value.slice(0,32);edit.string=this.albumSearch;},search);
    this.button('系列筛选 ▾',370,75,147,49,()=>this.albumFilter());
    this.button('搜索',529,75,95,49,search,this.page,true);
    this.text('系列完成进度',146,142,360,37,28,INK);
    this.text(view.percent+'%',512,142,78,37,28,INK,this.page,true);
    this.rect('Series progress track',146,187,428,18,'#ddceb8',this.page,9,'#b79674');
    if(view.collected)this.rect('Series collected progress',149,190,422*view.collected/view.total,12,'#8fa17b',this.page,6);
    this.text(view.series+' · '+view.collected+'/'+view.total+(view.query?' · 找到 '+view.items.length+' 件':''),92,211,540,29,21,MUTED,this.page,true);
    if(!view.items.length){
      this.text('没有找到这份心意',100,450,520,60,32,INK,this.page,true);
      this.text('试试作品名称、顾客或珠材颜色。',100,530,520,72,25,MUTED,this.page,true);
      this.button('清空搜索',220,635,280,60,()=>{this.albumSearch='';this.albumQuery='';this.render();},this.page,true);
    }
    view.items.forEach((o,i)=>{
      const x=88+(i%2)*286,y=248+Math.floor(i/2)*246,n=this.box('Collection '+o.id,x,y,258,238);
      this.image('pencil-album-card',0,0,258,238,n);
      if(o.work){
        this.bracelet(o.work.beads,129,98,74,n);
        this.image('charm-'+o.work.charm,115,160,28,28,n);
        if(o.work.travelCharm)this.image('charm-'+o.work.travelCharm,180,142,23,23,n);
        this.image('pencil-album-flower',207,0,39,39,n);
      }else{
        for(let j=0;j<12;j++){const a=j*Math.PI/6-Math.PI/2;this.ellipse('Uncollected bead',129+Math.cos(a)*68,96+Math.sin(a)*68,13,13,'#dfcfb8',n);}
        const lock=this.box('Collection lock',109,68,40,46,n).addComponent(Graphics);lock.lineWidth=4;lock.strokeColor=color('#baa68c');lock.ellipse(20,-13,10,12);lock.stroke();
        this.rect('Lock body',109,83,40,30,'#baa68c',n,6);this.ellipse('Keyhole',129,96,3,5,PAPER,n);
      }
      this.text(o.name,13,185,232,30,23,INK,n,true);
      this.text(o.work?(this.albumRepeat?'第 '+o.work.number+' 单 · ':'已收藏 · ')+o.customer:'尚未收藏',13,216,232,22,17,MUTED,n,true);
      const open=()=>o.work?this.collectionPreview(o.id,this.albumRepeat):this.info('尚未收藏 · '+o.name,'这里珍藏已经完成的故事作品。\n\n现在可以用三消采到的材料自由 DIY，新作品会保存到「我的 DIY 图鉴」，不再需要完成指定配方。');
      this.bindTap(n,open);this.accessibleButton((o.work?'欣赏':'未收集 · ')+o.name,open);
    });
    this.text('作品与故事，继续珍藏',84,995,467,32,22,INK,this.page,true);
    this.image('pencil-album-grandma',567,970,131,160);
    this.button('制作新手串',195,1040,331,69,()=>this.navigate('orderArrival'),this.page,true);
    this.button('我们的故事与回忆手账',84,1096,270,36,()=>this.navigate('journal'));
    if(this.save.repeatCollection.length)this.button(this.albumRepeat?'查看剧情作品':'查看回头客作品',370,1096,260,36,()=>{this.albumRepeat=!this.albumRepeat;this.albumChapter=-1;this.render();});
    this.navigation();
  }
  private freeAlbum() {
    this.image('album-background',0,84,720,1056);this.chrome();
    this.text('MY HANDMADE COLLECTION',246,112,240,26,14,INK,this.page,true);
    this.text('每一条，都是自己的喜欢',114,144,492,49,31,INK,this.page,true);
    this.text('作品售出后，也能回来欣赏。',95,201,530,36,21,INK,this.page,true);
    const works=this.save.commerce.works.slice().reverse(),pages=Math.max(1,Math.ceil(works.length/6));this.galleryPage=Math.max(0,Math.min(this.galleryPage,pages-1));
    works.slice(this.galleryPage*6,this.galleryPage*6+6).forEach((work,i)=>{
      const x=73+i%2*297,y=277+Math.floor(i/2)*238,n=this.box('DIY collection '+work.id,x,y,280,224);
      this.image('album-live-card',0,0,280,224,n);
      this.bracelet(work.beads,140,77,58,n,work.beadSize,work.beadSizes,work.charm,work.beadFacings);
      this.text(wrapText(work.name,230,20),21,137,238,51,18,INK,n,true);
      this.text(work.status==='ready'?'待上架':work.status==='listing'?'橱窗在售':'已售 · '+work.buyer,16,191,248,26,18,SAGE,n,true);
      this.bindTap(n,()=>this.freeWorkPreview(work.id));this.accessibleButton('欣赏作品 · '+work.id,()=>this.freeWorkPreview(work.id));
    });
    if(!works.length){this.emptyArt('album',280,406,160);this.text('你的第一件作品，将从这里开始。',70,668,580,70,30,SAGE,this.page,true);}
    this.button('← 前页',52,1003,150,49,()=>{this.galleryPage--;this.render();},this.page,false,this.galleryPage>0);
    this.text((this.galleryPage+1)+' / '+pages,246,1007,228,38,22,MUTED,this.page,true);
    this.button('后页 →',518,1003,150,49,()=>{this.galleryPage++;this.render();},this.page,false,this.galleryPage<pages-1);
    this.button('制作新手串',52,1074,298,49,()=>this.navigate('craft'),this.page,true);
    this.button('时光珍藏',374,1074,294,49,()=>{this.legacyAlbum=true;this.render();});
  }
  private albumFilter() {
    this.dialog('album-filter','选择收藏系列');
    ['我的 DIY 作品','全部时光珍藏','第一章','第二章','第三章','回头客 · 近六单'].forEach((name,i)=>{
      this.button(name,130,340+i*90,460,61,()=>{this.legacyAlbum=i!==0;this.albumRepeat=i===5;this.albumChapter=i>1&&i<5?i-2:-1;this.closeModal();this.render();},this.overlay,(!this.legacyAlbum&&i===0)||(this.legacyAlbum&&(this.albumRepeat?i===5:i===(this.albumChapter<0?1:this.albumChapter+2))));
    });
  }

  private collectionView() {
    const selection=this.selectedCollection;if(!selection)return null;
    const order=(selection.repeat?RETURN_ORDERS:ORDERS).find(o=>o.id===selection.id);
    const work=(selection.repeat?this.save.repeatCollection:this.save.collection).find((w:any)=>w.id===selection.id);
    if(!order||!work)return null;
    const materials=rules.draftCounts(work.beads).flatMap((count:number,i:number)=>count?[{name:BEADS[i].name,count,art:'bead-'+i}]:[]);
    materials.push({name:CHARMS[work.charm]+'',count:1,art:'charm-'+work.charm});
    if(work.travelCharm)materials.push({name:'旅行'+CHARMS[work.travelCharm],count:1,art:'charm-'+work.travelCharm});
    const story=STORIES.find(s=>s.afterOrder===order.id);
    return {id:order.id,repeat:selection.repeat,name:order.name,customer:order.customer,occasion:order.occasion,text:order.text,work,materials,
      series:selection.repeat?'回头客 · 第 '+work.number+' 单':['第一章','第二章','第三章'][Math.floor(ORDERS.findIndex(o=>o.id===order.id)/2)],
      blessing:work.gift?SEA_BLESSINGS.find(b=>b.id===work.gift.blessing)?.text:null,
      wrapping:work.gift?[SEA_PAPERS.find(p=>p.id===work.gift.paper)?.name,SEA_RIBBONS.find(r=>r.id===work.gift.ribbon)?.name].filter(Boolean).join(' · '):null,
      storyId:story&&storyUnlocked(this.save,story)?story.id:null};
  }
  private collectionPreview(id:string,repeat=false) {
    this.selectedCollection={id,repeat};const detail=this.collectionView();
    if(!detail){this.selectedCollection=null;this.info('尚未收藏','完成对应顾客委托后，就能欣赏这份作品。');return;}
    this.stopVideo();this.clear(this.overlay);this.modal='collection';this.dialogueState=null;this.recordReturn=null;
    this.clear(this.notices);this.toastGeneration++;this.accessibility?.showDialog('珍藏记忆 · '+detail.name);
    for(const [node,key] of this.layoutKeys)if(key==='collectionDetail'||key.startsWith('collectionDetail/'))this.layoutKeys.delete(node);
    for(const key of this.layoutCounts.keys())if(key.startsWith('collectionDetail/'))this.layoutCounts.delete(key);
    const stage=this.container('Collection detail stage',this.overlay);this.layoutKeys.set(stage,'collectionDetail');
    this.rect('Collection detail backdrop',0,0,720,1280,PAPER,stage,0).addComponent(BlockInputEvents);
    this.image('pencil-collection-detail-frame',0,-5,720,1290,stage);
    this.button('返回收藏',270,48,180,48,()=>this.closeModal(),stage);
    this.text('手串工坊 & 饰品店',151,114,418,56,36,'#69452e',stage,true);
    this.text('一条手串，留住一份心意',170,171,380,23,20,MUTED,stage,true);
    this.ellipse('Watercolor wash',360,405,220,197,'#e8cc9a25',stage);
    this.bracelet(detail.work.beads,360,395,170,stage);
    this.image('charm-'+detail.work.charm,327,550,66,72,stage);
    if(detail.work.travelCharm)this.image('charm-'+detail.work.travelCharm,475,502,47,51,stage);
    this.image('pencil-collection-detail-card',86,628,548,194,stage);
    this.rect('Memory illustration mat',110,656,114,130,'#e9dfc7',stage,3,'#c7ad88');
    this.image(detail.customer==='奶奶'?'grandma':'girl',116,660,102,92,stage);
    this.text(detail.customer==='奶奶'?'委托人 · 奶奶':'制作者 · 阿禾',112,752,110,30,16,MUTED,stage,true);
    this.text('珍藏记忆：'+detail.name,243,648,365,48,26,'#69452e',stage);
    this.text(detail.customer+' · '+detail.occasion+'\n'+detail.text,243,701,363,92,21,INK,stage);
    this.ellipse('Collection stamp',605,611,43,43,'#fcf2e8',stage,'#b77968');
    this.image('pencil-album-flower',589,579,32,32,stage);
    this.text(repeat?'第 '+detail.work.number+' 单':'已收藏',567,612,76,30,17,'#9c6352',stage,true);
    this.text('制作材料',245,833,230,39,28,'#69452e',stage,true);
    const compact=detail.materials.length>5,columns=compact?4:Math.max(4,detail.materials.length);
    detail.materials.forEach((material:any,i:number)=>{
      const width=560/columns,x=80+(i%columns)*width,y=compact?876+Math.floor(i/columns)*75:886,size=compact?39:49;
      this.rect('Material '+material.art,x+4,y,width-8,compact?43:69,'#eadcc3a0',stage,10);
      this.image(material.art,x+(width-size)/2,y+3,size,size,stage);
      this.text(material.name+(compact?' ×'+material.count:''),x,compact?y+44:958,width,compact?29:34,19,INK,stage,true);
      if(!compact)this.text('× '+material.count,x,990,width,26,18,MUTED,stage,true);
    });
    this.text('系列信息：'+detail.series+' · '+detail.customer,96,1031,528,35,23,'#69452e',stage,true);
    this.button('再做一条',95,1093,245,76,()=>this.collectionRemake(),stage,true);
    this.button('查看订单故事',372,1093,253,76,()=>this.collectionStory(),stage,true);
    this.text(detail.blessing?'祝福：'+detail.blessing:'阿禾手作 · 保存交付时的真实作品',131,1180,458,39,20,INK,stage,true);
    if(detail.wrapping)this.text(detail.wrapping,169,1221,382,29,18,MUTED,stage,true);
  }
  private collectionRemake() {
    const detail=this.collectionView();if(!detail)return;
    const {id,repeat}=this.selectedCollection!,order=this.currentOrder();
    this.dialog('collection-remake','沿用这份配色');
    this.text('将收藏作品的排珠与吊坠作为自由 DIY 的起点。\n\n这会替换当前草稿，可在手作台撤销。配色和吊坠都可自由修改。\n\n原收藏保留，保存新作品时才扣除实际用料。',105,356,510,390,26,INK,this.overlay);
    this.button('保留当前草稿',135,797,450,62,()=>this.collectionPreview(id,repeat),this.overlay);
    this.button('按此配色自由制作',135,892,450,64,()=>{
      this.remember();this.workingDraft=[...detail.work.beads];this.workingSizes=normalizeBeadSizes(detail.work.beads,detail.work.beadSizes,detail.work.beadSize);this.workingFacings=normalizeBeadFacings(detail.work.beads,detail.work.beadFacings);
      this.save.charm=detail.work.charm;this.persist();this.navigate('craft');
    },this.overlay,true);
  }
  private collectionStory(line=0) {
    const detail=this.collectionView();if(!detail)return;
    const {id,repeat}=this.selectedCollection!,story=detail.storyId?STORIES.find(s=>s.id===detail.storyId):null;
    const records=[[detail.customer,detail.text],...(!repeat&&story?story.lines:[])];
    const entry=records[Math.min(line,records.length-1)],back=()=>this.collectionPreview(id,repeat);
    const stage=this.dialogueStage('collection-story',detail.name,entry[0],entry[1],records.slice(0,line+1),()=>this.collectionStory(line),back);
    this.text('订单回忆 · '+(line+1)+' / '+records.length,82,1188,240,40,20,MUTED,stage);
    this.button(line===records.length-1?'返回珍藏':'下一句  →',396,1180,242,56,()=>line===records.length-1?back():this.collectionStory(line+1),stage,true);
  }
  private journal() {
    this.text('OUR LITTLE MEMORIES',137,136,330,28,18,MUTED);
    this.text('已读 '+this.save.seenStories.length+' / '+STORIES.length,480,136,192,28,18,MUTED,this.page,true);
    this.text('把自己的名字，写进明天',48,180,624,58,38);
    this.button('故事路线 · 解锁',48,266,300,64,()=>this.navigate('storyMap'));
    this.button('人物故事 · 回忆',372,266,300,64,()=>{this.memoryIndex=-1;this.navigate('memories');});
    const journey=JOURNEY[Math.min(6,salesProgress(this.save))];
    const wish=this.rect('Current chapter',48,358,624,120,'#e8ecde',this.page,20);
    this.text(journey.title+'  ›',72,370,576,39,26,SAGE);
    this.text(journey.goal,72,420,576,42,22,INK);
    const readWish=()=>this.info(journey.title,journey.pressure+'\n\n'+journey.goal);
    this.bindTap(wish,readWish);this.accessibleButton('看看当前心愿',readWish);
    const start=this.journalPage*4;
    STORIES.slice(start,start+4).forEach((s,offset)=>{
      const i=start+offset,y=510+offset*142,unlocked=storyUnlocked(this.save,s),read=this.save.seenStories.includes(s.id);
      this.rect('Story '+s.id,48,y,624,124,unlocked?'#fffaf1':'#f0ebdf',this.page,18,unlocked?'#dfd1b6':'');
      this.text((read?'已读':unlocked?'未读':'待解锁')+' · '+s.title,72,y+14,576,40,26,unlocked?INK:MUTED);
      if(unlocked){
        this.button('阅读 / 重温',72,y+64,s.evidence&&read?274:576,48,()=>this.startStory(i));
        if(s.evidence&&read)this.button('查看手账记录',370,y+64,278,48,()=>this.info(s.evidence.title,s.evidence.text));
      }else this.text('累计售出作品或升级家具后开启',72,y+68,576,36,21,MUTED);
    });
    this.button('上一页故事',48,1068,162,64,()=>{this.journalPage--;this.render();},this.page,false,this.journalPage>0);
    const letter=this.button(this.save.seaHeart.visited?'旅行留影 · 小满的第一次独行':seaVisitReady(this.save)?'小满回来了 · 听听后来的故事':'海风订单 · 心意聊天与回访',230,1068,260,64,()=>this.seaRecord());
    letter.children.find(n=>n.getComponent(Label))!.getComponent(Label)!.string=this.save.seaHeart.visited?'旅行留影':seaVisitReady(this.save)?'小满回来了':'心意来信';
    this.button('下一页故事',510,1068,162,64,()=>{this.journalPage++;this.render();},this.page,false,start+4<STORIES.length);
  }
  private storyMap() {
    const route=storyRoute(this.save),current=route.stops.find(s=>s.id===route.currentId)!;
    this.image('pencil-route-frame',0,0,720,1280);
    this.rect('Clean route heading',0,0,720,174,PAPER,this.page,0);
    this.chrome();
    this.button('回忆手账',495,107,166,48,()=>this.navigate('journal'));
    const curves=[[[343,271],[449,244],[485,282],[520,360]],[[410,480],[361,487],[328,498],[313,543]],[[256,750],[271,801],[344,826],[411,827]],[[467,922],[430,958],[371,967],[337,970]]];
    const chain=this.box('Pearl story path',0,0,720,1280).addComponent(Graphics);
    curves.forEach((points,index)=>{
      chain.lineWidth=2;chain.strokeColor=color('#b39a7d');
      chain.moveTo(points[0][0],-points[0][1]);chain.bezierCurveTo(points[1][0],-points[1][1],points[2][0],-points[2][1],points[3][0],-points[3][1]);chain.stroke();
      for(let i=0;i<=17;i++){
        const t=i/17,u=1-t,x=u*u*u*points[0][0]+3*u*u*t*points[1][0]+3*u*t*t*points[2][0]+t*t*t*points[3][0],y=u*u*u*points[0][1]+3*u*u*t*points[1][1]+3*u*t*t*points[2][1]+t*t*t*points[3][1];
        chain.fillColor=color(i===8?(route.stops[index+1].unlocked?'#a4c0c6':'#d5c7b1'):'#fff4e3');chain.strokeColor=color('#9c7c54');chain.lineWidth=i===8?3:1.5;
        chain.ellipse(x,-y,i===8?10:5.5,i===8?10:5.5);chain.fill();chain.ellipse(x,-y,i===8?10:5.5,i===8?10:5.5);chain.stroke();
      }
    });
    const positions=[[76,190,280,215],[404,349,242,205],[83,523,270,199],[411,737,235,184],[86,805,263,193]];
    route.stops.forEach((stop,i)=>{
      const [x,y,w,h]=positions[i],active=stop.id===route.currentId;
      if(active)this.rect('Current story glow',x-7,y-7,w+14,h+28,'#f4d99d',this.page,20,'#b58c46');
      const tile=this.box('Story stop '+stop.id,x,y,w,h);
      this.image('pencil-route-'+stop.id,0,0,w,h,tile);
      if(!stop.unlocked){
        this.rect('Locked chapter wash',0,0,w,h,'#f7f0df80',tile,4);
        const lock=this.box('Chapter lock',w/2-22,h/2-27,44,54,tile).addComponent(Graphics);
        lock.lineWidth=4;lock.strokeColor=color('#8a704f');lock.ellipse(22,-15,12,15);lock.stroke();
        this.rect('Lock body',w/2-22,h/2-5,44,34,'#d6bf90',tile,7,'#8a704f');this.ellipse('Keyhole',w/2,h/2+9,4,7,'#69533e',tile);
      }
      this.rect('Chapter plaque',x+7,y+h-30,w-14,44,stop.unlocked?'#fff3d8':'#eee5d4',this.page,15,active?'#9d7b44':'#bca78c');
      this.text(stop.name,x+21,y+h-27,w-42,38,29,stop.unlocked?'#69452e':MUTED,this.page,true);
      if(stop.read)this.text('✓ 已读',x+6,y+5,89,30,19,SAGE);
      const open=()=>stop.unlocked?this.routeChapter(stop.id):this.toast('解锁条件：'+stop.hint);
      this.bindTap(this.box('Chapter touch area '+stop.id,x,y,w,h+14),open);
      this.accessibleButton((stop.unlocked?'查看章节 · ':'解锁条件 · ')+stop.name,open);
    });
    this.text('当前章节 · '+current.name+' · 已读 '+route.read+'/'+route.total,70,1036,580,38,22,INK,this.page,true);
    this.button(route.nextStoryId?'继续故事':route.read===route.total?'继续营业':'制作手串 · 解锁故事',130,1083,460,48,()=>route.nextStoryId?this.startStory(STORIES.findIndex(s=>s.id===route.nextStoryId)):this.navigate(route.read===route.total?'home':'craft'),this.page,true);
  }
  private routeChapter(id:string) {
    const stop=storyRoute(this.save).stops.find(s=>s.id===id);if(!stop?.unlocked)return;
    this.dialog('route-chapter',stop.name+' · 故事');
    stop.scenes.forEach((sceneId,i)=>{
      const scene=STORIES.find(s=>s.id===sceneId)!,open=storyUnlocked(this.save,scene),read=this.save.seenStories.includes(sceneId),y=360+i*211;
      this.rect('Chapter story '+sceneId,95,y,530,180,'#fffaf0',this.overlay,15,'#cfb99a');
      this.text(open?scene.title:'下一段故事',113,y+12,494,49,28,open?INK:MUTED,this.overlay,true);
      this.text(read?'已读 · 可以重温':open?'新故事已解锁':stop.hint,113,y+65,494,52,22,MUTED,this.overlay,true);
      this.button(read?'重温 · '+scene.title:'阅读 · '+(open?scene.title:'待解锁'),143,y+123,434,44,()=>this.startStory(STORIES.indexOf(scene)),this.overlay,true,open);
    });
    this.button('返回故事路线',160,945,400,58,()=>this.closeModal(),this.overlay);
  }
  private memoryView() {
    const people=characterMemories(this.save),person=people.find(p=>p.id===this.memoryId&&p.unlock)||people[0];
    const index=this.memoryIndex<0?person.known.length-1:Math.min(this.memoryIndex,person.known.length-1);
    return {id:person.id,name:person.name,stage:person.stage,steps:person.steps,index,entry:person.known[index],count:person.known.length,
      related:person.orders.slice(-2).map(o=>({id:o.id,name:o.name,completed:!!o.work})),people:people.map(p=>({id:p.id,name:p.name,unlocked:p.unlock}))};
  }
  private memories() {
    const people=characterMemories(this.save),view=this.memoryView(),person=people.find(p=>p.id===view.id)!;
    this.memoryId=person.id;
    this.rect('Memory paper',20,28,680,1224,'#fff8e9',this.page,6,'#c3a986');
    this.image('pencil-memory-frame',0,0,720,1280);
    this.text(person.name+'的故事',180,44,390,70,40,'#69452e',this.page,true);
    this.button('返回',596,48,84,52,()=>this.navigate('journal'));
    this.rect('Person portrait frame',65,137,590,430,'#f5eddf',this.page,22,'#c9b596');
    if(person.id==='grandma')this.image('pencil-memory-grandma',80,145,560,410);
    else if(person.portrait){
      this.image(person.portrait,192,139,336,420);
    }else{
      const work=person.orders.map(o=>o.work).find(Boolean);
      this.image('botanical',93,184,92,249);
      if(work){this.bracelet(work.beads,360,341,143);this.image('charm-'+work.charm,338,468,44,44);}
      else{this.image('icon-book',292,238,136,156);this.text('从一份手作，\n慢慢认识一个人。',169,415,382,96,28,SAGE,this.page,true);}
      this.text(person.name+'的心意',160,530,400,44,26,SAGE,this.page,true);
    }
    this.text('关系阶段',76,585,300,43,30,'#69452e');
    this.rect('Relationship track',90,639,550,23,'#d7c6ae',this.page,12,'#ae8b69');
    this.rect('Known relationship',90,639,550*view.steps/4,23,'#cc8b86',this.page,12);
    for(let i=1;i<4;i++)this.rect('Relationship division '+i,90+550*i/4,640,2,21,'#fff8e9',this.page,0);
    this.image('icon-heart',67,622,48,54);
    this.text(view.stage,380,670,260,32,25,'#69452e',this.page,true);
    this.text('相伴 '+view.steps+'/4 · 随真实经历成长',90,670,290,32,19,MUTED);
    this.text('已知经历',76,704,270,43,30,'#69452e');
    this.text((view.index+1)+' / '+view.count,400,708,100,37,20,MUTED,this.page,true);
    const previous=this.button('上一段经历',506,704,62,43,()=>{this.memoryIndex=view.index-1;this.render();},this.page,false,view.index>0);
    const next=this.button('下一段经历',580,704,62,43,()=>{this.memoryIndex=view.index+1;this.render();},this.page,false,view.index<view.count-1);
    previous.children.find(n=>n.getComponent(Label))!.getComponent(Label)!.string='‹';
    next.children.find(n=>n.getComponent(Label))!.getComponent(Label)!.string='›';
    const entry=view.entry,card=this.rect('Known experience',74,756,572,128,'#fffaf0',this.page,10,'#b89a7c');
    this.text(entry.title,16,8,380,30,21,SAGE,card);
    this.text(entry.text,16,42,540,78,23,'#69452e',card);
    if(entry.storyId){
      const replay=()=>this.startStory(STORIES.findIndex(s=>s.id===entry.storyId));
      this.text('点此重温',420,8,135,30,18,MUTED,card,true);
      this.bindTap(card,replay);this.accessibleButton('重温这段回忆',replay);
    }
    this.text('相关作品',76,895,340,39,28,'#69452e');
    const orders=person.orders.slice(-2);
    if(!orders.length)this.text('售出更多作品，慢慢留下共同的故事。',80,942,560,54,22,MUTED,this.page,true);
    orders.forEach((order,i)=>{
      const x=76+i*292,go=()=>order.work?this.collectionPreview(order.id):this.navigate('craft');
      const tile=this.rect('Related '+order.id,x,942,276,67,'#f3ead9',this.page,9,'#cfb89b');
      if(order.work){this.bracelet(order.work.beads,36,31,23,tile);this.image('charm-'+order.work.charm,30,47,12,14,tile);}
      else this.image('icon-orders',14,12,44,44,tile);
      this.text(order.name,75,4,191,32,21,INK,tile);
      this.text(order.work?'查看已交付作品':'正在等待 · 去制作',75,35,191,27,17,SAGE,tile);
      this.bindTap(tile,go);this.accessibleButton((order.work?'查看相关作品 · ':'制作相关委托 · ')+order.name,go);
    });
    this.rect('People strip',68,1029,590,112,'#eee2cd',this.page,15);
    people.forEach((p,i)=>{
      const x=80+i*115,active=p.id===person.id;
      const tile=this.rect('Person '+p.id,x,1040,104,90,active?SAGE:'#f8efdf',this.page,10,active?'#b8ba91':'#b79a78');
      if(p.unlock&&p.portrait)this.image(p.portrait,24,6,56,59,tile);
      else if(p.unlock)this.text(p.name,7,9,90,42,25,active?PAPER:SAGE,tile,true);
      else{this.ellipse('Unknown person',52,27,15,17,'#aa9a85',tile);this.ellipse('Unknown shoulders',52,52,26,19,'#aa9a85',tile);this.text('锁',31,27,42,37,22,PAPER,tile,true);}
      this.text(p.unlock?p.name:'待相识',5,65,94,22,17,active?PAPER:MUTED,tile,true);
      const select=()=>{if(!p.unlock){this.toast('累计售出 '+(p.id==='teacher'?2:1)+' 件作品后，就能慢慢认识她。');return;}this.memoryId=p.id;this.memoryIndex=-1;this.render();};
      this.bindTap(tile,select);this.accessibleButton(p.unlock?'回忆'+p.name:'未相识的人物 '+(i+1),select);
    });
    this.button('开始自由制作',178,1165,364,70,()=>this.navigate('craft'),this.page,true);
  }
  private dialog(id: string,title: string) {
    this.cancelMusicTap();
    this.stopVideo();this.clear(this.overlay);this.modal=id;this.dialogueState=null;this.recordReturn=null;
    this.accessibility?.showDialog(title);
    const blocker=this.rect('Modal backdrop',0,0,720,1280,'#403a2cc4',this.overlay,0);blocker.addComponent(BlockInputEvents);
    this.clear(this.notices);this.toastGeneration++;
    const paper=this.rect('Dialog paper',60,230,600,820,PAPER,this.overlay,THEME.dialogRadius,'#c7b18b');this.skin(paper,'pencil-ui-panel','#ffffff',THEME.dialogRadius);
    this.text(title,148,247,424,76,30,INK,this.overlay);
    this.button('×',579,250,58,54,()=>this.dismiss(),this.overlay);
    // Callers finish adding their content before measuring the native nodes.
    this.scheduleOnce?.(()=>{
      if(this.modal!==id||!this.overlay.children.includes(paper))return;
      const contents=this.overlay.children.filter(n=>n!==blocker&&n!==paper&&n.active);
      const bottom=Math.max(410,...contents.map(n=>-n.position.y+n.getComponent(UITransform)!.contentSize.height))+28;
      const height=Math.min(1020,bottom-230),shift=Math.max(100,(1280-height)/2)-230;
      paper.getComponent(UITransform)!.setContentSize(600,height);
      const g=paper.getComponent(Graphics)!;g.clear();g.fillColor=color(PAPER);g.strokeColor=color('#c7b18b');g.lineWidth=1.5;g.roundRect(0,-height,600,height,THEME.dialogRadius);g.fill();g.stroke();
      this.clear(paper);this.skin(paper,'pencil-ui-panel','#ffffff',THEME.dialogRadius);
      [paper,...contents].forEach(n=>n.setPosition(n.position.x,n.position.y-shift));
    },0);
  }
  private closeModal() { this.stopVideo();this.clear(this.overlay);this.modal='';this.musicFromPause=false;this.dialogueState=null;this.recordReturn=null;this.selectedCollection=null;this.accessibility?.closeDialog(); }
  private dismiss() {
    if(this.modal==='welcome-diy'||this.modal==='first-order'){this.leaveWelcome();return;}
    if(this.modal==='pause-restart'||this.modal==='pause-leave'||this.modal==='music'&&this.musicFromPause){this.pauseMatch();return;}
    if(this.modal==='dialogue-record'&&this.recordReturn){const resume=this.recordReturn;this.recordReturn=null;resume();return;}
    if((this.modal==='collection-story'||this.modal==='collection-remake')&&this.selectedCollection){this.collectionPreview(this.selectedCollection.id,this.selectedCollection.repeat);return;}
    if(this.modal==='result'){if(this.session?.status==='won')this.claim();else this.leaveGather();return;}
    this.closeModal();if(this.screen==='packing')this.render();
  }
  private info(title:string,body:string) {
    const size=body.length>150?24:28,lines=wrapText(body,512,size+2);
    const height=Math.min(615,Math.max(94,lines.split('\n').length*Math.round(size*1.5)+12));
    this.dialog('info',title);this.text(lines,100,350,520,height,size,INK,this.overlay,true);this.button('收好了',150,386+height,420,62,()=>this.closeModal(),this.overlay,true);
  }
  private inventory() {
    this.dialog('inventory','我的材料盒');
    ['珠宝','水晶','木质','饰品'].forEach((name,c)=>this.button(name,98+c*133,333,124,45,()=>{this.inventoryCategory=c;this.inventory();},this.overlay,this.inventoryCategory===c));
    const category=this.inventoryCategory,types=categoryMaterials(category,false,this.save),list=this.materialList('Inventory material',104,400,513,436,Math.ceil(types.length/4)*149-11,
      this.inventoryScroll[category],value=>{this.inventoryScroll[category]=value;},this.overlay);
    types.forEach((i,cell)=>{const m=MATERIALS[i],x=(cell%4)*131,y=Math.floor(cell/4)*149;
      this.image(this.materialArt(i),x+20,y,76,76,list.content);this.text(m.name,x,y+78,120,30,18,INK,list.content,true);
      this.text(this.save.materialUnlocked[i]?'可用 '+materialStock(this.save,i):'未解锁',x,y+109,120,28,18,MUTED,list.content,true);
    });
    this.text('三消获得的珠材会存进材料盒。\n用完后，可以再去采珠。',100,916,520,58,19,MUTED,this.overlay,true);
    this.button('去采珠',130,989,460,59,()=>{this.closeModal();this.matchIntro();},this.overlay,true);
  }
  private settings() {
    this.dialog('settings','让小店，按自己的节奏');
    this.clear(this.overlay);this.accessibility?.clear(true);
    const shade=this.rect('Modal backdrop',0,0,720,1280,'#403a2c9e',this.overlay,0);shade.addComponent(BlockInputEvents);
    const panel=this.box('Settings floral panel',26,209,665.52,861.04,this.overlay);
    this.image('settings-panel',0,0,665.52,861.04,panel);
    this.text('让小店，按自己的节奏',161,61,395,56,33,INK,panel,true);
    const row=(label:string,y:number,action:()=>void)=>{
      const node=this.box('Button: '+label,92.12,(y-428)*.47,1081*.47,151*.47,panel);
      this.text(label,108,0,336,151*.47,24,y===758?'#fff8df':INK,node);
      this.bindTap(node,()=>{if(!this.busy){this.play();action();}});
      this.accessibleButton(label,action,panel);
    };
    row('背景音乐 · 切歌 / 音量',758,()=>this.musicDialog());
    row('操作音效  '+(this.save.sound?'开启':'关闭'),923,()=>{this.toggleSound();this.persist();this.settings();});
    row('减少动态效果  '+(this.save.reduced?'开启':'关闭'),1088,()=>{this.save.reduced=!this.save.reduced;this.persist();this.settings();});
    row('导出 / 导入存档',1256,()=>this.saveDialog());
    row('玩法说明',1425,()=>this.info('小店的日常','采珠：交换相邻珠子，三连或 2×2 可消除。通关得 13～18 颗，失败保留六成，提前离开无奖励。\n\n手作：首件作品免费，之后按实际用料扣除。定制达标后可交新作品，也可交已有成品。\n\n售珠：设价后上架，售价越高等候越久。作品售出后，到「已售」收钱。\n\n装修与故事：打扫后可升级家具。售出作品推进主线，升级家具解锁支线。\n\n电脑操作：Esc 返回，F 全屏；方向键和空格操作棋盘。'));
    row('我们的故事',1597,()=>this.navigate('journal'));
    const restart=this.box('Button: 重新开始',92.12,(1853-428)*.47,1081*.47,151*.47,panel);
    this.text('重新开始',108,0,336,151*.47,27,'#fff6e4',restart,true);
    this.bindTap(restart,()=>this.resetDialog());this.accessibleButton('重新开始',()=>this.resetDialog(),panel);
    this.text('本地自动存档\n原网页存档可通过 JSON 导入继续',122,(2044-428)*.47,444,61,19,INK,panel,true);
    const close=this.box('Button: ×',(1261-24)*.47,(479-428)*.47,151*.47,151*.47,panel);
    this.bindTap(close,()=>this.dismiss());this.accessibleButton('×',()=>this.dismiss(),panel);
  }
  private cancelMusicTap() { if(this.musicTap){this.unschedule(this.musicTap);this.musicTap=null;} }
  private nextMusic() {
    const i=MUSIC_TRACKS.findIndex(t=>t.id===this.save.music.track),track=MUSIC_TRACKS[(i+1)%MUSIC_TRACKS.length];
    this.save.music.track=track.id;this.save.music.enabled=true;this.persist();this.music?.update(this.save.music);return track.name;
  }
  private headerMusicTap() {
    if(this.musicTap){this.cancelMusicTap();this.musicDialog();return;}
    this.musicTap=()=>{this.musicTap=null;if(!this.busy&&!this.modal)this.toast('正在播放 · '+this.nextMusic());};
    this.scheduleOnce(this.musicTap,.32);
  }
  private musicDialog(fromPause=false) {
    this.dialog('music','小店的背景音乐');
    this.musicFromPause=fromPause;
    this.clear(this.overlay);this.accessibility?.clear(true);
    const shade=this.rect('Modal backdrop',0,0,720,1280,'#403a2c9e',this.overlay,0);shade.addComponent(BlockInputEvents);
    const panel=this.box('Music floral panel',18,173,684.32,911.8,this.overlay);
    this.image('music-panel',0,0,684.32,911.8,panel);
    this.text('小店的背景音乐',215,75,280,50,33,INK,panel,true);
    this.text('点选曲名切换，播放结束会自动换曲',108,144,468,39,20,INK,panel,true);
    const paintedButton=(name:string,x:number,y:number,w:number,h:number,action:()=>void)=>{
      const node=this.box('Button: '+name,x,y,w,h,panel);
      this.bindTap(node,()=>{if(!this.busy){this.play();action();}});this.accessibleButton(name,action,panel);return node;
    };
    MUSIC_TRACKS.forEach((track,i)=>{
      const selected=track.id===this.save.music.track,y=(779-365+i*142)*.47;
      const node=paintedButton((selected?'✓ ':'')+track.name,87.42,y,517.47,59.22,()=>{
        this.save.music.track=track.id;this.save.music.enabled=true;this.persist();this.music?.update(this.save.music);this.musicDialog(fromPause);
      });
      this.image(selected?'music-selected':'music-row',0,selected?-10.81:0,selected?542.85:517.47,selected?79.9:59.22,node);
      if(selected&&!this.save.music.enabled){this.ellipse('Paused play plate',43.7,29.6,18,18,'#fff9ed',node);this.text('▶',26,9,35,40,24,SAGE,node,true);}
      this.text(track.name,120,0,280,59.22,25,selected?'#fffbed':INK,node,true);
    });
    const label=this.text('音乐音量 '+Math.round(this.save.music.volume*100)+'%',220,615,245,38,24,SAGE,panel,true);
    const bar=this.box('Music volume',152.75,660.35,400,55,panel),drawing=bar.addComponent(Graphics);
    let accessibleVolume:HTMLInputElement|undefined;
    const redraw=()=>{
      const width=380*this.save.music.volume;
      drawing.clear();drawing.fillColor=color('#ddd0b8');drawing.roundRect(10,-28,380,12,6);drawing.fill();
      if(width>0){drawing.fillColor=color(SAGE);drawing.roundRect(10,-28,width,12,6);drawing.fill();}
      drawing.fillColor=color('#c2a477');drawing.circle(10+width,-22,16);drawing.fill();
      label.string='音乐音量 '+Math.round(this.save.music.volume*100)+'%';
      if(accessibleVolume)accessibleVolume.value=String(Math.round(this.save.music.volume*100));
    };
    const change=(value:number)=>{this.save.music.volume=Math.round(Math.max(0,Math.min(1,value))*100)/100;this.music?.update(this.save.music);redraw();};
    const adjust=(e:EventTouch)=>change((this.localPoint(e).x-180.75)/380);
    bar.on(Node.EventType.TOUCH_START,adjust);bar.on(Node.EventType.TOUCH_MOVE,adjust);
    bar.on(Node.EventType.TOUCH_END,()=>this.persist());bar.on(Node.EventType.TOUCH_CANCEL,()=>this.persist());
    paintedButton('−',90.24,659.88,56.4,56.4,()=>{change(this.save.music.volume-.1);this.persist();});
    paintedButton('+',545.2,659.88,56.4,56.4,()=>{change(this.save.music.volume+.1);this.persist();});
    accessibleVolume=this.accessibility?.range?.('背景音乐音量',Math.round(this.save.music.volume*100),value=>{change(value/100);this.persist();});
    redraw();
    const playback=this.save.music.enabled?'暂停音乐':'播放音乐';
    const pause=paintedButton(playback,80.84,742.61,252.39,66.27,()=>{this.save.music.enabled=!this.save.music.enabled;this.persist();this.music?.update(this.save.music);this.musicDialog(fromPause);});
    this.text(playback,12,0,228,66,26,INK,pause,true);
    const next=paintedButton('下一首',358.14,742.61,253.8,66.27,()=>{this.nextMusic();this.musicDialog(fromPause);});
    this.text('下一首',12,0,230,66,27,'#fffbed',next,true);
    if(fromPause){const back=paintedButton('返回暂停',159,832,390,34,()=>this.pauseMatch());this.text('返回暂停',0,0,390,34,20,INK,back,true);}
    else this.text('音乐与操作音效可分别调整',109,832,466,38,19,INK,panel,true);
    paintedButton('×',592.2,31.96,65.8,65.8,()=>this.dismiss());
  }
  private saveDialog() {
    this.dialog('save','带上我们的日子');
    this.text('复制下方文本可备份；粘贴原网页导出的存档后点导入。',100,335,520,83,23,MUTED,this.overlay);
    const area=this.rect('Save field',100,434,520,365,'#fffcf5',this.overlay,12,'#c7b18b');
    area.active=false;const edit=area.addComponent(EditBox);
    const label=this.text('',16,12,488,341,18,INK,area);edit.textLabel=label;
    const placeholder=this.text('粘贴存档 JSON',16,12,488,341,18,MUTED,area);edit.placeholderLabel=placeholder;
    edit.inputMode=EditBox.InputMode.ANY;edit.placeholder='粘贴存档 JSON';edit.maxLength=50000;edit.string=JSON.stringify(this.save);area.active=true;
    this.accessibility?.input(edit.string,value=>{edit.string=value;});
    this.button('导入这份进度',130,856,460,64,()=>{
      try{
        const parsed=JSON.parse(edit.string);
        if(!parsed||parsed.version!==1||!Array.isArray(parsed.inventory)||![6,MATERIALS.length].includes(parsed.inventory.length)||!Array.isArray(parsed.completed))throw new Error('invalid');
        const normalized=rules.refreshEnergy(rules.normalizeSave(parsed));
        this.dialog('import-confirm','使用这份存档？');
        this.text(`DIY 作品 ${normalized.commerce.works.length} 件 · 已售 ${normalized.commerce.works.filter(w=>w.status==='sold').length} 件\n金币 ${normalized.coins} · 体力 ${normalized.energy}\n导入将替换本机当前进度。`,100,425,520,220,28,INK,this.overlay,true);
        this.button('确认导入',130,820,460,70,()=>{this.save=settleSales(normalized);this.session=null;this.undo=[];this.contestUndo=[];this.music?.update(this.save.music);this.persist();this.navigate(this.savedPage());this.toast('进度已导入。');},this.overlay,true);
      }catch{this.toast('这份存档格式不正确，请粘贴完整的 JSON。');}
    },this.overlay,true);
  }
  private resetDialog() {
    this.dialog('reset','重新打开旧珠盒？');
    this.text('这会清空当前设备的游戏进度。\n建议先在设置中导出存档。',100,430,520,160,29,INK,this.overlay,true);
    this.button('保留进度',130,719,460,64,()=>this.closeModal(),this.overlay,true);
    this.button('确认重新开始',130,823,460,64,()=>{this.save=rules.freshSave();this.session=null;this.undo=[];this.contestUndo=[];this.music?.update(this.save.music);this.persist();this.navigate('cover');},this.overlay);
  }
  private startStory(index: number) {
    const s=STORIES[index];if(!s||!storyUnlocked(this.save,s))return;
    this.storyIndex=index;this.storyLine=0;
    const media=this.media[s.id];
    if(media?.src&&/^videos\/[a-zA-Z0-9_\-/]+\.mp4$/.test(media.src))this.storyVideo(media);
    else this.storyText();
  }
  private dialogueStage(id:string,title:string,speaker:string,body:string,records:string[][],resume:()=>void,skip:()=>void,choices=false) {
    this.stopVideo();this.clear(this.overlay);this.modal=id;this.dialogueState={title,speaker,text:body};
    this.clear(this.notices);this.toastGeneration++;
    this.accessibility?.showDialog(title);
    for(const [node,key] of this.layoutKeys)if(key==='dialogue'||key.startsWith('dialogue/'))this.layoutKeys.delete(node);
    for(const key of this.layoutCounts.keys())if(key.startsWith('dialogue/'))this.layoutCounts.delete(key);
    const stage=this.container('Dialogue stage',this.overlay);this.layoutKeys.set(stage,'dialogue');
    this.rect('Dialogue backdrop',0,0,720,1280,'#899879',stage,0).addComponent(BlockInputEvents);
    this.image('pencil-first-order-stage',0,0,720,1280,stage);
    const first=id==='first-order',top=choices?775:first?840:925;
    const portrait=({'阿禾':'pencil-speaker-ahe','奶奶':'pencil-speaker-grandma','林阿姨':'pencil-dialogue-lin'} as Record<string,string>)[speaker];
    // Only the current speaker has a portrait. Narration and offscreen voices keep the empty scene.
    if(portrait){
      this.image(portrait,110,400,500,top-380,stage);
      for(let i=0;i<8;i++)this.rect('Portrait soft edge '+i,110,top-64+i*8,500,9,'#fff8ed'+Math.round(i/7*185).toString(16).padStart(2,'0'),stage,0);
    }
    this.text(title,218,240,284,66,25,PAPER,stage,true);
    this.button('暂别',24,95,88,44,()=>{this.closeModal();this.render();},stage);
    this.image('icon-book',568,49,36,39,stage);
    this.button('记录',548,95,76,44,()=>this.dialogueRecord(title,records,resume),stage);
    const icon=this.box('Skip icon',650,53,40,34,stage).addComponent(Graphics);
    icon.strokeColor=color('#795f46');icon.fillColor=color('#fff8e8');icon.lineWidth=2.5;
    for(const x of [0,18]){icon.moveTo(x,0);icon.lineTo(x+17,-15);icon.lineTo(x,-30);icon.close();icon.fill();icon.stroke();}
    this.button('跳过',635,95,76,44,skip,stage);
    for(const [x,action] of [[548,()=>this.dialogueRecord(title,records,resume)],[635,skip]] as const){
      this.bindTap(this.box('Dialogue control touch area',x,42,84,102,stage),(e:EventTouch)=>{e.propagationStopped=true;if(!this.busy){this.play();action();}});
    }
    this.rect('Dialogue card shadow',38,top+7,648,(first?1146:1250)-top,'#5e59486b',stage,13);
    const card=this.rect('Dialogue card',36,top,648,(first?1146:1250)-top,'#fff8ed',stage,12,'#967554');
    this.skin(card,'pencil-first-order-panel');
    this.text(speaker,82,top+22,550,58,34,'#69452e',stage);
    this.rect('Dialogue rule',82,top+91,556,2,'#d1b895',stage,0);
    const text=this.text(body,82,top+106,556,choices?112:140,choices?25:29,'#69452e',stage);
    text.verticalAlign=Label.VerticalAlign.TOP;
    return stage;
  }
  private dialogueRecord(title:string,records:string[][],resume:()=>void,page=-1) {
    const last=Math.max(0,Math.ceil(records.length/2)-1);page=page<0?last:Math.min(last,Math.max(0,page));
    this.dialog('dialogue-record','对话记录');this.recordReturn=resume;
    this.text(title,100,336,520,60,26,SAGE,this.overlay,true);
    records.slice(page*2,page*2+2).forEach((line,i)=>{
      this.text(line[0],105,411+i*200,510,39,26,SAGE,this.overlay);
      this.text(line[1],105,455+i*200,510,137,25,INK,this.overlay);
    });
    this.text((page+1)+' / '+(last+1),290,832,140,40,20,MUTED,this.overlay,true);
    if(last>0)this.button('上一页',105,883,155,52,()=>this.dialogueRecord(title,records,resume,page-1),this.overlay,false,page>0);
    if(last>0)this.button('下一页',460,883,155,52,()=>this.dialogueRecord(title,records,resume,page+1),this.overlay,false,page<last);
    this.button('返回对话',235,958,250,57,resume,this.overlay,true);
  }
  private finishDialogueStory() {
    const s=STORIES[this.storyIndex];this.save=finishStory(this.save,s.id);this.persist();this.closeModal();this.render();
    if(s.evidence)this.toast('已收入手账：'+s.evidence.title);
  }
  private storyText() {
    const s=STORIES[this.storyIndex],line=s.lines[this.storyLine];
    const stage=this.dialogueStage('story',s.title,line[0],line[1],s.lines.slice(0,this.storyLine+1),()=>this.storyText(),()=>this.finishDialogueStory());
    this.text(`${this.storyLine+1} / ${s.lines.length}`,82,1188,200,40,20,MUTED,stage);
    this.button(this.storyLine===s.lines.length-1?'收好这一页':'下一句  →',396,1180,242,56,()=>{
      if(this.storyLine<s.lines.length-1){this.storyLine++;this.storyText();}else this.finishDialogueStory();
    },stage,true);
  }
  private storyVideo(media:any) {
    const id=STORIES[this.storyIndex].id;this.dialog('story',STORIES[this.storyIndex].title);
    this.text('点击开始播放，或阅读完整文字剧情。',100,785,520,60,24,MUTED,this.overlay,true);
    const videoNode=this.box('Story video',95,344,530,372,this.overlay);this.video=videoNode.addComponent(VideoPlayer);
    this.video.resourceType=VideoPlayer.ResourceType.LOCAL;
    videoNode.on(VideoPlayer.EventType.COMPLETED,()=>{this.save=finishStory(this.save,id);this.persist();this.closeModal();this.render();});
    videoNode.on(VideoPlayer.EventType.ERROR,()=>{this.storyText();this.toast('视频暂时无法播放，已打开完整文字。');});
    this.videoSubtitle=this.text('',100,713,520,70,24,INK,this.overlay,true);
    const clipPath=media.src.replace(/\.mp4$/,'');
    resources.load(clipPath,VideoClip,(err,clip)=>{
      if(this.modal!=='story'||!this.video?.isValid)return;
      if(err){this.storyText();return;}this.video.clip=clip;
    });
    this.captions=Array.isArray(media.captions)?media.captions.filter((c:any)=>typeof c.text==='string'&&Number.isFinite(c.start)&&Number.isFinite(c.end)):[];
    this.button('开始播放',120,868,220,62,()=>this.video?.play(),this.overlay,true);
    this.button('阅读文字',375,868,220,62,()=>{this.storyLine=0;this.storyText();},this.overlay);
  }
  update(dt=1/60) {
    const step=Math.min(dt,1/30);
    this.uiPresses.forEach((press,node)=>{
      if(node.isValid===false||!node.parent||!node.active){this.uiPresses.delete(node);return;}
      if(press.held)return;
      press.time+=Math.min(dt,.05);const t=Math.min(1,press.time/.2);
      this.drawUIPress(node,press,this.save.reduced?1:1-.04*Math.exp(-7*t)*Math.cos(10*t));
      const opacity=press.wash.getComponent(UIOpacity)||press.wash.addComponent(UIOpacity);opacity.opacity=255*(1-t);
      if(t===1){node.setPosition(press.position);node.setScale(press.scale);press.wash.removeFromParent();press.wash.destroy();this.uiPresses.delete(node);}
    });
    this.craftFlows.forEach((flow,node)=>{
      if(!node.isValid){this.craftFlows.delete(node);return;}
      flow.vx+=((flow.tx-flow.x)*135-flow.vx*14)*step;flow.vy+=((flow.ty-flow.y)*135-flow.vy*14)*step;
      flow.x+=flow.vx*step;flow.y+=flow.vy*step;
      node.setPosition(flow.rest.x+flow.x,flow.rest.y+flow.y,flow.rest.z);
      if(Math.abs(flow.tx)+Math.abs(flow.ty)+Math.abs(flow.x)+Math.abs(flow.y)+Math.abs(flow.vx)+Math.abs(flow.vy)<.03){node.setPosition(flow.rest);this.craftFlows.delete(node);}
    });
    if(this.video&&this.videoSubtitle&&this.captions.length){const t=this.video.currentTime,c=this.captions.find(c=>t>=c.start&&t<c.end);this.videoSubtitle.string=c?.text||'';}
  }
  private stopVideo() { if(this.video?.isValid)this.video.stop();this.video=null;this.videoSubtitle=null;this.captions=[]; }
  private onKey(e: any) {
    if(typeof document!=='undefined'&&(/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName||'')||(document.activeElement as HTMLElement)?.isContentEditable))return;
    if(e.keyCode===KeyCode.DELETE&&['craft','contestCraft'].includes(this.screen)){if(!this.modal&&!this.busy)this.removeCraftBead();return;}
    if(typeof document!=='undefined'&&document.activeElement?.closest('#atelier-accessibility'))return;
    if(e.keyCode===KeyCode.ESCAPE){if(this.modal)this.dismiss();else if(this.screen==='delivery')this.continueDelivery();else if(['match','craft','contestCraft'].includes(this.screen))this.pauseMatch();else this.navigate(this.screen==='packing'?'craft':'home');return;}
    if(e.keyCode===KeyCode.KEY_F){if(displayScreen.fullScreen())displayScreen.exitFullScreen();else displayScreen.requestFullScreen();return;}
    if(this.screen!=='match'||this.modal||this.busy)return;
    const offsets:Record<number,number>={[KeyCode.ARROW_LEFT]:-1,[KeyCode.ARROW_RIGHT]:1,[KeyCode.ARROW_UP]:-8,[KeyCode.ARROW_DOWN]:8};
    if(offsets[e.keyCode]!==undefined){const next=this.keyboardCursor+offsets[e.keyCode];if(rules.adjacent(this.keyboardCursor,next)){this.keyboardCursor=next;this.selected=next;this.hint=this.keyboardArmed<0?[]:[this.keyboardArmed];this.render();}}
    if(e.keyCode===KeyCode.SPACE||e.keyCode===KeyCode.ENTER){
      if(this.tool||this.session.specials?.[this.keyboardCursor]){this.keyboardArmed=-1;this.boardClick(this.keyboardCursor);return;}
      if(this.keyboardArmed>=0&&rules.adjacent(this.keyboardArmed,this.keyboardCursor)){const a=this.keyboardArmed;this.keyboardArmed=-1;this.swap(a,this.keyboardCursor);}
      else{this.keyboardArmed=this.keyboardCursor;this.selected=this.keyboardCursor;this.hint=[];this.render();}
    }
  }
}
