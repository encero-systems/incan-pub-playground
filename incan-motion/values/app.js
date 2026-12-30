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

const plan={"schema":"pallay.browser-plan.v1","name":"chapter","semanticContract":"chapter","state":[],"transitions":[],"presentations":[],"events":[],"activities":[]};
function readChapter(){
const person=document.getElementById("person");
const seat=document.getElementById("seat");
const bag=document.getElementById("bag");
const checkin=document.getElementById("checkin");
const vName=document.getElementById("vName");
const vSeat=document.getElementById("vSeat");
const vBag=document.getElementById("vBag");
const vCheck=document.getElementById("vCheck");
const edited=document.getElementById("edited");
const download=document.getElementById("download");
const screen=document.getElementById("screen");
const run=document.getElementById("run");
const reset=document.getElementById("reset");
const copy=document.getElementById("copy");
const save=document.getElementById("save");
const hello=document.getElementById("hello");
const quiet=document.getElementById("quiet");
const ada=document.getElementById("ada");
const incus=document.getElementById("incus");
const printName=document.getElementById("printName");
const salutation=document.getElementById("salutation");
function fileLink(link,program){
link.href=("data:text/plain;charset=utf-8,"+encodeURIComponent((program.textContent+"\n")));
}
fileLink(save,hello);
function literal(input){
const raw=input.value.replaceAll("\\","\\\\").replaceAll("\"","\\\"");
return (("\""+raw)+"\"");
}
const binding=document.querySelector("[data-motion-slot=binding]");
const pref=window.matchMedia("(prefers-reduced-motion: reduce)");
function choose(name,animate){
const small=(name==="Ada");
const quoted=(("\""+name)+"\"");
printName.textContent=quoted;
salutation.textContent=(("Hello, "+name)+"!");
fileLink(save,hello);
ada.setAttribute("aria-pressed",String(small));
incus.setAttribute("aria-pressed",String((!small)));
binding.querySelector(".original").textContent=quoted;
binding.querySelector(".replacement").textContent=name;
binding.querySelector(".bang").setAttribute("x",(small?"452":"468"));
binding.querySelector(".fixed").setAttribute("x",(small?"287":"271"));
if(((animate&&binding.motion)&&(!pref.matches))){
binding.motion.command("restart");
}
}
choose("Ada",false);
ada.addEventListener("click",(()=>(choose("Ada",true))));
incus.addEventListener("click",(()=>(choose("Incus",true))));
const whole=document.getElementById("whole");
const quoted=document.getElementById("quoted");
const arg=document.getElementById("arg");
const answer=document.getElementById("answer");
const verdict=document.getElementById("verdict");
const checkResult=document.getElementById("checkResult");
function compare(asText){
arg.textContent=(asText?"\"10\"":"10");
arg.className=(asText?"amber":"mint");
verdict.textContent=(asText?"Type error":"Output");
answer.textContent=(asText?"Argument a expects int, received str.":"42");
checkResult.dataset.error=String(asText);
whole.setAttribute("aria-pressed",String((!asText)));
quoted.setAttribute("aria-pressed",String(asText));
}
whole.addEventListener("click",(()=>(compare(false))));
quoted.addEventListener("click",(()=>(compare(true))));
compare(false);
function change(){
vName.textContent=literal(person);
vSeat.textContent=seat.value;
vBag.textContent=bag.value;
vCheck.textContent=checkin.value;
fileLink(download,edited);
screen.textContent="Run to see the greeting.";
screen.dataset.ready="no";
}
function show(){
screen.textContent=((((((("Hello, "+person.value)+"!\nSeat ")+seat.value)+" · Bag ")+bag.value)+" kg\nChecked in: ")+checkin.value);
screen.dataset.ready="yes";
}
function restore(){
person.value=person.defaultValue;
seat.value="42";
bag.value="7.5";
checkin.value="true";
change();
}
person.addEventListener("input",change);
person.addEventListener("change",change);
seat.addEventListener("input",change);
seat.addEventListener("change",change);
bag.addEventListener("input",change);
bag.addEventListener("change",change);
checkin.addEventListener("input",change);
checkin.addEventListener("change",change);
person.addEventListener("keydown",((event)=>(((event.key==="Enter")&&show()))));
run.addEventListener("click",show);
reset.addEventListener("click",restore);
change();
async function clipboard(){
try{
(await navigator.clipboard.writeText((hello.textContent+"\n")));
copy.textContent="Copied";
}catch(err){
window.getSelection().selectAllChildren(hello);
copy.textContent="Selected";
}
}
copy.addEventListener("click",clipboard);
const sky=document.querySelector("[data-motion-slot=sky]");
function pause(){
if(!sky.motion)return;
sky.motion.command("toggle");
quiet.textContent=(sky.motion.status().paused?"Resume sky":"Pause sky");
}
quiet.addEventListener("click",pause);
for(const button of document.querySelectorAll(".replay")){
const stage=document.querySelector((("[data-motion-slot="+button.dataset.scene)+"]"));
button.addEventListener("click",(()=>((stage.motion&&stage.motion.command("restart")))));
}
}
readChapter();

})()