(()=>{
'use strict';
const $=id=>document.getElementById(id);
const data=window.bookData;
const workspace=$('workspace'),scroller=$('scroll'),menu=$('outline'),book=$('book');
const mast=$('mast'),mastContent=$('mastContent'),readingProgress=$('readingProgress');
let mastScrollAnchor=0;
const parts=data.parts;
const chapterCache=new Map();
let pendingChapter=null,navigationVersion=0,displayedHash='';
const media=matchMedia('(max-width:780px)');
const key='probability-book-responsive-cn-2e-v1';
let prefs={};try{prefs=JSON.parse(localStorage.getItem(key))||{}}catch{}
let active=null, selectedToc=-1, pinnedToc=null, scrollFrame=0,saveTimer=0,layoutFrame=0;
let tocPositions=[];
let base=Number(prefs.size)||(media.matches?17:18);
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
function applySize(){
 base=clamp(base,15,26);document.documentElement.style.setProperty('--body-size',base+'px');
 $('smaller').disabled=base<=15;$('larger').disabled=base>=26;
}
applySize();
const entries=data.toc.concat([{page:456,title:'后折页',level:1},{page:457,title:'封底',level:1}]);
const parents=[],stack=[];
entries.forEach((t,i)=>{stack.length=t.level-1;parents[i]=stack.length?stack.at(-1):t.page<16?'front':null;stack.push(i)});
function idOf(i){return i<data.toc.length?'toc-'+i:'extra-'+i}
function indexOfId(id){const m=/^(?:toc|extra)-(\d+)$/.exec(id);return m?Number(m[1]):-1}
function title(t){return t.replace(/\u3000/g,' ').replace(/^第(\d+)章/,'第 $1 章')}
function canonicalId(id){
 return (id||'').replace(/^page[=-](\d+)$/,(_,n)=>'passage-'+Number(n));
}
function isNavTarget(id){
 const m=/^(toc|extra|passage)-(\d+)$/.exec(id);
 if(!m)return false;
 const n=Number(m[2]);
 return m[1]==='passage'?(n>=1&&n<=parts.at(-1).end):n>=0&&n<entries.length&&idOf(n)===id;
}
function byPassage(n){return parts.find(part=>part.start<=n&&n<=part.end)}
function getHash(){
 const raw=location.hash.slice(1),id=canonicalId(raw);
 if(!isNavTarget(id))return '';
 if(raw!==id){try{history.replaceState(null,'','#'+id)}catch{}}
 return id;
}
function fold(s){return s.normalize('NFKC').toLowerCase().replace(/\s/g,'')}
function expand(i,show){
 const children=$('children-'+i),row=$('nav-'+i);
 if(!children||!row)return;
 children.hidden=!show;
 for(const b of row.querySelectorAll('button[aria-expanded]'))b.setAttribute('aria-expanded',String(show));
}
function renderOutline(menu, entries, parents) {
  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  }
  const root = document.createDocumentFragment();
  const containers = new Map([[null, root]]);
  const branches = new Set(parents);
  let lastGroup;
  for (const index of ['front', ...entries.keys()]) {
    const front = index === 'front';
    const heading = front ? '书前页' : title(entries[index].title);
    const numbered = /^(第 \d+ 章|\d+(?:\.\d+)+)\s+(.+)$/.exec(heading);
    const parent = front ? null : parents[index];
    if (parent === null) {
      const group = front ? 'front' : numbered ? 'chapters' : 'back';
      if (lastGroup && lastGroup !== group) root.append(element('hr', 'toc-rule'));
      lastGroup = group;
    }

    const item = element('div', 'toc-item');
    const row = element('div', 'toc-row');
    row.id = 'nav-' + index;
    const link = front ? element('button', 'front-toggle') : element('a');
    if (front) link.type = 'button';
    else link.setAttribute('href', '#' + idOf(index));
    if (numbered) link.append(element('span', 'toc-label', numbered[1]));
    link.append(element('span', 'toc-title', numbered ? numbered[2] : heading));
    row.append(link);
    item.append(row);
    containers.get(parent).append(item);

    if (branches.has(index)) {
      const children = element('div', 'toc-sub');
      children.id = 'children-' + index;
      children.hidden = true;
      containers.set(index, children);
      const toggle = element('button', 'toc-toggle');
      toggle.type = 'button';
      toggle.title = '展开或收起' + heading;
      toggle.setAttribute('aria-label', toggle.title);
      toggle.innerHTML = '<svg class="ico" aria-hidden="true"><use href="#ui-right"/></svg>';
      row.append(toggle);
      for (const button of row.querySelectorAll('button')) {
        button.setAttribute('aria-expanded', 'false');
        button.setAttribute('aria-controls', children.id);
      }
      item.append(children);
    }
  }
  menu.replaceChildren(root);
}

renderOutline(menu,entries,parents);
document.querySelector('.brand').setAttribute('href','#toc-0');
menu.addEventListener('click',e=>{
 const toggle=e.target.closest('button[aria-controls]');
 if(toggle){const child=$(toggle.getAttribute('aria-controls'));expand(child.id.slice(9),child.hidden);updateNav(selectedToc)}
});
function showSidebar(show){
 if(media.matches){
  workspace.classList.toggle('drawer-open',show);$('scrim').hidden=!show;
  if(show)$('closeDrawer').focus({preventScroll:true});
 }else{workspace.classList.toggle('sidebar-closed',!show);saveSoon()}
 $('openDrawer').setAttribute('aria-expanded',String(show));
}
function closeMobile(){
 workspace.classList.remove('drawer-open');$('scrim').hidden=true;
 $('openDrawer').setAttribute('aria-expanded',String(!media.matches&&!workspace.classList.contains('sidebar-closed')));
}
if(prefs.sidebar===false)workspace.classList.add('sidebar-closed');
$('openDrawer').onclick=()=>showSidebar(true);
$('closeDrawer').onclick=()=>{showSidebar(false);$('openDrawer').focus({preventScroll:true})};
$('scrim').onclick=closeMobile;media.addEventListener('change',closeMobile);closeMobile();
const monitor=new ResizeObserver(()=>{if(!layoutFrame)layoutFrame=requestAnimationFrame(()=>{layoutFrame=0;measure();update()})});
function measure(){
 if(!active)return;
 const stageTop=scroller.getBoundingClientRect().top;
 const yFor=node=>Math.max(0,scroller.scrollTop+node.getBoundingClientRect().top-stageTop);
 tocPositions=Array.from(active.querySelectorAll('[id^="toc-"],[id^="extra-"]'),a=>({n:indexOfId(a.id),y:yFor(a)})).sort((a,b)=>a.y-b.y||a.n-b.n);
}
function latest(list,pos){
 let low=0,high=list.length;
 while(low<high){const m=(low+high)>>1;if(list[m].y<=pos)low=m+1;else high=m}
 return list[Math.max(0,low-1)]?.n;
}
function updateNav(i){
 if(i==null||i<0)return;
 for(const r of menu.querySelectorAll('.here,.within')){r.classList.remove('here','within');r.firstElementChild.removeAttribute('aria-current')}
 const r=$('nav-'+i);
 r.classList.add('here');r.firstElementChild.setAttribute('aria-current','location');
 for(let p=parents[i];p!=null;p=parents[p]){
  const a=$('nav-'+p);a.classList.add($('children-'+p)?.hidden?'here':'within');
 }
 const root=active?.dataset.title||'';const heading=title(entries[i].title);const crumb=$('crumb');crumb.replaceChildren();
 if(root&&root!==heading){const prefix=document.createElement('span');prefix.className='first';prefix.textContent=root;const sep=document.createElement('span');sep.className='sep';sep.textContent='/';crumb.append(prefix,sep)}
 const last=document.createElement('span');last.textContent=heading;crumb.append(last);selectedToc=i;
}
function setMastCompact(compact){
 if(compact&&mastContent.contains(document.activeElement))scroller.focus({preventScroll:true});
 mast.classList.toggle('compact',compact);
 mastContent.inert=compact;
 readingProgress.hidden=!compact;
}
function updateMast(){
 const range=Math.max(0,scroller.scrollHeight-scroller.clientHeight);
 const top=clamp(scroller.scrollTop,0,range);
 let compact=mastContent.inert;
 if(compact){
  // At the end of a chapter, folding the header also reduces the maximum scroll offset.
  mastScrollAnchor=Math.min(range,Math.max(mastScrollAnchor,top));
  compact=top>1&&mastScrollAnchor-top<12;
 }else{
  mastScrollAnchor=Math.min(mastScrollAnchor,top);
  compact=top-mastScrollAnchor>=mastContent.offsetHeight+8;
 }
 if(compact!==mastContent.inert){
  mastScrollAnchor=top;
  setMastCompact(compact);
 }
 readingProgress.value=range?top/range:0;
}
function update(){
 scrollFrame=0;if(!active)return;
 updateMast();
 const pos=scroller.scrollTop+Math.min(110,scroller.clientHeight*.16);
 const i=pinnedToc??latest(tocPositions,pos)??entries.findIndex(e=>e.page===Number(active.dataset.start));
 if(selectedToc!==i)updateNav(i);
}
function updateSoon(){if(!scrollFrame)scrollFrame=requestAnimationFrame(update)}
new ResizeObserver(updateSoon).observe(scroller);
function save(){
 clearTimeout(saveTimer);if(!active)return;
 try{localStorage.setItem(key,JSON.stringify({part:Number(active.dataset.start),top:scroller.scrollTop,ratio:scroller.scrollTop/Math.max(1,scroller.scrollHeight-scroller.clientHeight),width:scroller.clientWidth,hash:displayedHash,size:base,sidebar:!workspace.classList.contains('sidebar-closed')}))}catch{}
}
function saveSoon(){clearTimeout(saveTimer);saveTimer=setTimeout(save,260)}
function requestChapter(part){
 if(pendingChapter?.part===part)return pendingChapter.promise;
 const frame=document.createElement('iframe');
 frame.hidden=true;
 frame.title=part.title;
 let cancel;
 const promise=new Promise((resolve,reject)=>{
  let timeout;
  function dispose(){
   clearTimeout(timeout);
   window.removeEventListener('message',receive);
   frame.onload=frame.onerror=null;
   frame.remove();
   pendingChapter=null;
  }
  function fail(){dispose();reject(new Error('无法加载'+part.title))}
  function receive(event){
   if(event.source!==frame.contentWindow)return;
   const localFile=location.protocol==='file:'&&(event.origin==='null'||event.origin==='file://');
   if(event.origin!==location.origin&&!localFile)return;
   const message=event.data;
   if(message?.type!=='book-chapter'||message.start!==part.start||typeof message.html!=='string')return;
   dispose();resolve(message.html);
  }
  cancel=()=>{dispose();resolve(null)};
  window.addEventListener('message',receive);
  frame.onerror=fail;
  frame.onload=()=>{clearTimeout(timeout);timeout=setTimeout(fail,1500)};
  timeout=setTimeout(fail,30000);
  frame.src=part.src+'#reader-source';
  document.body.append(frame);
 });
 pendingChapter={part,promise,cancel};
 return promise;
}
function changePart(part,html){
 if(active)monitor.unobserve(active);
 active=document.createElement('article');
 active.className='part';
 Object.assign(active.dataset,{start:part.start,end:part.end,title:part.title});
 active.setAttribute('aria-label',part.title);
 active.innerHTML=html;
 for(const link of active.querySelectorAll('a[href^="chapters/"]')){
  if(isNavTarget(link.hash.slice(1)))link.setAttribute('href',link.hash);
 }
 if(active.querySelector('book-math')&&!$('mathDefinitions')){
  const script=document.createElement('script');
  script.id='mathDefinitions';
  script.src='assets/formulas/mathml.js';
  script.onerror=()=>script.remove();
  document.head.append(script);
 }
 for(const visual of active.querySelectorAll('figure img:not(.math-inline),.equation .math-display')){
  visual.setAttribute('tabindex','0');visual.setAttribute('title','点击放大');
 }
 book.replaceChildren(active);
 selectedToc=-1;
 monitor.observe(active);
}
async function navigate(id,options={}){
 if(!isNavTarget(id))return;
 closeMobile();
 const i=indexOfId(id),passage=i>=0?entries[i].page:Number(id.slice('passage-'.length));
 const next=byPassage(passage);
 if(!next)return;
 const version=++navigationVersion;
 const changed=next.start!==Number(active?.dataset.start);
 if(pendingChapter&&pendingChapter.part!==next)pendingChapter.cancel();
 const notice=$('chapterNotice'),retry=$('retryChapter'),status=$('chapterStatus');
 notice.hidden=true;retry.hidden=true;retry.onclick=null;
 if(changed){
  book.setAttribute('aria-busy','true');
  const delay=setTimeout(()=>{
   if(version!==navigationVersion)return;
   status.textContent='正在加载'+next.title+'…';notice.hidden=false;
  },180);
  try{
   const html=chapterCache.get(next)??await requestChapter(next);
   if(version!==navigationVersion||html===null)return;
   chapterCache.set(next,html);
   changePart(next,html);
  }catch{
   if(version===navigationVersion){
    status.textContent='未能加载'+next.title+'。';
    notice.hidden=false;retry.hidden=false;retry.onclick=()=>navigate(id,options);
   }
   return;
  }finally{
   clearTimeout(delay);
   if(version===navigationVersion)book.removeAttribute('aria-busy');
  }
  notice.hidden=true;
 }else{
  book.removeAttribute('aria-busy');
 }
 mastScrollAnchor=0;
 pinnedToc=i>=0?i:null;
 const node=$(id);
 if(!node)return;
 if(i>=0){for(let k=parents[i];k!=null;k=parents[k])expand(k,true)}
 if(changed&&i>=0&&$('children-'+i)&&i!==0)expand(i,true);
 measure();
 const within=Number(active.dataset.start);
 const top=scroller.scrollTop+node.getBoundingClientRect().top-scroller.getBoundingClientRect().top;
 scroller.scrollTop=(passage===within&&(i<0||entries[i].level===1))?0:Math.max(0,top-12);
 if(options.push&&location.hash!=='#'+id){
  try{history.pushState(null,'','#'+id)}catch{location.hash=id}
 }
 displayedHash=getHash();
 if(options.restore)restoreScroll();
 if(options.query)highlightHit(passage,options.query);
 if(options.focus)scroller.focus({preventScroll:true});
 update();saveSoon();
}
function restoreScroll(){
 pinnedToc=null;
 const full=scroller.scrollHeight-scroller.clientHeight;
 const savedTop=Number(prefs.top)||0;
 const scaledTop=clamp(Number(prefs.ratio)||0,0,1)*full;
 // Folding the header can change the viewport slightly even with the same text layout.
 const sameLayout=prefs.width===scroller.clientWidth&&Math.abs(savedTop-scaledTop)<=mastContent.offsetHeight+2;
 scroller.scrollTop=sameLayout?savedTop:scaledTop;
}
document.documentElement.classList.add('enhanced');
const hash=getHash();
const savedPart=parts.find(part=>part.start===Number(prefs.part));
if(savedPart&&(!hash||hash===canonicalId(prefs.hash)))navigate('passage-'+savedPart.start,{restore:true});
else navigate(hash||'toc-11');
window.addEventListener('hashchange',()=>{const id=getHash();if(id)navigate(id,{focus:true});else if(active)navigate('toc-11')});
document.addEventListener('click',e=>{
 if(e.button!==0||e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)return;
 const a=e.target.closest('a[href^="#"]');if(!a)return;
 const id=canonicalId(a.getAttribute('href').slice(1));if(!isNavTarget(id))return;
 e.preventDefault();clearHit();navigate(id,{push:true,focus:true});
});
function unpin(){pinnedToc=null}
for(const name of ['wheel','touchstart','pointerdown'])scroller.addEventListener(name,unpin,{passive:true});
scroller.addEventListener('scroll',()=>{updateSoon();saveSoon()},{passive:true});
window.addEventListener('keydown',e=>{
 if($('searchDialog').open||$('figureDialog').open)return;
 if(workspace.classList.contains('drawer-open')&&e.key==='Escape'){closeMobile();$('openDrawer').focus({preventScroll:true});return}
 if(e.target.closest('input,textarea,button,select'))return;
 if(['PageDown','PageUp','ArrowDown','ArrowUp','Home','End',' '].includes(e.key))unpin();
});
window.addEventListener('pagehide',save);document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden')save()});
function changeSize(delta){
 const height=scroller.scrollHeight-scroller.clientHeight;const ratio=scroller.scrollTop/Math.max(1,height);
 base+=delta;applySize();pinnedToc=null;scroller.scrollTop=ratio*Math.max(0,scroller.scrollHeight-scroller.clientHeight);
 mastScrollAnchor=Math.max(0,scroller.scrollTop);
 measure();update();saveSoon();
}
$('larger').onclick=()=>changeSize(1);$('smaller').onclick=()=>changeSize(-1);
function clearHit(){window.CSS?.highlights?.delete('book-search')}
function findInPassage(n,query){
 const keyword=fold(query);if(!keyword)return [];
 const nodes=[...active.querySelectorAll('[data-p="'+n+'"],[data-cont="'+n+'"]')];
 const parts=[];let flat='';
 for(const node of nodes){
  const walker=document.createTreeWalker(node,NodeFilter.SHOW_TEXT);
  for(let text=walker.nextNode();text;text=walker.nextNode()){
   if(text.parentElement?.closest('svg,script,style'))continue;
   const continuation=text.parentElement?.closest('[data-cont]');
   if(continuation&&Number(continuation.dataset.cont)!==n)continue;
   const map=[],value=[];
   for(const unit of text.data.matchAll(/[\s\S]\p{M}*/gu)){
    const normalized=fold(unit[0]);value.push(normalized);
    for(let k=0;k<normalized.length;k++)map.push([unit.index,unit.index+unit[0].length]);
   }
   const word=value.join('');if(!word)continue;
   parts.push({text,start:flat.length,end:flat.length+word.length,map});flat+=word;
  }
 }
 const ranges=[];let k=0;
 for(let at=flat.indexOf(keyword);at>=0;at=flat.indexOf(keyword,at+keyword.length)){
  while(k<parts.length&&parts[k].end<=at)k++;
  let end=k;while(parts[end].end<at+keyword.length)end++;
  const first=parts[k],last=parts[end],r=new Range();
  r.setStart(first.text,first.map[at-first.start][0]);r.setEnd(last.text,last.map[at+keyword.length-1-last.start][1]);ranges.push(r);
 }
 return ranges;
}
function highlightHit(n,query){
 const found=findInPassage(n,query);if(!found.length)return;
 if(window.Highlight&&CSS.highlights)CSS.highlights.set('book-search',new Highlight(...found));
 const y=scroller.scrollTop+found[0].getBoundingClientRect().top-scroller.getBoundingClientRect().top;
 mastScrollAnchor=0;
 scroller.scrollTop=Math.max(0,y-45);
}
window.openSearchHit=(n,query)=>{
 clearHit();navigate('passage-'+n,{push:true,focus:true,query});
};
const dialog=$('figureDialog'),viewport=$('figureViewport');
function openVisual(target){
 if(!target)return;
 viewport.replaceChildren();viewport.classList.remove('zoomed');$('fitFigure').textContent='放大';
 const copy=target.cloneNode(true);copy.removeAttribute('id');copy.removeAttribute('tabindex');copy.removeAttribute('loading');copy.removeAttribute('width');copy.removeAttribute('height');copy.removeAttribute('style');
 const isMath=copy.matches('img.math-display');
 $('figureTitle').textContent=isMath?'公式':target.getAttribute('alt')||'插图';
 const width=target.naturalWidth||1000;
 viewport.style.setProperty('--large-w',Math.max(850,Math.min(2600,width))+'px');
 viewport.style.setProperty('--fit-w',Math.max(340,Math.min(950,width))+'px');
 viewport.append(copy);dialog.showModal();$('closeFigure').focus();
}
$('scroll').addEventListener('click',e=>openVisual(e.target.closest('figure img:not(.math-inline),.math-display')));
$('scroll').addEventListener('keydown',e=>{
 const target=e.target.closest('figure img:not(.math-inline),.math-display');if(target&&(e.key==='Enter'||e.key===' ')){e.preventDefault();openVisual(target)}
});
$('fitFigure').onclick=()=>{$('fitFigure').textContent=viewport.classList.toggle('zoomed')?'适合屏幕':'放大'};
$('closeFigure').onclick=()=>dialog.close();
dialog.addEventListener('close',()=>{viewport.replaceChildren()});
dialog.addEventListener('click',e=>{if(e.target===dialog){const b=dialog.getBoundingClientRect();if(e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom)dialog.close()}});
if(!navigator.platform?.includes('Mac'))$('shortcut').textContent='Ctrl K';
})();
