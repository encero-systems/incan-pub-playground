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
export function encodeTake(take){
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
export function decodeTake(source){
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
export function motionProgram(source){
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
export function motionResources(source){
  return records(source,['Resource']).Resource.map(([path,digest,width,height])=>({path,digest,width,height}))
}
// motion/1 host. The module is shared. Each distinct score owns its memory.
function valid(ok) {
  if (!ok) throw new RangeError("Invalid Pallay Motion program")
}
const integer = (x,lo,hi) => Number.isSafeInteger(x) && x>=lo && x<=hi

export function compile(module,program) {
  const {version,step,duration,loop,spans}=program
  valid(version===1 && integer(step,1,60000) && integer(duration,1,1e7) && integer(loop,-1,duration-1))
  valid(Array.isArray(spans) && integer(spans.length,1,4096))
  const tracks=new Map()
  for (const row of spans) {
    valid(Array.isArray(row) && row.length===7)
    const [key,start,length,stop,first,last,mode]=row
    valid(typeof key==='string' && key.length>0 && [...key].length<=128 &&
          integer(start,-1e7,duration) && integer(length,1,1e7) &&
          integer(stop,start+1,Math.min(start+length,duration)) &&
          integer(first,-1e9,1e9) && integer(last,-1e9,1e9) && integer(mode,0,2))
    if (!tracks.has(key)) tracks.set(key,[])
    tracks.get(key).push(row)
  }
  const {sample,memory}=new WebAssembly.Instance(module).exports
  const end=spans.length*28
  if (end+tracks.size*4>memory.buffer.byteLength) memory.grow(1)
  const data=new DataView(memory.buffer)
  let pos=0,slot=end
  for (const rows of tracks.values()) {
    rows.sort((a,b)=>a[1]-b[1])
    let previous=-Infinity
    for (const row of rows) {
      valid(row[1]>=previous)
      previous=row[3]
      for(const value of [slot,...row.slice(1)]) {
        data.setInt32(pos,value,true)
        pos+=4
      }
    }
    slot+=4
  }
  return tick=>{
    valid(integer(tick,0,duration))
    sample(end,tick)
    const result=Object.create(null)
    let offset=end
    for (const key of tracks.keys()) {
      result[key]=data.getInt32(offset,true)
      offset+=4
    }
    return result
  }
}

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
export function phaseAt(scene,tick){
  return scene.loop>=0&&tick===scene.duration?scene.loop:tick
}

export function mount(root,module,program,gesture=null,drawing=null,alternate=null){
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
    time+=dt
    if(time>=end&&dt>0)time=loop<0?end:rest+(time-rest)%(end-rest)
    age=Math.min(tapEnd,age+dt)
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
  // A document control may also restart the scene it selects.
  if(root.dataset.motionSlot)for(const button of root.ownerDocument.querySelectorAll('button[data-motion-replay]')){
    if(button.dataset.motionReplay===root.dataset.motionSlot)listen(button,'click',()=>command('restart'))
  }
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
