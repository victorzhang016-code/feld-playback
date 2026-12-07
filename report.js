(() => {
"use strict";

const statuses={influenced:"重要影响",liked:"喜欢",mildly_liked:"还不错",striking:"印象深刻",
 interested:"未接触但感兴趣",uncertain:"有印象，记不清",resonance:"共鸣",pending:"尚未标记"};
const exploration=new Set(["interested","uncertain"]);
const regions=[
 {name:"社会主义工业化", at:[17,33], color:"#cd8065", hero:"漫长的季节",
  batches:["共产主义文本与社会思想","共产主义、革命与工业生活｜影视","国摇与独立","北京与武汉｜摇滚、朋克和独立现场"],
  works:["富拉尔基","北京","呼兰河传","活着","平凡的世界","三峡好人","山河故人","我爱这土地","乡土中国"]},
 {name:"国学经典",at:[30,62],color:"#d5ac52",hero:"论语",
  batches:["儒家经典与中国史","中国古代诗词与文章"],works:["西游记","红楼梦","庄子","儒林外史","世说新语","楚辞","聊斋志异"]},
 {name:"港台文艺",at:[43,77],color:"#a6b579",hero:"饮食男女",
  works:["香港","西九龙海滨公园","M+ 博物馆","饮食男女","一一","恐怖分子","喜宴","推手","独立时代","台北人","乡愁（余光中）"]},
 {name:"俄国文学",at:[39,19],color:"#bf9c75",hero:"战争与和平",batches:["俄国与苏联文学"]},
 {name:"日本音乐",at:[72,68],color:"#bb96cc",hero:"坂本龙一",
  batches:["日本音乐、日爵士与 City Pop"],works:["Nujabes","toe","She Her Her Hers"]},
 {name:"日本动漫和特摄",at:[84,38],color:"#77a5bc",hero:"奥特曼",
  batches:["宫崎骏与现代动画","当代动画｜日常、关系和创作","当代动画｜异世界、动作与思想","京都、动画与日本音乐"],
  works:["京都","日本","EVA","奥特曼","归来的奥特曼","假面骑士","哥斯拉","春宵苦短，少女前进吧！","攻壳机动队","JOJO的奇妙冒险","DARLING in the FRANXX","天元突破 红莲螺岩","斩服少女"],
  filter:node=>node.medium!=="动画短片" || !["中国奇谭","小妖怪的夏天"].includes(node.title),
  omit:["中国奇谭","小妖怪的夏天","罗小黑战记（电影）","功夫熊猫"]},
 {name:"日本文学",at:[86,79],color:"#c9a36c",hero:"雪国",prefix:"日本文学｜"},
 {name:"欧洲文学",at:[55,34],color:"#b7a07d",hero:"悲惨世界",
  batches:["西方经典文学｜简·奥斯汀、莎士比亚与欧洲小说","西方文学｜记忆、迷宫与远行"],
  works:["奥德赛","看不见的城市","树上的男爵","变形记","如果在冬夜，一个旅人"]},
 {name:"欧美电影",at:[55,61],color:"#ce9174",hero:"星际穿越",
  batches:["欧美电影｜记忆、友谊与人生转折"],
  works:["星际穿越","暖暖内含光","降临","心灵捕手","蝙蝠侠：黑暗骑士","2001太空漫游","指环王：护戒使者","指环王：双塔奇兵","指环王：王者无敌","闻香识女人"]},
 {name:"前卫摇滚",at:[16,70],color:"#a891ba",hero:"Pink Floyd",batches:["英美摇滚与流行"],
  works:["Sea Power","Low Roar","大卫·鲍伊"],omit:["Hotel California","老鹰乐队","迈克尔·杰克逊"]},
 {name:"探索类游戏",at:[67,20],color:"#75bec8",hero:"星际拓荒",
  works:["极乐迪斯科","星际拓荒","银河战士","奥伯拉丁的回归","隐迹渐现","COCOON","ANIMAL WELL","遗忘之城","巴别塔圣歌","空洞骑士","空洞骑士：丝之歌","死亡搁浅","肯塔基零号公路","异域镇魂曲","Gorogoa"]},
];
const edition={
 pin:"",
 keepsake:"光之教堂",
 feature:["打扫房间","伊苏林迪竹节虫","Sea Power"],
 categoryCovers:{text:"看不见的城市",anime:"EVA"},
 interchanges:[
  {from:"富拉尔基",to:"杭州",via:[
   {name:"钢的琴",key:"the-piano-in-a-factory",lead:"从东北工业城走进电影里的老工厂",examples:["富拉尔基","大运河杭钢公园"]},
   {name:"大运河杭钢公园",key:"hanggang",lead:"同一段工业记忆，在杭州变成了公园",examples:["钢的琴","杭州"]},
  ]},
  {from:"杭州",to:"香港",via:[
   {name:"西九龙海滨公园",key:"west-kowloon",lead:"沿着城市公共空间，从杭州走到维港",examples:["花样年华","M+ 博物馆"]},
  ]},
  {from:"香港",to:"日本",via:[
   {name:"梅林茂",key:"shigeru-umebayashi",lead:"顺着王家卫电影的配乐，从香港听到日本",examples:["香港","日本"]},
  ]},
 ],
 places:[
  {name:"杭州",key:"hangzhou",lead:"从古典文学走到城市里的公共空间",through:[],examples:["红楼梦","大运河杭钢公园"]},
  {name:"富拉尔基",key:"fulaerji",lead:"工业生活、摇滚与地方文学",through:[],examples:["漫长的季节","呼兰河传","冀西南林路行"]},
  {name:"香港",key:"hong-kong",lead:"从西九龙的海滨走进电影与建筑",through:["西九龙海滨公园"],examples:["西九龙海滨公园","M+ 博物馆","花样年华","梅林茂"]},
  {name:"日本",key:"japan",lead:"从小说、动画和音乐认识的地方",through:["京都"],examples:["雪国","坂本龙一","四叠半神话大系","宇多田光"]},
 ],
 finds:[
  {name:"JOJO的奇妙冒险",style:"music"},
  {name:"胆大党",style:"homage"},
  {name:"唐朝乐队", next:"杜甫的《茅屋为秋风所破歌》和《共产党宣言》，都连到了同一支重金属乐队。", style:"mixed"},
 ],
};
const id=name=>document.getElementById(name);
const el=(tag,text,className)=>{
 const node=document.createElement(tag);
 if(text!==undefined&&text!==null)node.textContent=text;
 if(className)node.className=className;
 return node;
};
const sum=(xs,fn)=>xs.reduce((total,value)=>total+fn(value),0);
const formatter=new Intl.NumberFormat("zh-CN");
const number=value=>formatter.format(value);
const setSize=items=>new Set(items).size;
const sortText=(a,b)=>a.localeCompare(b,"zh-CN");
const channelLabels={game:"游戏",anime:"动漫",film:"电影",television:"电视剧与电视特摄",stage:"舞台戏剧",
 music:"音乐",painting:"绘画",text:"文字",clothing:"服装",place:"地点",element:"作品元素",screen:"影像"};
const channelColors={game:"#60cde1",anime:"#70a2d0",film:"#d4a57a",television:"#a6aea6",stage:"#bd846d",
 music:"#a05dc2",painting:"#e8bd70",text:"#cc483c",clothing:"#c9899c",place:"#8fba87",element:"#e7bd32",screen:"#60cde1"};

async function read(path){
 const response=await fetch(path);
 if(!response.ok)throw new Error("暂时读不到画布，请刷新重试。");
 return response.json();
}

function channel(work,rules){
 if(work.kind==="place"||work.kind==="element")return work.kind;
 const medium=work.medium||"";
 if(/原声|原聲|配乐|配樂|soundtrack|original score|游戏音乐|遊戲音樂/i.test(medium))return "music";
 if(rules.find(([key])=>key==="text")?.[1].test(medium)&&!/改编|改編|adapted/i.test(medium))return "text";
 return rules.find(([,re])=>re.test(medium))?.[0]||(/影像|影视|影視|\bscreen\b/i.test(medium)?"screen":"text");
}

function tally(values){
 const counts=new Map();
 for(const value of values)counts.set(value,(counts.get(value)||0)+1);
 return counts;
}

function snapshot(catalog,saved,taxonomy){
 const model=saved.modelContent||{}, local=saved.privateContent||{};
 const nodes=new Map([...catalog.nodes,...(model.added||[])].map(work=>[work.id,work]));
 const choices=new Map((model.changes||[]).map(change=>[change.id,change.status]));
 const removed=new Set(model.removed||[]), hidden=new Set(local.hiddenEdges||[]);
 const positions=new Map(Object.entries(local.positions||{}).filter(([key,xy])=>
  nodes.has(key)&&!removed.has(key)&&((choices.get(key)||nodes.get(key).status||"pending")!=="pending")&&
  Number.isFinite(xy.x)&&Number.isFinite(xy.y)));
 const rules=taxonomy.map(([key,,,pattern])=>[key,new RegExp(pattern,"i")]);
 const works=new Map([...positions.keys()].map(key=>{
  const work=nodes.get(key);
  return [key,{...work,status:choices.get(key)||work.status||"pending",channel:channel(work,rules)}];
 }));
 const visible=[...(catalog.edges||[]).map(edge=>[edge,"catalog"]),...(model.links||[]).map(edge=>[edge,"local"])]
  .map(([edge,origin])=>({...edge,key:edge.id||origin+":"+JSON.stringify([edge.from,edge.to,edge.type])}))
  .filter(edge=>works.has(edge.from)&&works.has(edge.to)&&edge.from!==edge.to&&!hidden.has(edge.key));
 const edges=visible.filter(edge=>!edge.relation?.startsWith("待筛归入"));
 const neighbors=new Map([...works.keys()].map(key=>[key,new Set()]));
 const pairs=new Map();
 for(const edge of edges){
  neighbors.get(edge.from).add(edge.to);
  neighbors.get(edge.to).add(edge.from);
  const key=JSON.stringify([edge.from,edge.to].sort());
  if(!pairs.has(key))pairs.set(key,[edge.from,edge.to]);
 }
 const byName=new Map([...works.values()].map(work=>[work.title,work]));
 const labels=tally([...works.values()].map(work=>work.status));
 const media=tally([...works.values()].map(work=>work.channel));
 const byTally=[...media].sort((a,b)=>b[1]-a[1]||sortText(a[0],b[0]));
 const links=[...pairs.values()];
 return {catalog,positions,works,byName,neighbors,visible,edges,links,labels,media:byTally,
  byChannel:work=>channelLabels[work.channel]||work.medium,
  direct:key=>[...neighbors.get(key)||[]].map(other=>works.get(other)),
  exploring:[...works.values()].filter(work=>exploration.has(work.status))};
}

function rank(data){
 const important=[...data.works.values()].filter(work=>work.status==="influenced");
 const breadth=work=>setSize(data.direct(work.id).map(other=>other.channel));
 important.sort((a,b)=>data.neighbors.get(b.id).size-data.neighbors.get(a.id).size ||
  breadth(b)-breadth(a)||sortText(a.title,b.title));
 const list=important.slice(0,10), pinned=data.byName.get(edition.pin);
 const inserted=pinned?.status==="influenced"&&list.length===10&&!list.some(work=>work.id===pinned.id);
 if(inserted)list[list.length-1]=pinned;
 return {list,lead:important[0]};
}

function buildAtlas(data){
 const owners=new Map(), areas=[];
 for(const idea of regions){
  const ids=new Set((idea.works||[]).map(name=>data.byName.get(name)?.id).filter(Boolean));
  for(const batch of data.catalog.curatedBatches||[]){
   if(idea.batches?.includes(batch.title)||(idea.prefix&&batch.title.startsWith(idea.prefix))){
    for(const key of batch.candidateIds)ids.add(key);
   }
  }
  const members=[...ids].map(key=>data.works.get(key))
   .filter(work=>work&&!owners.has(work.id)&&!idea.omit?.includes(work.title)&&(!idea.filter||idea.filter(work)));
  if(!members.length)continue;
  for(const work of members)owners.set(work.id,areas.length);
  const hero=members.find(work=>work.title===idea.hero)||members[0];
  areas.push({...idea,hero,members});
 }
 const pairs=new Map();
 for(const [a,b] of data.links){
  const left=owners.get(a),right=owners.get(b);
  if(left===undefined||right===undefined||left===right)continue;
  const key=[left,right].sort((x,y)=>x-y).join("/");
  pairs.set(key,(pairs.get(key)||0)+1);
 }
 return {areas,coverage:owners.size,cross:[...pairs].map(([key,count])=>[...key.split("/").map(Number),count])};
}

function workLink(work,children,className){
 const link=el("a",null,className);
 link.href="/?work="+encodeURIComponent(work.id);
 link.append(...children);
 return link;
}

function art(work,{fullSize=false}={}){
 const figure=el("figure",null,"art");
 const source=work?.image||work?.imageUrl;
 if(!source){
  figure.append(el("span",work?.title||"","fallback-art"));
  return figure;
 }
 const picture=el("img");
 picture.alt="";
 picture.src=!fullSize&&source.startsWith("/assets/covers/")&&!source.includes("?")?source+"?card=1":source;
 picture.decoding="async";
 picture.loading="lazy";
 picture.addEventListener("error",()=>figure.replaceChildren(el("span",work.title,"fallback-art")),{once:true});
 if(work.imageRole)figure.title=work.imageRole;
 figure.append(picture);
 return figure;
}



function count(value,suffix=""){
 const label=el("span",number(value)+suffix,"count");
 label.dataset.value=value;
 label.dataset.suffix=suffix;
 label.setAttribute("aria-label",number(value)+suffix);
 return label;
}

function heading(title){return el("h2",title);}

function statistic(value,label){
 const item=el("p",null,"stat");
 item.append(count(value),el("span",label));
 return item;
}

function archiveCard(data,work,rank){
 const tag=el("span",data.byChannel(work),"archive-channel");
 const view=art(work);
 view.append(tag);
 const title=el("strong",null,"archive-title");
 for(const [index,phrase] of work.title.split(/(（[^）]+）)/u).entries()){
  if(index%2)title.append(el("wbr"),el("span",phrase,"title-qualifier"));
  else if(phrase)title.append(document.createTextNode(phrase));
 }
 const contents=[view,title];
 if(rank)contents.unshift(el("span",String(rank).padStart(2,"0"),"ordinal"));
 const card=workLink(work,contents,"archive-card");
 card.style.setProperty("--channel",channelColors[work.channel]||"var(--paper)");
 return card;
}

function archiveCards(data,works){
 const cards=el("div",null,"archive-cards");
 cards.style.setProperty("--columns",works.length);
 for(const work of works)cards.append(archiveCard(data,work));
 return cards;
}

function receiver(data){
 const frame=el("figure",null,"receiver");
 const image=el("img");
 image.src="/assets/feld-report-terminal.png";
 image.alt="";
 image.width=1054;image.height=1492;
 image.fetchPriority="high";
 const canvas=el("canvas",null,"receiver-screen");
 canvas.width=480;canvas.height=340;
 canvas.setAttribute("aria-hidden","true");
 paintGraph(canvas,data);
 frame.append(image,canvas,el("span",null,"phosphor"));
 return frame;
}

function paintGraph(canvas,data){
 const ctx=canvas.getContext("2d");
  const points=[...data.positions.values()], w=canvas.width, h=canvas.height;
  const left=Math.min(...points.map(point=>point.x)),top=Math.min(...points.map(point=>point.y));
  const width=Math.max(1,Math.max(...points.map(point=>point.x))-left);
  const height=Math.max(1,Math.max(...points.map(point=>point.y))-top);
  const scale=Math.min((w-36)/width,(h-44)/height);
  const coords=new Map([...data.positions].map(([key,point])=>[
   key,[(w-width*scale)/2+(point.x-left)*scale,(h-height*scale)/2+(point.y-top)*scale],
  ]));
  ctx.fillStyle="#08150d";
  ctx.fillRect(0,0,w,h);
  ctx.strokeStyle="#79ac7738";
  ctx.lineWidth=1;
  ctx.beginPath();
  for(let x=4;x<w;x+=20){ctx.moveTo(x,0);ctx.lineTo(x,h);}
  for(let y=10;y<h;y+=20){ctx.moveTo(0,y);ctx.lineTo(w,y);}
  ctx.stroke();
  ctx.strokeStyle="#a0bb8290";
  ctx.beginPath();
  for(const [a,b] of data.links){ctx.moveTo(...coords.get(a));ctx.lineTo(...coords.get(b));}
  ctx.stroke();
  for(const [key,[x,y]] of coords){
   const important=data.works.get(key).status==="influenced";
   ctx.fillStyle=important?"#9cf486":"#6c996c";
   const size=important?4:1.5;
   ctx.fillRect(x-size/2,y-size/2,size,size);
  }
}

function overview(data){
 const layout=el("div",null,"cover wrap");
 const text=el("div",null,"cover-copy");
 text.append(el("h1","品味分析报告"));
 const figures=el("div",null,"cover-figures");
 figures.append(statistic(data.works.size,"张卡片塑造了你的思维地图"),statistic(data.visible.length,"条关联"));
 text.append(figures,el("p","它们照亮了你内在的辉煌架构。","lead"));
 layout.append(text,receiver(data));
 return layout;
}

function explorationPage(data){
 const section=el("div",null,"wrap double");
 const ratioBlock=el("div",null,"ratio-block");
 const focus=data.labels.get("influenced")||0, like=data.labels.get("liked")||0;
 ratioBlock.append(count(Math.round((focus+like)*100/data.works.size),"%"),
  el("p",focus+" 张卡片给你留下重大影响，"+like+" 张深得你喜欢。","lead"),
  el("p","显然你相当热爱你的品味！","lead"));
 const discover=el("div",null,"discover");
 discover.append(heading("是时候开疆拓土了！"));
 const figures=el("div",null,"exploration-figures");
 for(const status of ["interested","uncertain"]){
  figures.append(statistic(data.labels.get(status)||0,statuses[status]));
 }
 const samples=data.exploring.map(work=>[work,data.neighbors.get(work.id).size]).sort((a,b)=>b[1]-a[1]);
 discover.append(el("p",data.exploring.length+" 张卡片留给下一轮探索。","lead"),figures,
  archiveCards(data,samples.slice(0,3).map(([work])=>work)));
 section.append(ratioBlock,discover);
 return section;
}

function categoriesPage(data){
 const section=el("div",null,"wrap");
 const top=data.media.slice(0,3);
 const headingRow=el("header",null,"categories-heading");
 headingRow.append(heading("你收藏最多的类别"),el("p","你的品味横跨 "+data.media.length+" 个类别。","lead"));
 const lanes=el("div",null,"category-lanes");
 for(const [channel,total] of top){
  const examples=[...data.works.values()].filter(work=>work.channel===channel);
  examples.sort((a,b)=>Number(a.kind==="creator")-Number(b.kind==="creator")||
   Number(b.status==="influenced")-Number(a.status==="influenced")||
   data.neighbors.get(b.id).size-data.neighbors.get(a.id).size);
  const lane=el("article",null,"category-lane");
  lane.style.setProperty("--channel",channelColors[channel]||"var(--moss)");
  lane.style.setProperty("--fill",total/top[0][1]*100+"%");
  lane.style.setProperty("--delay",lanes.childElementCount*130+"ms");
  const label=el("div",null,"category-label");
  label.append(el("h3",channelLabels[channel]||channel),count(total));
  const meter=el("span",null,"category-meter");
  meter.setAttribute("aria-hidden","true");
  meter.append(el("span"));
  const authored=data.byName.get(edition.categoryCovers[channel]);
  const representative=authored?.channel===channel?authored:examples[0];
  lane.append(label,meter,archiveCard(data,representative));
  lanes.append(lane);
 }
 section.append(headingRow,lanes);
 return section;
}

function svgNode(tag,attrs){
 const node=document.createElementNS("http://www.w3.org/2000/svg",tag);
 for(const [name,value] of Object.entries(attrs))node.setAttribute(name,value);
 return node;
}

function atlasPage(data,atlas){
 const section=el("div",null,"wrap");
 section.append(heading("你的品味地图"));
 if(!atlas.areas.length)return section;
 const span=el("p","从爱琴海到西九龙的海滨，你已走过许多。","lead");
 if(data.byName.has("希腊")&&data.byName.has("西九龙海滨公园"))section.append(span);
 const chart=el("div",null,"atlas-chart");
 const lines=svgNode("svg",{viewBox:"0 0 1000 600",preserveAspectRatio:"none","aria-hidden":"true"});
 atlas.cross.forEach(([a,b,weight],index)=>{
  const [x1,y1]=atlas.areas[a].at.map((value,i)=>value*(i?6:10));
  const [x2,y2]=atlas.areas[b].at.map((value,i)=>value*(i?6:10));
  const x=(x1+x2)/2;
  const line=svgNode("path",{d:`M${x1} ${y1} C${x} ${y1-28} ${x} ${y2-28} ${x2} ${y2}`,pathLength:1,class:"atlas-line",
   "stroke-width":Math.min(3,.7+weight*.33)});
  line.style.setProperty("--delay",Math.min(index*26,390)+"ms");
  lines.append(line);
 });
 chart.append(lines);
 const layout=el("div",null,"atlas-layout");
 const readout=el("output",null,"atlas-readout");
 const max=Math.max(...atlas.areas.map(area=>area.members.length));
 const nodes=[];
 function select(index){
  const area=atlas.areas[index];
  nodes.forEach((item,i)=>item.setAttribute("aria-pressed",String(i===index)));
  const adjacent=atlas.cross.filter(([a,b])=>a===index||b===index).sort((a,b)=>b[2]-a[2]);
  const nearest=adjacent[0];
  const detail=nearest?"与"+atlas.areas[nearest[0]===index?nearest[1]:nearest[0]].name+"相连 "+nearest[2]+" 对":"";
  const preview=workLink(area.hero,[art(area.hero)],"atlas-preview");
  preview.setAttribute("aria-label",area.hero.title+"，在图谱中查看");
  const caption=el("div",null,"atlas-readout-copy");
  caption.append(el("h3",area.name),el("p",area.members.length+" 张卡片","note"));
  if(detail)caption.append(el("p",detail,"note"));
  readout.replaceChildren(preview,caption);
 }
 atlas.areas.forEach((area,index)=>{
  const button=el("button",null,"atlas-node");
  button.type="button";
  button.style.setProperty("--x",area.at[0]+"%");
  button.style.setProperty("--y",area.at[1]+"%");
  button.style.setProperty("--side",20*Math.sqrt(area.members.length/max)+"%");
  button.style.setProperty("--tone",area.color);
  button.style.setProperty("--delay",220+index*52+"ms");
  button.setAttribute("aria-label",area.name+" · "+area.members.length+" 张");
  button.append(art(area.hero),el("span",area.name));
  button.addEventListener("click",()=>select(index));
  nodes.push(button);
  chart.append(button);
 });
 select(0);
 layout.append(chart,readout);
 const foot=el("div",null,"atlas-caption");
 foot.append(el("p",atlas.areas.length+" 个兴趣区域，"+atlas.coverage+" 张卡片。区与区之间有 "+sum(atlas.cross,row=>row[2])+" 对关联。"));
 section.append(layout,foot,el("p","山川异域，风月同天。","closing-line"));
 return section;
}


function revealPage(data,lead){
 const section=el("div",null,"wrap");
 if(!lead)return section;
 const badge=el("p","揭幕时刻","caption");
 const title=heading(lead.title);
 const near=data.direct(lead.id);
 const artwork=lead.id==="disco"?art({...lead,image:"https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/632470/library_hero.jpg"}):art(lead);
 const poster=workLink(lead,[artwork],"feature-poster");
 poster.setAttribute("aria-label",lead.title+"，在图谱中查看");
 const body=el("div",null,"reveal-grid");
 const copy=el("div",null,"reveal-copy");
 copy.append(el("p","对你影响最深的作品，直接连接 "+near.length+" 张卡片。","lead"));
 const evidence=lead.id==="disco"?edition.feature.map(name=>data.byName.get(name))
  .filter(work=>work&&data.neighbors.get(lead.id).has(work.id)):near.slice(0,3);
 if(lead.id==="disco"){
  copy.append(el("p","意识形态的讨论，苏联美学的画面，沉浸式的探索，文学性的海量对白，还有强劲的 Sea Power。简直是为你量身定制。","reveal-text"));
 }
 if(evidence.length){
  const links=el("p",null,"reveal-links");
  evidence.forEach((work,index)=>{
   if(index)links.append(document.createTextNode(" · "));
   links.append(workLink(work,[document.createTextNode(work.title)]));
  });
  copy.append(links);
 }
 body.append(copy);
 if(lead.id==="disco"){
  const quote=el("blockquote");
  quote.append(el("span","“总有一天"),el("span","我会回到你身边。”"));
  body.append(quote);
 }
 section.append(badge,title,poster,body);
 return section;
}

function rankingPage(data,ranking){
 const section=el("div",null,"wrap");
 const title=heading("");
 title.append(el("span","影响力","rank-kicker"),
  el("span",ranking.list.length===10?"Top 10":"榜单","rank-heading"));
 section.append(title);
 const list=el("ol",null,"ranking");
 ranking.list.forEach((work,index)=>{
  const item=el("li",null,"rank-item");
  item.style.setProperty("--delay",(index%5)*92+"ms");
  item.append(archiveCard(data,work,index+1));
  list.append(item);
 });
 section.append(list);
 const locationCount=sum(ranking.list,work=>Number(work.channel==="place"));
 if(locationCount&&locationCount>=Math.max(...tally(ranking.list.map(work=>work.channel)).values())){
  section.append(el("p","地点占 "+locationCount+" 席。你对感知的一切始于土地。","closing-line"));
 }
 return section;
}


function journeyStops(data){
 const selected=new Map(edition.places.filter(region=>data.byName.has(region.name)).map(region=>[region.name,region]));
 const stops=[];
 for(const leg of edition.interchanges){
  const place=selected.get(leg.from);
  if(place)stops.push(place);
  const segment=[leg.from,...leg.via.map(stop=>stop.name),leg.to].map(name=>data.byName.get(name));
  if(segment.every((work,index)=>work&&(index===0||data.neighbors.get(segment[index-1].id).has(work.id)))){
   stops.push(...leg.via.map(stop=>({...stop,transfer:true,through:[]})));
  }
 }
 const last=selected.get(edition.interchanges.at(-1).to);
 if(last)stops.push(last);
 return stops.map(stop=>({...stop,node:data.byName.get(stop.name)}));
}

function stationWorks(data,stop){
 const neighbors=data.neighbors.get(stop.node.id);
 const bridges=data.direct(stop.node.id).filter(work=>stop.through.includes(work.title));
 return stop.examples.map(name=>data.byName.get(name)).filter(work=>work&&(
  neighbors.has(work.id)||bridges.some(bridge=>data.neighbors.get(bridge.id).has(work.id))));
}

function stationView(data,stop){
 const scenic=stop.key==="japan"?data.direct(stop.node.id).find(work=>work.title==="京都")||stop.node:stop.node;
 let subject=scenic;
 if(stop.key==="west-kowloon")subject={...scenic,image:"/assets/feld-west-kowloon.jpg",imageRole:"Ceeseven，CC BY-SA 4.0"};
 if(stop.key==="hong-kong")subject={...scenic,image:"/assets/feld-hong-kong-night.jpg",imageRole:"Przemek Jaczewski，CC BY 3.0"};
 const frame=art(subject,{fullSize:true});
 frame.classList.add("train-view");
 frame.classList.toggle("train-object",subject.channel!=="place"||stop.key==="fulaerji");
 if(scenic!==stop.node)frame.append(el("span",scenic.title,"scenic-caption"));
 const heading=el("h3");
 heading.append(workLink(stop.node,[document.createTextNode(stop.name)]));
 const notes=el("div",null,"station-notes");
 notes.append(heading,el("p",stop.lead));
 const choices=stationWorks(data,stop);
 const panel=el("article",null,"station-panel");
 panel.append(notes);
 if(choices.length)panel.append(archiveCards(data,choices));
 return {frame,panel};
}

function placesPage(data){
 const stops=journeyStops(data);
 if(!stops.length)return null;
 const section=el("div",null,"wrap place-route");
 const title=heading("从土地说起");
 const runway=el("div",null,"travel-run");
 const stages=el("div",null,"travel-stages");
 const cockpit=el("div",null,"travel-cockpit");
 const signs=el("div",null,"station-board");
 const display=el("div",null,"station-display");
 const indicator=el("span",null,"station-indicator");
 const status=el("div",null,"station-status");
 const currentName=el("strong");
 status.append(indicator,currentName);
 display.append(status);
 const controls=el("div",null,"station-controls");
 const prev=el("button","← 上一站");
 const next=el("button","下一站 →");
 for(const button of [prev,next])button.type="button";
 controls.append(prev,next);
 signs.append(display,controls);

 const guide=el("nav",null,"travel-guide");
 guide.setAttribute("aria-label","站点");
 const rails=el("div",null,"travel-rails");
 rails.style.setProperty("--stations",stops.length);
 const line=el("span",null,"travel-line");
 line.setAttribute("aria-hidden","true");
 line.append(el("i",null,"travel-position"));
 rails.append(line);
 guide.append(rails);

 const glass=el("div",null,"train-window");
 glass.setAttribute("aria-hidden","true");
 const records=el("div",null,"travel-records");
 const views=[], anchors=[], waypoints=[];
 const reduced=matchMedia("(prefers-reduced-motion: reduce)");
 function go(index){
  const target=waypoints[index];
  if(!target)return;
  history.replaceState(null,"","#"+target.id);
  target.scrollIntoView({block:"start",behavior:reduced.matches?"instant":"smooth"});
 }
 for(const [index,stop] of stops.entries()){
  const waypoint=el("div",null,"travel-waypoint");
  waypoint.id="place-"+stop.key;
  const anchor=el("a",null,"travel-stop");
  anchor.href="#"+waypoint.id;
  if(stop.transfer)anchor.classList.add("is-transfer");
  const name=el("span");
  const named=/^([a-z]+) (\p{Script=Han}.*)$/iu.exec(stop.name);
  if(named)name.append(document.createTextNode(named[1]+" "),el("span",named[2],"title-qualifier"));
  else name.textContent=stop.name;
  anchor.append(name);
  anchor.addEventListener("click",event=>{
   if(event.metaKey||event.ctrlKey||event.shiftKey||event.altKey||event.button!==0)return;
   event.preventDefault();
   go(index);
  });
  const elements=stationView(data,stop);
  elements.panel.hidden=true;
  views.push(elements);
  waypoints.push(waypoint);
  anchors.push(anchor);
  rails.append(anchor);
  glass.append(elements.frame);
  records.append(elements.panel);
  stages.append(waypoint);
 }
 let active=-1;
 let wasRolling=false;
 let previousTravel=-1;
 function setActive(index){
  if(active===index)return;
  if(active>=0){
   anchors[active].removeAttribute("aria-current");
   views[active].frame.classList.remove("at-window");
   views[active].panel.hidden=true;
  }
  anchors[index].setAttribute("aria-current","location");
  views[index].frame.classList.add("at-window");
  views[index].panel.hidden=false;
  currentName.textContent=stops[index].name;
  prev.disabled=index===0;
  next.disabled=index===stops.length-1;
  if(guide.clientWidth>0&&guide.scrollWidth>guide.clientWidth){
   const anchor=anchors[index];
   guide.scrollTo({left:anchor.offsetLeft+anchor.offsetWidth/2-guide.clientWidth/2,
    behavior:reduced.matches?"instant":"smooth"});
  }
  active=index;
 }
 function update(){
  const geometry=stages.getBoundingClientRect();
  const interval=waypoints[0].offsetHeight;
  if(!interval)return;
  const progress=Math.max(0,Math.min(waypoints.length-1,(12-geometry.top)/interval));
  if(progress===previousTravel)return;
  previousTravel=progress;
  const start=Math.floor(progress), fraction=progress-start;
  const connected=start<stops.length-1&&data.neighbors.get(stops[start].node.id).has(stops[start+1].node.id);
  const speed=connected?Math.sin(Math.PI*fraction):0;
  const rolling=speed>.15;
  setActive(Math.round(progress));
  cockpit.style.setProperty("--trip",waypoints.length>1?progress/(waypoints.length-1):0);
  glass.style.setProperty("--speed",reduced.matches?0:speed);
  glass.style.setProperty("--pan",reduced.matches||!connected?0:progress-active);
  if(rolling!==wasRolling){
   cockpit.classList.toggle("on-track",rolling);
   wasRolling=rolling;
  }
  const message=rolling?(fraction>.5?"即将到达":"已发车"):
   (active===0?"始发站":active===stops.length-1?"终到站":stops[active].transfer?"中途站":"到站");
  if(indicator.textContent!==message)indicator.textContent=message;
 }
 prev.addEventListener("click",()=>go(active-1));
 next.addEventListener("click",()=>go(active+1));
 cockpit.append(signs,guide,glass,records);
 runway.append(cockpit,stages);
 section.append(title,runway);
 setActive(0);
 indicator.textContent="始发站";
 return {section,update};
}


function findsPage(data){
 const section=el("div",null,"wrap");
 const list=el("div",null,"finds-list");
 section.append(heading("三条意外的线"));
 for(const idea of edition.finds){
  const work=data.byName.get(idea.name);
  if(!work)continue;
  const neighbors=data.direct(work.id);
  if(!neighbors.length)continue;
  const total=neighbors.length;
  const homage=data.edges.filter(edge=>edge.type==="homage"&&[edge.from,edge.to].includes(work.id)).length;
  const item=el("article",null,"find-entry");
  const names=new Set(neighbors.map(other=>other.title));
  const same=idea.style==="music"?neighbors.every(other=>other.channel==="music"):
   idea.style==="homage"?homage===3:["茅屋为秋风所破歌","共产党宣言"].every(name=>names.has(name));
  const finding=idea.style==="music"&&same?total+" 张直接邻居，全是音乐。":
   idea.style==="homage"&&same?homage+" 条致敬线，牵到了特摄和动画。":
   same&&idea.next?idea.next:total+" 张直接邻居，跨 "+setSize(neighbors.map(other=>other.channel))+" 类。";
  const picks=idea.style==="homage"?["奥特曼","假面骑士","EVA"]:
   idea.style==="mixed"?["茅屋为秋风所破歌","共产党宣言"]:["皇后乐队","Pink Floyd","OK Computer"];
  const examples=neighbors.filter(neighbor=>picks.includes(neighbor.title));
  const copy=el("div",null,"find-copy");
  copy.append(el("h3",work.title),el("p",finding));
  const connections=el("div",null,"find-circuit");
  connections.append(archiveCards(data,(examples.length?examples:neighbors).slice(0,3)));
  const cover=archiveCard(data,work);
  cover.querySelector(".archive-title").remove();
  cover.setAttribute("aria-label","在图谱中查看"+work.title);
  item.append(cover,copy,connections);
  list.append(item);
 }
 if(list.children.length!==3)section.firstChild.textContent="图谱里的特别发现";
 section.append(list);
 return section;
}

function keepsakePage(data){
 const section=el("div",null,"wrap keepsake-grid");
 const featured=data.byName.get(edition.keepsake);
 const pool=[...data.works.values()].filter(work=>work.status==="influenced");
 pool.sort((a,b)=>data.neighbors.get(a.id).size-data.neighbors.get(b.id).size||sortText(a.title,b.title));
 const work=featured?.status==="influenced"&&data.neighbors.get(featured.id).size<=2?featured:pool[0];
 if(!work)return section;
 const text=el("div",null,"keepsake-copy");
 const size=data.neighbors.get(work.id).size;
 text.append(el("p","最后留一张私藏","caption"),heading(work.title),
  el("p",size===0?"它在图上的连线数是 0，你给它标了「重要影响」。":
   "它在图上只和 "+size+" 张卡片相连，你给它标了「重要影响」。","lead"));
 section.append(archiveCard(data,work),text);
 return section;
}

function finish(data){
 const box=el("div",null,"wrap finale");
 const map=el("canvas",null,"finale-map");
 map.width=960;
 map.height=620;
 map.setAttribute("aria-hidden","true");
 paintGraph(map,data);
 const copy=el("div",null,"finale-copy");
 const title=heading("");
 title.append(el("span","以作品"),el("span","辨认世界之人"));
 copy.append(el("p","你的品味","caption"),title);
 const link=el("a","回到图谱 →","return");
 link.href="/";
 copy.append(link);
 box.append(copy,map);
 return box;
}

function tweenCounter(target){
 const value=Number(target.dataset.value), suffix=target.dataset.suffix, start=performance.now();
 const final=target.textContent;
 function step(now){
  const progress=Math.min(1,(now-start)/820);
  const reached=Math.round(value*(1-(1-progress)**3));
  target.textContent=progress===1?final:number(reached)+suffix;
  if(progress<1)requestAnimationFrame(step);
 }
 requestAnimationFrame(step);
}

function setupScroll(updateJourney){
 const progress=id("reading-progress");
 let queued=false;
 function paintProgress(){
  const range=document.documentElement.scrollHeight-innerHeight;
  progress.value=range>0?Math.min(1,Math.max(0,scrollY/range)):0;
  updateJourney?.();
  queued=false;
 }
 function updateProgress(){
  if(!queued){queued=true;requestAnimationFrame(paintProgress);}
 }
 addEventListener("scroll",updateProgress,{passive:true});
 addEventListener("resize",updateProgress,{passive:true});
 updateProgress();
 const reduced=matchMedia("(prefers-reduced-motion: reduce)");
 if("IntersectionObserver" in window){
  id("replay").classList.add("motion-ready");
  const observer=new IntersectionObserver(items=>{
   for(const {target,isIntersecting} of items){
    if(!isIntersecting)continue;
    target.classList.add("in-view");
    if(target.matches(".count")&&!reduced.matches)tweenCounter(target);
    observer.unobserve(target);
   }
  },{rootMargin:"0px 0px -12% 0px",threshold:.18});
  document.querySelectorAll(".count,.receiver,.atlas-chart,.feature-poster,.rank-item,.category-lane,.find-entry,.keepsake-grid,.finale")
   .forEach(item=>observer.observe(item));
 }
 if(location.hash){
  const target=id(location.hash.slice(1).replace(/^step-/,""));
  if(target)requestAnimationFrame(()=>{target.scrollIntoView();updateProgress();});
 }
}

function mount(data){
 const main=id("replay");
 if(!data.works.size){
  main.replaceChildren(el("p","画布上有打过标的卡片之后，可以在这里查看报告。","loading"));
  return;
 }
 const ranked=rank(data), atlas=buildAtlas(data);
 const journey=placesPage(data);
 const content=[
  ["overview",overview(data)],["explore",explorationPage(data)],["categories",categoriesPage(data)],["atlas",atlasPage(data,atlas)],
  ["reveal",revealPage(data,ranked.lead)],["ranking",rankingPage(data,ranked)],["places",journey?.section],
  ["finds",findsPage(data)],["keepsake",keepsakePage(data)],["end",finish(data)],
 ];
 const sections=content.filter(([,view])=>view?.childElementCount).map(([key,view])=>{
  const section=el("section",null,"sequence");
  section.id=key;
  section.append(view);
  return section;
 });
 main.replaceChildren(...sections);
 setupScroll(journey?.update);
}

Promise.all([read("/api/catalog"),read("/api/state"),read("/taxonomy.json")])
 .then(([catalog,saved,taxonomy])=>mount(snapshot(catalog,saved,taxonomy)))
 .catch(error=>id("replay").replaceChildren(el("p",error.message,"loading")));
})();
