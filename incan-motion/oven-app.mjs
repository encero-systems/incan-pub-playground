import {connect} from './browser-target.mjs';
const plan={"schema":"pallay.browser-plan.v1","name":"IncanOven","semanticContract":"IncanOven","state":[{"name":"menu_open","kind":"flag","initial":false}],"transitions":[{"name":"toggle_menu","payloadKind":"empty","mutations":[{"state":"menu_open","value":{"op":"not","name":"","value":null,"args":[{"op":"state","name":"menu_open","value":null,"args":[],"cases":{}}],"cases":{}}}]},{"name":"close_menu","payloadKind":"empty","mutations":[{"state":"menu_open","value":{"op":"literal","name":"","value":false,"args":[],"cases":{}}}]}],"presentations":[{"node":"site-nav","kind":"appearance","value":{"op":"choose","name":"","value":null,"args":[{"op":"state","name":"menu_open","value":null,"args":[],"cases":{}},{"op":"literal","name":"","value":"is-open","args":[],"cases":{}},{"op":"literal","name":"","value":"","args":[],"cases":{}}],"cases":{}}},{"node":"menu-button","kind":"expanded","value":{"op":"state","name":"menu_open","value":null,"args":[],"cases":{}}}],"events":[{"node":"menu-button","event":"click","transition":"toggle_menu","value":{"op":"literal","name":"","value":null,"args":[],"cases":{}}}],"activities":[]};
const policy={"schema":"incan.browser-mechanisms.v1","attributes":[],"activations":[],"copies":[{"button":"oven-copy","source":"oven-commands","label":"oven-copy-label","icon":"oven-copy-icon","message":"Build commands copied."}],"clipboard":{"status":"oven-copy-status","resetMs":2400,"ready":"Copy","success":"Copied","fallback":"Selected","fallbackMessage":"Clipboard unavailable. Select and copy the commands."},"connectors":[],"connectorStyle":{"minWidth":741,"color":"#b69a60","activeColor":"#fff0b7","size":1.2},"disclosure":{"scope":".masthead","navigation":"site-nav","control":"menu-button","openField":"menu_open","close":"close_menu"},"keys":[]};
connect(plan,policy,document);

const shots = document.querySelectorAll('[data-score]');
const visible = new Set();
function updatePlayback(shot) {
  const playing = visible.has(shot) && !document.hidden;
  if (playing) shot.classList.add('scored');
  shot.style.setProperty('--play', playing ? 'running' : 'paused');
}
const director = new IntersectionObserver(entries => {
  for (const {target, isIntersecting, intersectionRatio} of entries) {
    if (isIntersecting && intersectionRatio >= .35) visible.add(target);
    else visible.delete(target);
    updatePlayback(target);
  }
}, {threshold:[0,.35]});
for (const shot of shots) {
  const art = [...shot.querySelectorAll('img')];
  Promise.allSettled(art.map(image => image.decode())).then(() => director.observe(shot));
}
// The selected state is also a replay control. Changing panels uses the normal CSS entry.
document.addEventListener('click', event => {
  const button = event.target.closest('.switch button[aria-pressed=true]');
  const shot = button?.closest('.sky-switch')?.querySelector('.sky-live>div:not([hidden]) [data-score]');
  if (shot) for (const track of shot.getAnimations({subtree:true})) {
    if (track.animationName?.startsWith('pm-')) track.currentTime = 0;
  }
}, true);
document.addEventListener('visibilitychange', () => shots.forEach(updatePlayback));
