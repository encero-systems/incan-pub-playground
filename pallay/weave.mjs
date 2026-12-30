// A depth-tested textile surface. The host supplies resolved Motion values only.
const vert=`#version 300 es
precision highp float;
in vec2 uv;
uniform vec2 res, center, look, axis;
uniform float angle, pitch, scale, slack, breath, seat, hit, along, wave, lift;
uniform float extent,lane, signZ,spacing,radius,draw;
uniform float loosen, orbit, spin, drift, arrival, fray, seed, threads, grip;
uniform vec2 drag;
flat out float fiberID;
out float openness;
out vec2 st;
out float relief, speed;
void main(){
 float s=uv.x+draw*signZ*(.55+lane/spacing)*61., t=uv.y;
 float c=cos(3.14159265*s/spacing)*signZ*(1.-smoothstep(spacing*1.22,spacing*1.78,abs(s)));
 float j=float(gl_InstanceID)+threads;
 fiberID=j;
 float rnd=fract(j*.618033989+seed*.271);
 float strand=rnd*2.-1.;
 float ph=j*2.399963+seed;
 float visit=abs(s-along);
 float ripple=exp(-pow(abs(visit-wave*370.)/88.,2.));
 float local=hit*(fray*(.48+.52*ripple)+grip)*exp(-pow(visit/228.,2.));
 float flutter=sin(drift+ph+s*.012);

 float freeFlight=smoothstep(.025,.39,orbit);
 float pin=c*c;
 float tensionLimit=mix(1.-pin*.84,1.,freeFlight);
 float pullLimit=mix(.19-.16*pin,1.,freeFlight);
 float opening=clamp(loosen+.68*arrival+local,0.,1.);
 float open=opening*mix(.44-.21*pin,1.,freeFlight);
 openness=mix(.85,1.,freeFlight)*opening;
 // Fade each filament into the yarn by narrowing its mesh, with no abrupt cutoff.
 float threshold=.15*fract(j*.387+seed*.79);
 float plyWidth=smoothstep(threshold,threshold+.12,openness);
 if(fract(.75487766*j)>=.73&&abs(strand)>=.854)plyWidth=1.;

 float tooth=t;
 if(j>0.)t=strand;
 float h=pow(max(0.,1.-t*t),.55);
 float bump=exp(-pow(abs((s-along)/85.),2.));
 float kick=hit*lift*bump*tensionLimit;
 float z=c*(21.+draw*17.)+h*13.+kick*19.;
 float pinch=1.-.06*c*c*c*c;
 float curl=slack*(9.*sin(.016*s+lane*.004+breath*.8)+seat*6.+5.*breath);
 float offset=lane+t*radius*pinch+curl+kick*9.;
 float fan=sin(s*.012+ph+drift)*.42+sin(s*.004-ph+drift)*.55;
 if(j>0.){
    float hair=step(.73,fract(.75487766*j));
    float loose=hair*(2.+4.*sin(1.7*ph))*sin(s*.013+ph+drift);
    offset+=loose+open*(strand*39.+fan*51.);
    offset+=tooth*mix(.45,1.34,open)*(1.-hair*.66)*plyWidth;
    z+=1.+loose+open*(38.*flutter+strand*40.);
    s+=open*28.*sin(ph+drift)*freeFlight;
 }else{
    offset-=t*radius*pinch*open;
    z-=open*16.;
 }

 float bed=c*(21.+draw*17.)+h*13.;
 float limit=mix(12.,4.,pin);
 float seated=bed+limit*tanh((z-bed)/limit)+10.*c*(1.-c*c);
 if(j>0.){
    float width=max(1.,radius*pinch*(1.-open));
    float lateral=(offset-lane-curl-kick*9.)/width;
    float crown=13.*pow(max(0.,1.-lateral*lateral),.55);
    float base=c*(21.+draw*17.)+crown;
    float surface=base+limit*tanh((kick*19.-16.*open)/limit)+10.*c*(1.-c*c);
    seated=max(seated,surface+1.25+.8*strand);
 }
 z=mix(seated,z,freeFlight);
 // Extend both tails outside the macro framing. Keep the final mark at its true length.
 float tail=max(abs(s)-1.4*spacing,0.);
 s+=sign(s)*tail*tail*.009*slack*(1.-smoothstep(.0,.48,draw));

 vec2 p=axis*s+vec2(-axis.y,axis.x)*offset;

 float turn=seed*1.04719755+spin+(uv.x/extent)*1.96;
 float ring=222.+(uv.x/extent)*122.;
 float taper=smoothstep(0.,179.,extent-abs(uv.x));
 float velvet=(strand*27.+fan*2.7+flutter*1.4)*taper;
 float filament=tooth*(1.08+.54*taper)*smoothstep(0.,46.,extent-abs(uv.x));
 vec2 arc=vec2(cos(turn),sin(turn))*(ring+velvet+filament);
 p=mix(p,arc,orbit);
 z=mix(z,19.*sin(turn*2.+drift)+strand*4.*taper,orbit);

 p-=look*(1.-orbit);
 float theta=angle+.00015*length(p)*slack;
 vec2 xy=mat2(cos(theta),sin(theta),-sin(theta),cos(theta))*p;
 xy+=drag*hit*pullLimit*exp(-pow(abs((s-along)/162.),2.));
 float height=z*cos(pitch)+xy.y*sin(pitch);
 xy.y=xy.y*cos(pitch)-z*sin(pitch);
 float lens=1./(1.-height*.00089*slack);
 vec2 screen=center+scale*xy*lens;
 gl_Position=vec4((screen/res*2.-1.)*vec2(1.,-1.),mix(-height/1100.,(2.5-seed)*.29-clamp(height/850.,-1.,1.)*.13,smoothstep(.0,.17,orbit)),1.);
 st=uv;
 relief=c;
 speed=kick;
}`
const frag=`#version 300 es
precision highp float;
in vec2 st;
in float relief, speed;
flat in float fiberID;
in float openness;
uniform float surge,sweep,drift,orbit;
uniform vec3 dye;
uniform float glint, ignite, luster, focus, hero, along, wave, energy, hit, seed, scale,extent;
out vec4 outColor;
float hash(vec2 p){
 vec3 a=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973));
 a+=dot(a,a.yzx+33.33);
 return fract((a.x+a.y)*a.z);
}
float noise(vec2 p){
 vec2 i=floor(p),f=fract(p);
 f=f*f*(3.-2.*f);
 return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);
}
float sq(float x){return x*x;}
void main(){
 float s=st.x,t=st.y;
 float edge=abs(t);
 float moving=exp(-sq((s*.0038-sweep-.23*sin(seed+fiberID))/.19));
 if(fiberID>0.){
   float comb=fract(fiberID*.618033989+seed*.271);
   float lum=.55+.47*comb+.37*sin(.013*s+drift+2.4*fiberID);
   float shine=pow(max(0.,cos(s*.021+fiberID*2.39+drift)),9.);
   float flight=hit*energy*exp(-sq((abs(s-along)-wave*370.)/70.));
   float sparkle=shine*.78+moving*.83+flight*1.44;
   float hair=step(.73,fract(.75487766*fiberID));
   float presence=mix(.88,1.,smoothstep(.0,.45,openness));
   vec3 tint=pow(dye,vec3(1.28))*lum;
   tint+=mix(dye,vec3(1.),.43)*(sparkle+.34*(1.-edge));
   tint*=mix(1.,.77,hair)*(1.-.42*edge*edge);

   float tip=extent-abs(s);
   if(tip<orbit*(3.+comb*13.))discard;
   tint*=mix(1.,(.29+.71*smoothstep(0.,108.,tip))*(1.-.35*pow(abs(comb*2.-1.),3.)),orbit);

   outColor=vec4(tint*presence,1.);
   return;
 }
 if(openness>.96&&orbit>.2)discard;
 float v=s+seed*87.;
 float roll=1.-smoothstep(.76,1.,edge);
 float rim=1.-smoothstep(.92,1.,edge);
 float end=extent-abs(s);
 float fringe=noise(vec2(v*1.1,t*6.));
 float cap=13.*(1.-sqrt(max(0.,1.-sq(clamp((edge-.56)/.44,0.,1.)))));
 if(end<cap+2.*fringe||edge>.984+.016*fringe)discard;
 float contact=1.-smoothstep(-.986,-.29,relief);
 float back=clamp((1.-focus)*(1.-hero)*.84,0.,1.);
 // Bias-cut yarn bundles with a diagonal twill, spun from distinct filaments.
 vec2 q=vec2(v*.048,t*4.2);
 q.y+=.122*sin(.9*q.x+seed)+.062*sin(2.4*q.x+2.*q.y)+.2*noise(q);
 q.x+=.105*t*t+.032*sin(4.*q.y);
 vec2 warp=vec2(q.x+q.y,q.y-q.x);
 vec2 cell=floor(warp);
 vec2 f=fract(warp);
 bool odd=mod(cell.x+cell.y,2.)<1.;
 float u=odd?f.x:f.y;
 float a=odd?f.y:f.x;
 float id=hash(cell);
 float side=(u-.5)*2.;
 float curvature=sqrt(max(0.,1.-side*side));
 float plait=.33+.45*curvature+.095*sin(3.14159*a)+.23*id;
 float shine=exp(-sq((u-.34-.13*a)*5.))*sin(a*3.14159);
 float fiber=(odd?warp.x:warp.y)*13.+.43*sin(a*3.14)+id*2.;
 float comb=noise(vec2(fiber,a*2.));
 float floss=noise(vec2(q.x*.74,t*117.+4.*sin(v*.07)+2.*comb));
 float hair=sin(fiber*6.283+.76*comb)*.095;
 float micro=hash(floor(vec2(v*7.,t*190.)));
 float clear=smoothstep(.52,3.8,scale)*(1.-back*.91);
 float spec=(comb-.5)*.57+hair+(micro-.5)*.11+(floss-.5)*.71;
 float tuft=mix(.88,plait+shine*.17,smoothstep(.16,1.1,scale)*(1.-back*.45));
 tuft+=spec*clear;
 float crown=sqrt(max(0.,1.-edge*edge));
 float shade=.17+.7*crown+.19*roll-.28*t;
 float silk=exp(-sq((t+.32+.1*sin(v*.05))/.27));
 float key=exp(-sq((s*.005-glint)/.48));
 float light=exp(-sq((abs(s-along)-wave*460.)/54.))*energy*hit;
 float illumination=(.64+.39*ignite+.085*luster)*mix(.97,1.,hero);
 vec3 col=pow(dye,vec3(1.37))*tuft*shade*illumination;
 col+=mix(dye*dye,vec3(1.,.89,.59),.22)*(silk*.28+shine*.09)*tuft;
 col*=1.+.08*key;
 col+=mix(dye,vec3(1.),.43)*pow(max(0.,tuft-.59),3.)*(.28+key*.9+light*1.8);
 col=col*(1.+light*.83+speed*.32)+dye*key*.085;
 col*=mix(1.,.085,pow(contact,1.26))*(.36+.64*rim);
 col*=1.-.49*back;
 col=col/(.93+.26*max(col-.56,0.));
 col*=.81+.19*smoothstep(0.,12.,end);
 col+=mix(dye,vec3(1.),.25)*(.55*surge+.24*moving)*silk;
 col*=1.-.7*openness;
 outColor=vec4(col,1.);
}`
export function weave(canvas,palette,[spacing,extent,radius]){
 const gl=canvas.getContext('webgl2',{alpha:false,antialias:false,preserveDrawingBuffer:false,powerPreference:'low-power'})
 if(!gl)throw Error('WebGL2 unavailable')
 const pipe=gl.createProgram()
 for(const [kind,source] of [[gl.VERTEX_SHADER,vert],[gl.FRAGMENT_SHADER,frag]]){
  const shader=gl.createShader(kind)
  gl.shaderSource(shader,source);gl.compileShader(shader)
  if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(shader))
  gl.attachShader(pipe,shader);gl.deleteShader(shader)
 }
 gl.linkProgram(pipe)
 if(!gl.getProgramParameter(pipe,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(pipe))
 gl.useProgram(pipe)
 const names=new Map()
 const loc=name=>{
   if(!names.has(name))names.set(name,gl.getUniformLocation(pipe,name))
   return names.get(name)
 }
 const float=(name,value)=>gl.uniform1f(loc(name),value)
 const vec=(name,x,y)=>gl.uniform2f(loc(name),x,y)
 const mesh=[],idx=[]
 const nx=160,ny=14
 for(let x=0;x<=nx;x++)for(let y=0;y<=ny;y++){
   mesh.push((x/nx-.5)*extent*2,y/ny*2-1)
   if(x&&y){
     const n=x*(ny+1)+y
     idx.push(n,n-1,n-ny-2,n,n-ny-2,n-ny-1)
   }
 }
 const offset=idx.length
 const startMesh=mesh.length/2
 for(let x=0;x<=96;x++){
   const k=startMesh+x*2
   mesh.push((x/96-.5)*extent*2,-1,(x/96-.5)*extent*2,1)
   if(x)idx.push(k-2,k-1,k,k,k-1,k+1)
 }
 function buffer(target,arr){
    gl.bindBuffer(target,gl.createBuffer());gl.bufferData(target,arr,gl.STATIC_DRAW)
 }
 buffer(gl.ARRAY_BUFFER,new Float32Array(mesh))
 buffer(gl.ELEMENT_ARRAY_BUFFER,new Uint16Array(idx))
 const id=gl.getAttribLocation(pipe,'uv')
 gl.enableVertexAttribArray(id);gl.vertexAttribPointer(id,2,gl.FLOAT,false,0,0)
 gl.enable(gl.DEPTH_TEST)
 gl.clearColor(.012,.012,.014,1)
 const colors=palette.map(hex=>[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255))
 const finish=scatter(gl)
 let projection
 function touch(x,y){
    if(!projection)return {id:3,s:0}
    const {w,h,cx,cy,angle,zoom,tx,ty,stride,pose}=projection
    const a=(x*w-cx)/zoom,b=(y*h-cy)/zoom
    const u=a*Math.cos(angle)+b*Math.sin(angle)+tx,v=b*Math.cos(angle)-a*Math.sin(angle)+ty
    if(pose.orbit>.1){
      let nearest={id:3,s:0,d:Infinity}
      for(let id=0;id<6;id++)for(let i=-48;i<=48;i++){
        const s=i*extent/48,side=id%3-1,spin=id*Math.PI/3+pose.spin+(s/extent)*1.96
        const radius=222.+(s/extent)*122.
        const x0=id<3?s:side*stride,y0=id<3?side*stride:s
        const pu=x0-tx+(radius*Math.cos(spin)-x0+tx)*pose.orbit
        const pv=y0-ty+(radius*Math.sin(spin)-y0+ty)*pose.orbit
        const d=Math.hypot(u-tx-pu,v-ty-pv)
        if(d<nearest.d)nearest={id,s,d}
      }
      return nearest
    }
    const points=Array.from({length:6},(_,i)=>{
      const s=i<3?u:v,t=i<3?v:u,delta=Math.abs(t-stride*(i%3-1))
      const z= Math.cos(Math.PI*s/stride)*(i%2===0?1:-1)
      return {id:i,s,dist:Math.max(delta-radius,0)+Math.max(0,Math.abs(s)-extent)-z*4}
    })
    return points.sort((a,b)=>a.dist-b.dist)[0]
 }
 function paint(r){
    const w=canvas.width,h=canvas.height,vertical=w/h<1.06
    const p=r.pull,full=Math.min(w*(vertical?.84:.485),h*(vertical?.475:.79))
    const start=Math.min(w*(vertical?1.13:.78),h*(vertical?.64:1.04))
    const zoom=(start/308*Math.pow((full/1000)/(start/308),p))*(1-r.orbit)+r.orbit*Math.min(w,h)/854
    const cx=w*(vertical?.515:.735)-r.center*w*(vertical?.015:.235),cy=h*(vertical?.312:.515)+r.center*h*(vertical?.188:0)
    const angle=Math.PI/4+r.roll+r.sway*.014+r.mx*.027
    const tx=-spacing*(1-p)+r.mx*13,ty=(86+14*r.sway+22*r.settle)*(1-p)+r.my*11
    const stride=spacing*(1.+.22*r.spread)
    projection={w,h,cx,cy,angle,zoom,tx,ty,stride,pose:r}
    gl.useProgram(pipe)
    gl.viewport(0,0,w,h);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT)
    vec('drag',r.dx*175,r.dy*175)
    vec('res',w,h);vec('center',cx,cy);vec('look',tx,ty)
    for(const [name,value] of Object.entries({angle,spacing:stride,draw:r.draw,extent,radius,scale:zoom,pitch:r.tilt+r.my*.067+.24*r.orbit,
      loosen:r.loosen,orbit:r.orbit,spin:r.spin,drift:r.drift,arrival:r.arrival,fray:r.fray,grip:r.grip,
      surge:r.lock,sweep:r.sweep,
      slack:r.tension,breath:r.sway,seat:r.settle,glint:r.glint,ignite:r.ignite,luster:r.luster,
      focus:r.focus,along:r.touch.s,wave:r.wave,lift:r.lift,energy:r.energy}))float(name,value)
    for(let i=0;i<6;i++){
      vec('axis',i<3?1:0,i<3?0:1)
      float('lane',(i<3?i-1:4-i)*stride)
      float('signZ',i%2===0?1:-1)
      float('hero',i===3?1:0);float('seed',i)
      float('hit',i===r.touch.id?1:0)
      gl.uniform3fv(loc('dye'),colors[i])
      float('threads',0)
      gl.drawElements(gl.TRIANGLES,offset,gl.UNSIGNED_SHORT,0)
      float('threads',1)
      gl.drawElementsInstanced(gl.TRIANGLES,idx.length-offset,gl.UNSIGNED_SHORT,offset*2,73)
    }
    finish(w,h,r)
 }
 return {paint,touch}
}

// Scattered light from the actual moving yarn, sampled at one sixth resolution.
function scatter(gl){
 const v=`#version 300 es
 out vec2 tex;
 void main(){
   tex=vec2(gl_VertexID==1?2.:0.,gl_VertexID==2?2.:0.);
   gl_Position=vec4(tex*2.-1.,0.,1.);
 }`
 const f=`#version 300 es
 precision highp float;
 in vec2 tex;
 uniform sampler2D ink;
 uniform vec2 stepSize;
 uniform float mixLight;
 uniform bool horizontal;
 out vec4 paint;
 vec3 light(vec2 uv){
    vec3 c=texture(ink,uv).rgb;
    if(horizontal)c*=smoothstep(.2,.93,max(c.r,max(c.g,c.b)));
    return c;
 }
 void main(){
    vec3 sum=light(tex)*.18;
    for(int k=1;k<=5;k++){
       float u=float(k);
       vec2 at=stepSize*(1.15*u+.27*u*u);
       sum+=(light(tex+at)+light(tex-at))*.165*exp(-u*u*.082);
    }
    paint=vec4(sum*mixLight,1.);
 }`
 const dustV=`#version 300 es
 precision highp float;
 uniform float phase, amount, spin, light;
 uniform vec2 size;
 out vec3 tint;
 float hash(float x){return fract(sin(x*13.142)*3164.24);}
 void main(){
   float k=float(gl_VertexID)+1.;
   float a=hash(k)*6.283+spin*(.7+.3*hash(k+8.))+cos(phase+k)*.08;
   float z=hash(k+17.);
   float radius=.14+hash(k+4.)*.88;
   vec2 polar=vec2(cos(a),sin(a))*radius;
   vec2 at=polar*min(size.x,size.y)/size;
   vec2 still=vec2(hash(k+12.),hash(k+48.))*2.-1.+vec2(.055*sin(phase+k),.052*cos(phase+k));
   vec2 p=mix(still,at,amount);
   float lum=pow(.5+.5*sin(phase*2.+k*8.),3.);
   float bokeh=step(.95,z);
   gl_PointSize=(1.9+z*4.1+15.*bokeh)*min(size.x,size.y)/900.;
   gl_Position=vec4(p,0.,1.);
   tint=mix(vec3(1.,.51,.19),vec3(.39,.75,.98),step(.74,hash(k+81.)));
   tint*=(.12+lum)*(.34+.65*amount+.5*light)*(1.-.86*bokeh);
   tint*=mix(smoothstep(-.4,.48,p.x),1.,amount);
 }`
 const dustF=`#version 300 es
 precision highp float;
 in vec3 tint;
 out vec4 paint;
 void main(){
   float d=length(gl_PointCoord-.5)*2.;
   paint=vec4(tint*(exp(-d*d*5.)+.14*(1.-smoothstep(.65,1.,d))),1.);
 }`
 function program(view,shade){
    const p=gl.createProgram()
    for(const [kind,text] of [[gl.VERTEX_SHADER,view],[gl.FRAGMENT_SHADER,shade]]){
      const s=gl.createShader(kind)
      gl.shaderSource(s,text);gl.compileShader(s)
      if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s))
      gl.attachShader(p,s);gl.deleteShader(s)
    }
    gl.linkProgram(p)
    if(!gl.getProgramParameter(p,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(p))
    return p
 }
 const bloom=program(v,f),dust=program(dustV,dustF)
 let w=0,h=0
 const passes=[0,1].map(()=>{
    const image=gl.createTexture(),buffer=gl.createFramebuffer()
    gl.bindTexture(gl.TEXTURE_2D,image)
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE)
    return {image,buffer}
 })
 return (width,height,pose)=>{
    if(w!==Math.ceil(width/6)||h!==Math.ceil(height/6)){
      w=Math.ceil(width/6);h=Math.ceil(height/6)
      for(const {image,buffer} of passes){
        gl.bindTexture(gl.TEXTURE_2D,image)
        gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA8,w,h,0,gl.RGBA,gl.UNSIGNED_BYTE,null)
        gl.bindFramebuffer(gl.FRAMEBUFFER,buffer)
        gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,image,0)
      }
    }
    gl.disable(gl.DEPTH_TEST)
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER,null)
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER,passes[0].buffer)
    gl.blitFramebuffer(0,0,width,height,0,0,w,h,gl.COLOR_BUFFER_BIT,gl.LINEAR)
    gl.useProgram(bloom)
    gl.bindFramebuffer(gl.FRAMEBUFFER,passes[1].buffer)
    gl.bindTexture(gl.TEXTURE_2D,passes[0].image)
    gl.viewport(0,0,w,h)
    gl.uniform2f(gl.getUniformLocation(bloom,'stepSize'),1/w,0)
    gl.uniform1i(gl.getUniformLocation(bloom,'horizontal'),1)
    gl.uniform1f(gl.getUniformLocation(bloom,'mixLight'),1)
    gl.drawArrays(gl.TRIANGLES,0,3)
    gl.bindFramebuffer(gl.FRAMEBUFFER,null)
    gl.viewport(0,0,width,height)
    gl.bindTexture(gl.TEXTURE_2D,passes[1].image)
    gl.uniform2f(gl.getUniformLocation(bloom,'stepSize'),0,1/h)
    gl.uniform1i(gl.getUniformLocation(bloom,'horizontal'),0)
    gl.uniform1f(gl.getUniformLocation(bloom,'mixLight'),.14+.59*pose.orbit+.44*pose.energy+.55*pose.lock+.25*pose.arrival)
    gl.enable(gl.BLEND);gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_COLOR)
    gl.drawArrays(gl.TRIANGLES,0,3)
    gl.useProgram(dust)
    gl.uniform2f(gl.getUniformLocation(dust,'size'),width,height)
    for(const [name,value] of Object.entries({phase:pose.drift,spin:pose.spin,amount:pose.orbit,light:pose.lock+pose.energy})){
       gl.uniform1f(gl.getUniformLocation(dust,name),value)
    }
    gl.drawArrays(gl.POINTS,0,520)
    gl.disable(gl.BLEND);gl.enable(gl.DEPTH_TEST)
 }
}
