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

const plan={"schema":"pallay.browser-plan.v1","name":"robot","semanticContract":"robot","state":[],"transitions":[],"presentations":[],"events":[],"activities":[]};
function playback(){
const openIndex=document.getElementById("openIndex");
const closeIndex=document.getElementById("closeIndex");
const lessonIndex=document.getElementById("lessonIndex");
const findLesson=document.getElementById("findLesson");
const emptyIndex=document.getElementById("emptyIndex");
function filterIndex(){
const query=findLesson.value.trim().toLowerCase();
let hits=0;
for(const link of lessonIndex.querySelectorAll("a")){
link.hidden=(!link.textContent.toLowerCase().includes(query));
if((!link.hidden)){
hits=(hits+1);
}
}
for(const heading of lessonIndex.querySelectorAll("nav > small")){
heading.hidden=(query.length>0);
}
emptyIndex.hidden=(hits>0);
}
function showIndex(){
findLesson.value="";
filterIndex();
lessonIndex.showModal();
lessonIndex.querySelector("[aria-current]").scrollIntoView({block:"nearest"});
}
function hideIndex(){
lessonIndex.close();
}
openIndex.addEventListener("click",showIndex);
closeIndex.addEventListener("click",hideIndex);
findLesson.addEventListener("input",filterIndex);
const sky=document.querySelector("[data-motion-slot=sky]");
const clock=document.getElementById("skyClock");
function toggleSky(){
sky.motion.command("toggle");
clock.textContent=(sky.motion.status().paused?"Resume sky":"Pause sky");
}
function syncSky(){
clock.hidden=reduce.matches;
clock.textContent="Pause sky";
}
const reduce=window.matchMedia("(prefers-reduced-motion: reduce)");
reduce.addEventListener("change",syncSky);
clock.addEventListener("click",toggleSky);
syncSky();
}
playback();

function courier(){
const trip=document.getElementById("trip");
const locations=document.getElementById("locations");
const detail=document.getElementById("detail");
const activeCase=document.getElementById("activeCase");
const score=document.getElementById("score");
const all=document.getElementById("all");
const reset=document.getElementById("reset");
const listing=document.getElementById("listing");
const save=document.getElementById("save");
const start=document.getElementById("start");
const tail=document.getElementById("tail");
const map=document.querySelector("[data-motion-slot=district]");
const grid=[[{detail:"The robot missed the green depot. Which direction would undo the trip north?",key:"leg00",path:"(0, 0) → (0, -1) → (0, -2)",result:"Away"},{detail:"The robot missed the green depot. Which direction would undo the trip north?",key:"leg01",path:"(0, 0) → (0, -1) → (1, -1)",result:"Away"},{detail:"The two moves cancel out. The robot returns to the depot at (0, 0).",key:"leg02",path:"(0, 0) → (0, -1) → (0, 0)",result:"Home"},{detail:"The robot missed the green depot. Which direction would undo the trip north?",key:"leg03",path:"(0, 0) → (0, -1) → (-1, -1)",result:"Away"}],[{detail:"The robot missed the green depot. Which direction would undo the trip east?",key:"leg10",path:"(0, 0) → (1, 0) → (1, -1)",result:"Away"},{detail:"The robot missed the green depot. Which direction would undo the trip east?",key:"leg11",path:"(0, 0) → (1, 0) → (2, 0)",result:"Away"},{detail:"The robot missed the green depot. Which direction would undo the trip east?",key:"leg12",path:"(0, 0) → (1, 0) → (1, 1)",result:"Away"},{detail:"The two moves cancel out. The robot returns to the depot at (0, 0).",key:"leg13",path:"(0, 0) → (1, 0) → (0, 0)",result:"Home"}],[{detail:"The two moves cancel out. The robot returns to the depot at (0, 0).",key:"leg20",path:"(0, 0) → (0, 1) → (0, 0)",result:"Home"},{detail:"The robot missed the green depot. Which direction would undo the trip south?",key:"leg21",path:"(0, 0) → (0, 1) → (1, 1)",result:"Away"},{detail:"The robot missed the green depot. Which direction would undo the trip south?",key:"leg22",path:"(0, 0) → (0, 1) → (0, 2)",result:"Away"},{detail:"The robot missed the green depot. Which direction would undo the trip south?",key:"leg23",path:"(0, 0) → (0, 1) → (-1, 1)",result:"Away"}],[{detail:"The robot missed the green depot. Which direction would undo the trip west?",key:"leg30",path:"(0, 0) → (-1, 0) → (-1, -1)",result:"Away"},{detail:"The two moves cancel out. The robot returns to the depot at (0, 0).",key:"leg31",path:"(0, 0) → (-1, 0) → (0, 0)",result:"Home"},{detail:"The robot missed the green depot. Which direction would undo the trip west?",key:"leg32",path:"(0, 0) → (-1, 0) → (-1, 1)",result:"Away"},{detail:"The robot missed the green depot. Which direction would undo the trip west?",key:"leg33",path:"(0, 0) → (-1, 0) → (-2, 0)",result:"Away"}]];
const labels=["North","East","South","West"];
let current=0;
function pick(i){
return Number(document.getElementById(("back"+i)).value);
}
function answer(i){
return grid[i][pick(i)];
}
function route(index){
current=index;
const row=answer(index);
for(const leg of document.querySelectorAll(".journey")){
leg.setAttribute("data-visible",String((leg.dataset.routeKey===row.key)));
}
for(let i=0;i<4;i++){
document.getElementById(("route"+i)).setAttribute("aria-pressed",String((i===index)));
}
document.getElementById(("outcome"+index)).textContent=row.result;
document.getElementById(("arm"+index)).dataset.result=row.result;
trip.textContent=((((labels[index]+" → ")+labels[pick(index)])+"  ·  ")+row.result);
locations.textContent=row.path;
detail.textContent=row.detail;
activeCase.textContent=listing.textContent.split("\n")[(index+2)].trim();
if(map.motion){
map.motion.command("restart");
}
}
function testAll(){
let count=0;
let example=-1;
for(let i=0;i<4;i++){
const row=answer(i);
document.getElementById(("outcome"+i)).textContent=row.result;
document.getElementById(("arm"+i)).dataset.result=row.result;
if((row.result==="Home")){
count=(count+1);
}
if(((row.result==="Away")&&(example===-1))){
example=i;
}
}
score.textContent=((count===4)?"4 of 4 home. Every move now has an opposite.":(count+" of 4 home. Try the first route marked Away."));
route(((example===-1)?current:example));
}
function refresh(index){
let head="def reverse(heading: Heading) -> Heading:\n    match heading:\n";
let main="\n\ndef main() -> None:\n";
for(let i=0;i<4;i++){
const name=labels[i];
head=(((((head+"        Heading.")+name)+" => return Heading.")+labels[pick(i)])+"\n");
main=(((((((main+"    println(\"")+name)+"\")\n    println(at_home(Heading.")+name)+", reverse(Heading.")+name)+")))\n");
}
listing.textContent=head;
tail.textContent=(("\n\n"+head)+main);
save.href=("data:text/plain;charset=utf-8,"+encodeURIComponent((start.textContent+tail.textContent)));
save.hidden=false;
score.textContent="Test all four routes to check the whole program.";
route(index);
}
function resetRoutes(){
for(let i=0;i<4;i++){
document.getElementById(("back"+i)).value=[2,0,0,1][i];
document.getElementById(("arm"+i)).dataset.result="";
document.getElementById(("outcome"+i)).textContent="—";
}
refresh(0);
score.textContent="North works. Will every trip end at the depot?";
}
document.getElementById(("route"+0)).addEventListener("click",(()=>(route(0))));
document.getElementById(("back"+0)).addEventListener("change",(()=>(refresh(0))));
document.getElementById(("route"+1)).addEventListener("click",(()=>(route(1))));
document.getElementById(("back"+1)).addEventListener("change",(()=>(refresh(1))));
document.getElementById(("route"+2)).addEventListener("click",(()=>(route(2))));
document.getElementById(("back"+2)).addEventListener("change",(()=>(refresh(2))));
document.getElementById(("route"+3)).addEventListener("click",(()=>(route(3))));
document.getElementById(("back"+3)).addEventListener("change",(()=>(refresh(3))));
all.addEventListener("click",testAll);
reset.addEventListener("click",resetRoutes);
resetRoutes();
}
courier();

function codeView(){
const programText=document.getElementById("programText");
const copySource=document.getElementById("copySource");
const getSource=document.getElementById("getSource");
const programView=document.getElementById("programView");
const switchView=document.getElementById("switchView");
const runNote=document.getElementById("runNote");
const download=document.getElementById("save");
function highlight(target,source){
target.replaceChildren();
const terms=["def","return","pub","if","else","match","enum","model","mut","for","in","continue","and","or","true","false"];
const types=["int","bool","list","str","None","Heading","Sample"];
const pattern=new RegExp("(f?\"(?:\\\\.|[^\"\\\\])*\"|[a-zA-Z_][a-zA-Z_0-9]*|[0-9]+)","g");
for(const piece of source.split(pattern)){
const part=document.createElement("span");
part.textContent=piece;
if(terms.includes(piece)){
part.className="syntax-key";
}
if(types.includes(piece)){
part.className="syntax-type";
}
if(piece.includes("\"")){
part.className="syntax-text";
}
target.append(part);
}
}
for(const sample of document.querySelectorAll(".sample-code")){
highlight(sample,sample.textContent);
}
const rows=document.querySelectorAll(".follow");
const followNote=document.getElementById("followNote");
function showRow(choice){
for(const button of rows){
button.setAttribute("aria-pressed",String((button===choice)));
}
for(const line of document.querySelectorAll(".sample-code")){
line.dataset.active=(line.id===choice.dataset.line);
}
followNote.textContent=choice.dataset.note;
}
for(const button of rows){
button.closest("tr").addEventListener("click",(()=>(showRow(button))));
}
showRow(rows[0]);
function display(){
const code=(location.hash==="#code");
const practice=(location.hash==="#practice");
const mode=(code?"code":(practice?"practice":"learn"));
programView.hidden=(!code);
document.body.dataset.view=mode;
for(const tab of document.querySelectorAll(".chapter-actions a")){
tab.setAttribute("aria-current",String((tab.hash===("#"+mode))));
}
for(const link of document.querySelectorAll("#lessonIndex .lesson-link,.turn-page a")){
link.hash=(code?"#code":"");
}
window.scrollTo(0,0);
if(!code)return;
copySource.textContent="Copy code";
getSource.hidden=download.hidden;
copySource.hidden=download.hidden;
runNote.hidden=download.hidden;
getSource.href=download.href;
const raw=decodeURIComponent(download.href.split(",")[1]);
highlight(programText,(download.hidden?"Enter a name in the lesson to see your program.":raw));
}
async function copy(){
try{
(await navigator.clipboard.writeText(programText.textContent));
copySource.textContent="Copied";
}catch(err){
const selection=window.getSelection();
selection.selectAllChildren(programText);
copySource.textContent="Text selected";
}
}
copySource.addEventListener("click",copy);
window.addEventListener("hashchange",display);
display();
}
codeView();

})()