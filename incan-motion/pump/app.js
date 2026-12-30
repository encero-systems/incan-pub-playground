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

const plan={"schema":"pallay.browser-plan.v1","name":"pump","semanticContract":"pump","state":[],"transitions":[],"presentations":[],"events":[],"activities":[]};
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

function pumpRoom(){
function byId(name){
return document.getElementById(name);
}
const temperature=byId("temperature");
const degrees=byId("degrees");
const minus=byId("minus");
const plus=byId("plus");
const every=byId("every");
const unique=byId("unique");
const play=byId("play");
const next=byId("next");
const reset=byId("reset");
const alerts=byId("alerts");
const status=byId("status");
const word=byId("word");
const why=byId("why");
const results=byId("results");
const compare=byId("compare");
const finding=byId("finding");
const reason=byId("reason");
const challenge=byId("challenge");
const allAlerts=byId("allAlerts");
const uniqueAlerts=byId("uniqueAlerts");
const explain=byId("explain");
const branch=byId("branch");
const source=byId("source");
const entry=byId("entry");
const savePump=byId("savePump");
const instruction=byId("instruction");
const effect=byId("effect");
const positionLabel=byId("position");
const panel=document.querySelector(".console");
const pump=document.querySelector("[data-motion-slot=pump]");
const dialTemp=pump.querySelector(".dialTemp");
const dialCount=pump.querySelector(".dialCount");
const runs=[[[{before:0,degrees:78,log:"None",number:41,operation:"streak = 0",state:"Cool",streak:0,why:"Below 80°C. Reset the hot streak to zero."},{before:0,degrees:78,log:"None",number:41,operation:"streak = 0",state:"Cool",streak:0,why:"Counting a cool delivery twice resets zero to zero. This input masks the bug."},{before:0,degrees:82,log:"None",number:42,operation:"streak += 1",state:"Hot",streak:1,why:"One hot sample. Wait for another before sounding the alarm."},{before:1,degrees:83,log:"#43",number:43,operation:"streak += 1",state:"Alert",streak:2,why:"This is the second hot sample in a row."},{before:2,degrees:79,log:"#43",number:44,operation:"streak = 0",state:"Cool",streak:0,why:"Below 80°C. Reset the hot streak to zero."},{before:0,degrees:80,log:"#43",number:45,operation:"streak += 1",state:"Hot",streak:1,why:"One hot sample. Wait for another before sounding the alarm."},{before:1,degrees:80,log:"#43  ·  #46",number:46,operation:"streak += 1",state:"Alert",streak:2,why:"80°C counts as hot. Samples #45 and #46 start a new alert after #44 cooled down."}],[{before:0,degrees:78,log:"None",number:41,operation:"streak = 0",state:"Cool",streak:0,why:"Below 80°C. Reset the hot streak to zero."},{before:0,degrees:78,log:"None",number:41,operation:"continue",state:"Skipped",streak:0,why:"Same number, same sample. The retry leaves the counter at 0."},{before:0,degrees:82,log:"None",number:42,operation:"streak += 1",state:"Hot",streak:1,why:"One hot sample. Wait for another before sounding the alarm."},{before:1,degrees:83,log:"#43",number:43,operation:"streak += 1",state:"Alert",streak:2,why:"This is the second hot sample in a row."},{before:2,degrees:79,log:"#43",number:44,operation:"streak = 0",state:"Cool",streak:0,why:"Below 80°C. Reset the hot streak to zero."},{before:0,degrees:80,log:"#43",number:45,operation:"streak += 1",state:"Hot",streak:1,why:"One hot sample. Wait for another before sounding the alarm."},{before:1,degrees:80,log:"#43  ·  #46",number:46,operation:"streak += 1",state:"Alert",streak:2,why:"80°C counts as hot. Samples #45 and #46 start a new alert after #44 cooled down."}]],[[{before:0,degrees:79,log:"None",number:41,operation:"streak = 0",state:"Cool",streak:0,why:"Below 80°C. Reset the hot streak to zero."},{before:0,degrees:79,log:"None",number:41,operation:"streak = 0",state:"Cool",streak:0,why:"Counting a cool delivery twice resets zero to zero. This input masks the bug."},{before:0,degrees:82,log:"None",number:42,operation:"streak += 1",state:"Hot",streak:1,why:"One hot sample. Wait for another before sounding the alarm."},{before:1,degrees:83,log:"#43",number:43,operation:"streak += 1",state:"Alert",streak:2,why:"This is the second hot sample in a row."},{before:2,degrees:79,log:"#43",number:44,operation:"streak = 0",state:"Cool",streak:0,why:"Below 80°C. Reset the hot streak to zero."},{before:0,degrees:80,log:"#43",number:45,operation:"streak += 1",state:"Hot",streak:1,why:"One hot sample. Wait for another before sounding the alarm."},{before:1,degrees:80,log:"#43  ·  #46",number:46,operation:"streak += 1",state:"Alert",streak:2,why:"80°C counts as hot. Samples #45 and #46 start a new alert after #44 cooled down."}],[{before:0,degrees:79,log:"None",number:41,operation:"streak = 0",state:"Cool",streak:0,why:"Below 80°C. Reset the hot streak to zero."},{before:0,degrees:79,log:"None",number:41,operation:"continue",state:"Skipped",streak:0,why:"Same number, same sample. The retry leaves the counter at 0."},{before:0,degrees:82,log:"None",number:42,operation:"streak += 1",state:"Hot",streak:1,why:"One hot sample. Wait for another before sounding the alarm."},{before:1,degrees:83,log:"#43",number:43,operation:"streak += 1",state:"Alert",streak:2,why:"This is the second hot sample in a row."},{before:2,degrees:79,log:"#43",number:44,operation:"streak = 0",state:"Cool",streak:0,why:"Below 80°C. Reset the hot streak to zero."},{before:0,degrees:80,log:"#43",number:45,operation:"streak += 1",state:"Hot",streak:1,why:"One hot sample. Wait for another before sounding the alarm."},{before:1,degrees:80,log:"#43  ·  #46",number:46,operation:"streak += 1",state:"Alert",streak:2,why:"80°C counts as hot. Samples #45 and #46 start a new alert after #44 cooled down."}]],[[{before:0,degrees:80,log:"None",number:41,operation:"streak += 1",state:"Hot",streak:1,why:"One hot sample. Wait for another before sounding the alarm."},{before:1,degrees:80,log:"#41",number:41,operation:"streak += 1",state:"Alert",streak:2,why:"Too early. Both messages came from sample #41. The sensor measured heat only once."},{before:2,degrees:82,log:"#41",number:42,operation:"streak += 1",state:"Hot",streak:3,why:"This is the real second hot sample. The retry pushed the counter ahead, so the alert is missed."},{before:3,degrees:83,log:"#41",number:43,operation:"streak += 1",state:"Hot",streak:4,why:"The streak continues. The counter already passed 2, so the alarm stays quiet."},{before:4,degrees:79,log:"#41",number:44,operation:"streak = 0",state:"Cool",streak:0,why:"Below 80°C. Reset the hot streak to zero."},{before:0,degrees:80,log:"#41",number:45,operation:"streak += 1",state:"Hot",streak:1,why:"One hot sample. Wait for another before sounding the alarm."},{before:1,degrees:80,log:"#41  ·  #46",number:46,operation:"streak += 1",state:"Alert",streak:2,why:"80°C counts as hot. Samples #45 and #46 start a new alert after #44 cooled down."}],[{before:0,degrees:80,log:"None",number:41,operation:"streak += 1",state:"Hot",streak:1,why:"One hot sample. Wait for another before sounding the alarm."},{before:1,degrees:80,log:"None",number:41,operation:"continue",state:"Skipped",streak:1,why:"Same number, same sample. The retry leaves the counter at 1."},{before:1,degrees:82,log:"#42",number:42,operation:"streak += 1",state:"Alert",streak:2,why:"Samples #41 and #42 are both hot. This is the first time two different hot samples arrived."},{before:2,degrees:83,log:"#42",number:43,operation:"streak += 1",state:"Hot",streak:3,why:"The streak continues. The counter already passed 2, so the alarm stays quiet."},{before:3,degrees:79,log:"#42",number:44,operation:"streak = 0",state:"Cool",streak:0,why:"Below 80°C. Reset the hot streak to zero."},{before:0,degrees:80,log:"#42",number:45,operation:"streak += 1",state:"Hot",streak:1,why:"One hot sample. Wait for another before sounding the alarm."},{before:1,degrees:80,log:"#42  ·  #46",number:46,operation:"streak += 1",state:"Alert",streak:2,why:"80°C counts as hot. Samples #45 and #46 start a new alert after #44 cooled down."}]],[[{before:0,degrees:81,log:"None",number:41,operation:"streak += 1",state:"Hot",streak:1,why:"One hot sample. Wait for another before sounding the alarm."},{before:1,degrees:81,log:"#41",number:41,operation:"streak += 1",state:"Alert",streak:2,why:"Too early. Both messages came from sample #41. The sensor measured heat only once."},{before:2,degrees:82,log:"#41",number:42,operation:"streak += 1",state:"Hot",streak:3,why:"This is the real second hot sample. The retry pushed the counter ahead, so the alert is missed."},{before:3,degrees:83,log:"#41",number:43,operation:"streak += 1",state:"Hot",streak:4,why:"The streak continues. The counter already passed 2, so the alarm stays quiet."},{before:4,degrees:79,log:"#41",number:44,operation:"streak = 0",state:"Cool",streak:0,why:"Below 80°C. Reset the hot streak to zero."},{before:0,degrees:80,log:"#41",number:45,operation:"streak += 1",state:"Hot",streak:1,why:"One hot sample. Wait for another before sounding the alarm."},{before:1,degrees:80,log:"#41  ·  #46",number:46,operation:"streak += 1",state:"Alert",streak:2,why:"80°C counts as hot. Samples #45 and #46 start a new alert after #44 cooled down."}],[{before:0,degrees:81,log:"None",number:41,operation:"streak += 1",state:"Hot",streak:1,why:"One hot sample. Wait for another before sounding the alarm."},{before:1,degrees:81,log:"None",number:41,operation:"continue",state:"Skipped",streak:1,why:"Same number, same sample. The retry leaves the counter at 1."},{before:1,degrees:82,log:"#42",number:42,operation:"streak += 1",state:"Alert",streak:2,why:"Samples #41 and #42 are both hot. This is the first time two different hot samples arrived."},{before:2,degrees:83,log:"#42",number:43,operation:"streak += 1",state:"Hot",streak:3,why:"The streak continues. The counter already passed 2, so the alarm stays quiet."},{before:3,degrees:79,log:"#42",number:44,operation:"streak = 0",state:"Cool",streak:0,why:"Below 80°C. Reset the hot streak to zero."},{before:0,degrees:80,log:"#42",number:45,operation:"streak += 1",state:"Hot",streak:1,why:"One hot sample. Wait for another before sounding the alarm."},{before:1,degrees:80,log:"#42  ·  #46",number:46,operation:"streak += 1",state:"Alert",streak:2,why:"80°C counts as hot. Samples #45 and #46 start a new alert after #44 cooled down."}]],[[{before:0,degrees:82,log:"None",number:41,operation:"streak += 1",state:"Hot",streak:1,why:"One hot sample. Wait for another before sounding the alarm."},{before:1,degrees:82,log:"#41",number:41,operation:"streak += 1",state:"Alert",streak:2,why:"Too early. Both messages came from sample #41. The sensor measured heat only once."},{before:2,degrees:82,log:"#41",number:42,operation:"streak += 1",state:"Hot",streak:3,why:"This is the real second hot sample. The retry pushed the counter ahead, so the alert is missed."},{before:3,degrees:83,log:"#41",number:43,operation:"streak += 1",state:"Hot",streak:4,why:"The streak continues. The counter already passed 2, so the alarm stays quiet."},{before:4,degrees:79,log:"#41",number:44,operation:"streak = 0",state:"Cool",streak:0,why:"Below 80°C. Reset the hot streak to zero."},{before:0,degrees:80,log:"#41",number:45,operation:"streak += 1",state:"Hot",streak:1,why:"One hot sample. Wait for another before sounding the alarm."},{before:1,degrees:80,log:"#41  ·  #46",number:46,operation:"streak += 1",state:"Alert",streak:2,why:"80°C counts as hot. Samples #45 and #46 start a new alert after #44 cooled down."}],[{before:0,degrees:82,log:"None",number:41,operation:"streak += 1",state:"Hot",streak:1,why:"One hot sample. Wait for another before sounding the alarm."},{before:1,degrees:82,log:"None",number:41,operation:"continue",state:"Skipped",streak:1,why:"Same number, same sample. The retry leaves the counter at 1."},{before:1,degrees:82,log:"#42",number:42,operation:"streak += 1",state:"Alert",streak:2,why:"Same temperature can mean a new reading. #42 is a different sample from #41."},{before:2,degrees:83,log:"#42",number:43,operation:"streak += 1",state:"Hot",streak:3,why:"The streak continues. The counter already passed 2, so the alarm stays quiet."},{before:3,degrees:79,log:"#42",number:44,operation:"streak = 0",state:"Cool",streak:0,why:"Below 80°C. Reset the hot streak to zero."},{before:0,degrees:80,log:"#42",number:45,operation:"streak += 1",state:"Hot",streak:1,why:"One hot sample. Wait for another before sounding the alarm."},{before:1,degrees:80,log:"#42  ·  #46",number:46,operation:"streak += 1",state:"Alert",streak:2,why:"80°C counts as hot. Samples #45 and #46 start a new alert after #44 cooled down."}]],[[{before:0,degrees:83,log:"None",number:41,operation:"streak += 1",state:"Hot",streak:1,why:"One hot sample. Wait for another before sounding the alarm."},{before:1,degrees:83,log:"#41",number:41,operation:"streak += 1",state:"Alert",streak:2,why:"Too early. Both messages came from sample #41. The sensor measured heat only once."},{before:2,degrees:82,log:"#41",number:42,operation:"streak += 1",state:"Hot",streak:3,why:"This is the real second hot sample. The retry pushed the counter ahead, so the alert is missed."},{before:3,degrees:83,log:"#41",number:43,operation:"streak += 1",state:"Hot",streak:4,why:"The streak continues. The counter already passed 2, so the alarm stays quiet."},{before:4,degrees:79,log:"#41",number:44,operation:"streak = 0",state:"Cool",streak:0,why:"Below 80°C. Reset the hot streak to zero."},{before:0,degrees:80,log:"#41",number:45,operation:"streak += 1",state:"Hot",streak:1,why:"One hot sample. Wait for another before sounding the alarm."},{before:1,degrees:80,log:"#41  ·  #46",number:46,operation:"streak += 1",state:"Alert",streak:2,why:"80°C counts as hot. Samples #45 and #46 start a new alert after #44 cooled down."}],[{before:0,degrees:83,log:"None",number:41,operation:"streak += 1",state:"Hot",streak:1,why:"One hot sample. Wait for another before sounding the alarm."},{before:1,degrees:83,log:"None",number:41,operation:"continue",state:"Skipped",streak:1,why:"Same number, same sample. The retry leaves the counter at 1."},{before:1,degrees:82,log:"#42",number:42,operation:"streak += 1",state:"Alert",streak:2,why:"Samples #41 and #42 are both hot. This is the first time two different hot samples arrived."},{before:2,degrees:83,log:"#42",number:43,operation:"streak += 1",state:"Hot",streak:3,why:"The streak continues. The counter already passed 2, so the alarm stays quiet."},{before:3,degrees:79,log:"#42",number:44,operation:"streak = 0",state:"Cool",streak:0,why:"Below 80°C. Reset the hot streak to zero."},{before:0,degrees:80,log:"#42",number:45,operation:"streak += 1",state:"Hot",streak:1,why:"One hot sample. Wait for another before sounding the alarm."},{before:1,degrees:80,log:"#42  ·  #46",number:46,operation:"streak += 1",state:"Alert",streak:2,why:"80°C counts as hot. Samples #45 and #46 start a new alert after #44 cooled down."}]]];
let timer=0;
let cursor=-1;
let policy=0;
let first=82;
function draw(){
const waiting=(cursor<0);
const row=runs[(first-78)][policy][Math.max(0,cursor)];
positionLabel.textContent=(("Delivery "+(cursor+1))+" of 7");
next.disabled=(cursor===6);
play.textContent=(timer?"Ⅱ  Pause":((cursor===6)?"↻  Replay":(waiting?"▶  Play all":"▶  Resume")));
dialTemp.textContent=(row.degrees+"°C");
dialCount.textContent=(waiting?0:row.streak);
status.textContent=(waiting?"Ready":row.state);
instruction.textContent=(waiting?"streak = 0":row.operation);
effect.textContent=(waiting?"Start at 0":((row.before+" → ")+row.streak));
panel.dataset.mode=status.textContent;
panel.dataset.degrees=row.degrees;
word.textContent=(waiting?"Ready for the first sample":(((((row.state+"  ·  #")+row.number)+"  /  ")+row.degrees)+"°C"));
why.textContent=(waiting?((policy===0)?"Tap Step twice. Then switch to Skip retries and watch the streak.":"Tap Step twice. Does the counter change when the retry arrives?"):row.why);
alerts.textContent=(waiting?"None":row.log);
for(let i=0;i<7;i++){
const packet=runs[(first-78)][policy][i];
const cell=byId(("msg"+i));
const past=(i<=cursor);
cell.setAttribute("aria-pressed",String((i===cursor)));
cell.dataset.state=(past?packet.state:"");
byId(("temp"+i)).textContent=(packet.degrees+"°C");
byId(("mark"+i)).textContent=(past?packet.state:"·");
}
if(((!waiting)&&pump.motion)){
pump.motion.command("restart");
}
}
function stop(){
window.clearInterval(timer);
timer=0;
}
function go(index){
stop();
cursor=index;
draw();
}
function step(){
cursor=Math.min(6,(cursor+1));
if((cursor===6)){
stop();
}
draw();
}
function toggle(){
if(timer){
return go(cursor);
}
if((cursor===6)){
cursor=-1;
}
timer=window.setInterval(step,3100);
step();
}
function configure(degreesValue,version){
stop();
first=Math.max(78,Math.min(83,degreesValue));
policy=version;
degrees.textContent=(first+"°C");
temperature.value=first;
minus.disabled=(first===78);
plus.disabled=(first===83);
const skip=(policy===1);
every.setAttribute("aria-pressed",String((!skip)));
unique.setAttribute("aria-pressed",String(skip));
branch.dataset.active=skip;
explain.textContent=(skip?"With skip_retries set to true, a repeated number records −1 for the display. Then continue jumps to the next delivery before the counter changes.":"With skip_retries set to false, the dimmed block never runs. Every message reaches the counter, even if it carries an old sample.");
entry.textContent=(((("\n\ndef main() -> None:\n    report("+first)+", ")+String(skip))+")\n");
savePump.href=("data:text/plain;charset=utf-8,"+encodeURIComponent((source.textContent+entry.textContent)));
savePump.hidden=false;
const both=runs[(first-78)];
allAlerts.textContent=both[0][6].log;
uniqueAlerts.textContent=both[1][6].log;
const same=(allAlerts.textContent===uniqueAlerts.textContent);
finding.textContent=(same?"Even the timing matches. Why?":"Two alerts each. One fires too soon.");
reason.textContent=(same?"A cool sample takes the counter to zero. Its retry does that again. Both versions first alert at #43, so this test alone misses the bug.":"Counting the retry triggers an alert at #41. Skipping it waits for #42. A test that checks only the total accepts both programs.");
challenge.textContent=(same?"Raise the first sample to 80°C. Check which sample numbers trigger alerts now.":"Try lowering the first sample to 79°C. Watch what happens to both runs.");
draw();
}
function compareRuns(){
stop();
results.hidden=(!results.hidden);
compare.setAttribute("aria-expanded",String((!results.hidden)));
compare.textContent=(results.hidden?"Compare both runs ↓":"Hide comparison ↑");
draw();
if((!results.hidden)){
results.scrollIntoView({block:"nearest"});
}
}
byId("msg0").addEventListener("click",(()=>(go(0))));
byId("msg1").addEventListener("click",(()=>(go(1))));
byId("msg2").addEventListener("click",(()=>(go(2))));
byId("msg3").addEventListener("click",(()=>(go(3))));
byId("msg4").addEventListener("click",(()=>(go(4))));
byId("msg5").addEventListener("click",(()=>(go(5))));
byId("msg6").addEventListener("click",(()=>(go(6))));
play.addEventListener("click",toggle);
next.addEventListener("click",(()=>(go((cursor+1)))));
reset.addEventListener("click",(()=>(go(-1))));
compare.addEventListener("click",compareRuns);
temperature.addEventListener("input",(()=>(configure(Number(temperature.value),policy))));
minus.addEventListener("click",(()=>(configure((first-1),policy))));
plus.addEventListener("click",(()=>(configure((first+1),policy))));
every.addEventListener("click",(()=>(configure(first,0))));
unique.addEventListener("click",(()=>(configure(first,1))));
function pauseOutsidePractice(){
if(((!(location.hash==="#practice"))&&timer)){
go(cursor);
}
}
window.addEventListener("hashchange",pauseOutsidePractice);
configure(82,0);
}
pumpRoom();

function codeView(){
const programText=document.getElementById("programText");
const copySource=document.getElementById("copySource");
const getSource=document.getElementById("getSource");
const programView=document.getElementById("programView");
const switchView=document.getElementById("switchView");
const runNote=document.getElementById("runNote");
const download=document.getElementById("savePump");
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