(()=>{
// Deliberately narrow COMIC reader for the Motion records emitted by Incan.
// Only signed integers, booleans and literal strings in the Motion alphabet.
const headers={
  Take:'version:i64 asset:string revision:string variant:boolean duration:i64',
  TakeEvent:'at:i64 action:string x:i64 y:i64 proximity:i64 position:i64',
  Clock:'name:string version:i64 step:i64 duration:i64 loop:i64',
  Track:'clock:string channel:string start:i64 length:i64 stop:i64 first:i64 last:i64 mode:i64',
  Port:'name:string',Formula:'code:string',Plot:'name:string kind:string refs:string edges:string',
  Resource:'path:string digest:string width:i64 height:i64'
}
function insist(ok){if(!ok)throw new TypeError('Invalid Motion COMIC document')}
const fieldsOf=key=>headers[key].split(' ').map(item=>item.split(':'))
function records(source,allowed){
  insist(typeof source==='string'&&source.length<=1048576)
  const token=/\s*(<<|[a-zA-Z_][\w.]*|[=(){}:,\[\]]|-?(?:0|[1-9]\d*)|"[^"\\\r\n]*")/y
  const rows=Object.create(null)
  const next=()=>{
    if(token.lastIndex===source.length)return ''
    const m=token.exec(source)
    if(!m){insist(!source.slice(offset).trim());return ''}
    offset=token.lastIndex
    return m[1]
  }
  let offset=0
  let word=next()
  function accept(value){if(word!==value)return false;word=next();return true}
  function expect(value){insist(accept(value))}
  let count=0
  while(word){
    insist(word.startsWith('motion.'))
    const key=word.slice(7)
    insist(allowed.includes(key))
    word=next()
    const fields=fieldsOf(key)
    if(accept('=')){
      insist(!rows[key])
      rows[key]=[]
      expect('Record');expect('{')
      for(const [name,type] of fields){expect(name);expect(':');expect(type);accept(',')}
      expect('}')
      continue
    }
    insist(rows[key])
    expect('<<')
    const block=accept('[')
    do{
      expect('(')
      const row=[]
      const named=word===fields[0][0]
      for(const [name,type] of fields){
        if(row.length)expect(',')
        if(named){expect(name);expect('=')}
        if(type==='string'){
          insist(word.startsWith('"'))
          row.push(word.slice(1,-1))
        }else if(type==='boolean'){
          insist(word==='false'||word==='true')
          row.push(word==='true')
        }else{
          insist(/^-?\d+$/.test(word)&&Number.isSafeInteger(Number(word)))
          row.push(Number(word))
        }
        word=next()
      }
      accept(',');expect(')')
      insist(++count<=16000)
      rows[key].push(row)
    }while(block&&accept(',')&&word!==']')
    if(block)expect(']')
  }
  return rows
}
function declaration(name){
  return 'motion.'+name+' = Record {\n'+fieldsOf(name).map(([field,type])=>'    '+field+': '+type).join('\n')+'\n}'
}
function rowText(key,row,named){
  const values=fieldsOf(key).map(([name,type],i)=>{
    const val=row[i]
    if(type==='string')insist(/^[a-zA-Z][\w-]{0,127}$/.test(val))
    return (named?name+'=':'')+(type==='string'?'"'+val+'"':String(val))
  })
  return '('+values.join(', ')+')'
}
function encodeTake(take){
  const {version,asset,revision,variant,duration,inputs}=take
  const data=[declaration('Take'),declaration('TakeEvent'),
    'motion.Take << '+rowText('Take',[version,asset,revision,variant,duration],true)]
  const rows=inputs.map(([at,action,value])=>{
    const point=action==='pointer'?value:[0,0,0]
    return rowText('TakeEvent',[at,action,...point,action==='seek'?value:0],inputs.length===1)
  })
  if(rows.length)data.push('motion.TakeEvent << '+(rows.length===1?rows[0]:'[\n    '+rows.join(',\n    ')+',\n]'))
  return data.join('\n\n')+'\n'
}
function decodeTake(source){
  insist(source.length<=524288)
  const rows=records(source,['Take','TakeEvent'])
  insist(rows.Take?.length===1&&rows.TakeEvent?.length<=4096)
  const [version,asset,revision,variant,duration]=rows.Take[0]
  const inputs=rows.TakeEvent.map(([at,action,x,y,z,position])=>{
    insist(action==='pointer'||(x===0&&y===0&&z===0))
    insist(action==='seek'||position===0)
    return [at,action,action==='pointer'?[x,y,z]:action==='seek'?position:null]
  })
  return {version,asset,revision,variant,duration,inputs}
}
function motionProgram(source){
  const rows=records(source,['Clock','Track','Port','Formula','Plot'])
  const program=Object.create(null)
  for(const [name,version,step,duration,loop] of rows.Clock){
    insist(['scene','gesture','alternate'].includes(name)&&!program[name])
    program[name]={version,step,duration,loop,spans:[]}
  }
  for(const [clock,...span] of rows.Track)program[clock].spans.push(span)
  if(rows.Plot){
    const refs=value=>value===''?[]:value.split(',').map(s=>{insist(/^\d+$/.test(s));return +s})
    program.drawing={version:1,inputs:(rows.Port||[]).flat(),rows:rows.Formula.flat(),
      plots:rows.Plot.map(([name,kind,values,edges])=>[name,kind,refs(values),refs(edges)])}
  }
  return program
}
function motionResources(source){
  return records(source,['Resource']).Resource.map(([path,digest,width,height])=>({path,digest,width,height}))
}

function compile(module,program){
if(!(program.version===1))throw new Error("Invalid Motion clock");
if(!((Number.isSafeInteger(program.step)&&(program.step>=1))&&(program.step<=60000)))throw new Error("Invalid Motion clock");
if(!((Number.isSafeInteger(program.duration)&&(program.duration>=1))&&(program.duration<=10000000)))throw new Error("Invalid Motion clock");
if(!((Number.isSafeInteger(program.loop)&&(program.loop>=-1))&&(program.loop<=(program.duration-1))))throw new Error("Invalid Motion clock");
const rows=program.spans;
if(!Array.isArray(rows))throw new Error("Invalid Motion clock");
if(!((Number.isSafeInteger(rows.length)&&(rows.length>=1))&&(rows.length<=4096)))throw new Error("Invalid Motion clock");
const tracks=new Map();
for(const row of rows){
if(!(Array.isArray(row)&&(row.length===7)))throw new Error("Invalid Motion clock");
const [key, start, length, stop, first, last, mode]=row;
if(!(String(key)===key))throw new Error("Invalid Motion clock");
if(!((Number.isSafeInteger(key.length)&&(key.length>=1))&&(key.length<=128)))throw new Error("Invalid Motion clock");
if(!((Number.isSafeInteger(start)&&(start>=-10000000))&&(start<=program.duration)))throw new Error("Invalid Motion clock");
if(!((Number.isSafeInteger(length)&&(length>=1))&&(length<=10000000)))throw new Error("Invalid Motion clock");
if(!((Number.isSafeInteger(stop)&&(stop>=(start+1)))&&(stop<=Math.min((start+length),program.duration))))throw new Error("Invalid Motion clock");
if(!((Number.isSafeInteger(first)&&(first>=-1000000000))&&(first<=1000000000)))throw new Error("Invalid Motion clock");
if(!((Number.isSafeInteger(last)&&(last>=-1000000000))&&(last<=1000000000)))throw new Error("Invalid Motion clock");
if(!((Number.isSafeInteger(mode)&&(mode>=0))&&(mode<=2)))throw new Error("Invalid Motion clock");
if((!tracks.has(key))){
tracks.set(key,[]);
}
tracks.get(key).push(row);
}
const machine=new WebAssembly.Instance(module).exports;
const memory=machine.memory;
const end=(rows.length*28);
const bytes=(end+(tracks.size*4));
if((bytes>memory.buffer.byteLength)){
memory.grow(1);
}
const data=new DataView(memory.buffer);
let pos=0;
let slot=end;
for(const spans of tracks.values()){
spans.sort(((a,b)=>((a[1]-b[1]))));
let previous=-10000000;
for(const span of spans){
if(!(span[1]>=previous))throw new Error("Invalid Motion clock");
previous=span[3];
data.setInt32(pos,slot,true);
for(let column=0;column<6;column++){
pos=(pos+4);
data.setInt32(pos,span[(column+1)],true);
}
pos=(pos+4);
}
slot=(slot+4);
}
function sample(tick){
if(!((Number.isSafeInteger(tick)&&(tick>=0))&&(tick<=program.duration)))throw new Error("Invalid Motion clock");
machine.sample(end,tick);
const result=Object.create(null);
let address=end;
for(const key of tracks.keys()){
result[key]=data.getInt32(address,true);
address=(address+4);
}
return result;
}
sample.advance=machine.advance;
return sample;
}

function bindReplays(root,listen,command){
if(root.dataset.motionSlot){
function again(){
root.dataset.replayed="true";
command("restart");
}
for(const button of root.ownerDocument.querySelectorAll("button[data-motion-replay]")){
if(button.dataset.motionReplay.split(" ").includes(root.dataset.motionSlot)){
listen(button,"click",again);
}
}
}
}

// The same straight-line integer tape and generic SVG sinks serve every drawing.
function fieldProgram(module, drawing) {
  const {version,rows,inputs,plots}=drawing
  valid(version===1&&rows.length>0&&rows.length<=2048&&inputs.length<=64&&plots.length<=128)
  const ops=['w','+','-','*','/','%','>','<','=']
  const tape=[]
  const emit=(op,arg=0)=>tape.push(op,arg)
  for(const [index,row] of rows.entries()){
    let level=0
    for(const word of row.split(' ')){
      const op=ops.indexOf(word)
      if(op>=0){
        if(op>0)level--
        emit(op+3)
      }else if(word.startsWith('$')){
        const key=inputs.indexOf(word.slice(1))
        valid(key>=0)
        emit(1,key)
        level++
      }else if(/^r\d+$/.test(word)){
        const key=Number(word.slice(1))
        valid(integer(key,0,index-1))
        emit(1,inputs.length+key)
        level++
      }else{
        valid(/^-?\d+$/.test(word)&&integer(+word,-2147483648,2147483647))
        emit(0,+word)
        level++
      }
      valid(level>=1&&level<=64&&tape.length<=56000)
    }
    valid(level===1)
    emit(2,inputs.length+index)
  }
  const {memory,fields}=new WebAssembly.Instance(module).exports
  const stop=tape.length*4, stack=stop+8*(inputs.length+rows.length)
  const pages=Math.ceil((stack+512)/65536)
  valid(pages<=4)
  if(pages>1)memory.grow(pages-1)
  const data=new DataView(memory.buffer)
  for(let i=0;i<tape.length;i+=2){
    const address=tape[i]===1||tape[i]===2
    data.setInt32(4*i,tape[i],true)
    data.setInt32(4*i+4,address?stop+8*tape[i+1]:tape[i+1],true)
  }
  for(const [,kind,refs,edges] of plots){
    valid(refs.length<=512&&refs.every(i=>integer(i,0,rows.length-1)))
    valid(edges.length<=512&&edges.every(i=>integer(i,0,refs.length/3-1)))
    valid(['channel','point','mesh','trail','bolt','tangent','dust','particles','lights'].includes(kind))
  }
  return values=>{
    for(const [i,key] of inputs.entries()){
      valid(Number.isSafeInteger(values[key]))
      data.setBigInt64(stop+8*i,BigInt(values[key]),true)
    }
    fields(stop,stack)
    return plots.map(([,kind,refs])=>refs.map(i=>Number(data.getBigInt64(stop+8*(inputs.length+i),true))))
  }
}

function svgSink(root,[name,kind,refs,edges]){
  valid(/^[a-zA-Z][\w-]*$/.test(name))
  if(kind==='channel')return ([v])=>root.style.setProperty('--pmv-'+name,String(v))
  const node=root.querySelector('[data-part="'+name+'"]')
  valid(node?.localName==='g')
  const paths=Array.from(node.querySelectorAll(':scope > path'))
  const set=(el,key,v)=>{if(el.getAttribute(key)!==String(v))el.setAttribute(key,v)}
  const dim=v=>set(node,'opacity',Math.max(0,Math.min(1,v/1000)))
  if(['dust','lights','particles'].includes(kind)){
    const nodes=Array.from(node.children)
    const stride={dust:3,lights:1,particles:4}[kind]
    valid(nodes.length*stride===refs.length)
    return values=>nodes.forEach((item,i)=>{
      const j=i*stride
      if(stride>1){
        let t='translate('+values[j]/1000+' '+values[j+1]/1000+')'
        if(stride===4)t+=' scale('+values[j+2]/1000+')'
        set(item,'transform',t)
      }
      set(item,'opacity',Math.min(1,values[j+stride-1]/1000))
    })
  }
  if(kind==='mesh'){
    valid(paths.length===3)
    return a=>{
      const xy=i=>a[i*3]/10+' '+a[i*3+1]/10
      const lines=['','','']
      for(let j=0;j<edges.length;j+=2){
        const i=edges[j],k=edges[j+1]
        const side=a[3*i+2]+a[3*k+2]>0?1:0
        lines[side]+='M'+xy(i)+'L'+xy(k)
      }
      for(let i=0;i<a.length/3;i++)lines[2]+='M'+xy(i)+'h.1'
      paths.forEach((p,i)=>set(p,'d',lines[i]))
    }
  }
  if(kind==='point'||kind==='tangent')return ([x,y,size,dx,dy])=>{
    let pose='translate('+x/1000+' '+y/1000+')'
    if(kind==='point')dim(size)
    else pose+=' rotate('+Math.atan2(dy,dx)*180/Math.PI+') scale('+size/1000+')'
    set(node,'transform',pose)
  }
  const head=node.querySelector(':scope > g')
  valid(paths.length&&(!head||kind==='trail'))
  return a=>{
    dim(a[0])
    if(a[0]<=0)return
    let d='M'+a[1]/1000+' '+a[2]/1000
    const limit=(a.length-1)/2
    for(let i=1;i<limit;i++){
      d+='L'+a[i*2+1]/1000+' '+a[i*2+2]/1000
      if(kind==='trail'&&paths.length>1&&i===Math.floor(limit/2))set(paths.at(-1),'d',d)
    }
    for(let i=0;i<paths.length;i++)if(i<paths.length-1||paths.length===1||kind==='bolt')set(paths[i],'d',d)
    if(head)set(head,'transform','translate('+a[1]/1000+' '+a[2]/1000+')')
  }
}

function fieldPainter(root,module,drawing){
  const evaluate=fieldProgram(module,drawing)
  const sinks=drawing.plots.map(plot=>svgSink(root,plot))
  return (a,b,f)=>{
    const start=evaluate(a),end=f?evaluate(b):null
    sinks.forEach((draw,i)=>draw(f?start[i].map((x,j)=>x+(end[i][j]-x)*f):start[i]))
  }
}

// motion/1 host. The module is shared. Each distinct score owns its memory.
function valid(ok) {
  if (!ok) throw new RangeError("Invalid Pallay Motion program")
}
const integer = (x,lo,hi) => Number.isSafeInteger(x) && x>=lo && x<=hi

// Synchronous samples return detached values. Identical scenes on the same
// module may reuse one scratch buffer even when their clocks disagree.
const libraries=new WeakMap()
function acquire(module,program){
  if(!libraries.has(module))libraries.set(module,new Map())
  const entries=libraries.get(module)
  const key=[program.version,program.duration,program.step,program.loop,...program.spans.map(row=>row.join(','))].join(';')
  if(!entries.has(key))entries.set(key,{sample:compile(module,program),owners:0})
  const entry=entries.get(key)
  entry.owners++
  return {sample:entry.sample,release(){if(--entry.owners===0)entries.delete(key)}}
}

// At the seam the next sample is the start of the loop, including held channels.
function phaseAt(scene,tick){
  return scene.loop>=0&&tick===scene.duration?scene.loop:tick
}

function mount(root,module,program,gesture=null,drawing=null,alternate=null){
  const {step,duration,loop}=program
  const end=step*duration,rest=(loop<0?duration:loop)*step
  const tapEnd=gesture?gesture.step*gesture.duration:0
  const render=drawing?fieldPainter(root,module,drawing):null
  const owned=[]
  function sampler(spec){
    const instance=acquire(module,spec)
    owned.push(instance)
    return instance.sample
  }
  let scene,tap,alternative
  try{
    scene=sampler(program)
    tap=gesture&&sampler(gesture)
    alternative=alternate&&sampler(alternate)
    if(alternate)valid(alternate.step===step&&alternate.loop===loop&&alternate.duration===duration)
    const keys=[...Object.keys(scene(0)),...(tap?Object.keys(tap(0)).map(k=>'input-'+k):[])]
    valid(keys.length===new Set(keys).size&&keys.every(k=>/^[A-Za-z][A-Za-z0-9_-]*$/.test(k)))
  }catch(error){owned.forEach(s=>s.release());throw error}
  const controls=Array.from(root.querySelectorAll('[data-command]'))
  const slider=root.querySelector('[data-seek]')
  const surface=root.querySelector('[data-surface]')
  const notice=root.querySelector('[data-notice]')
  const reduce=matchMedia('(prefers-reduced-motion: reduce)')
  const events=new AbortController()
  const listen=(target,type,fn)=>target.addEventListener(type,fn,{signal:events.signal})
  let id=0,previous=null,time=0,age=tapEnd,visible=false,paused=false,dead=false
  let pointer=[0,0,0],variant=false,take=null,recording=false,playing=false,elapsed=0,next=0
  const last=new Map()
  function paint(sample,at,clock,prefix){
    const t=at/clock.step, tick=Math.floor(t), mix=t-tick
    const a=sample(phaseAt(clock,tick)),b=mix?sample(phaseAt(clock,tick+1)):a
    for(const key in a){
      const v=a[key]+(b[key]-a[key])*mix
      const name=prefix+key
      if(last.get(name)!==v)root.style.setProperty('--pmv-'+name,String(v))
      last.set(name,v)
    }
    return {a,b,tick,mix}
  }
  function draw(){
    const frame=paint(variant?alternative:scene,time,program,'')
    const reaction=tap&&paint(tap,age,gesture,'input-')
    if(render){
      const values=(sample,tick,r)=>{
        const v={...sample,tick:phaseAt(program,tick),pointerX:pointer[0],pointerY:pointer[1],proximity:pointer[2]}
        if(r)for(const k in r)v['input-'+k]=r[k]
        return v
      }
      render(values(frame.a,frame.tick,reaction?.a),values(frame.b,frame.tick+1,reaction?.b),frame.mix)
    }
    if(slider)slider.value=time
    for(const c of controls){
      const cmd=c.dataset.command
      let label
      if(cmd==='toggle')label=paused||!active()?'Play':'Pause'
      if(cmd==='record')label=recording?'Stop':'Record'
      if(cmd==='variant'&&c.getAttribute('aria-pressed')!==String(variant))c.setAttribute('aria-pressed',String(variant))
      if(cmd==='load')c.disabled=reduce.matches||recording
      if(cmd==='playback'||cmd==='save')c.disabled=reduce.matches||!take||recording
      if(label&&label!==c.textContent)c.textContent=label
    }
    if(notice){
      const msg=recording?'Recording':playing?'Replaying':take?'Take ready':''
      if(notice.textContent!==msg)notice.textContent=msg
    }
  }
  const active=()=>recording||playing||time<end||loop>=0||age<tapEnd
  function update(){
    if(id)cancelAnimationFrame(id)
    id=0
    previous=null
    if(!dead&&!paused&&!reduce.matches&&visible&&!document.hidden&&active())id=requestAnimationFrame(tick)
  }
  function advance(dt){
    time=scene.advance(time,dt,end,rest)
    age=scene.advance(age,dt,tapEnd,tapEnd)
  }
  function apply(kind,value){
    if(kind==='seek'){time=Math.min(end,Math.max(0,value));age=tapEnd;pointer=[0,0,0]}
    else if(kind==='pointer')pointer=value
    else if(kind==='pulse'&&tap){time=Math.max(time,rest);age=0}
    else if(kind==='variant'&&alternative)variant=!variant
    else if(kind==='restart'){time=0;age=tapEnd;pointer=[0,0,0]}
    else throw new RangeError('Unknown command')
  }
  function replayTo(until){
    const stop=Math.min(until,take.duration)
    while(next<take.inputs.length&&take.inputs[next][0]<=stop){
      const [at,kind,value]=take.inputs[next++]
      advance(at-elapsed)
      elapsed=at
      apply(kind,value)
    }
    advance(stop-elapsed)
    elapsed=stop
    if(elapsed>=take.duration){playing=false;paused=true}
  }
  function tick(stamp){
    id=0
    stamp=Math.round(stamp)
    const dt=previous===null?0:Math.max(0,stamp-previous)
    previous=stamp
    if(playing)replayTo(elapsed+dt)
    else if(recording){
      const step=Math.min(60000-elapsed,dt)
      elapsed+=step
      take.duration=elapsed
      advance(step)
      if(elapsed>=60000)recording=false
    }else advance(dt)
    draw()
    if(active()&&!paused)id=requestAnimationFrame(tick)
  }
  function load(data){
    valid(!dead&&!recording&&render&&data?.version===1&&data.asset===root.dataset.pmAsset&&data.revision===root.dataset.revision)
    valid(integer(data.duration,0,60000)&&typeof data.variant==='boolean'&&(!data.variant||alternative))
    valid(Array.isArray(data.inputs)&&data.inputs.length<=4096)
    let previousAt=0
    for(const row of data.inputs){
      valid(Array.isArray(row)&&row.length===3)
      const [at,kind,v]=row
      valid(integer(at,previousAt,data.duration))
      previousAt=at
      if(kind==='pointer')valid(Array.isArray(v)&&v.length===3&&v.every(n=>integer(n,-1000,1000))&&v[2]>=0)
      else if(kind==='seek')valid(integer(v,0,end))
      else valid((kind==='restart'||kind==='variant'&&alternative||kind==='pulse'&&tap)&&v==null)
    }
    take=structuredClone(data)
    command('frame',0)
    draw()
  }
  function command(kind,value){
    if(dead||reduce.matches)return
    if(kind==='pointer'){
      valid(Array.isArray(value)&&value.length===3&&value.every(v=>integer(v,-1000,1000)))
      if(playing||paused)return
      value=value.slice()
    }
    if(kind==='seek'||kind==='frame'){valid(Number.isFinite(value));value=Math.round(value)}
    if(kind==='seek')value=Math.min(end,Math.max(0,value))
    if(kind==='load'&&render&&!recording){
      const input=document.createElement('input')
      input.type='file';input.accept='.comic'
      input.onchange=async()=>{
        try{
          const file=input.files[0]
          valid(file.size<524288)
          load(decodeTake(await file.text()))
          command('playback')
        }catch{if(notice)notice.textContent='Incompatible take'}
      }
      input.click()
      return
    }
    if(kind==='record'&&render){
      if(recording)recording=false
      else{
        recording=true;playing=false;elapsed=0;time=rest;age=tapEnd;paused=false;pointer=[0,0,0]
        take={version:1,asset:root.dataset.pmAsset,revision:root.dataset.revision,variant,duration:0,inputs:[]}
      }
    }else if((kind==='playback'||kind==='frame')&&take&&!recording){
      elapsed=0;next=0;time=rest;age=tapEnd;pointer=[0,0,0];variant=take.variant
      playing=true;paused=kind==='frame'
      replayTo(paused?Math.max(0,value):0)
    }else if(kind==='save'&&take&&!recording){
      const link=document.createElement('a')
      link.href=URL.createObjectURL(new Blob([encodeTake(take)],{type:'text/plain;charset=utf-8'}))
      link.download='motion-take.comic'
      link.click()
      setTimeout(()=>URL.revokeObjectURL(link.href),1000)
      return
    }else if(kind==='toggle'&&active())paused=!paused
    else{
      if(kind==='toggle')kind='restart'
      if(recording&&take.inputs.length>=4096)recording=false
      if(recording)take.inputs.push([elapsed,kind,value??null])
      apply(kind,value)
      if(kind!=='pointer'){
        playing=false
        if(kind!=='variant')paused=kind==='seek'&&!recording
      }
    }
    if(kind==='pointer'){
      if(!id)draw()
      return
    }
    draw();update()
  }
  function preference(){
    recording=false;playing=false;pointer=[0,0,0]
    time=reduce.matches?rest:0
    age=tapEnd;paused=reduce.matches
    for(const c of controls)c.disabled=paused
    if(slider)slider.disabled=paused
    draw();update()
  }
  const observer=new IntersectionObserver(entries=>{
    visible=entries.at(-1).isIntersecting
    update()
  })
  for(const control of controls)listen(control,'click',()=>command(control.dataset.command))
  bindReplays(root,listen,command)
  if(slider){
    slider.max=end
    listen(slider,'input',()=>command('seek',slider.valueAsNumber))
  }
  if(surface&&render){
    const zone=root.querySelector('[data-part="'+surface.dataset.surface+'"]')
    valid(zone)
    const position=e=>{
      const r=zone.getBoundingClientRect()
      const x=(e.clientX-r.left)/r.width*2-1,y=(e.clientY-r.top)/r.height*2-1
      const norm=v=>Math.round(Math.max(-1,Math.min(1,v))*1000)
      return [norm(x),norm(y),norm(Math.max(0,1-Math.hypot(x,y)))]
    }
    listen(surface,'pointermove',e=>command('pointer',position(e)))
    listen(surface,'pointerleave',()=>command('pointer',[0,0,0]))
    listen(surface,'click',e=>{if(position(e)[2]>0)command('pulse')})
  }
  listen(document,'visibilitychange',update)
  listen(reduce,'change',preference)
  try{preference()}catch(error){events.abort();owned.forEach(s=>s.release());throw error}
  observer.observe(root)
  root.setAttribute('data-playing-ready','')
  return {
    command,
    load,
    take:()=>take?structuredClone(take):null,
    status:()=>({time,running:!!id,paused,recording,playing,variant}),
    destroy(){
      if(dead)return
      dead=true
      owned.forEach(s=>s.release())
      update();events.abort();observer.disconnect()
      root.removeAttribute('data-playing-ready')
      for(const key of last.keys())root.style.removeProperty('--pmv-'+key)
    }
  }
}

function startMotion(module){
for(const root of document.querySelectorAll("[data-pm-program]")){
try{
const program=motionProgram(root.dataset.pmProgram);
root.motion=mount(root,module,program.scene,program.gesture,program.drawing,program.alternate);
}catch(error){
console.warn("Invalid motion scene",error.message);
}
}
}
if(globalThis.WebAssembly){
const bytes=Uint8Array.from(atob("AGFzbQEAAAABgwENYAJ+fgF+YAJ/fwBgAX4BfmACf38Bf2AEfHx8fAF8YAF8AXxgCXx8fHx8fHx8fAZ8fHx8fHxgAnx8Anx8YAADfHx8YAR8fHx8Bnx8fH98f2AEfHx8fAd8f39/f3x8YA98fHx8fHx8fHx8fHx8fHwKfHx8fHx8fHx8fGAEfHx8fAJ8fAMTEgABAgEDBAUFBQYHCAkKBQULDAUEAQEBBAdsCwZtZW1vcnkCAAZzYW1wbGUAAQZmaWVsZHMAAwdhZHZhbmNlAAUFZnJhbWUACQRkcmFnAAoHcmVzdGFydAALCnRyYW5zaXRpb24ADAhjaGFwdGVycwANB3Byb2plY3QAEAhsaWdodGluZwARCpIhEhEAIAAgAX8gACABgUIAU6x9C0wBA38gAiAASARAA0AgAigCACEDIAEgAkEEaigCAEhBACADIARGG0EARgRAIAMgAiABEAQ2AgALIAMhBCACQRxqIQIgAiAASA0ACwsLxwQAQpDOAEKIJ0IdIABCyAGBQsgBfELIAYFCMoF+fUKIJ0IdIABCyAGBQsgBfELIAYFCMoF+fX5CxwAgAELIAYFCyAF8QsgBgUIygX5CxwAgAELIAYFCyAF8QsgBgUIygX5+fX5CoJwBQognQh0gAELIAYFCyAF8QsgBgUIygX59fkLHACAAQsgBgULIAXxCyAGBQjKBfn4gAELIAYFCyAF8QsgBgUIyf0ICgUIAURtCiCdCHSAAQsgBgULIAXxCyAGBQjKBfn1CiCdCHSAAQsgBgULIAXxCyAGBQjKBfn1+QscAIABCyAGBQsgBfELIAYFCMoF+QscAIABCyAGBQsgBfELIAYFCMoF+fnx/QgBCkM4AQognQh0gAELIAYFCyAF8QsgBgUIygX59QognQh0gAELIAYFCyAF8QsgBgUIygX59fkLHACAAQsgBgULIAXxCyAGBQjKBfkLHACAAQsgBgULIAXxCyAGBQjKBfn59fkKgnAFCiCdCHSAAQsgBgULIAXxCyAGBQjKBfn1+QscAIABCyAGBQsgBfELIAYFCMoF+fiAAQsgBgULIAXxCyAGBQjJ/QgKBQgBRG0KIJ0IdIABCyAGBQsgBfELIAYFCMoF+fUKIJ0IdIABCyAGBQsgBfELIAYFCMoF+fX5CxwAgAELIAYFCyAF8QsgBgUIygX5CxwAgAELIAYFCyAF8QsgBgUIygX5+fH99QQEgAELIAYFCyAF8QsgBgUIyf0IDUSAAQsgBgULIAXxCyAGBQjJ/QgBRGxsLzQICA38CfiACIABIBEADQCACKAIAIQMgAkEEaigCACEEIAJBCGohAiADQQJIBEAgAwRAIAEgBCkDADcDAAUgASAErDcDAAsgAUEIaiEBBSABQQhrIQEgASkDACEGIANBAkYEQCAEIAY3AwAFIANBA0YEQCABIAYQAjcDACABQQhqIQEFIAFBCGspAwAhBSADQQRGBEAgAUEIayAFIAZ8NwMACyADQQVGBEAgAUEIayAFIAZ9NwMACyADQQZGBEAgAUEIayAFIAZ+NwMACyADQQdGBEAgAUEIayAFIAYQADcDAAsgA0EIRgRAIAFBCGsgBSAGgTcDAAsgA0EJRgRAIAFBCGsgBiAFIAUgBlMbNwMACyADQQpGBEAgAUEIayAFIAYgBSAGUxs3AwALIANBC0YEQCABQQhrIAUgBlGsNwMACwsLCyACIABIDQALCwufBgAgADQCEEIAIAGsIAA0AgwgAawgADQCDFMbIAA0AgR9IAGsIAA0AgwgAawgADQCDFMbIAA0AgR9QugHfiAANAIIfyABrCAANAIMIAGsIAA0AgxTGyAANAIEfULoB34gADQCCH9+QrgXQgIgAawgADQCDCABrCAANAIMUxsgADQCBH1C6Ad+IAA0Agh/fn1+QsCEPX8gADQCGEIAURsgADQCFCAANAIQfX59IAGsIAA0AgwgAawgADQCDFMbIAA0AgR9IAGsIAA0AgwgAawgADQCDFMbIAA0AgR9QugHfiAANAIIfyABrCAANAIMIAGsIAA0AgxTGyAANAIEfULoB34gADQCCH9+QrgXQgIgAawgADQCDCABrCAANAIMUxsgADQCBH1C6Ad+IAA0Agh/fn1+QsCEPX8gADQCGEIAURsgADQCFCAANAIQfX4gADQCGEICURsgADQCCELoByAANAIYQgBRGxAAfSAANAIQQgAgAawgADQCDCABrCAANAIMUxsgADQCBH0gAawgADQCDCABrCAANAIMUxsgADQCBH1C6Ad+IAA0Agh/IAGsIAA0AgwgAawgADQCDFMbIAA0AgR9QugHfiAANAIIf35CuBdCAiABrCAANAIMIAGsIAA0AgxTGyAANAIEfULoB34gADQCCH9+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"),((symbol)=>(symbol.charCodeAt(0))));
WebAssembly.compile(bytes).then(startMotion).catch(((err)=>(console.warn("Motion unavailable",err.message))));
}

})()