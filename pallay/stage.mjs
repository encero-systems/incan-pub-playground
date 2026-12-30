import {compile,motionProgram} from './motion.mjs'
import {weave} from './weave.mjs'
const $=s=>document.querySelector(s)
const stage=$('.stage'),canvas=$('canvas'),pause=$('#pause')
const reduce=matchMedia('(prefers-reduced-motion: reduce)')
let clocks,renderer,paused=false,frame=0,last=null,elapsed=0,age=1e7,activeDialog=null
let autoplay=false,position=0,held=null,dx=0,dy=0,grip=0
let touch={id:3,s:0},mx=0,my=0,tx=0,ty=0
function request(){
 if(!frame&&!document.hidden&&!activeDialog)frame=requestAnimationFrame(draw)
}
const clamp=v=>Math.max(0,Math.min(1,v))
function chapter(el,value,show){
 el.style.opacity=value
 el.style.translate='0 '+((1-value)*-16)+'px'
 if(el.inert===show){el.inert=!show;el.setAttribute('aria-hidden',String(!show))}
}
function draw(now){
 frame=0
 if(document.hidden||activeDialog)return
 const dt=last===null?0:Math.min(240,now-last)
 const length=Math.max(1,$('#story').offsetHeight-innerHeight)
 let progress=clamp(-$('#story').getBoundingClientRect().top/length)
 const quiet=paused||reduce.matches
 if(!quiet){
   elapsed+=dt;age+=dt
   if(autoplay){
     position=clamp(position+dt/clocks.camera.end)
     progress=position
     scrollTo(0,position*length)
     if(position>=1)autoplay=false
   }
   const decay=1-Math.exp(-dt/120)
   mx+=(tx-mx)*decay;my+=(ty-my)*decay
   grip+=((held?1:0)-grip)*decay
   if(!held){dx*=1-decay;dy*=1-decay}
 }
 const p=reduce.matches||!renderer?Number(progress>=.5):progress
 const camera=clocks?.camera(p*clocks.camera.end)
 const a=camera?.lettering??1-p,b=camera?.caption??p
 $('.timeline').value=progress*1000
 $('.timeline').hidden=!renderer||reduce.matches
 stage.classList.toggle('screening',autoplay)
 if(!held)stage.style.setProperty('--progress',progress*100+'%')
 $('.pluck').disabled=reduce.matches||!renderer
 stage.classList.toggle('wide-target',!!renderer&&a===0&&b===0)
 $('.shade').style.opacity=(1-(camera?.center??0)*.95)*(1-.88*b)
 chapter($('.intro'),a,a>.1)
 chapter($('.second'),b,b>.1)
 $('.line').style.setProperty('--distance',progress*100+'%')
 $('.scroll').href=progress>.86?'#story':'#reveal'
 $('.prompt').textContent=progress>.86?'Back to the weave':'Scroll to unweave'
 if(renderer&&clocks){
    const light=clocks.light(reduce.matches?clocks.light.end:elapsed)
    renderer.paint({...camera,...light,...clocks.pluck(age),mx,my,touch,dx,dy,grip})
    stage.classList.add('ready')
 }
 last=now
 if(!quiet&&renderer)request()
}
function resize(){
 const w=stage.clientWidth,h=stage.clientHeight
 const ratio=Math.min(devicePixelRatio,2,Math.sqrt(2950000/(w*h)))
 const width=Math.round(w*ratio),height=Math.round(h*ratio)
 if(canvas.width!==width||canvas.height!==height){canvas.width=width;canvas.height=height}
 request()
}
function playback(){
 const play=paused?'Play motion':'Pause motion'
 pause.title=play;pause.setAttribute('aria-label',play)
 pause.querySelector('path').setAttribute('d',paused?'M6 4L20 12L6 20Z':'M6 4h4v16H6zM14 4h4v16h-4z')
 pause.hidden=reduce.matches||!renderer
 last=null;request()
}
pause.onclick=()=>{paused=!paused;playback()}
function play(){
 if(reduce.matches||!renderer){scrollTo(0,document.documentElement.scrollHeight);return}
 paused=false;position=0;autoplay=true;age=1e7;elapsed=2700;playback()
}
function interrupt(){autoplay=false;stage.classList.remove('screening')}
for(const type of ['wheel','touchstart','keydown'])addEventListener(type,e=>{
 if(!e.target.closest?.('#pause, #pause *')&&e.key!=='Tab')interrupt()
},{passive:true})
$('.replay').onclick=play
$('.timeline').oninput=e=>{
 interrupt();scrollTo(0,Number(e.target.value)/1000*($('#story').offsetHeight-innerHeight))
}
function pulse(event){
 if(reduce.matches||!renderer)return
 if(paused){paused=false;playback()}
 const box=canvas.getBoundingClientRect()
 touch=event.type==='pointerdown'?renderer.touch((event.clientX-box.x)/box.width,(event.clientY-box.y)/box.height):{id:3,s:0}
 age=0;stage.classList.add('touched');request()
}
const surface=$('.pluck')
surface.onpointerdown=e=>{
 if(held||reduce.matches)return
 pulse(e);held={id:e.pointerId,x:e.clientX,y:e.clientY}
 surface.setPointerCapture(e.pointerId)
}
surface.onpointermove=e=>{
 if(!held||e.pointerId!==held.id)return
 dx=Math.tanh((e.clientX-held.x)/135);dy=Math.tanh((e.clientY-held.y)/135)
}
surface.onlostpointercapture=()=>{held=null}
surface.onclick=e=>{if(!e.detail)pulse(e)}
stage.addEventListener('pointermove',event=>{
 if(event.pointerType==='touch'||paused||reduce.matches)return
 tx=event.clientX/innerWidth*2-1;ty=event.clientY/innerHeight*2-1
})
stage.addEventListener('pointerleave',()=>{tx=ty=0})
for(const el of document.querySelectorAll('a[href^="#"]')){
 el.onclick=e=>{
   e.preventDefault()
   if(el.classList.contains('play')){play();return}
   interrupt()
   const forward=el.hash==='#reveal'
   scrollTo({top:forward?document.documentElement.scrollHeight:0,behavior:reduce.matches?'instant':'smooth'})
   if(!e.detail){
     const goal=forward?$('.second .primary'):$('.intro .primary')
     const focus=()=>{if(!goal.closest('[inert]'))goal.focus({preventScroll:true})}
     addEventListener('scrollend',focus,{once:true})
   }
 }
}
addEventListener('resize',resize)
addEventListener('scroll',request,{passive:true})
document.addEventListener('visibilitychange',()=>{last=null;request()})
reduce.addEventListener('change',()=>{interrupt();held=null;grip=dx=dy=0;playback()})
for(const button of document.querySelectorAll('[data-show]')){
 button.onclick=()=>{
   if(activeDialog)activeDialog.close()
   const d=document.getElementById(button.dataset.show)
   activeDialog=d
   d.showModal()
   d.onclose=()=>{if(activeDialog===d){activeDialog=null;last=null;request()}}
 }
}
for(const dlg of document.querySelectorAll('dialog')){
 dlg.querySelector('.close').onclick=()=>dlg.close()
 dlg.addEventListener('click',e=>{
    const r=dlg.getBoundingClientRect()
    if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dlg.close()
 })
}
const allow=$('#permission')
function update(){
 const ok=allow.checked
 for(const line of [$('#preview'),$('#answer')])line.textContent=line.dataset[String(ok)]
 $('#export').disabled=!ok
 $('output').textContent=''
}
allow.onchange=update
$('#export').onclick=()=>{if(allow.checked)$('output').textContent=$('output').dataset.true}
update()
async function load(path){
 const r=await fetch(path)
 if(!r.ok)throw Error(path)
 return r
}
async function start(){
 const kernel=await WebAssembly.compile(await (await load('motion.wasm')).arrayBuffer())
 async function clock(file){
   const spec=motionProgram(await (await load(file+'.comic')).text()).scene
   const sample=compile(kernel,spec)
   const {duration,step,loop}=spec
   function at(ms){
     let tick=ms/step
     if(tick>duration)tick=loop<0?duration:loop+(tick-loop)%(duration-loop)
     const base=Math.floor(tick),a=sample(base),b=sample(Math.min(duration,base+1))
     for(const key of Object.keys(a))a[key]=(a[key]+(b[key]-a[key])*(tick-base))/1000
     return a
   }
   at.end=duration*step
   return at
 }
 const [camera,light,pluck]=await Promise.all(['camera','light','pluck'].map(clock))
 clocks={camera,light,pluck}
 renderer=weave(canvas,stage.dataset.palette.split(' '),stage.dataset.loom.split(' ').map(Number))
 canvas.addEventListener('webglcontextlost',event=>{
   event.preventDefault();renderer=null;stage.classList.remove('ready');playback()
 })
 canvas.addEventListener('webglcontextrestored',()=>location.reload())
 resize();playback()
}
resize();playback()
start().catch(e=>{console.warn('Using the vector edition',e);playback()})

