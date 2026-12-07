/* Local canvas: interaction state is independent from researched work relationships. */
(async () => {
'use strict';
const root=document.getElementById('victor-taste-tracker'),el=id=>root.querySelector('#vtt-'+id),NS='http://www.w3.org/2000/svg',STORAGE='feld-taste-canvas-v5';
const MIN_ZOOM=.05,CARD_GAP=32;
let DATA,base=new Map(),panelMode=null,gesture=null,dragFrame=null,suppressUntil=0,framePending=false,linesDirty=false,saveTimer=null,saveChain=Promise.resolve(),polling=false,saveStatus='';
let stateEtag=null,saveConflict=false,recoverySnapshot=null,recoveryKey=null,lastCachedDraft=null;
const graphFind={query:'',category:'',status:'',place:'',active:false,results:[],matched:new Set(),nearby:new Set()};
const history=[],future=[],labels={influenced:'重要影响',striking:'印象深刻',liked:'喜欢',mildly_liked:'还不错',interested:'未接触但感兴趣',uncertain:'有印象，记不清',resonance:'已确认共鸣',mentioned:'待辨认',pending:'尚未标记'},statuses=['influenced','liked','mildly_liked','striking','interested','uncertain'];
const savedStatuses=new Set([...Object.keys(labels),'neutral','disliked','unseen','uninterested']);
const positiveStatuses=new Set(['influenced','liked','mildly_liked','resonance']);
const lineageTypes=new Set(['influence','adaptation','homage','authorship','recommendation']);
let state={revision:0,focusId:null,selectedId:null,positions:{},changes:{},added:[],links:[],removed:[],decisions:{},batchDismissed:[],hiddenEdges:[],panX:0,panY:0,zoom:1,search:null,report:null};
let candidates={anchorId:null,mode:'recall',ids:[],reasons:{},page:0};
const wearlogPreviews=new Map();
let lookup={query:'',category:'all',ids:[],reasons:{},dismissed:[],page:0,job:null};let lookupPolling=false;
let batchId=null,batchPage=0,batchReview=false;
const lookupCategories={all:'全部',screen:'全部影视'};let media=[];
let linking=null,inspectedEdge=null;const manualTypes={influence:'影响 / 启发',association:'风格 / 主题相近',adaptation:'改编',homage:'致敬',series:'同一系列',same_creator:'同一创作者',soundtrack:'原声 / 配乐',component:'作品组成',authorship:'创作者与作品',place_context:'地点 / 文化关联'};
const directedTypes=new Set(['influence','adaptation','homage','soundtrack','component','authorship']);
const covers=new Map(),brokenImages=new Set();let coverTimer=null,coverPollTimer=null,coverPolling=false;
function t(tag,value,cls){const n=document.createElement(tag);if(value!==undefined)n.textContent=value;if(cls)n.className=cls;return n;}
function button(label,cls,fn){const b=t('button',label,cls);b.type='button';b.addEventListener('click',fn);return b;}
function feedback(s){el('feedback').textContent=s;}
function node(id){return state.added.find(n=>n.id===id)||base.get(id)||wearlogPreviews.get(id);}
function allNodes(){return [...base.values(),...state.added];}
function edgeKey(edge){
 if(edge.id)return edge.id;
 return (state.links.includes(edge)?'local:':'catalog:')+JSON.stringify([edge.from,edge.to,edge.type]);
}
function allEdges(){
 const hidden=new Set(state.hiddenEdges);
 return [...(DATA.edges||[]),...state.links].filter(edge=>node(edge.from)&&node(edge.to)&&!hidden.has(edgeKey(edge)));
}
function currentStatus(n){return state.changes[n.id]?.status||n.status||'pending';}
function currentNote(n){return state.changes[n.id]?.note??n.note??'';}
function isOnCanvas(id){return Boolean(state.positions[id])&&!state.removed.includes(id);}
function canvasIds(){return Object.keys(state.positions).filter(id=>node(id)&&!state.removed.includes(id));}
function narrow(){return el('stage').clientWidth<=540;}
function center(){
 const stage=el('stage'),width=stage.clientWidth;
 return{x:width/2,y:(stage.clientHeight+(width<=540?30:20))/2};
}
function cardTier(id){
 const entry=node(id),status=entry?currentStatus(entry):'pending';
 if(status==='influenced')return 'core';
 if(status==='liked'||status==='resonance')return 'liked';
 return 'standard';
}
const cardSizes={
 desktop:{core:[212,222],liked:[176,188],standard:[140,156]},
 compact:{core:[192,207],liked:[162,176],standard:[132,150]},
 narrow:{core:[168,184],liked:[142,162],standard:[118,142]},
};
function cardBand(){
 const width=el('stage').clientWidth;
 return width<=540?'narrow':width<=760?'compact':'desktop';
}
function size(id,band=cardBand()){
 const [w,h]=cardSizes[band][cardTier(id)];
 return{id,w,h};
}
function paintNodeSize(card,band){
 const {w,h}=size(card.dataset.nodeId,band);
 card.style.setProperty('--card-width',w+'px');
 card.style.setProperty('--card-height',h+'px');
}
function snapshot(){return{modelContent:{kind:'victor-taste-tracker',version:2,changes:Object.entries(state.changes).filter(([id])=>node(id)).map(([id,c])=>({id,title:node(id).title,...c})),added:state.added,removed:state.removed,decisions:state.decisions,canvasIds:canvasIds(),links:state.links},privateContent:{version:5,revision:state.revision,focusId:state.focusId,selectedId:state.selectedId,positions:state.positions,panX:state.panX,panY:state.panY,zoom:state.zoom,search:state.search,report:state.report,lookup:lookup.job?.wearlog?{query:'',category:'clothing',ids:[],reasons:{},dismissed:[],page:0,job:null}:lookup,batchDismissed:state.batchDismissed,hiddenEdges:state.hiddenEdges}};}
function restore(saved){
 const m=saved?.modelContent,p=saved?.privateContent;if(m?.kind!=='victor-taste-tracker'||p?.version!==5)return false;
 state.added=(m.added||[]).filter(n=>n&&typeof n.id==='string'&&n.id.startsWith('user-')&&typeof n.title==='string').map(n=>({...n,title:n.title.slice(0,100)}));
 state.changes={};for(const c of m.changes||[]){if(!node(c.id))continue;const value={};if(savedStatuses.has(c.status))value.status=c.status;if(typeof c.note==='string')value.note=c.note.slice(0,280);state.changes[c.id]=value;}
 state.hiddenEdges=Array.isArray(p.hiddenEdges)?p.hiddenEdges.filter(key=>typeof key==='string'):[];
 state.batchDismissed=Array.isArray(p.batchDismissed)?p.batchDismissed.filter(id=>node(id)):[];
 state.removed=(m.removed||[]).filter(id=>node(id));state.decisions=Object.fromEntries(Object.entries(m.decisions||{}).filter(([id,v])=>node(id)&&['kept','dismissed'].includes(v)));
 state.links=(m.links||[]).filter(e=>node(e.from)&&node(e.to)&&e.from!==e.to&&typeof e.relation==='string'&&(e.origin!=='manual'||(typeof e.id==='string'&&e.id.startsWith('manual-')&&Object.hasOwn(manualTypes,e.type))));state.positions={};for(const[id,xy]of Object.entries(p.positions||{}))if(node(id)&&Number.isFinite(xy.x)&&Number.isFinite(xy.y)&&!state.removed.includes(id))state.positions[id]={x:xy.x,y:xy.y};
 state.focusId=isOnCanvas(p.focusId)?p.focusId:canvasIds()[0]||null;state.selectedId=isOnCanvas(p.selectedId)?p.selectedId:state.focusId;state.revision=Number(p.revision)||0;state.panX=Number(p.panX)||0;state.panY=Number(p.panY)||0;state.zoom=Math.max(MIN_ZOOM,Math.min(1.8,Number(p.zoom)||1));state.search=p.search||null;state.report=p.report||null;if(p.lookup&&typeof p.lookup==='object'){const l=p.lookup;lookup={query:typeof l.query==='string'?l.query.slice(0,200):'',category:Object.hasOwn(lookupCategories,l.category)?l.category:'all',ids:Array.isArray(l.ids)?l.ids.filter(id=>node(id)).slice(0,500):[],reasons:l.reasons&&typeof l.reasons==='object'?l.reasons:{},dismissed:Array.isArray(l.dismissed)?l.dismissed.filter(id=>node(id)):[],page:0,job:l.job&&typeof l.job==='object'?l.job:null};}return true;
}
function persist(){
 state.revision=Math.max(Date.now(),state.revision+1);const value=snapshot();
 value.privateContent.serverEtag=stateEtag;cacheState(value);clearTimeout(saveTimer);
 if(saveConflict){preserveRecovery(value);saveStatus='修改已保留';updateChrome();return;}
 saveStatus='保存中';updateChrome();saveTimer=setTimeout(()=>{
  saveChain=saveChain.catch(()=>{}).then(async()=>{
   if(saveConflict)return;
   if(!stateEtag)throw Error('尚未取得保存版本');
   const r=await fetch('/api/state',{method:'PUT',headers:{'Content-Type':'application/json','If-Match':stateEtag},body:JSON.stringify(value)});
   if(r.status===409||r.status===428){saveConflict=true;preserveRecovery(snapshot());saveStatus='版本有更新';showSaveConflict();updateChrome();return;}
   if(!r.ok)throw Error('保存失败');
   stateEtag=r.headers.get('ETag');const latest=snapshot();latest.privateContent.serverEtag=stateEtag;cacheState(latest);saveStatus=state.revision===value.privateContent.revision?'已保存':'保存中';updateChrome();
  }).catch(()=>{saveStatus='已暂存本机';updateChrome();});
 },160);
}
function cacheState(value){
 const raw=JSON.stringify(value);
 try{localStorage.setItem(STORAGE,raw);lastCachedDraft=raw;}catch(_){}
}
function retireCachedDraft(raw){
 if(!raw)return;
 try{
  if(localStorage.getItem(STORAGE)===raw)localStorage.removeItem(STORAGE);
 }catch(_){}
}
function preserveRecovery(value){
 recoverySnapshot=structuredClone(value);
 recoveryKey=recoveryKey||STORAGE+'-recovery-'+Date.now()+'-'+Math.random().toString(36).slice(2,8);
 try{
  localStorage.setItem(recoveryKey,JSON.stringify(recoverySnapshot));
  return true;
 }catch(_){return false;}
}
function showSaveConflict(){el('save-conflict').hidden=false;el('save-reload').textContent='载入最新画布';el('save-conflict-text').textContent='另一窗口已更新画布。当前修改已留存，可导出后载入最新记录。';}
function exportRecovery(){const value=recoverySnapshot||snapshot(),url=URL.createObjectURL(new Blob([JSON.stringify(value,null,2)],{type:'application/json'})),a=document.createElement('a');a.href=url;a.download='品味画布-本地记录-'+Date.now()+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
async function readSavedState(){const response=await fetch('/api/state',{cache:'no-store'});if(!response.ok)throw Error('画布读取失败');return{value:await response.json(),etag:response.headers.get('ETag')};}
function historySnapshot(selectedId=state.selectedId){return JSON.stringify({focusId:state.focusId,selectedId,positions:state.positions,changes:state.changes,added:state.added,links:state.links,removed:state.removed,decisions:state.decisions,batchDismissed:state.batchDismissed,hiddenEdges:state.hiddenEdges});}
function checkpoint(before=historySnapshot()){history.push(before);if(history.length>35)history.shift();future.length=0;}
function commit(fn){cancelPointer();checkpoint();fn();persist();render();}
function undo(){cancelPointer();stopLink();if(!history.length)return;future.push(historySnapshot());Object.assign(state,JSON.parse(history.pop()));closePanel();persist();render();feedback('已撤销');}
function redo(){cancelPointer();stopLink();if(!future.length)return;history.push(historySnapshot());Object.assign(state,JSON.parse(future.pop()));closePanel();persist();render();feedback('已重做');}
function channel(n){
 const medium=n.medium||'';
 if(n.kind==='place')return{key:'place',name:'地点',color:'var(--green)'};
 if(['element','clue'].includes(n.kind))return{key:'element',name:'作品片段',color:'var(--faded)'};
 const match=key=>media.find(item=>item.key===key);
 let value;
 if(/原声|原聲|配乐|配樂|soundtrack|original score|游戏音乐|遊戲音樂/i.test(medium))value=match('music');
 if(!value&&match('text').pattern.test(medium)&&!/改编|改編|adapted/i.test(medium))value=match('text');
 value=value||media.find(item=>item.pattern.test(medium));
 if(!value&&/影像|影视|影視|\bscreen\b/i.test(medium))return{key:'film',name:'影视',color:'var(--film)'};
 return value||match('text');
}
function setupTaxonomy(data){
 media=data.map(([key,name,css,pattern])=>({key,name,color:'var('+css+')',pattern:new RegExp(pattern,'i')}));
 for(const {key,name} of media)lookupCategories[key]=name;
 setFindOptions(el('find-category'),[['','全部类别'],['screen','全部影视'],...media.map(({key,name})=>[key,name]),['element','作品片段']]);
 setFindOptions(el('find-status'),[['','全部感受'],...statuses.map(key=>[key,labels[key]]),['pending',labels.pending]]);

 const legendItem=({name,color})=>{const item=t('span');item.style.setProperty('--channel',color);item.append(t('i'),name);return item;};
 const group=t('span','','legend-screen');group.append('影视',...media.filter(item=>['anime','film','television'].includes(item.key)).map(legendItem));
 el('legend').replaceChildren(legendItem(media[0]),group,...media.slice(4).map(legendItem));
 const ordered=['all','game','screen','anime','film','television','stage','music','painting','text','clothing','place'];
 el('lookup-categories').replaceChildren(...ordered.map(key=>{
  const item=button(lookupCategories[key],'action',()=>chooseLookupCategory(key));item.dataset.category=key;
  item.setAttribute('aria-pressed',String(key==='all'));return item;
 }));
 for(const [title,keys] of [
  ['作品归属',['same_creator','series','soundtrack','component','authorship']],
  ['创作来路',['influence','adaptation','homage']],
  ['背景与共鸣',['place_context','association']]
 ]){
  const group=t('optgroup');group.label=title;
  for(const key of keys){const option=t('option',manualTypes[key]);option.value=key;group.append(option);}
  el('link-type').append(group);
 }
}
function imageFor(n){const src=covers.get(n.id)?.image||n.image||n.imageUrl||null;return brokenImages.has(n.id+'|'+src)?null:src;}
function coverMessage(n){const info=covers.get(n.id);if(!info)return '';return ['queued','running'].includes(info.status)?'正在找配图…':info.status==='missing'?'暂未找到配图':info.status==='error'?'配图暂未载入':'';}
function coverMedia(n,candidate=false){
 const src=imageFor(n);if(src){const img=document.createElement('img');img.src=src.startsWith('/assets/covers/')&&!src.includes('?')?src+'?card=1':src;img.alt=n.title;img.decoding='async';img.draggable=false;if(candidate)img.className='candidate-cover';img.addEventListener('error',()=>{brokenImages.add(n.id+'|'+src);covers.set(n.id,{...covers.get(n.id),id:n.id,status:'error',message:'图片未能载入，可以重试。'});paintCovers([n.id]);},{once:true});return img;}
 const paper=t(candidate?'div':'span',undefined,candidate?'candidate-placeholder':'memory-image');
 if(!candidate)paper.append(t('small',n.kind==='place'?'PLACE':n.kind==='element'?'STORY ELEMENT':n.kind==='creator'?'AUTHOR':n.kind==='clue'?'MEMORY TRACE':'WORK'));
 paper.append(t(candidate?'span':'b',n.title));const message=coverMessage(n);if(message)paper.append(t('small',message,'cover-message'));return paper;
}
function updateCoverDetail(){
 const n=node(state.selectedId);if(!n)return;const info=covers.get(n.id),src=imageFor(n),source=info?.imageSource||n.imageSource,role=info?.imageRole||n.imageRole||'配图来源';
 el('cover-meta').hidden=!src&&!info;el('cover-state').textContent=src?'':coverMessage(n);el('cover-source').hidden=!src||!/^https?:\/\//.test(source||'');
 if(!el('cover-source').hidden){el('cover-source').href=source;el('cover-source').textContent=role;}
 el('cover-retry').hidden=Boolean(src)||!info||['queued','running'].includes(info.status);
}
function paintCovers(ids){
 const wanted=new Set(ids);for(const id of wanted){const n=node(id),visual=drawnCards.get(id)?.querySelector('.node-visual');if(n&&visual)visual.firstElementChild.replaceWith(coverMedia(n));}
 if(panelMode==='candidates')for(const card of el('candidate-grid').children){if(!wanted.has(card.dataset.candidateId))continue;const n=node(card.dataset.candidateId);if(n)card.firstElementChild.replaceWith(coverMedia(n,true));}
 if(panelMode==='add')for(const card of el('lookup-grid').children){if(!wanted.has(card.dataset.lookupId))continue;const n=node(card.dataset.lookupId);if(n)card.firstElementChild.replaceWith(coverMedia(n,true));}
 if(panelMode==='detail'&&wanted.has(state.selectedId))updateCoverDetail();
}
const coverRetries=new Map();
function retryTransientCover(info){
 const id=info.id,prior=coverRetries.get(id);
 if(info.status==='ready'){clearTimeout(prior?.timer);coverRetries.delete(id);return;}
 if(info.status!=='error'||!info.message?.startsWith('图源暂时')||!isOnCanvas(id)||document.hidden||prior?.timer||prior?.attempt>=2)return;
 const attempt=(prior?.attempt||0)+1;
 const timer=setTimeout(()=>{
  coverRetries.set(id,{attempt:document.hidden?attempt-1:attempt});
  if(!document.hidden&&isOnCanvas(id)&&covers.get(id)?.status==='error')requestCovers([id],true);
 },attempt*45000);
 coverRetries.set(id,{timer,attempt});
}
function acceptCovers(items){const changed=[];for(const info of items||[]){if(!node(info.id)&&!covers.has(info.id))continue;covers.set(info.id,info);retryTransientCover(info);changed.push(info.id);}paintCovers(changed);}
async function reconcileFailedCovers(){
 if(!DATA||document.hidden)return;
 const ids=canvasIds().filter(id=>['missing','error'].includes(covers.get(id)?.status));
 for(let i=0;i<ids.length;i+=20){
  try{
   const result=await api('/api/covers?ids='+encodeURIComponent(ids.slice(i,i+20).join(',')));
   acceptCovers(result.items);
   for(const item of result.items)if(item.status==='missing'&&item.message==='尚未查找配图')covers.delete(item.id);
  }catch(_){return;}
 }
 if(ids.length){scheduleCoverPoll();queueMissingCovers();}
}
document.addEventListener('visibilitychange',reconcileFailedCovers);
function recoverCoverRequests(ids,attempt=0){
 // Saving the card also starts a backend lookup. Reattach if the POST or poll was lost.
 setTimeout(async()=>{
  const pending=ids.filter(id=>isOnCanvas(id)&&covers.get(id)?.status==='error');
  if(!pending.length)return;
  const waiting=[];
  for(let i=0;i<pending.length;i+=20){
   const batch=pending.slice(i,i+20);
   try{
    const result=await api('/api/covers?ids='+encodeURIComponent(batch.join(',')));
    for(const item of result.items){
     if(item.status==='missing'&&item.message==='尚未查找配图')waiting.push(item.id);
     else acceptCovers([item]);
    }
   }catch(_){waiting.push(...batch);}
  }
  scheduleCoverPoll();
  if(waiting.length&&attempt<2)recoverCoverRequests(waiting,attempt+1);
 },1000*2**attempt);
}
function queueMissingCovers(){clearTimeout(coverTimer);coverTimer=setTimeout(()=>{const ids=canvasIds().filter(id=>!imageFor(node(id))&&!covers.has(id)).slice(0,20);if(ids.length)requestCovers(ids);},60);}
async function requestCovers(ids,retry=false){
 ids=[...new Set(ids)].filter(id=>node(id)&&(retry||!covers.has(id)));if(!ids.length)return;
 for(const id of ids){const n=node(id);if(retry){const old=covers.get(id)?.image||n.image||n.imageUrl;brokenImages.delete(id+'|'+old);}covers.set(id,{id,status:'queued'});}paintCovers(ids);
 try{const result=await api('/api/covers',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({nodes:ids.map(id=>{const n=node(id);return{id:n.id,title:n.title,kind:n.kind,medium:n.medium};}),retry})});acceptCovers(result.items);scheduleCoverPoll();}
 catch(e){acceptCovers(ids.map(id=>({id,status:'error',message:e.message})));recoverCoverRequests(ids);}
 finally{queueMissingCovers();}
}
function scheduleCoverPoll(){clearTimeout(coverPollTimer);if([...covers.values()].some(x=>['queued','running'].includes(x.status)))coverPollTimer=setTimeout(pollCovers,1000);}
async function pollCovers(){
 if(coverPolling)return;coverPolling=true;const ids=[...covers.values()].filter(x=>['queued','running'].includes(x.status)).map(x=>x.id);
 try{for(let i=0;i<ids.length;i+=20){const result=await api('/api/covers?ids='+encodeURIComponent(ids.slice(i,i+20).join(',')));acceptCovers(result.items);}}
 catch(e){acceptCovers(ids.map(id=>({id,status:'error',message:e.message})));recoverCoverRequests(ids);}
 finally{coverPolling=false;scheduleCoverPoll();}
}

function makeNode(n,band){
 const c=channel(n),wrap=t('div','','node'+(n.id===state.focusId?' center':''));wrap.dataset.nodeId=n.id;wrap.dataset.tier=cardTier(n.id);paintNodeSize(wrap,band);wrap.style.setProperty('--channel',c.color);wrap.setAttribute('aria-selected',String(n.id===state.selectedId));
 const open=button('','node-open',()=>{if(performance.now()>suppressUntil)activateNode(n.id);});open.setAttribute('aria-label',n.title+'，'+(labels[currentStatus(n)]||labels.pending));const visual=t('span','','node-visual');
 visual.append(coverMedia(n));
 visual.append(t('span',c.name,'node-type'));const label=t('span','','node-label'),name=t('span',n.title,'node-name');name.title=n.title;label.append(name);label.append(t('span',labels[currentStatus(n)]||labels.pending,'node-status'+(positiveStatuses.has(currentStatus(n))?' known':'')));open.append(visual,label);wrap.append(open);
 const remove=button('×','node-delete',e=>{e.stopPropagation();removeNode(n.id);});remove.setAttribute('aria-label','删除 '+n.title);wrap.append(remove);return wrap;
}
function updateChrome(){
 const count=canvasIds().length;
 el('undo').disabled=!history.length;el('redo').disabled=!future.length;el('empty-undo').hidden=!history.length;el('zoom-out').disabled=state.zoom<=MIN_ZOOM;el('zoom-in').disabled=state.zoom>=1.8;el('recall').disabled=!count;el('layout').disabled=count<2;
 el('find-open').classList.toggle('filter-active',graphFind.active);
 el('find-open').disabled=!count;
 el('readout').textContent=graphFind.active?graphFind.results.length+' / '+count+' 个节点':count+' 个节点';el('save-state').textContent=saveStatus;el('empty').hidden=count>0;el('link-open').disabled=count<2;el('batch-open').hidden=!DATA.curatedBatches?.length;
}
const drawnEdgesByNode=new Map(),drawnCards=new Map();
const camera=el('world'),panSurface=el('pan-surface');
let paintedRegion=null,sceneZoom=null;
function selectCard(id){
 const previous=state.selectedId;
 if(previous===id)return;
 drawnCards.get(previous)?.setAttribute('aria-selected','false');
 drawnCards.get(id)?.setAttribute('aria-selected','true');
 state.selectedId=id;
 for(const view of drawnEdgesByNode.get(previous)||[]){
  view.path.classList.toggle('selected',view.edge.from===id||view.edge.to===id);
 }
 for(const view of drawnEdgesByNode.get(id)||[])view.path.classList.add('selected');
}
function render(){
 cancelPointer();
 const band=cardBand(),cards=document.createDocumentFragment();
 drawnCards.clear();paintedRegion=null;
 for(const id of canvasIds()){
  const card=makeNode(node(id),band),p=state.positions[id];
  card.style.left=p.x+'px';card.style.top=p.y+'px';
  drawnCards.set(id,card);cards.append(card);
 }
 el('nodes').replaceChildren(cards);
 transform();updateGraphFind();requestLines();updateChrome();paintLinkMode();
 if(panelMode==='candidates')renderCandidates();if(panelMode==='add')renderLookup();if(panelMode==='batch')renderBatch();
 queueMissingCovers();
}
function transform(c=center(),x=state.panX,y=state.panY,zoom=state.zoom){
 camera.style.transform=`translate(${c.x+x}px,${c.y+y}px) scale(${zoom})`;
 if(sceneZoom!==zoom){
  sceneZoom=zoom;
  paintedRegion=null;
 }
 // Keep a screenful of spare cards around the viewport. Most pan frames
 // update only the compositor translation, including on a large graph.
 if(paintedRegion&&Math.abs(x-paintedRegion.x)<320&&Math.abs(y-paintedRegion.y)<320)return;
 paintedRegion={x,y};
 const left=(-c.x-x-640)/zoom,right=(stage.clientWidth-c.x-x+640)/zoom;
 const top=(-c.y-y-640)/zoom,bottom=(stage.clientHeight-c.y-y+640)/zoom;
 for(const [id,card] of drawnCards){
  const pos=state.positions[id];
  card.classList.toggle('offscreen',pos.x+130<left||pos.x-130>right||pos.y+130<top||pos.y-130>bottom);
 }
}
function requestLines(){
 linesDirty=true;
 if(framePending)return;
 framePending=true;
 requestAnimationFrame(()=>{
  framePending=false;
  if(gesture?.moved)return;
  linesDirty=false;
  drawLines();
 });
}
function lineGeometry(a,b,sa,sb,offset){
 const dx=b.x-a.x,dy=b.y-a.y;
 const horizontalGap=Math.abs(dx)-(sa.w+sb.w)/2,verticalGap=Math.abs(dy)-(sa.h+sb.h)/2;
 if(horizontalGap>0&&(verticalGap<=0||Math.abs(dx)>Math.abs(dy))){
  const direction=Math.sign(dx);
  const start={x:a.x+direction*(sa.w/2+3),y:a.y+offset},end={x:b.x-direction*(sb.w/2+3),y:b.y+offset};
  const mid=(start.x+end.x)/2;
  return {start,end,d:`M${start.x} ${start.y} H${mid} V${end.y} H${end.x}`};
 }
 const direction=Math.sign(dy)||1;
 const start={x:a.x+offset,y:a.y+direction*(sa.h/2+3)},end={x:b.x+offset,y:b.y-direction*(sb.h/2+3)};
 const mid=(start.y+end.y)/2;
 return {start,end,d:`M${start.x} ${start.y} V${mid} H${end.x} V${end.y}`};
}
function positionPort(port,p){
 port.setAttribute('x',p.x-2);
 port.setAttribute('y',p.y-2);
}
function redrawDraggedEdges(id,position,settled){
 for(const view of drawnEdgesByNode.get(id)||[]){
  const {edge,offset,fromSize,toSize}=view;
  const from=edge.from===id?position:state.positions[edge.from];
  const to=edge.to===id?position:state.positions[edge.to];
  const {start,end,d}=lineGeometry(from,to,fromSize,toSize,offset);
  view.path.setAttribute('d',d);
  if(settled)view.hit.setAttribute('d',d);
  positionPort(view.ports[0],start);
  positionPort(view.ports[1],end);
 }
}
function drawLines(){
 const svg=el('links'),ids=canvasIds(),fragment=document.createDocumentFragment();
 drawnEdgesByNode.clear();
 if(!ids.length){svg.replaceChildren();return;}
 const band=cardBand(),sizes=new Map(ids.map(id=>[id,size(id,band)]));
 const points=ids.map(id=>state.positions[id]),minX=Math.min(...points.map(p=>p.x))-220,minY=Math.min(...points.map(p=>p.y))-150,maxX=Math.max(...points.map(p=>p.x))+220,maxY=Math.max(...points.map(p=>p.y))+150;
 Object.assign(svg.style,{left:minX+'px',top:minY+'px',width:maxX-minX+'px',height:maxY-minY+'px'});svg.setAttribute('viewBox',[minX,minY,maxX-minX,maxY-minY].join(' '));
 const defs=document.createElementNS(NS,'defs'),marker=document.createElementNS(NS,'marker'),arrow=document.createElementNS(NS,'path');marker.id='vtt-arrow';for(const[k,v]of Object.entries({viewBox:'0 0 8 8',refX:7,refY:4,markerWidth:7,markerHeight:7,orient:'auto'}))marker.setAttribute(k,v);arrow.setAttribute('d','M0 0 L8 4 L0 8 Z');arrow.setAttribute('class','arrow');marker.append(arrow);defs.append(marker);fragment.append(defs);
 const lanes=new Map();
 for(const e of allEdges()){
  const fromSize=sizes.get(e.from),toSize=sizes.get(e.to);
  if(!fromSize||!toSize)continue;
  const pair=[e.from,e.to].sort().join('|'),lane=lanes.get(pair)||0;lanes.set(pair,lane+1);
  const offset=lane?((lane%2?1:-1)*Math.ceil(lane/2)*11):0;
  const {start,end,d}=lineGeometry(state.positions[e.from],state.positions[e.to],fromSize,toSize,offset);
  const path=document.createElementNS(NS,'path');path.setAttribute('d',d);path.dataset.from=e.from;path.dataset.to=e.to;path.dataset.edgeType=e.type;if(['association','place_context'].includes(e.type))path.setAttribute('stroke-dasharray','3 4');if(e.type==='recommendation')path.setAttribute('stroke-dasharray','1 4');if(directedTypes.has(e.type))path.setAttribute('marker-end','url(#vtt-arrow)');if(e.from===state.selectedId||e.to===state.selectedId)path.classList.add('selected');fragment.append(path);
  const key=edgeKey(e);
  path.dataset.linkId=key;
  if(e.origin==='manual')path.classList.add('manual-edge');
  const hit=document.createElementNS(NS,'path');
  hit.setAttribute('d',d);
  hit.classList.add('edge-hit');
  if(e.origin==='manual')hit.classList.add('manual-edge-hit');
  hit.dataset.linkId=key;
  hit.setAttribute('role','button');
  hit.setAttribute('tabindex','0');
  hit.setAttribute('aria-label','查看连线：'+node(e.from).title+'，'+node(e.to).title);
  hit.addEventListener('click',event=>{
   event.stopPropagation();
   if(performance.now()>suppressUntil)editLink(key);
  });
  hit.addEventListener('keydown',event=>{
   if(!['Enter',' ','Delete','Backspace'].includes(event.key))return;
   event.preventDefault();
   event.stopPropagation();
   if(linking)return;
   if(event.key==='Delete'||event.key==='Backspace')removeEdge(key);
   else editLink(key);
  });
  const title=document.createElementNS(NS,'title');
  title.textContent=e.relation;
  hit.append(title);fragment.append(hit);

  const ports=[start,end].map(point=>{
   const port=document.createElementNS(NS,'rect');
   port.setAttribute('width',4);port.setAttribute('height',4);
   positionPort(port,point);fragment.append(port);
   return port;
  });
  const view={edge:e,offset,fromSize,toSize,path,hit,ports};
  for(const id of [e.from,e.to]){
   if(!drawnEdgesByNode.has(id))drawnEdgesByNode.set(id,[]);
   drawnEdgesByNode.get(id).push(view);
  }
 }
 svg.replaceChildren(fragment);
 paintGraphFind();
}
function cardClearance(a,b,pa,pb){
 return {x:(a.w+b.w)/2+CARD_GAP-Math.abs(pa.x-pb.x),
         y:(a.h+b.h)/2+CARD_GAP-Math.abs(pa.y-pb.y)};
}
function collides(id,p){
 const a=size(id,'desktop');
 return canvasIds().some(other=>{
  if(other===id)return false;
  const {x,y}=cardClearance(a,size(other,'desktop'),p,state.positions[other]);
  return x>0&&y>0;
 });
}
function placeNew(id,anchor){
 const origin=state.positions[anchor]||{x:0,y:0};
 const preferred=[-Math.PI/3,Math.PI/3,Math.PI,-2*Math.PI/3,2*Math.PI/3,0,-Math.PI/2,Math.PI/2];
 function point(radius,angle){
  return{x:origin.x+Math.cos(angle)*radius,y:origin.y+Math.sin(angle)*radius};
 }
 let outerRadius=300;
 for(const other of canvasIds()){
  const p=state.positions[other];
  outerRadius=Math.max(outerRadius,Math.hypot(p.x-origin.x,p.y-origin.y)+300);
 }
 for(let radius=230;radius<=outerRadius;radius+=100){
  for(const angle of preferred){
   const candidate=point(radius,angle);
   if(!collides(id,candidate))return candidate;
  }
  const slots=Math.ceil(2*Math.PI*radius/125);
  for(let i=0;i<slots;i++){
   const candidate=point(radius,2*Math.PI*i/slots);
   if(!collides(id,candidate))return candidate;
  }
 }
 return point(outerRadius,0);
}
function initialLayout(){const ids=(DATA.canvas?.ids||[DATA.initialFocus]).filter(id=>base.has(id));state.focusId=DATA.canvas?.focusId||ids[0]||null;state.selectedId=state.focusId;for(const[id,i]of ids.map((id,i)=>[id,i])){state.positions[id]=i===0?{x:0,y:0}:narrow()?{x:i===1?-68:68,y:i===1?-200:200}:{x:i===1?-260:260,y:i===1?-100:120};state.decisions[id]='kept';}}
function removeNode(id){if(!isOnCanvas(id))return;stopLink();commit(()=>{delete state.positions[id];if(!state.removed.includes(id))state.removed.push(id);state.decisions[id]='dismissed';if(state.focusId===id)state.focusId=canvasIds()[0]||null;if(state.selectedId===id)state.selectedId=state.focusId;});closePanel();feedback('已删除「'+node(id).title+'」，可撤销。');}
function panTo(id){const p=state.positions[id];if(!p)return;state.panX=-p.x*state.zoom;state.panY=-p.y*state.zoom;transform();persist();}
function fitViewport(){
 const ids=canvasIds();
 if(!ids.length)return;
 let left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity;
 for(const id of ids){
  const p=state.positions[id],s=size(id);
  left=Math.min(left,p.x-s.w/2-14);right=Math.max(right,p.x+s.w/2+14);
  top=Math.min(top,p.y-s.h/2-14);bottom=Math.max(bottom,p.y+s.h/2+14);
 }
 const width=el('stage').clientWidth-32;
 const height=el('stage').clientHeight-(narrow()?250:205);
 state.zoom=Math.max(MIN_ZOOM,Math.min(1,width/(right-left),height/(bottom-top)));
 state.panX=-(left+right)/2*state.zoom;
 state.panY=-(top+bottom)/2*state.zoom;
}
function fit(){if(!canvasIds().length)return;fitViewport();closePanel();transform();persist();updateChrome();}
function organizeCanvas(){
 const cards=canvasIds().map(id=>({
  id,box:size(id,'desktop'),start:state.positions[id],point:{...state.positions[id]},
  mobility:id===state.focusId?0:cardTier(id)==='core'?.28:cardTier(id)==='liked'?.65:1
 }));
 const pairs=[];
 for(let i=0;i<cards.length;i++)for(let j=i+1;j<cards.length;j++){
  const a=cards[i],b=cards[j];
  pairs.push([a,b]);
 }
 for(let pass=0;pass<140;pass++){
  let largest=0;
  for(const [a,b] of pairs){
   const {x,y}=cardClearance(a.box,b.box,a.point,b.point);
   if(x<=.001||y<=.001)continue;
   const axis=x<y?'x':'y';
   const distance=(axis==='x'?x:y)+.05;
   largest=Math.max(largest,distance);
   const direction=Math.sign(b.point[axis]-a.point[axis])||Math.sign(b.start[axis]-a.start[axis])||1;
   const total=a.mobility+b.mobility;
   a.point[axis]-=direction*distance*a.mobility/total;
   b.point[axis]+=direction*distance*b.mobility/total;
  }
  if(largest===0)break;
 }
 const changes=cards.filter(({start,point})=>Math.hypot(start.x-point.x,start.y-point.y)>.002);
 if(!changes.length){feedback('当前组团间距已足够。');return;}
 closePanel();
 commit(()=>{for(const {id,point} of changes)state.positions[id]=point;});
 const tight=pairs.some(([a,b])=>{
  const {x,y}=cardClearance(a.box,b.box,a.point,b.point);
  return x>.1&&y>.1;
 });
 feedback(tight?'已疏开重叠。局部仍偏紧，可继续微调。':'已疏开 '+changes.length+' 张卡片的间距，可撤销。');
}

function zoom(value,point){const c=center(),z=Math.max(MIN_ZOOM,Math.min(1.8,value)),x=point?.x??c.x,y=point?.y??c.y,ratio=z/state.zoom;state.panX=x-c.x-(x-c.x-state.panX)*ratio;state.panY=y-c.y-(y-c.y-state.panY)*ratio;state.zoom=z;closePanel();transform();persist();updateChrome();}
function openPanel(mode,title){if(quickRound&&mode!=='candidates'){quickRound.controller.abort();quickRound=null;}panelMode=mode;el('panel-title').textContent=title;el('panel').hidden=false;el('panel').classList.toggle('find-mode',mode==='find');el('panel').classList.toggle('candidates-mode',mode==='candidates');el('panel').classList.toggle('lookup-mode',(mode==='add'||mode==='batch'));for(const name of['find','detail','add','batch','candidates','report','link','edge'])el(name+'-view').hidden=name!==mode;placePanel();paintLinkMode();}
function placePanel(){if(el('panel').hidden)return;const panel=el('panel'),stage=el('stage'),minY=narrow()?134:100;let x=(stage.clientWidth-panel.offsetWidth)/2,y=minY;if(panelMode==='detail'&&!narrow()){const b=[...el('nodes').children].find(n=>n.dataset.nodeId===state.selectedId);if(b){const r=b.getBoundingClientRect(),s=stage.getBoundingClientRect();x=r.right-s.left+12;if(x+panel.offsetWidth>stage.clientWidth-12)x=r.left-s.left-panel.offsetWidth-12;y=r.top-s.top;}}panel.style.left=Math.max(12,Math.min(stage.clientWidth-panel.offsetWidth-12,x))+'px';panel.style.top=Math.max(minY,Math.min(stage.clientHeight-panel.offsetHeight-78,y))+'px';}
function closePanel(){if(quickRound){quickRound.controller.abort();quickRound=null;}const wasLink=panelMode==='link';inspectedEdge=null;el('panel').hidden=true;panelMode=null;el('panel').classList.remove('find-mode','candidates-mode','lookup-mode');if(wasLink)linking=null;paintLinkMode();}
function showDetail(id){if(linking)stopLink();const n=node(id);if(!n)return;selectCard(id);el('meta').textContent=[channel(n).name,labels[currentStatus(n)]||labels.pending].join(' · ');el('cue').textContent=n.cue||'';el('status').replaceChildren(t('option','尚未标记'));el('status').firstChild.value='';for(const value of statuses){const o=t('option',labels[value]);o.value=value;el('status').append(o);}el('status').value=statuses.includes(currentStatus(n))?currentStatus(n):'';el('note').value=currentNote(n);el('memory').open=false;
 const relations=allEdges().filter(e=>(e.from===id||e.to===id)&&(isOnCanvas(e.from)&&isOnCanvas(e.to)));el('connections').open=false;
 el('connections').hidden=!relations.length;
 el('connection-count').textContent='关联连线（'+relations.length+'）';
 el('relation').replaceChildren();
 for(const edge of relations){
  const other=edge.from===id?edge.to:edge.from;
  const action=button(node(other).title+' · '+(manualTypes[edge.type]||(edge.relation||'关联').split(' · ')[0]),'action connection-item',()=>editLink(edgeKey(edge)));
  action.title=edge.relation;
  el('relation').append(action);
 }
 el('sources').replaceChildren();const sources=[...(n.sources||[]),...relations.flatMap(e=>e.sources||[])];for(const s of new Map(sources.map(s=>[s.url,s])).values()){if(!/^https?:\/\//.test(s.url||''))continue;const a=t('a',s.label||'来源');a.href=s.url;a.target='_blank';a.rel='noopener noreferrer';el('sources').append(a);}updateCoverDetail();openPanel('detail',n.title);persist();}
function paintLinkMode(){
 el('stage').classList.toggle('linking',Boolean(linking));el('link-open').setAttribute('aria-pressed',String(Boolean(linking)));el('link-banner').hidden=!linking||panelMode==='link';
 if(linking)el('link-hint').textContent=linking.from?'已选「'+node(linking.from)?.title+'」 · 再点一张卡片':'点击起点卡片，再点击要关联的卡片';
 for(const card of el('nodes').children){card.classList.toggle('link-source',Boolean(linking)&&card.dataset.nodeId===linking.from);card.classList.toggle('link-target',Boolean(linking)&&card.dataset.nodeId===linking.to);}
}
function stopLink(){linking=null;if(panelMode==='link')closePanel();else paintLinkMode();}
function startLink(from=null){closePanel();if(canvasIds().length<2){feedback('先在画布加入另一张卡片，再建立关联。');return;}linking={from:isOnCanvas(from)?from:null,to:null,editId:null};paintLinkMode();}
function activateNode(id){
 if(!linking){showDetail(id);return;}if(!isOnCanvas(id))return;
 if(!linking.from){linking.from=id;selectCard(id);paintLinkMode();return;}
 if(id===linking.from){feedback('再点一张不同的卡片。');return;}
 linking.to=id;openLinkForm();
}
function duplicateLink(type,from,to,editingId){return allEdges().find(e=>e.id!==editingId&&e.type===type&&((e.from===from&&e.to===to)||(!directedTypes.has(type)&&e.from===to&&e.to===from)));}
function openLinkForm(edge=null){
 if(!linking?.from||!linking?.to)return;el('link-type').value=edge?.type||'influence';el('link-note').value=edge?.note||'';el('link-delete').hidden=!linking.editId;openPanel('link',linking.editId?'编辑手动关联':'建立关联');updateLinkForm();
}
function editLink(id){
 if(linking)return;
 const edge=allEdges().find(candidate=>edgeKey(candidate)===id);
 if(!edge||!isOnCanvas(edge.from)||!isOnCanvas(edge.to))return;
 closePanel();
 if(edge.origin==='manual'&&edge.id){
  linking={from:edge.from,to:edge.to,editId:edge.id};
  openLinkForm(edge);
  return;
 }
 inspectedEdge=id;
 el('edge-from-name').textContent=node(edge.from).title;
 el('edge-to-name').textContent=node(edge.to).title;
 el('edge-arrow').textContent=directedTypes.has(edge.type)?'→':'—';
 el('edge-description').textContent=edge.relation;
 openPanel('edge','关联连线');
}
function updateLinkForm(){
 if(!linking?.from||!linking?.to)return;const a=node(linking.from)?.title,b=node(linking.to)?.title,type=el('link-type').value,directed=directedTypes.has(type);
 el('link-from-name').textContent=a;el('link-to-name').textContent=b;el('link-arrow').textContent=directed?'→':'—';
 el('link-swap').hidden=!directed;
 const sentence={influence:'「'+a+'」影响 / 启发了「'+b+'」',association:'「'+a+'」与「'+b+'」在风格或主题上相近',adaptation:'「'+b+'」改编自「'+a+'」',homage:'「'+b+'」向「'+a+'」致敬',series:'「'+a+'」与「'+b+'」属于同一系列',same_creator:'「'+a+'」与「'+b+'」出自同一位创作者',soundtrack:node(linking.from)?.kind==='creator'?'「'+a+'」的音乐收录于「'+b+'」原声或用于配乐':'「'+a+'」是「'+b+'」的原声或配乐',component:'「'+a+'」是「'+b+'」的组成部分',authorship:'「'+a+'」是「'+b+'」的创作者',place_context:'「'+a+'」与「'+b+'」有地点、文化或个人经历上的联系'}[type];
 el('link-preview').textContent=sentence||'';const duplicate=duplicateLink(type,linking.from,linking.to,linking.editId);
 el('link-error').textContent=duplicate?'这两张卡片之间已经有这条关系。':'';el('link-error').hidden=!duplicate;el('link-confirm').disabled=Boolean(duplicate);el('link-confirm').textContent=linking.editId?'保存修改':'确认连线';paintLinkMode();placePanel();
}
function confirmLink(){
 if(!linking)return;const {from,to,editId}=linking,type=el('link-type').value,note=el('link-note').value.trim().slice(0,160);
 if(!isOnCanvas(from)||!isOnCanvas(to)||from===to||!Object.hasOwn(manualTypes,type)||duplicateLink(type,from,to,editId)){updateLinkForm();return;}
 const old=editId?state.links.find(e=>e.id===editId&&e.origin==='manual'):null;if(editId&&!old)return;
 if(old&&old.from===from&&old.to===to&&old.type===type&&(old.note||'')===note){stopLink();return;}
 const edge={id:editId||'manual-'+crypto.randomUUID(),from,to,type,relation:manualTypes[type]+(note?' · '+note:''),note,origin:'manual',evidenceLevel:'user_assertion',sources:[]};
 commit(()=>{if(editId)state.links=state.links.map(e=>e.id===editId?edge:e);else state.links.push(edge);});stopLink();feedback(editId?'关联已修改。':'已连接「'+node(from).title+'」与「'+node(to).title+'」。');
}
function removeEdge(key){
 if(!key)return;
 const edge=allEdges().find(candidate=>edgeKey(candidate)===key);
 if(!edge)return;
 const local=state.links.includes(edge);
 commit(()=>{
  if(local)state.links=state.links.filter(candidate=>candidate!==edge);
  else state.hiddenEdges=[...state.hiddenEdges,key];
 });
 closePanel();
 const remaining=allEdges().some(other=>(other.from===edge.from&&other.to===edge.to)||(other.from===edge.to&&other.to===edge.from));
 feedback(remaining?'已移除这条连线，两张卡片间还有其他连线。':'已移除连线，可撤销。');
}
function deleteLink(){
 removeEdge(linking?.editId);
}
function batchPending(batch){
 return batch.candidateIds.filter(id=>node(id)&&!isOnCanvas(id)&&!state.removed.includes(id)&&!state.batchDismissed.includes(id));
}
function openBatch(){
 stopLink();
 const batches=DATA.curatedBatches||[];
 if(!batches.length)return;
 if(!batches.some(b=>b.id===batchId))batchId=(batches.find(b=>batchPending(b).length)||batches[0]).id;
 el('batch-select').replaceChildren(...batches.map(batch=>{
  const option=t('option',batch.title);option.value=batch.id;return option;
 }));
 el('batch-select').value=batchId;
 openPanel('batch','待筛候选');
 renderBatch();
}
function renderBatch(){
 const batch=DATA.curatedBatches?.find(b=>b.id===batchId);
 if(!batch)return;
 const pending=batchPending(batch);
 const ids=batchReview?batch.candidateIds.filter(id=>node(id)&&!isOnCanvas(id)&&state.batchDismissed.includes(id)):pending;
 const perPage=narrow()?4:6;
 const pages=Math.max(1,Math.ceil(ids.length/perPage));
 batchPage=Math.min(batchPage,pages-1);
 const grid=el('batch-grid'),edges=allEdges();
 grid.replaceChildren();
 for(const id of ids.slice(batchPage*perPage,(batchPage+1)*perPage)){
  const entry=node(id),category=channel(entry);
  const card=t('article','','candidate batch-card');
  card.dataset.batchNode=id;
  card.style.setProperty('--channel',category.color);
  if(imageFor(entry))card.append(coverMedia(entry,true));
  card.append(t('h4',entry.title),t('span',category.name,'candidate-relation'));
  const cue=batch.candidateReasons?.[id]||entry.cue;
  if(cue)card.append(t('p',cue,'candidate-cue'));
  if(!batchReview){
   const {anchor}=batchPlacement(id,batch,edges);
   if(anchor)card.append(t('p','入图关联：'+node(anchor).title,'candidate-reason'));
  }
  const actions=t('div','','candidate-actions');
  if(batchReview){
   actions.append(button('恢复','keep',()=>commit(()=>{state.batchDismissed=state.batchDismissed.filter(x=>x!==id);})));
  }else{
   actions.append(button('＋ 入图','keep',()=>addLookupNode(id,true)));
   const skip=button('×','dismiss',()=>commit(()=>{state.batchDismissed=[...state.batchDismissed,id];}));
   skip.setAttribute('aria-label','略过 '+entry.title);
   actions.append(skip);
  }
  card.append(actions);
  grid.append(card);
 }
 el('batch-count').textContent=batchReview?(ids.length?ids.length+' 个已略过':'暂无略过候选'):(pending.length?pending.length+' 个待筛':'这组已筛完');
 el('batch-review').setAttribute('aria-pressed',String(batchReview));
 el('batch-review').textContent=batchReview?'返回待筛':'查看略过';
 el('batch-page').textContent=(batchPage+1)+' / '+pages;
 el('batch-prev').disabled=batchPage===0;
 el('batch-next').disabled=batchPage>=pages-1;
 placePanel();
}
function findKey(value){
 return (value||'').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
}
function graphFindScore(entry,whole,terms){
 if(!terms.length)return 0;
 const title=findKey(entry.title);
 const names=[entry.englishTitle,entry.originalTitle,...(entry.aliases||[])].map(findKey).filter(Boolean);
 if(title===whole||names.includes(whole))return 5;
 if(title.startsWith(whole))return 4;
 if(title.includes(whole)||names.some(name=>name.includes(whole)))return 3;
 const text=[title,...names,findKey(entry.cue),findKey(currentNote(entry))];
 return terms.every(term=>text.some(value=>value.includes(term)))?1:-1;
}
function paintGraphFind(){
 const {active,matched,nearby}=graphFind;
 for(const [id,card] of drawnCards){
  card.classList.toggle('find-match',active&&matched.has(id));
  card.classList.toggle('find-context',active&&!matched.has(id)&&nearby.has(id));
  card.classList.toggle('find-dim',active&&!matched.has(id)&&!nearby.has(id));
 }
 for(const [id,views] of drawnEdgesByNode){
  for(const {edge,path,ports} of views){
   if(edge.from!==id)continue;
   const dim=active&&!matched.has(edge.from)&&!matched.has(edge.to);
   path.classList.toggle('find-dim',dim);
   for(const port of ports)port.classList.toggle('find-dim',dim);
  }
 }
}
function updateGraphFind(){
 const ids=canvasIds();
 if(graphFind.place&&!ids.includes(graphFind.place))graphFind.place='';
 const {category,status,place,query}=graphFind;
 const terms=query.trim().split(/\s+/).map(findKey).filter(Boolean);
 graphFind.active=Boolean(category||status||place||terms.length);
 const live=new Set(ids),around=place?new Set([place]):null;
 const connected=graphFind.active?allEdges().filter(e=>live.has(e.from)&&live.has(e.to)):[];
 if(around)for(const e of connected){
  if(e.from===place)around.add(e.to);
  if(e.to===place)around.add(e.from);
 }
 const whole=findKey(query),results=[];
 if(graphFind.active)for(const id of ids){
  const entry=node(id),key=channel(entry).key;
  const matchesCategory=!category||category===key||(category==='screen'&&['anime','film','television'].includes(key));
  const feeling=currentStatus(entry);
  if(!matchesCategory||(around&&!around.has(id))||(status&&status!==(labels[feeling]&&feeling!=='mentioned'?feeling:'pending')))continue;
  const score=graphFindScore(entry,whole,terms);
  if(score>=0)results.push({id,score});
 }
 results.sort((a,b)=>b.score-a.score);
 graphFind.results=results.map(r=>r.id);
 graphFind.matched=new Set(graphFind.results);
 graphFind.nearby=new Set(place?[place]:[]);
 for(const e of connected){
  if(graphFind.matched.has(e.from))graphFind.nearby.add(e.to);
  if(graphFind.matched.has(e.to))graphFind.nearby.add(e.from);
 }
 paintGraphFind();
 if(panelMode==='find')renderGraphFind();
}
function syncFindPlaces(){
 const places=canvasIds().map(node).filter(n=>n.kind==='place').sort((a,b)=>a.title.localeCompare(b.title,'zh'));
 const select=el('find-place');
 const options=[['','全部地点'],...places.map(n=>[n.id,n.title])];
 if(options.length!==select.options.length||options.some(([value,name],i)=>select.options[i].value!==value||select.options[i].textContent!==name)){
  setFindOptions(select,options);
 }
 select.value=graphFind.place;
}
function setFindOptions(select,pairs){
 select.replaceChildren(...pairs.map(([value,name])=>{const o=t('option',name);o.value=value;return o;}));
}
function renderGraphFind(){
 syncFindPlaces();
 el('find-clear').hidden=!graphFind.active;
 const count=graphFind.results.length;
 el('find-summary').textContent=!graphFind.active?'输入关键词，或选一项筛选条件。':count?count+' 张卡片 · 点击定位':'没有匹配的卡片';
 const rows=document.createDocumentFragment();
 for(const id of graphFind.results){
  const entry=node(id),category=channel(entry),feeling=labels[currentStatus(entry)]||labels.pending;
  const row=t('li'),action=button('','find-result',()=>locateGraphCard(id));
  action.style.setProperty('--channel',category.color);
  action.append(t('strong',entry.title),t('span',category.name+' · '+feeling));
  row.append(action);rows.append(row);
 }
 const list=el('find-results');
 list.replaceChildren(rows);
 list.scrollTop=0;
 placePanel();
}
function openGraphFind(){
 if(!DATA||!canvasIds().length)return;
 stopLink();
 el('find-query').value=graphFind.query;
 el('find-category').value=graphFind.category;
 el('find-status').value=graphFind.status;
 openPanel('find','查找画布');
 updateGraphFind();updateChrome();
 el('find-query').focus();el('find-query').select();
}
function changeGraphFind(){
 for(const field of ['query','category','status','place'])graphFind[field]=el('find-'+field).value;
 updateGraphFind();updateChrome();
}
function clearGraphFind(){
 for(const field of ['query','category','status','place'])el('find-'+field).value='';
 changeGraphFind();
 if(panelMode==='find')el('find-query').focus();
}
function locateGraphCard(id){
 if(!isOnCanvas(id))return;
 closePanel();
 state.zoom=Math.max(state.zoom,.68);
 selectCard(id);
 panTo(id);
 drawnCards.get(id)?.querySelector(".node-open")?.focus({preventScroll:true});
 updateChrome();
}
function openAdd(){stopLink();el('add-title').value=lookup.query;openPanel('add','搜索并添加');renderLookup();el('add-title').focus();el('add-title').select();}
function normalize(s){return s.normalize('NFKC').toLowerCase().replace(/[《》〈〉「」『』\s]/g,'');}
function lookupActive(){return lookup.job&&['queued','running'].includes(lookup.job.status);}
function searchActive(){return state.search&&['queued','running'].includes(state.search.status);}
function renderLookup(){
 const filter=el('wearlog-filter');filter.hidden=!lookup.job?.wearlog||!lookup.ids.length;
 const key=filter.hidden?'':normalize(filter.value.trim());
 const ids=key?lookup.ids.filter(id=>{const n=node(id);return n&&normalize(n.title+' '+(n.cue||'')).includes(key);}):lookup.ids;
 const per=narrow()?2:5,total=ids.length,pages=Math.max(1,Math.ceil(total/per));lookup.page=Math.min(lookup.page,pages-1);el('lookup-grid').replaceChildren();
 for(const id of ids.slice(lookup.page*per,(lookup.page+1)*per)){const n=node(id);if(!n)continue;const kept=isOnCanvas(id),dismissed=lookup.dismissed.includes(id),card=t('article','','candidate'+(kept?' kept':dismissed?' dismissed':''));card.dataset.lookupId=id;card.append(coverMedia(n,true));card.append(t('h4',n.title),t('span',channel(n).name,'candidate-relation'),t('p',n.cue||'','candidate-cue'),t('p',lookup.reasons[id]||'','candidate-reason'));
  const actions=t('div','','candidate-actions');const keep=button(kept?'✓ 已入图':'＋ 加入画布','keep',()=>addLookupNode(id));keep.disabled=kept;const skip=button(dismissed?'↶':'×','dismiss',()=>{lookup.dismissed=dismissed?lookup.dismissed.filter(x=>x!==id):[...lookup.dismissed,id];persist();renderLookup();});skip.setAttribute('aria-label',(dismissed?'恢复候选 ':'略过 ')+n.title);skip.disabled=kept;actions.append(keep,skip);card.append(actions);el('lookup-grid').append(card);
 }
 el('lookup-count').textContent=lookup.query?(lookup.job?.wearlog?'Wearlog':'「'+lookup.query+'」')+' · '+total+' 个匹配结果':'';el('lookup-count').hidden=!lookup.query;el('lookup-page-label').textContent=(lookup.page+1)+' / '+pages;el('lookup-prev').disabled=lookup.page===0;el('lookup-next').disabled=lookup.page>=pages-1;el('lookup-pages').hidden=!total;el('lookup-more').hidden=!total||Boolean(lookup.job?.wearlog);el('lookup-empty').hidden=Boolean(total)||lookup.job?.status!=='done';updateLookupChrome();placePanel();
}
function updateLookupChrome(){
 if(panelMode!=='add')return;const active=lookupActive(),busy=active||searchActive();el('add-confirm').disabled=Boolean(busy);el('add-confirm').textContent=active?'正在搜索…':'搜索';el('lookup-more').disabled=Boolean(busy);el('lookup-cancel').hidden=!active||!lookup.job?.jobId;el('lookup-cancel').disabled=Boolean(lookup.job?.cancelling);
 el('wearlog-actions').hidden=lookup.category!=='clothing';el('wearlog-open').disabled=Boolean(busy);
 for(const b of el('lookup-categories').querySelectorAll('button')){b.setAttribute('aria-pressed',String(b.dataset.category===lookup.category));b.disabled=Boolean(busy);}
 let message=lookup.job?.message||'输入作品、地点的名称，或记得的几个关键词。';if(lookup.job?.wearlog&&el('wearlog-filter').value&&!el('lookup-grid').childElementCount)message='没有找到符合筛选的单品。';if(active&&lookup.job.startedAt)message+=' · '+Math.max(0,Math.floor((Date.now()-lookup.job.startedAt)/1000))+' 秒';else if(searchActive())message='联想正在进行，结束后可以继续搜索。';el('lookup-state').textContent=message;
}
function batchPlacement(id,batch,edges=allEdges()){
 const adjacent=(edge,key)=>edge.from===key?edge.to:edge.to===key?edge.from:null;
 const links=edges.filter(edge=>adjacent(edge,id));
 const strength=edge=>['series','authorship','same_creator','soundtrack','adaptation','component'].includes(edge.type)?2:1;
 const direct=links.filter(edge=>isOnCanvas(adjacent(edge,id))).sort((a,b)=>strength(b)-strength(a));
 if(direct.length)return {anchor:adjacent(direct[0],id),edge:direct[0]};
 const hiddenPeers=new Set((DATA.edges||[]).filter(edge=>adjacent(edge,id)&&state.hiddenEdges.includes(edgeKey(edge))).map(edge=>adjacent(edge,id)));
 const available=other=>other&&other!==id&&isOnCanvas(other)&&!hiddenPeers.has(other);
 const explicit=batch?.candidateAnchors?.[id];
 if(available(explicit))return {anchor:explicit};
 for(const first of links){
  const intermediary=adjacent(first,id);
  for(const second of edges){
   const other=adjacent(second,intermediary);
   if(available(other))return {anchor:other,via:intermediary};
  }
 }
 const sameKind=other=>channel(node(other)).key===channel(node(id)).key;
 const anchors=(batch?.anchorIds||[]).filter(available);
 const fallback=anchors.find(sameKind)||anchors[0]||canvasIds().filter(available).find(sameKind)||
  [state.selectedId,state.focusId,...canvasIds()].find(available);
 return {anchor:fallback};
}
function addLookupNode(id,fromBatch=false){
 const item=node(id);if(!item||isOnCanvas(id))return;
 const batch=fromBatch?DATA.curatedBatches?.find(b=>b.id===batchId):null;
 const placement=fromBatch?batchPlacement(id,batch):null;
 const anchor=fromBatch?placement.anchor:(state.selectedId||state.focusId);
 commit(()=>{
  if(wearlogPreviews.has(id)&&!state.added.some(n=>n.id===id))state.added.push(item);
  if(fromBatch)state.batchDismissed=state.batchDismissed.filter(x=>x!==id);
  else lookup.dismissed=lookup.dismissed.filter(x=>x!==id);
  state.removed=state.removed.filter(x=>x!==id);
  state.decisions[id]='kept';
  state.positions[id]=canvasIds().length?placeNew(id,anchor):{x:0,y:0};
  if(placement?.anchor&&!placement.edge){
   const reason='待筛归入 · '+(batch?.title||'待筛候选')+(placement.via?'（经「'+node(placement.via).title+'」关联）':'');
   state.links.push({from:placement.anchor,to:id,type:'association',relation:reason,sources:[]});
  }
  if(!state.focusId)state.focusId=id;
  state.selectedId=id;
 });
 feedback('已加入「'+node(id).title+'」'+(placement?.anchor?'，已关联「'+node(placement.anchor).title+'」。':'。'));
}
function isWearlogLink(text){
 try{return ['www.wearlog.cn','wearlog.cn','wear-log.vercel.app'].includes(new URL(text).hostname);}catch(_){return false;}
}
async function openWearlog(url=''){
 if(lookupActive()||searchActive())return;
 if(!url){el('lookup-state').textContent='请粘贴 Wearlog 的公开衣橱、单品或搭配分享链接。';el('add-title').focus();return;}
 wearlogPreviews.clear();
 const job={wearlog:true,status:'running',startedAt:Date.now(),message:'正在读取 Wearlog 衣橱…'};
 lookup={query:url||'Wearlog',category:'clothing',ids:[],reasons:{},dismissed:[],page:0,job};
 el('add-title').value=url;el('wearlog-filter').value='';renderLookup();
 try{
  const result=await api('/api/wearlog',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({url})});
  if(lookup.job!==job)return;
  for(const entry of result.nodes)wearlogPreviews.set(entry.id,entry);
  lookup.ids=[...wearlogPreviews.keys()];
  job.status='done';job.message=lookup.ids.length?'点选一件加入画布。':'这个链接没有可选的服装。';
 }catch(e){job.status='error';job.message=e.message;}
 if(lookup.job===job&&panelMode==='add')renderLookup();
}
async function lookupSearch(more=false){
 if(lookupActive()||searchActive())return;const query=el('add-title').value.trim();if(!query){el('lookup-state').textContent='先输入名称或关键词。';el('add-title').focus();return;}
 if(isWearlogLink(query)){await openWearlog(query);return;}
 wearlogPreviews.clear();
 const append=Boolean(more&&normalize(query)===normalize(lookup.query)),knownTitles=append?lookup.ids.map(node).filter(Boolean).map(n=>n.title):[];
 if(!append){lookup.ids=[];lookup.reasons={};lookup.dismissed=[];lookup.page=0;}lookup.query=query;
 const job={status:'queued',query,category:lookup.category,startedAt:Date.now(),message:'正在辨认这些关键词…',append};lookup.job=job;persist();renderLookup();
 try{const created=await api('/api/lookup',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({query,category:lookup.category,knownTitles,limit:5,requestId:'lookup-'+crypto.randomUUID()})});if(lookup.job!==job)return;job.jobId=created.jobId;job.status='running';job.message=created.cached?'正在读取匹配结果…':created.stage||'正在寻找匹配的结果…';persist();updateLookupChrome();if(created.status==='done')await completeLookup(created,job);else pollLookup();}
 catch(e){if(lookup.job!==job)return;job.status='error';job.message=e.message;persist();updateLookupChrome();}
}
async function completeLookup(result,job){
 await refreshCatalog();if(lookup.job!==job||job.status==='cancelled')return;for(const n of result.result?.nodes||[])if(!base.has(n.id))base.set(n.id,n);const batch=result.result?.candidateBatch,ids=(batch?.candidateIds||(result.result?.nodes||[]).map(n=>n.id)).filter(id=>node(id));
 lookup.ids=[...new Set([...lookup.ids,...ids])];lookup.reasons={...lookup.reasons,...batch?.candidateReasons};if(batch){DATA.lookupBatches=DATA.lookupBatches||[];if(!DATA.lookupBatches.some(b=>b.id===batch.id))DATA.lookupBatches.push(batch);}lookup.page=job.append?Math.floor(Math.max(0,lookup.ids.length-ids.length)/(narrow()?2:5)):0;job.status='done';job.message=ids.length?'找到 '+ids.length+' 个匹配结果，点选即可入图。':'没有找到更多匹配结果，可以换几个关键词。';persist();if(panelMode==='add')renderLookup();else feedback('搜索完成，打开「添加」即可挑选。');updateSearchChrome();
}
async function pollLookup(){if(lookupPolling||!lookup.job?.jobId)return;lookupPolling=true;const active=lookup.job;try{while(lookup.job===active&&['queued','running'].includes(active.status)){
 const result=await api('/api/jobs/'+encodeURIComponent(active.jobId));if(lookup.job!==active||!['queued','running'].includes(active.status))break;
 if(result.status==='done'){await completeLookup(result,active);break;}if(['error','cancelled'].includes(result.status)){active.status=result.status;active.message=result.error||(result.status==='cancelled'?'已停止搜索。':'这次没有完成，可以重试。');persist();updateLookupChrome();break;}active.message=result.stage||'正在寻找匹配的结果…';updateLookupChrome();await new Promise(r=>setTimeout(r,750));
 }}catch(e){if(lookup.job===active){active.status='error';active.message=e.message;persist();updateLookupChrome();}}finally{lookupPolling=false;if(lookupActive()&&lookup.job?.jobId)setTimeout(pollLookup,0);}}
async function cancelLookup(){const job=lookup.job;if(!job?.jobId||job.cancelling)return;job.cancelling=true;updateLookupChrome();try{const result=await api('/api/jobs/'+encodeURIComponent(job.jobId)+'/cancel',{method:'POST'});if(lookup.job!==job)return;if(result.status==='done')await completeLookup(result,job);else{job.status='cancelled';job.message='已停止搜索。';persist();}}catch(e){job.message=e.message;}finally{job.cancelling=false;updateLookupChrome();updateSearchChrome();}}
function directEdge(anchor,id){return allEdges().find(e=>(e.from===anchor&&e.to===id)||(e.to===anchor&&e.from===id));}
function collectCandidates(anchor){const ids=[],reasons={};const batches=(DATA.candidateBatches||[]).filter(b=>b.anchorId===anchor).slice().reverse();for(const b of batches){for(const id of b.candidateIds||[])if(node(id)&&id!==anchor&&!ids.includes(id)){ids.push(id);reasons[id]=b.candidateReasons?.[id]||'';}}for(const e of allEdges()){const id=e.from===anchor?e.to:e.to===anchor?e.from:null;if(id&&node(id)&&!ids.includes(id)){ids.push(id);reasons[id]=e.relation;}}return{ids:ids.filter(id=>!isOnCanvas(id)&&state.decisions[id]!=='dismissed'&&!state.removed.includes(id)),reasons};}
function seenCandidateTitles(anchor){const ids=new Set([anchor]);for(const b of DATA.candidateBatches||[])if(b.anchorId===anchor)for(const id of b.candidateIds||[])ids.add(id);for(const e of allEdges()){if(e.from===anchor)ids.add(e.to);if(e.to===anchor)ids.add(e.from);}return [...ids].map(node).filter(Boolean).map(n=>n.title);}
function candidateRelationLabel(id){const edges=allEdges().filter(e=>(e.from===candidates.anchorId&&e.to===id)||(e.to===candidates.anchorId&&e.from===id));const specific=edges.find(e=>['same_creator','series','soundtrack','component','authorship'].includes(e.type));if(specific)return manualTypes[specific.type];const verified=edges.find(e=>lineageTypes.has(e.type)&&e.sources?.length);if(verified){if(verified.type==='influence')return verified.to===candidates.anchorId?'创作来源':'后续作品';return{adaptation:'改编关联',homage:'致敬关联',authorship:'作者与作品',recommendation:'作者推荐'}[verified.type]||'创作关联';}return '风格与主题联想';}
let quickRound=null;
function openCandidates(anchor){
 if(quickRound){quickRound.controller.abort();quickRound=null;}
 stopLink();if(!node(anchor))return;selectCard(anchor);
 const found=collectCandidates(anchor);
 candidates={anchorId:anchor,mode:'recall',...found,page:0};
 openPanel('candidates','展开联想');renderCandidates();
 if(found.ids.length<5)fastRound(5-found.ids.length);
}
async function fastRound(limit=5,showNew=false){
 const session=candidates;
 if(quickRound?.session===session)return;
 const controller=new AbortController();
 const round={session,controller};quickRound=round;
 const active=()=>quickRound===round&&candidates===session&&panelMode==='candidates';
 const excluded=[...new Set([session.anchorId,...canvasIds(),...state.removed,...session.ids,...Object.keys(state.decisions).filter(id=>state.decisions[id]==='dismissed')])];
 const start=session.ids.length;let moved=false;
 const stopTimer=setTimeout(()=>controller.abort(),7200);
 updateSearchChrome();
 async function loadStage(stage){
  const result=await api('/api/quick-recall',{method:'POST',signal:controller.signal,headers:{'Content-Type':'application/json'},
   body:JSON.stringify({anchorId:session.anchorId,stage,excludeIds:excluded})});
  if(!active())return;
  for(const n of result.nodes||[]){
   if(session.ids.length-start>=limit)break;
   if(session.ids.includes(n.id)||isOnCanvas(n.id)||state.removed.includes(n.id)||state.decisions[n.id]==='dismissed')continue;
   if(!base.has(n.id))base.set(n.id,n);
   session.ids.push(n.id);session.reasons[n.id]=result.reasons[n.id];
  }
  if(showNew&&!moved&&session.ids.length>start){showCandidateBatch(start);moved=true;}
  if(session.ids.length>start)renderCandidates();
  if(session.ids.length-start>=limit)controller.abort();
 }
 await Promise.allSettled([loadStage('local'),loadStage('online')]);
 clearTimeout(stopTimer);
 if(!active())return;
 quickRound=null;updateSearchChrome();
 const remaining=limit-(session.ids.length-start);
 if(remaining>0&&!lookupActive()&&!searchActive())await search(remaining,showNew&&!moved);
}
function candidatePageStarts(){
 const total=candidates.ids.length,per=narrow()?2:5,starts=[0];
 const breaks=new Set(candidates.batchStarts||[]);
 for(let i=1;i<total;i++)if(breaks.has(i)||i-starts[starts.length-1]>=per)starts.push(i);
 return starts;
}
function showCandidateBatch(start){
 candidates.batchStarts=[...new Set([...(candidates.batchStarts||[]),start])];
 candidates.page=candidatePageStarts().indexOf(start);
}
function renderCandidates(){
 const total=candidates.ids.length,starts=candidatePageStarts(),pages=starts.length;candidates.page=Math.min(candidates.page,pages-1);el('candidate-grid').replaceChildren();
 for(const id of candidates.ids.slice(starts[candidates.page],starts[candidates.page+1]??total)){const n=node(id);if(!n)continue;const kept=isOnCanvas(id),dismissed=state.decisions[id]==='dismissed',card=t('article','','candidate'+(kept?' kept':dismissed?' dismissed':''));card.dataset.candidateId=id;
  card.append(coverMedia(n,true));
  card.append(t('h4',n.title),t('span',channel(n).name+' · '+candidateRelationLabel(id),'candidate-relation'),t('p',n.cue||'','candidate-cue'),t('p',candidates.reasons[id]||directEdge(candidates.anchorId,id)?.relation||'风格与主题联想','candidate-reason'));
  const actions=t('div','','candidate-actions');const keep=button(kept?'✓ 已入图':'＋ 保留','keep',()=>decide(id,kept?'pending':'kept'));keep.setAttribute('aria-pressed',String(kept));const dismiss=button(dismissed?'↶':'×','dismiss',()=>decide(id,dismissed?'pending':'dismissed'));dismiss.setAttribute('aria-label',(dismissed?'恢复候选 ':'略过 ')+n.title);actions.append(keep,dismiss);card.append(actions);el('candidate-grid').append(card);
 }
 el('candidate-count').textContent=node(candidates.anchorId).title+' · '+total+' 个候选';el('page-label').textContent=(candidates.page+1)+' / '+pages;el('page-prev').disabled=candidates.page===0;el('page-next').disabled=candidates.page>=pages-1;el('candidate-empty').hidden=Boolean(total);updateSearchChrome();placePanel();
}
function updateSearchChrome(){
 if(panelMode!=='candidates')return;const other=lookupActive()&&!searchActive(),job=other?lookup.job:state.search,active=job&&['queued','running'].includes(job.status),relevant=job?.anchorId===candidates.anchorId;
 const quickBusy=quickRound?.session===candidates;el('search').disabled=Boolean(active||quickBusy);el('search').textContent=active||quickBusy?'正在联想…':'再联想 5 个';el('search-cancel').hidden=!active||!job.jobId;el('search-cancel').disabled=Boolean(job?.cancelling);
 let message='相似的风格与思想，也包括作品的创作来路。';
 if(active){const name=other?lookup.query:node(job.anchorId)?.title||'作品';message=(relevant?'':'「'+name+'」：')+(job.message||'正在寻找相近的作品…');if(job.startedAt)message+=' · '+Math.max(0,Math.floor((Date.now()-job.startedAt)/1000))+' 秒';}
 else if(relevant&&job.message)message=job.message;
 el('search-state').textContent=quickBusy?'正在找有关联的作品…':message;
}
setInterval(()=>{updateSearchChrome();updateLookupChrome();},1000);
function decide(id,decision){commit(()=>{state.removed=state.removed.filter(x=>x!==id);if(decision==='pending')delete state.decisions[id];else state.decisions[id]=decision;
 if(decision==='kept'){if(!state.positions[id])state.positions[id]=placeNew(id,candidates.anchorId);if(!directEdge(candidates.anchorId,id))state.links.push({from:candidates.anchorId,to:id,type:'association',relation:candidates.reasons[id]||'候选联想',sources:[]});}
 else delete state.positions[id];if(state.focusId===id&&!isOnCanvas(id))state.focusId=canvasIds()[0]||null;
 });feedback(decision==='kept'?'已保留「'+node(id).title+'」':decision==='dismissed'?'已略过「'+node(id).title+'」':'已恢复候选');}
async function api(url,options){const response=await fetch(url,options),data=await response.json().catch(()=>({}));if(!response.ok)throw Error(data.error||'请求失败（'+response.status+'）');return data;}
async function search(limit=5,showNew=false){
 if(lookupActive())return;
 if(state.search&&['queued','running'].includes(state.search.status))return;const n=node(candidates.anchorId);if(!n)return;const req={anchor:{id:n.id,title:n.title,kind:n.kind,medium:n.medium},mode:'recall',excludeIds:[...new Set([...state.removed,...Object.keys(state.decisions).filter(id=>state.decisions[id]==='dismissed')])],knownTitles:[...new Set([...seenCandidateTitles(n.id),...candidates.ids.map(id=>node(id)?.title).filter(Boolean),...canvasIds().map(id=>node(id).title)])].slice(0,1000),limit,requestId:'search-'+Date.now().toString(36)};
 const current={status:'queued',showNew,requestId:req.requestId,anchorId:n.id,mode:'recall',startedAt:Date.now(),message:'正在寻找风格与思想相近的作品…'};state.search=current;persist();updateSearchChrome();
 try{const job=await api('/api/search',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(req)});if(state.search!==current)return;current.jobId=job.jobId;current.status='running';current.message=job.cached?'正在读取已有候选…':job.stage||'正在展开联想…';persist();updateSearchChrome();pollSearch();}
 catch(e){if(state.search!==current)return;current.status='error';current.message=e.message;persist();updateSearchChrome();}
}
async function cancelSearch(){const current=state.search;if(!current?.jobId||current.cancelling)return;current.cancelling=true;updateSearchChrome();try{const job=await api('/api/jobs/'+encodeURIComponent(current.jobId)+'/cancel',{method:'POST'});if(state.search!==current)return;if(job.status==='done'){current.message='结果已完成，正在读取…';}else{current.status='cancelled';current.message='已停止，可以换一个作品继续联想。';}persist();}catch(e){current.message=e.message;}finally{current.cancelling=false;updateSearchChrome();}}
async function refreshCatalog(){const d=await api('/api/catalog');DATA=d;base=new Map(d.nodes.map(n=>[n.id,n]));}
async function pollSearch(){if(polling||!state.search?.jobId)return;polling=true;const polled=state.search;try{while(['queued','running'].includes(state.search?.status)){
 const active=state.search,job=await api('/api/jobs/'+encodeURIComponent(active.jobId));if(state.search!==active||!['queued','running'].includes(active.status))break;
 if(job.status==='done'){await refreshCatalog();if(state.search!==active)break;if(job.result?.nodes)for(const n of job.result.nodes)if(!base.has(n.id))base.set(n.id,n);const batch=job.result?.candidateBatch;if(batch&&!DATA.candidateBatches.some(b=>b.id===batch.id))DATA.candidateBatches.push(batch);active.status='done';const count=batch?.candidateIds?.length||job.result?.nodes?.length;active.message=(count?'这一轮带回 '+count+' 个候选。':'联想完成。')+'挑选后可以继续。';
  if(candidates.anchorId===active.anchorId){const firstNew=candidates.ids.length,found=collectCandidates(active.anchorId);candidates.ids=[...new Set([...candidates.ids,...found.ids])];if(active.showNew&&candidates.ids.length>firstNew)showCandidateBatch(firstNew);candidates.reasons={...found.reasons,...candidates.reasons};}
  persist();if(panelMode==='candidates')renderCandidates();else feedback('联想完成，点「展开联想」筛选新候选。');break;
 }
 if(['error','cancelled'].includes(job.status)){active.status=job.status;active.message=job.error||(job.status==='cancelled'?'已停止，可以重新联想。':'这次联想未完成，可以重试。');persist();updateSearchChrome();break;}
 active.message=job.stage||'正在展开联想…';updateSearchChrome();await new Promise(r=>setTimeout(r,750));
 }}catch(e){if(state.search===polled){state.search.status='error';state.search.message=e.message;persist();updateSearchChrome();}}finally{polling=false;if(state.search?.jobId&&['queued','running'].includes(state.search.status))setTimeout(pollSearch,0);}}
function showReport(){
 stopLink();
 const marked=canvasIds().map(node).filter(n=>currentStatus(n)!=='pending');
 el('report-summary').textContent=marked.length+' 张已打标卡片';
 openPanel('report','品味报告');
}
// Keep movement in a preview until the pointer is released.
const stage=el('stage');
function drawGesture(g){
 if(g.id){
  g.card.style.translate=(g.position.x-g.origin.x)+'px '+(g.position.y-g.origin.y)+'px';
  redrawDraggedEdges(g.id,g.position,false);
 }else transform(g.center,g.position.x,g.position.y,g.zoom);
}
function updateGesture(g,event){
 const dx=event.clientX-g.x,dy=event.clientY-g.y;
 if(!g.moved){
  if(dx*dx+dy*dy<=(g.id||g.edgeId?25:1))return;
  g.moved=true;
  if(panelMode)closePanel();
  if(g.id){stage.classList.add('drag-active');selectCard(g.id);g.card.classList.add('dragging');}
  else panSurface.hidden=false;
 }
 const scale=g.id?g.zoom:1;
 g.position={x:g.origin.x+dx/scale,y:g.origin.y+dy/scale};
}
function releasePointer(g){
 gesture=null;
 if(dragFrame!==null){cancelAnimationFrame(dragFrame);dragFrame=null;}
 if(g.id)stage.classList.remove('drag-active');
 else panSurface.hidden=true;
 if(stage.hasPointerCapture(g.pointer))stage.releasePointerCapture(g.pointer);
 if(linesDirty)requestLines();
}
function settleCard(g,position){
 g.card.style.left=position.x+'px';
 g.card.style.top=position.y+'px';
 g.card.style.translate='';
 g.card.classList.remove('dragging');
 redrawDraggedEdges(g.id,position,true);
}
stage.addEventListener('dragstart',event=>{if(event.target.closest('.world'))event.preventDefault();});
let spacePan=false;
function clearSpacePan(){spacePan=false;stage.classList.remove('pan-tool');}
window.addEventListener('keydown',event=>{
 if(event.code!=='Space'||event.altKey||event.ctrlKey||event.metaKey||event.target.closest?.('input,textarea,select,button,a,[contenteditable=true]'))return;
 event.preventDefault();spacePan=true;stage.classList.add('pan-tool');
});
window.addEventListener('keyup',event=>{if(event.code==='Space')clearSpacePan();});
stage.addEventListener('pointerdown',event=>{
 const target=event.pointerType==='touch'?(document.elementFromPoint(event.clientX,event.clientY)||event.target):event.target;
 if(!event.isPrimary||![0,1].includes(event.button)||target.closest('.panel,.top-right,.footer,.empty-state,.node-delete,.link-banner,.save-conflict'))return;
 if(gesture){
  if(gesture.pointerType!==event.pointerType)return;
  interruptGesture();
 }
 const forcePan=spacePan||event.button===1;
 const card=forcePan?null:target.closest('.node'),id=card?.dataset.nodeId;
 const edgeId=forcePan||linking?null:target.closest('.edge-hit')?.dataset.linkId;
 if(!forcePan&&!id&&target.closest('button,input,select,textarea,a'))return;
 if(!id)event.preventDefault();
 try{stage.setPointerCapture(event.pointerId);}catch(error){if(error.name!=='NotFoundError')throw error;}
 gesture={pointer:event.pointerId,pointerType:event.pointerType,buttonMask:event.button===1?4:1,id,card,edgeId,x:event.clientX,y:event.clientY,
          origin:id?{...state.positions[id]}:{x:state.panX,y:state.panY},
          center:id?null:center(),zoom:state.zoom,selectedId:state.selectedId,moved:false};
});
window.addEventListener('pointermove',event=>{
 const g=gesture;
 if(!g||g.pointer!==event.pointerId)return;
 if(event.pointerType==='mouse'&&!(event.buttons&g.buttonMask)){interruptGesture();return;}
 updateGesture(g,event);
 if(!g.moved||dragFrame!==null)return;
 dragFrame=requestAnimationFrame(()=>{
  dragFrame=null;
  drawGesture(g);
 });
});
function endPointer(event){
 const g=gesture;
 if(!g||g.pointer!==event.pointerId)return;
 updateGesture(g,event);
 releasePointer(g);
 suppressUntil=performance.now()+180;
 if(g.moved){
  if(g.id){
   checkpoint(historySnapshot(g.selectedId));
   state.positions[g.id]=g.position;
   settleCard(g,g.position);
  }else{
   state.panX=g.position.x;state.panY=g.position.y;
   transform(g.center,state.panX,state.panY,g.zoom);
  }
  persist();
 }else if(g.id)activateNode(g.id);
 else if(g.edgeId)editLink(g.edgeId);
 else closePanel();
}
function cancelPointer(event){
 const g=gesture;
 if(!g||(event?.pointerId!==undefined&&event.pointerId!==g.pointer))return;
 releasePointer(g);
 if(g.moved){
  if(g.id){selectCard(g.selectedId);settleCard(g,g.origin);}
  else transform(g.center,state.panX,state.panY,g.zoom);
 }
 suppressUntil=performance.now()+180;
}
function interruptGesture(){
 const g=gesture;
 if(!g)return;
 if(g.id||!g.moved){cancelPointer();return;}
 // The camera already shows this position. Keep it when the webview loses input.
 releasePointer(g);
 state.panX=g.position.x;state.panY=g.position.y;
 transform(g.center,state.panX,state.panY,g.zoom);
 persist();
}
window.addEventListener('pointerup',endPointer);
window.addEventListener('pointercancel',event=>{if(gesture?.pointer===event.pointerId)interruptGesture();});
stage.addEventListener('lostpointercapture',event=>{
 if(gesture?.id)cancelPointer(event);
 // For panning, window listeners can still receive movement and release.
});
window.addEventListener('blur',()=>{clearSpacePan();interruptGesture();});
document.addEventListener('visibilitychange',()=>{if(document.hidden){clearSpacePan();interruptGesture();}});
stage.addEventListener('wheel',e=>{
 if(e.target.closest('.panel'))return;
 e.preventDefault();
 if(gesture)return;
 const r=stage.getBoundingClientRect();
 zoom(state.zoom+(e.deltaY<0?.08:-.08),{x:e.clientX-r.left,y:e.clientY-r.top});
},{passive:false});
el('zoom-in').onclick=()=>zoom(state.zoom+.15);el('zoom-out').onclick=()=>zoom(state.zoom-.15);el('fit').onclick=fit;el('layout').onclick=organizeCanvas;el('undo').onclick=undo;el('redo').onclick=redo;el('empty-undo').onclick=undo;
el('link-open').onclick=()=>linking?stopLink():startLink();el('link-from').onclick=()=>startLink(state.selectedId);el('link-cancel').onclick=stopLink;el('link-type').onchange=updateLinkForm;el('link-swap').onclick=()=>{if(!linking)return;[linking.from,linking.to]=[linking.to,linking.from];updateLinkForm();};el('link-confirm').onclick=confirmLink;el('link-delete').onclick=deleteLink;el('edge-delete').onclick=()=>removeEdge(inspectedEdge);
el('cover-retry').onclick=()=>requestCovers([state.selectedId],true);
el('save-export').onclick=exportRecovery;
el('save-reload').onclick=()=>{
 if(!saveConflict){el('save-conflict').hidden=true;return;}
 if(preserveRecovery(snapshot()))retireCachedDraft(lastCachedDraft);
 location.reload();
};
el('find-open').onclick=openGraphFind;
el('find-query').oninput=changeGraphFind;
for(const field of ['category','status','place'])el('find-'+field).onchange=changeGraphFind;
el('find-clear').onclick=clearGraphFind;
el('find-query').onkeydown=e=>{
 if(e.key!=='Enter'||e.isComposing||!graphFind.results.length)return;
 e.preventDefault();locateGraphCard(graphFind.results[0]);
};
el('batch-open').onclick=openBatch;
el('batch-select').onchange=e=>{batchId=e.target.value;batchPage=0;batchReview=false;renderBatch();};
el('batch-review').onclick=()=>{batchReview=!batchReview;batchPage=0;renderBatch();};
el('batch-prev').onclick=()=>{batchPage--;renderBatch();};
el('batch-next').onclick=()=>{batchPage++;renderBatch();};
el('add-open').onclick=openAdd;el('empty-add').onclick=openAdd;el('add-confirm').onclick=()=>lookupSearch(false);el('add-title').onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();lookupSearch(false);}};el('close').onclick=closePanel;
el('recall').onclick=()=>openCandidates(state.selectedId||state.focusId);el('associate').onclick=()=>openCandidates(state.selectedId);el('focus').onclick=()=>{closePanel();panTo(state.selectedId);};el('remove').onclick=()=>removeNode(state.selectedId);
el('page-prev').onclick=()=>{candidates.page--;renderCandidates();};el('page-next').onclick=()=>{candidates.page++;renderCandidates();};el('search').onclick=()=>fastRound(5,true);el('search-cancel').onclick=()=>lookupActive()&&!searchActive()?cancelLookup():cancelSearch();
el('wearlog-open').onclick=()=>openWearlog();el('wearlog-filter').oninput=()=>{lookup.page=0;renderLookup();};el('lookup-more').onclick=()=>lookupSearch(true);el('lookup-prev').onclick=()=>{lookup.page--;renderLookup();};el('lookup-next').onclick=()=>{lookup.page++;renderLookup();};el('lookup-cancel').onclick=cancelLookup;function chooseLookupCategory(key){
 if(lookupActive()||searchActive()||key===lookup.category)return;
 lookup.category=key;lookup.ids=[];lookup.reasons={};lookup.dismissed=[];lookup.page=0;lookup.job=null;
 persist();renderLookup();el('add-title').focus();
}
el('status').onchange=e=>{const entry=node(state.selectedId);if(!entry)return;const status=e.target.value||'pending';commit(()=>{state.changes[entry.id]={...state.changes[entry.id],status};});el('meta').textContent=[channel(entry).name,labels[status]].join(' · ');};
el('note').oninput=e=>{state.changes[state.selectedId]={...state.changes[state.selectedId],note:e.target.value.slice(0,280)};if(graphFind.active&&graphFind.query){updateGraphFind();updateChrome();}persist();};el('memory').ontoggle=placePanel;el('connections').ontoggle=placePanel;el('report').onclick=showReport;
document.addEventListener('keydown',e=>{const editing=e.target.closest('input,textarea,select,[contenteditable=true]');if(e.key==='Escape'){
 if(!panelMode&&graphFind.active){clearGraphFind();return;}
 cancelPointer();stopLink();closePanel();return;
}if(editing)return;if(e.key==='/'&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&DATA&&canvasIds().length){e.preventDefault();openGraphFind();return;}if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'){e.preventDefault();e.shiftKey?redo():undo();}else if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='y'){e.preventDefault();redo();}else if(e.key==='Delete'&&state.selectedId&&!panelMode){e.preventDefault();removeNode(state.selectedId);}});
new ResizeObserver(()=>{if(DATA){if(gesture?.id)cancelPointer();else if(gesture)gesture.center=center();paintedRegion=null;const band=cardBand();for(const card of drawnCards.values())paintNodeSize(card,band);if(gesture?.moved)drawGesture(gesture);else transform();requestLines();placePanel();if(panelMode==='candidates')renderCandidates();if(panelMode==='add')renderLookup();if(panelMode==='batch')renderBatch();}}).observe(el('stage'));
try{const [catalog,remote,taxonomy]=await Promise.all([api('/api/catalog'),readSavedState().catch(()=>null),api('/taxonomy.json')]);setupTaxonomy(taxonomy);DATA=catalog;base=new Map(catalog.nodes.map(n=>[n.id,n]));stateEtag=remote?.etag||null;const saved=remote?.value;let cached=null,cachedRaw=null;try{cachedRaw=localStorage.getItem(STORAGE);cached=JSON.parse(cachedRaw||'null');}catch(_){}
 const newer=Number(cached?.privateContent?.revision||0)>Number(saved?.privateContent?.revision||0),canResume=Boolean(stateEtag)&&cached?.privateContent?.serverEtag===stateEtag;
 const selected=!remote?cached:newer&&canResume?cached:saved;
 if(remote&&newer&&!canResume){
  const archived=preserveRecovery(cached);
  if(archived)retireCachedDraft(cachedRaw);
  showSaveConflict();
  el('save-reload').textContent='知道了';
  el('save-conflict-text').textContent=archived?'已载入最新画布，旧窗口的草稿已另存。':'已载入最新画布，本地草稿可从这里导出。';
 }
 if(!restore(selected))initialLayout();saveStatus=remote?'已保存':'已暂存本机';render();if(newer&&canResume)persist();const workId=new URLSearchParams(location.search).get('work');if(workId&&isOnCanvas(workId)){panTo(workId);showDetail(workId);}if(state.search?.jobId&&['queued','running'].includes(state.search.status))pollSearch();if(lookupActive()&&lookup.job?.jobId)pollLookup();}
catch(e){feedback('本地服务暂未连接：'+e.message);el('readout').textContent='请刷新重试';}
})();
