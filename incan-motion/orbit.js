(()=>{

const own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
const valid=(v,k)=>k==='empty'?v===null:k==='text'?typeof v==='string':k==='flag'?typeof v==='boolean':k==='number'&&Number.isSafeInteger(v);
function evaluate(e,s,p=null){
  switch(e.op){
    case 'literal':return e.value;
    case 'state':if(!own(s,e.name))throw Error('Missing state: '+e.name);return s[e.name];
    case 'payload':return p;
    case 'equal':return evaluate(e.args[0],s,p)===evaluate(e.args[1],s,p);
    case 'choose':return evaluate(e.args[evaluate(e.args[0],s,p)?1:2],s,p);
    case 'not':return !evaluate(e.args[0],s,p);
    case 'concat':return evaluate(e.args[0],s,p)+evaluate(e.args[1],s,p);
    case 'add':{const v=evaluate(e.args[0],s,p)+evaluate(e.args[1],s,p);if(!Number.isSafeInteger(v))throw Error('Portable integer overflow');return v;}
    case 'lookup':{const k=evaluate(e.args[0],s,p);return own(e.cases,k)?e.cases[k]:e.value;}
    default:throw Error('Unsupported expression');
  }
}
const initialState=plan=>Object.fromEntries(plan.state.map(f=>[f.name,f.initial]));
function reduce(plan,state,name,payload=null){
  const reject=error=>({state,applied:false,error});
  if(Object.keys(state).length!==plan.state.length||plan.state.some(f=>!own(state,f.name)||!valid(state[f.name],f.kind)))return reject('State shape or type mismatch');
  const transition=plan.transitions.find(t=>t.name===name);
  if(!transition)return reject('Unknown transition: '+name);
  if(!valid(payload,transition.payloadKind))return reject('Invalid transition payload');
  const next={...state};
  try{
    for(const m of transition.mutations){
      const value=evaluate(m.value,state,payload),field=plan.state.find(f=>f.name===m.state);
      if(!field||!valid(value,field.kind))throw Error('Assignment type mismatch');
      Object.defineProperty(next,m.state,{value,writable:true,enumerable:true,configurable:true});
    }
    return {state:next,applied:true,error:''};
  }catch(error){return reject(error.message);}
}
// Activity policy and fields arrive from the Incan-authored plan. The adapter only
// snapshots typed literals and delivers observations after synchronous dispatch.
function activityDelivery(plan,options,projectionMounted){
  const noop=()=>{};
  try{
    const config=options?.activity;
    if(!config)return noop;
    const enabled=config.enabled;
    if(enabled!==true)return noop;
    const observe=config.observe;
    if(typeof observe!=='function')return noop;
    const identity=value=>typeof value==='string'&&/^[A-Za-z0-9_.-]{1,128}$/.test(value);
    const input=config.context;
    if(!input)return noop;
    // Host adapters may expose getters. Read each property once, then validate
    // and retain only this plain snapshot, never the mutable input again.
    const context=Object.freeze({site:input.site,route:input.route,publication:input.publication});
    if(!identity(context.site)||typeof context.route!=='string'||!context.route.startsWith('/')||context.route.startsWith('//')||context.route.length>2048||/[?#\\\s]/.test(context.route)||typeof context.publication!=='string'||!/^sha256:[0-9a-f]{64}$/.test(context.publication))return noop;
    const experience=plan.name,semanticContract=plan.semanticContract;
    if(typeof experience!=='string'||typeof semanticContract!=='string')return noop;
    const declaredTransitions=plan.transitions;
    const transitionNames=new Set(Array.from(declaredTransitions,value=>value.name));
    const inputActivities=plan.activities;
    if(inputActivities!==undefined&&!Array.isArray(inputActivities))return noop;
    const ids=new Set(),allowedStages=['presented','intent','applied','rejected'];
    const declarations=Array.from(inputActivities||[]).map(item=>{
      const {id,transition,projection,stages:inputStages,fields:inputFields}=item;
      if(!identity(id)||ids.has(id))throw Error('Invalid activity identity');
      ids.add(id);
      if(!Array.isArray(inputStages))throw Error('Invalid activity stages');
      const stages=Array.from(inputStages);
      if(typeof transition!=='string'||typeof projection!=='string'||!stages.length||new Set(stages).size!==stages.length||stages.some(stage=>!allowedStages.includes(stage)))throw Error('Invalid activity binding');
      if(transition&&!transitionNames.has(transition))throw Error('Unknown activity transition');
      if(stages.includes('presented')&&!projection)throw Error('Missing activity projection');
      if(stages.some(stage=>stage!=='presented')&&!transition)throw Error('Missing activity transition');
      if(!Array.isArray(inputFields))throw Error('Invalid activity fields');
      const fieldInputs=Array.from(inputFields);
      if(fieldInputs.length>16)throw Error('Invalid activity fields');
      const names=new Set();
      const fields=fieldInputs.map(field=>{
        const {name,kind,value,minimization}=field;
        if(!identity(name)||names.has(name)||minimization!=='literal'||!['text','number','flag'].includes(kind)||!valid(value,kind)||(kind==='text'&&[...value].length>256))throw Error('Invalid activity field');
        names.add(name);
        return Object.freeze({name,kind,value});
      });
      return Object.freeze({id,transition,projection,stages:Object.freeze(stages),fields:Object.freeze(fields)});
    });
    return (stage,transition='')=>{
      for(const item of declarations){
        if(!item.stages.includes(stage)||(stage!=='presented'&&item.transition!==transition))continue;
        if(stage==='presented'&&!projectionMounted(item.projection))continue;
        const observation=Object.freeze({schema:'pallay.activity-observation.v1',...context,experience,semanticContract,activity:item.id,stage,transition:item.transition,projection:item.projection,fields:item.fields});
        // Each callback is scheduled independently: an unresolved promise cannot
        // prevent the next invocation. Completion order is provider-owned.
        Promise.resolve().then(()=>observe(observation)).catch(()=>{});
      }
    };
  }catch{return noop;}
}

function memoryActivityObserver(capacity=1000){
  if(!Number.isSafeInteger(capacity)||capacity<1||capacity>100000)throw Error('Invalid activity capacity');
  const values=[];
  return {observe(value){values.push(value);if(values.length>capacity)values.shift();},observations:()=>values.slice(),clear(){values.length=0;}};
}

function mount(plan,root,options={}){
  if(plan.schema!=='pallay.browser-plan.v1')throw Error('Unsupported Pallay plan');
  const doc=root.ownerDocument||root;
  const node=id=>{const el=doc.getElementById(id);if(!el||!(root===doc||root.contains(el)))throw Error('Missing surface node: '+id);return el;};
  const projected=plan.presentations.map(b=>[node(b.node),b]);
  const events=plan.events.map(b=>[node(b.node),b]);
  function projectionMounted(id){
    try{return Boolean(node(id));}catch{return false;}
  }
  const activity=activityDelivery(plan,options,projectionMounted);
  let state=initialState(plan);
  const listeners=[];
  function render(){
    for(const [el,b] of projected){const v=evaluate(b.value,state);
      switch(b.kind){
        case 'content':el.textContent=v;break;
        case 'visible':el.hidden=!v;break;
        case 'appearance':el.setAttribute('class',v);break;
        case 'disabled':el.disabled=v;break;
        case 'value':el.value=v;break;
        case 'expanded':el.setAttribute('aria-expanded',String(v));break;
        default:throw Error('Unsupported presentation');
      }
    }
  }
  function dispatch(name,payload=null){
    activity('intent',name);
    const result=reduce(plan,state,name,payload);
    if(result.applied){state=result.state;render();}
    activity(result.applied?'applied':'rejected',name);
    return result;
  }
  for(const [el,b] of events){const handler=event=>{
    if(el.disabled)return;
    const payload=evaluate(b.value,state,b.event==='click'?null:event.currentTarget.value);
    const result=dispatch(b.transition,payload);
    if(!result.applied)el.dispatchEvent(new CustomEvent('pallay:rejected',{detail:{transition:b.transition,error:result.error},bubbles:true}));
  };el.addEventListener(b.event,handler);listeners.push([el,b.event,handler]);}
  render();
  activity('presented');
  return {dispatch,getState:()=>({...state}),destroy:()=>listeners.forEach(([el,type,handler])=>el.removeEventListener(type,handler))};
}

const plan={"schema":"pallay.browser-plan.v1","name":"orbit","semanticContract":"orbit","state":[],"transitions":[],"presentations":[],"events":[],"activities":[]};
function boot(){
const passage=document.querySelector("[data-motion-slot=passage]");
const menu=document.querySelector(".menu");
const pin=document.querySelector(".pin");
const intro=document.querySelector(".intro");
const lesson=document.querySelector(".lesson");
const crystal=document.querySelector(".crystal");
const jumpButton=document.querySelector(".codeJump");
const explore=document.querySelector(".explore");
const hint=document.querySelector(".explore span");
const reduced=window.matchMedia("(prefers-reduced-motion: reduce)");
const header=document.querySelector("header");
function showMenu(visible){
header.dataset.menu=String(visible);
menu.setAttribute("aria-expanded",header.dataset.menu);
}
menu.addEventListener("click",(()=>(showMenu((!(header.dataset.menu==="true"))))));
document.addEventListener("keydown",((event)=>(((event.key==="Escape")&&showMenu(false)))));
const summaryPanel=document.querySelector(".promise");
const codePanel=document.querySelector(".examples");
const openCode=document.querySelector(".openCode");
const closeCode=document.querySelector(".closeCode");
function showExamples(visible){
summaryPanel.hidden=visible;
codePanel.hidden=(!visible);
}
showExamples(false);
function switchPanel(){
showExamples(codePanel.hidden);
if(codePanel.hidden){
openCode.focus();
return true;
}
closeCode.focus();
}
openCode.addEventListener("click",switchPanel);
closeCode.addEventListener("click",switchPanel);
function pick(key){
for(const tab of document.querySelectorAll(".example")){
tab.setAttribute("aria-pressed",String((tab.dataset.index===key)));
}
for(const panel of document.querySelectorAll(".sample")){
panel.hidden=(!(panel.dataset.index===key));
}
}
for(const tab of document.querySelectorAll(".example")){
tab.addEventListener("click",(()=>(pick(tab.dataset.index))));
}
pick("0");
function inspectFeature(topic){
for(const tab of document.querySelectorAll(".topic")){
tab.setAttribute("aria-pressed",String((topic===tab.dataset.key)));
}
for(const card of document.querySelectorAll(".excerpt")){
card.hidden=(card.dataset.key!==topic);
}
}
for(const tab of document.querySelectorAll(".topic")){
tab.addEventListener("click",(()=>(inspectFeature(tab.dataset.key))));
}
inspectFeature("0");
const swap=document.querySelector(".swapLab .swap");
const lab=document.querySelector(".swapLab");
const frames=document.querySelectorAll(".cycleFrame");
function cycle(index){
lab.dataset.step=String(index);
for(const frame of frames){
frame.hidden=(frame.dataset.key!==lab.dataset.step);
}
swap.textContent=frames[index].dataset.action;
}
cycle(0);
function exchange(){
cycle(((Number(lab.dataset.step)+1)%frames.length));
}
swap.addEventListener("click",exchange);
const policies=document.querySelectorAll("[data-grant]");
const outcome=document.querySelector(".policyResult");
function setPolicy(grant){
for(const item of policies){
item.setAttribute("aria-pressed",String((grant===item.dataset.grant)));
}
outcome.dataset.allowed=grant;
outcome.textContent=((grant==="yes")?"Allowed · File written":"Denied · File unchanged");
}
for(const policyButton of policies){
policyButton.addEventListener("click",(()=>(setPolicy(policyButton.dataset.grant))));
}
for(const item of document.querySelectorAll("nav a")){
item.addEventListener("click",(()=>(showMenu(false))));
}
function study(name){
for(const tab of document.querySelectorAll(".pillar")){
tab.setAttribute("aria-pressed",String((tab.dataset.study===name)));
}
for(const panel of document.querySelectorAll(".study")){
panel.hidden=(panel.dataset.study!==name);
}
}
for(const tab of document.querySelectorAll(".pillar")){
tab.addEventListener("click",(()=>(study(tab.dataset.study))));
}
study("Develop");
let welcomed=false;
let lastSpread="";
let lastMode="";
const skies=document.querySelector(".skies");
const frame=document.querySelector(".frame");
function progress(event){
const at=event.detail.progress;
const idleMode=event.detail.reduced;
if(((!welcomed)&&((!event.detail.arriving)||(event.detail.time>=2340)))){
welcomed=true;
pin.dataset.welcome="true";
}
const second=(at>=500);
const landed=(at>=990);
const mode=((String(second)+String(idleMode))+String(landed));
if((lastMode!==mode)){
lastMode=mode;
intro.inert=(second&&(!reduced.matches));
lesson.inert=((!second)&&(!reduced.matches));
pin.dataset.demo=String(second);
header.dataset.docked=String(landed);
pin.dataset.docked=header.dataset.docked;
crystal.hidden=(!second);
hint.textContent=(second?"Explore the language":"Scroll to explore");
explore.hash=(second?"features":"example");
}
const spread=passage.style.getPropertyValue("--pmv-spread");
if((lastSpread!==spread)){
lastSpread=spread;
frame.style.setProperty("--spread",spread);
skies.style.setProperty("--spread",spread);
}
}
passage.addEventListener("pallay:progress",progress);
function jump(){
showExamples(((pin.dataset.demo!=="true")||reduced.matches));
if(reduced.matches){
lesson.scrollIntoView();
return true;
}
passage.dispatchEvent(new CustomEvent("pallay:navigate",{detail:((pin.dataset.demo==="true")?"start":"end")}));
}
jumpButton.addEventListener("click",jump);
crystal.addEventListener("click",jump);
explore.addEventListener("click",(()=>(showExamples(false))));
}
boot();

function pallayScroll(config){
function slot(key){
return document.querySelector((("[data-motion-slot='"+key)+"']"));
}
const passage=slot(config.slot);
const quiet=document.getElementById(config.pause);
const journey=document.getElementById(config.section);
const pin=document.getElementById(config.pin);
const opening=(config.opening?slot(config.opening):null);
const layers=config.layers.map(slot);
const reduced=window.matchMedia("(prefers-reduced-motion: reduce)");
let origin=0;
let span=1;
let lastFrame=-1;
let arriving=true;
let timer=0;
const compact=window.matchMedia("(max-width: 1100px), (pointer: coarse)");
let queued=false;
let paused=false;
let moving=false;
let seenY=window.scrollY;
let touching=false;
let coasting=0;
let cursor=0;
let previousTick=0;
let boostTo=0;
let navigating=false;
let alignOnLift=false;
function interrupt(){
alignOnLift=false;
if(coasting){
cancelAnimationFrame(coasting);
coasting=0;
rest();
}
boostTo=0;
}
function navigate(){
interrupt();
navigating=true;
}
function takeControl(){
navigating=false;
interrupt();
}
for(const link of document.querySelectorAll("a[href^='#']")){
link.addEventListener("click",navigate);
}
function available(){
return (((((config.duration>0)&&(!paused))&&(!document.hidden))&&(!reduced.matches))&&(seenY<(origin+span)));
}
function advance(now){
coasting=0;
if(!available())return;
const step=Math.min(25,Math.max(0,(now-previousTick)));
previousTick=now;
const lead=(config.boost?Math.max(0,(boostTo-cursor)):0);
const speed=(1+Math.min(4,(lead/95)));
cursor=Math.min(1000,(cursor+((step*speed)*(1000/config.duration))));
const goal=(origin+(span*(cursor/1000)));
if((((window.scrollY===seenY)&&(goal>seenY))&&((!touching)||captured))){
window.scrollTo({behavior:"instant",top:goal});
seenY=window.scrollY;
}
renderAt(Math.round(cursor));
if(((cursor<1000)&&(seenY<(origin+span)))){
coasting=requestAnimationFrame(advance);
return true;
}
renderAt(1000);
alignOnLift=(touching&&(seenY<(origin+span)));
rest();
}
function playFrom(offset){
if(!((!coasting)&&available()))return;
clearTimeout(timer);
cursor=Math.max(0,((offset-origin)*(1000/span)));
previousTick=performance.now();
coasting=requestAnimationFrame(advance);
if(compact.matches){
moving=true;
ambient();
}
}
function direction(){
const before=seenY;
seenY=window.scrollY;
if(navigating){
navigating=((seenY>origin)&&(seenY<(origin+span)));
return false;
}
if((((seenY>origin)&&(seenY>before))&&available())){
boostTo=(((seenY-origin)*(1000/span))-((before<=origin)?115:0));
playFrom(before);
return true;
}
interrupt();
return false;
}
let captured=false;
let candidate=false;
let startX=0;
let startY=0;
let fingerY=0;
function holdPage(event){
navigating=false;
touching=true;
captured=false;
candidate=(((event.touches.length===1)&&(window.scrollY===origin))&&available());
if(!candidate)return;
startX=event.touches[0].clientX;
startY=event.touches[0].clientY;
fingerY=startY;
}
function pull(event){
if(!((((candidate&&event.cancelable)&&(event.touches.length===1))&&(!paused))&&(!reduced.matches)))return;
const finger=event.touches[0];
const distance=(startY-finger.clientY);
const dy=(fingerY-finger.clientY);
if((!captured)){
if(((distance<=Math.abs((finger.clientX-startX)))||(window.scrollY>origin))){
candidate=false;
return true;
}
captured=true;
}
event.preventDefault();
if(((dy<0)&&(dy>-2))){
return true;
}
fingerY=finger.clientY;
if(((dy<=-2)||(seenY>=(origin+span)))){
interrupt();
window.scrollBy({behavior:"instant",top:dy});
return true;
}
if(!(dy>0))return;
playFrom(seenY);
boostTo=Math.max(0,((distance*(1550/span))-320));
}
function releasePage(event){
touching=(event.touches.length>0);
captured=false;
candidate=false;
if((((!touching)&&(coasting||alignOnLift))&&(cursor>((seenY-origin)*(1000/span))))){
alignOnLift=false;
window.scrollTo({behavior:"instant",top:(origin+(span*(cursor/1000)))});
seenY=window.scrollY;
}
}
if((config.duration>0)){
pin.addEventListener("touchmove",pull,{passive:false});
}
window.addEventListener("touchstart",holdPage,{passive:true});
window.addEventListener("touchend",releasePage,{passive:true});
window.addEventListener("touchcancel",releasePage,{passive:true});
function wheelIntent(event){
navigating=false;
if((event.deltaY<0)){
interrupt();
}
}
window.addEventListener("wheel",wheelIntent,{passive:true});
window.addEventListener("pointerdown",takeControl,{passive:true});
window.addEventListener("keydown",takeControl,{passive:true});
window.addEventListener("pagehide",interrupt,{passive:true});
function go(event){
navigate();
window.scrollTo(0,(origin+((event.detail==="end")?span:0)));
}
passage.addEventListener("pallay:navigate",go);
document.addEventListener("visibilitychange",interrupt);
function holdLayer(layer,hold){
if((layer.motion&&(layer.motion.status().paused!==hold))){
layer.motion.command("toggle");
}
}
function ambient(){
if(!(!reduced.matches))return;
const hold=(moving||paused);
for(const layer of layers){
holdLayer(layer,hold);
}
if(opening){
holdLayer(opening,(hold||(opening.dataset.settled==="false")));
}
}
function freeze(){
interrupt();
paused=(!paused);
ambient();
sync();
quiet.dataset.paused=String(paused);
quiet.title=(paused?"Resume motion and autoplay":"Pause motion and autoplay");
quiet.setAttribute("aria-label",quiet.title);
}
if(quiet){
quiet.addEventListener("click",freeze);
}
const source=document.getElementById(((("pm-"+config.slot)+"-")+config.source));
const target=document.getElementById(config.destination);
function measureDock(){
if(!config.source)return;
const box=source.getBoundingClientRect();
const dest=target.getBoundingClientRect();
const base=passage.getBoundingClientRect();
if(!(box.width&&dest.width))return;
pin.style.setProperty("--pm-dock-x",(((dest.left-box.left)+((dest.width-box.width)/2))+"px"));
pin.style.setProperty("--pm-source-x",((box.left-base.left)+"px"));
pin.style.setProperty("--pm-source-width",(box.width+"px"));
pin.style.setProperty("--pm-dock-y",(((dest.top-(box.top-base.top))+((dest.height-box.height)/2))+"px"));
pin.style.setProperty("--pm-source-y",((box.top-base.top)+"px"));
pin.style.setProperty("--pm-source-height",(box.height+"px"));
pin.style.setProperty("--pm-dock-scale",(dest.width/box.width));
}
function locate(){
measureDock();
span=Math.max(1,(journey.offsetHeight-pin.offsetHeight));
origin=Math.round((window.scrollY+journey.getBoundingClientRect().top));
sync();
}
const bounds=new ResizeObserver(locate);
bounds.observe(journey);
bounds.observe(pin);
bounds.observe(document.body);
if(config.source){
bounds.observe(source);
bounds.observe(target);
}
locate();
document.fonts.ready.then(locate);
function sample(){
queued=false;
if(!(!coasting))return;
renderAt(Math.round((Math.min(1,Math.max(0,((window.scrollY-origin)/span)))*1000)));
}
function notifyProgress(at,intro){
const time=passage.motion.status().time;
const detail={arriving:intro,paused:paused,progress:at,reduced:reduced.matches,time:time};
passage.dispatchEvent(new CustomEvent("pallay:progress",{detail:detail}));
}
function renderAt(at){
if(!passage.motion)return;
if(reduced.matches){
notifyProgress(at,false);
return true;
}
if(!(at!==lastFrame))return;
if((((arriving&&(at===0))&&(!paused))&&(passage.motion.status().time<config.start))){
notifyProgress(at,true);
sync();
return true;
}
arriving=false;
if(opening){
if(((lastFrame<config.fade)||(at<config.fade))){
opening.style.opacity=String(Math.max(0,(1-(at/config.fade))));
}
if((((lastFrame<config.fade)!==(at<config.fade))||(lastFrame===-1))){
opening.dataset.settled=String((at<config.fade));
ambient();
}
}
lastFrame=at;
passage.motion.command("seek",(config.start+Math.round((config.length*(at/1000)))));
notifyProgress(at,false);
}
function sync(){
if(!(!queued))return;
queued=true;
requestAnimationFrame(sample);
}
function rest(){
moving=false;
ambient();
}
function scrub(){
if(!(window.scrollY!==seenY))return;
if(direction()){
return true;
}
if((compact.matches&&(!reduced.matches))){
if((!moving)){
moving=true;
ambient();
}
clearTimeout(timer);
timer=setTimeout(rest,175);
}
sync();
}
window.addEventListener("scroll",scrub,{passive:true});
window.addEventListener("load",sync);
window.addEventListener("pageshow",sync);
function refresh(){
interrupt();
lastFrame=-1;
sync();
ambient();
}
reduced.addEventListener("change",refresh);
const watch=new MutationObserver(sync);
const change=new Object();
change.attributes=true;
change.attributeFilter=Array.of("data-playing-ready");
watch.observe(passage,change);
sample();
sync();
}
pallayScroll({boost:true,destination:"masthead",duration:2100,fade:120,layers:["sky","orbit"],length:1000,opening:"night",pause:"hold-orbit",pin:"orbit-stage",section:"journey",slot:"passage",source:"title",start:2880});

})()