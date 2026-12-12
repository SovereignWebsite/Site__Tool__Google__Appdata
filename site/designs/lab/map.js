// Portable, deterministic illustration. Call projectMap(snapshot, palette, prefix)
// with a distinct prefix for each instance in a document.
function projectMap(s,theme='clay',key='map') {
 const [bg,paper,ink,quiet,hot,pale,line,border,on,red,lit,low,cool,blue,note]=colours[theme]
 const dark=['carbon','ink'].includes(theme), a=s.stage===0||s.stage>=3&&s.stage<5, b=s.stage===1, c=s.stage===2
 const fileOpen=s.files.some(f=>f.id===s.id+'-probe')
 const plane='M-75 0 Q-75 -5 -65 -10 L-14 -38 Q0 -45 14 -38 L65 -10 Q85 0 65 10 L14 38 Q0 45 -14 38 L-65 10 Q-75 5 -75 0Z'
 const block=(x,y,l,active,colour,seen)=>`<g transform="translate(${x} ${y})">
 <path d="${plane}" transform="translate(2 33)" fill="${colour}" opacity=".13"/>
 <path d="M-75 0H75V20Q75 26 65 30L14 58Q0 65 -14 58L-65 30Q-75 25 -75 20Z" fill="${active?low:colour}" stroke="${ink}" stroke-width="1.6"/>
 <path d="M-75 1V20Q-75 25 -65 30L-14 58Q-4 63 0 62V40Z" fill="${paper}" opacity=".18"/>
 <path d="${plane}" fill="${active?lit:paper}" stroke="${ink}" stroke-width="1.6"/>
 <path d="${plane}" transform="scale(.86)" fill="none" stroke="${active?'#411a0b':colour}" opacity=".5" stroke-dasharray="2 3"/>
 <text x="0" y="11" text-anchor="middle" fill="${active?'#181d19':ink}" font-size="34" font-weight="bold">${l}</text>
 <g transform="translate(-56 23) skewY(28)" fill="${dark?'#19251d':'#fffdf3'}"><rect width="13" height="4" rx="2"/><circle cx="21" cy="2" r="2"/></g>
 ${seen!==null?`<g transform="translate(47 -34)"><circle r="16" fill="${ink}"/><path d="${seen?'M-7 0l5 5 10 -10':'M-6 0h12'}" stroke="${paper}" stroke-width="3" fill="none" stroke-linecap="round" stroke-linejoin="round"/></g>`:''}</g>`
 const doc=(x,y)=>`<g transform="translate(${x} ${y})"><path d="M-2 7v22" stroke="${hot}" stroke-dasharray="3 3" stroke-width="2"/><g transform="skewY(-11)"><path d="M-24 5v-60h31l18 19v41z" fill="${low}" transform="translate(4 4)" stroke="${ink}" stroke-width="1.6"/><path d="M-24 5v-60h31l18 19v41z" fill="${paper}" stroke="${ink}" stroke-width="1.6"/><path d="M7 -55v19h18" fill="${lit}" stroke="${ink}" stroke-width="1.6"/><path d="M-5 -28q-5 0 -5 5v3q0 3 -4 3 4 0 4 4v3q0 5 5 5m10 -23q5 0 5 5v3q0 3 4 3 -4 0 -4 4v3q0 5 -5 5" fill="none" stroke="${hot}" stroke-width="2.6" stroke-linecap="round"/></g></g>`
 const label=(x,y,l,col)=>`<g transform="translate(${x} ${y})"><text fill="${col}" font-size="16" font-weight="700" letter-spacing="1.7" text-anchor="middle">${l}</text></g>`
 const d1='M35 194L148 132Q166 122 185 132L391 245Q411 256 391 267L278 330Q260 339 242 330L35 216Q14 205 35 194Z'
 const d2='M367 145L470 88Q488 79 505 88L621 152Q640 163 621 174L519 230Q501 240 482 230L367 167Q348 156 367 145Z'
 const slab=(p,col,f)=>`<path d="${p}" transform="translate(0 12)" fill="${col}" opacity=".09"/><path d="${p}" transform="translate(0 6)" fill="${f}" stroke="${col}" stroke-width="1.3"/><path d="${p}" fill="${f}" stroke="${col}" stroke-width="1.6"/>`
 return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 660 362" width="660" height="362" aria-hidden="true" font-family="system-ui, sans-serif">
 <defs><pattern id="${key}Dots" width="17" height="17" patternUnits="userSpaceOnUse"><circle cx="1.5" cy="1.5" r="1.1" fill="${border}" opacity=".36"/></pattern></defs>
 <rect width="660" height="362" fill="url(#${key}Dots)"/>
 ${slab(d1,hot,pale)}${slab(d2,cool,blue)}
 <g fill="none" stroke-width="2.4" stroke-linecap="round">
 <path d="M134 184l153 85" stroke="${hot}" stroke-dasharray="${s.seenB?'none':'4 7'}"/>
 <path d="M157 166L302 85Q317 77 334 85L492 172" stroke="${cool}" stroke-dasharray="${s.seenC?'none':'4 7'}"/>
 </g>
 ${block(140,164,'A',a,hot,null)}
 ${block(293,248,'B',b,hot,s.seenB)}
 ${block(495,130,'C',c,cool,s.seenC)}
 ${s.stage===0||fileOpen?doc(140,83):''}
 ${label(110,313,'PROJECT 01',hot)}${label(506,54,'PROJECT 02',cool)}
 <g fill="none" stroke-width="1.3"><path d="M110 291v-16l18 -10" stroke="${hot}"/><path d="M424 52h-16l-23 13" stroke="${cool}"/></g>
 </svg>`
}
if(typeof module!=='undefined')module.exports={projectMap,colours,colourNames}
