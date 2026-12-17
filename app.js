
// Re-typeset dynamically rendered SPA content (questions, options, corrections and admin previews).
let aceMathTypesetQueued=false;
function typesetAceMath(){
 if(aceMathTypesetQueued)return;
 aceMathTypesetQueued=true;
 requestAnimationFrame(()=>{
  aceMathTypesetQueued=false;
  if(window.MathJax?.typesetPromise){
   window.MathJax.typesetPromise([document.getElementById('app')||document.body]).catch(err=>console.warn('Math rendering:',err));
  }
 });
}
document.addEventListener('DOMContentLoaded',()=>{
 const target=document.getElementById('app');
 if(target && window.MutationObserver){
  new MutationObserver(()=>typesetAceMath()).observe(target,{childList:true,subtree:true,characterData:true});
 }
 typesetAceMath();
});
const ACE_APP_VERSION='2.8';
const seedQuestions=[
 {id:1,level:"Secondary",category:"UTME",subject:"English",q:"Choose the word nearest in meaning to 'rapid'.",options:["Slow","Swift","Weak","Late"],answer:1,explanation:"Swift means moving quickly.",image:"",topic:"Vocabulary"},
 {id:2,level:"Secondary",category:"UTME",subject:"Mathematics",q:"If 2x + 6 = 14, what is x?",options:["2","3","4","5"],answer:2,explanation:"Subtract 6 and divide by 2: x = 4.",image:"",topic:"Algebra"},
 {id:3,level:"Tertiary",category:"100 Level",subject:"General",q:"Which data structure follows FIFO?",options:["Stack","Queue","Tree","Graph"],answer:1,explanation:"A queue follows First-In, First-Out (FIFO).",image:"",topic:"Data Structures"},
 {id:4,level:"Primary",category:"UTME",subject:"Mathematics",q:"What is 12 × 5?",options:["50","55","60","65"],answer:2,explanation:"12 multiplied by 5 equals 60.",image:"",topic:"Arithmetic"}
];
let questions=JSON.parse(localStorage.getItem("ace_questions")||"null")||seedQuestions;
questions=ensureUniqueQuestionIds(questions.map(normalizeStoredQuestion));
questions=questions.filter(x=>x.level!=="Primary"&&!['Common Entrance','BECE','IELTS','SAT'].includes(x.category));
questions.forEach(x=>{if(!x.topic)x.topic="Uncategorized";});
let users=JSON.parse(localStorage.getItem("ace_users")||"[]");
let current=null;
let sharedChallenges=JSON.parse(localStorage.getItem("ace_challenges")||"[]").map(c=>({...c,leaderboardLocked:!!c.leaderboardLocked}));
let quizResults=JSON.parse(localStorage.getItem("ace_quiz_results")||"[]");
let siteReviews=JSON.parse(localStorage.getItem("ace_reviews")||"[]");
let studyMaterials=JSON.parse(localStorage.getItem("ace_study_materials")||"[]");
let premiumEntitlements=JSON.parse(localStorage.getItem("ace_premium_entitlements")||"[]");
let availableCourseCatalog=[];
let publicPaymentSettings=null;
let isAdmin=false;
let canAdmin=false; // set by the server: true only for signed-in accounts on the admin email list
let quiz=null;
let serverReady=false;
let googleClientId='';
const SESSION_HINT_KEY='ace_session_hint',LAST_VIEW_KEY='ace_last_view',PRACTICE_KEY='ace_practice_quiz';
let questionDeleteSelection=new Set();
let questionLongPressTimer=null;
let questionLongPressTriggered=false;
let suppressQuestionClick=false;
let lastExamReview=null;

/* ===== Offline cache (device copy of the database; premium content is never stored for non-admins) ===== */
const isPaidItem=q=>q&&(q.isPaid===true||String(q.accessType||'').toLowerCase()==='paid');
function idbOpen(){return new Promise((res,rej)=>{try{const r=indexedDB.open('ace_offline',1);r.onupgradeneeded=()=>r.result.createObjectStore('kv');r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error);}catch(e){rej(e);}});}
async function idbSet(k,v){try{const db=await idbOpen();await new Promise((res,rej)=>{const t=db.transaction('kv','readwrite');t.objectStore('kv').put(v,k);t.oncomplete=res;t.onerror=()=>rej(t.error);});db.close();}catch{}}
async function idbGet(k){try{const db=await idbOpen();const v=await new Promise((res,rej)=>{const r=db.transaction('kv').objectStore('kv').get(k);r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error);});db.close();return v;}catch{return undefined;}}
function cacheQuestions(adminFlag=isAdmin){
 const list=adminFlag?questions:questions.filter(q=>!isPaidItem(q));
 try{localStorage.setItem('ace_questions',JSON.stringify(list));}catch{try{localStorage.removeItem('ace_questions');}catch{}}
 idbSet('questions',{t:Date.now(),admin:!!adminFlag,list});
}
function cacheChallenges(adminFlag=isAdmin){
 const list=sharedChallenges.map(c=>(!adminFlag&&isPaidItem(c))?{...c,questions:[],questionIds:[]}:c);
 try{localStorage.setItem('ace_challenges',JSON.stringify(list));}catch{}
 idbSet('challenges',{t:Date.now(),list});
}
async function restoreOfflineCacheFromIdb(){
 // Used only when the server is unreachable and the smaller localStorage copy is missing or the built-in sample set.
 const q=await idbGet('questions');
 if(q?.list?.length){questions=ensureUniqueQuestionIds(q.list.map(normalizeStoredQuestion).filter(x=>x.level!=='Primary'));questions.forEach(x=>{if(!x.topic)x.topic='Uncategorized';});}
 const c=await idbGet('challenges');
 if(c?.list?.length&&!sharedChallenges.length)sharedChallenges=c.list.map(x=>({...x,leaderboardLocked:!!x.leaderboardLocked}));
}
function isOffline(){return navigator.onLine===false||serverReady===false;}
function requireOnline(what){if(isOffline()){alert((what||'This feature')+' needs an internet connection. Connect and try again. Practice quizzes and timed exams from your saved questions still work offline.');return false;}return true;}

/* Results finished while offline are kept here and sent when the connection returns. */
const PENDING_RESULTS_KEY='ace_pending_results';
function readPendingResults(){try{return JSON.parse(localStorage.getItem(PENDING_RESULTS_KEY)||'[]')||[];}catch{return [];}}
function writePendingResults(a){try{localStorage.setItem(PENDING_RESULTS_KEY,JSON.stringify(a));}catch{}}
let flushingResults=false;
async function flushPendingResults(){
 if(flushingResults||!current||navigator.onLine===false)return;
 let queue=readPendingResults();if(!queue.length)return;
 flushingResults=true;
 try{
  const keep=[];
  for(const result of queue){
   try{const data=await api('saveResult',{result});if(Array.isArray(data.results)){quizResults=data.results;try{localStorage.setItem('ace_quiz_results',JSON.stringify(quizResults));}catch{}}}
   catch(e){const m=String(e.message||'');if(/Failed to fetch|NetworkError|Load failed|sign in|Request failed \(5/i.test(m))keep.push(result);/* other errors (e.g. attempts used up) are dropped */}
  }
  writePendingResults(keep);
 }finally{flushingResults=false;}
}

async function api(action,body={},options={}){
 const headers={"Content-Type":"application/json",...(options.headers||{})};
 const r=await fetch('/api/data',{method:'POST',headers,credentials:'same-origin',body:JSON.stringify({action,...body})});
 const data=await r.json().catch(()=>({ok:false,error:'Invalid server response'}));
 if(!r.ok||data.ok===false)throw new Error(data.error||`Request failed (${r.status})`);
 return data;
}
async function loadSharedData(){
 try{
   const ctl=new AbortController(),tm=setTimeout(()=>ctl.abort(),10000); let r; try{r=await fetch('/api/data',{cache:'no-store',credentials:'same-origin',signal:ctl.signal});}finally{clearTimeout(tm);} const data=await r.json();
   if(!r.ok||data.ok===false)throw new Error(data.error||'Unable to load shared data');
   serverReady=true;
   if(Array.isArray(data.courseCatalog))availableCourseCatalog=data.courseCatalog;
   if(Array.isArray(data.questions)){
     questions=ensureUniqueQuestionIds(data.questions.map(normalizeStoredQuestion).filter(x=>x.level!=="Primary"&&!['Common Entrance','BECE','IELTS','SAT'].includes(x.category)));
     questions.forEach(x=>{if(!x.topic)x.topic="Uncategorized";});
     cacheQuestions(!!data.isAdmin);
   }
   if(Array.isArray(data.challenges)){sharedChallenges=data.challenges.map(c=>({...c,leaderboardLocked:!!c.leaderboardLocked}));cacheChallenges(!!data.isAdmin);try{localStorage.setItem("ace_quiz_results",JSON.stringify(quizResults));}catch{}}
   if(Array.isArray(data.results)){quizResults=data.results;localStorage.setItem("ace_quiz_results",JSON.stringify(quizResults));}
   if(Array.isArray(data.reviews)){siteReviews=data.reviews;localStorage.setItem("ace_reviews",JSON.stringify(siteReviews));}
   if(Array.isArray(data.studyMaterials)){studyMaterials=data.studyMaterials;localStorage.setItem("ace_study_materials",JSON.stringify(studyMaterials));}
   if(Array.isArray(data.entitlements)){premiumEntitlements=data.entitlements;localStorage.setItem("ace_premium_entitlements",JSON.stringify(premiumEntitlements));}
   googleClientId=data.googleClientId||googleClientId;
   current=data.user||null;
   try{if(current)localStorage.setItem(SESSION_HINT_KEY,JSON.stringify({user:current,t:Date.now()}));else localStorage.removeItem(SESSION_HINT_KEY);}catch{}
   isAdmin=!!data.isAdmin; isSupremeOwner=!!data.isSupremeOwner; canAdmin=!!data.canAdmin;
   if(canAdmin)loadAdminUi();
   if(current&&data.profile&&typeof data.profile==='object')localStorage.setItem('ace_profile_'+String(current.email||'').toLowerCase(),JSON.stringify(data.profile));
   return data;
 }catch(e){
   console.warn('Shared storage unavailable:',e.message);
   serverReady=false;
   try{await restoreOfflineCacheFromIdb();}catch{}
   // A dropped connection must not look like a sign-out: keep the identity the server last confirmed.
   if(!current){try{const h=JSON.parse(localStorage.getItem(SESSION_HINT_KEY)||'null');if(h?.user&&Date.now()-h.t<30*24*3600*1000)current=h.user;}catch{}}
   return null;
 }
}

function saveLocal(){sharedChallenges=sharedChallenges.map(c=>({...c,leaderboardLocked:!!c.leaderboardLocked}));cacheQuestions();localStorage.setItem("ace_users",JSON.stringify(users));localStorage.setItem("ace_challenges",JSON.stringify(sharedChallenges));localStorage.setItem("ace_quiz_results",JSON.stringify(quizResults));}
function save(){
 saveLocal();
 if(serverReady && isAdmin){
   api('saveQuestions',{questions}).catch(e=>console.error('Question sync failed:',e));
   api('saveChallenges',{challenges:sharedChallenges}).catch(e=>console.error('Challenge sync failed:',e));
 }
}
function app(){return document.getElementById("app")}
// Admin screens are downloaded from the server only for accounts on the admin email list.
let adminUiPromise=null;
function loadAdminUi(){
 if(window.__aceAdminLoaded)return Promise.resolve();
 if(adminUiPromise)return adminUiPromise;
 adminUiPromise=new Promise((res,rej)=>{const s=document.createElement('script');s.src='/api/data?adminUi=1&t='+Date.now();s.onload=()=>{window.__aceAdminLoaded?res():(adminUiPromise=null,rej(new Error('Admin screens are not available for this account.')));};s.onerror=()=>{adminUiPromise=null;rej(new Error(navigator.onLine===false?'The admin area needs an internet connection.':'The admin area is not available for this account.'));};document.head.appendChild(s);});
 return adminUiPromise;
}
// The menu's Admin button may be pressed before the admin screens have finished downloading.
if(typeof window.showAdmin!=='function')window.showAdmin=function(){if(!canAdmin){showHome();return;}loadAdminUi().then(()=>window.showAdmin()).catch(e=>alert(e.message));};

// Theme management: the in-page toggle is the only source of theme changes.
const THEME_STORAGE_KEY="ace_theme_preference";
function getThemePreference(){
  const saved=localStorage.getItem(THEME_STORAGE_KEY);
  return saved==="dark"?"dark":"light";
}
function applyTheme(){
  const theme=getThemePreference();
  document.documentElement.dataset.theme=theme;
  document.documentElement.style.colorScheme=theme;
  const logo=document.querySelector(".ace-logo img");
  if(logo) logo.src=theme==="dark"?"assets/ace-academy-logo-dark.png":"assets/ace-academy-logo-light.png";
  updateThemeButton();
}
function updateThemeButton(){
  const button=document.getElementById("themeToggle");
  if(!button)return;
  const theme=document.documentElement.dataset.theme||"light";
  button.textContent=theme==="dark"?"☀️":"🌙";
  button.setAttribute("aria-label",theme==="dark"?"Switch to light mode":"Switch to dark mode");
  button.title=theme==="dark"?"Dark theme active · tap for light theme":"Light theme active · tap for dark theme";
}
function toggleTheme(){
  const current=document.documentElement.dataset.theme||"light";
  localStorage.setItem(THEME_STORAGE_KEY,current==="dark"?"light":"dark");
  applyTheme();
}
function addThemeButton(){
  if(document.getElementById("themeToggle"))return;
  const button=document.createElement("button");
  button.id="themeToggle";
  button.className="theme-toggle";
  button.type="button";
  button.onclick=toggleTheme;
  document.body.appendChild(button);
  updateThemeButton();
}
// Ignore device/browser colour-scheme settings; only the button changes the theme.
if(!["dark","light"].includes(localStorage.getItem(THEME_STORAGE_KEY))) localStorage.setItem(THEME_STORAGE_KEY,"light");
applyTheme();

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, ch => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;"
  }[ch]));
}

addThemeButton();
applyTheme();

function profileKey(){return 'ace_profile_'+String(current?.email||'').toLowerCase();}
function readProfile(){try{return JSON.parse(localStorage.getItem(profileKey())||'{}')}catch{return {}}}
function saveProfileData(p){localStorage.setItem(profileKey(),JSON.stringify(p));}
function showProfile(edit=false){
 if(!current){showAuth('Please sign in to view your profile.');return}
 const p=readProfile(), locked=!!p.completed&&Array.isArray(p.registeredSubjects)&&p.registeredSubjects.length>0&&!edit;
 const val=(k,f='')=>escapeHtml(p[k]||f);
 const select=(id,label,opts,key)=>`<label for="${id}">${label}</label><select id="${id}" ${locked?'disabled':''} onchange="profileConditionalFields();updateProfileSaveState()"><option value="">Select ${label.toLowerCase()}</option>${opts.map(o=>`<option value="${escapeHtml(o)}" ${p[key]===o?'selected':''}>${escapeHtml(o)}</option>`).join('')}</select>`;
 const registered=Array.isArray(p.registeredSubjects)?p.registeredSubjects:[];window._profileCourseDraft=[...registered];
 app().innerHTML=`<section class="card profile-card"><div class="profile-top"><div class="profile-avatar" id="profileAvatar"${avatarStyle(p.avatar)}>${avatarInnerHtml(p.avatar,val('name',current.name))}</div><div><h1>${val('name',current.name)}</h1><p class="muted">Your ACE Academy profile</p></div></div>
 <div class="form"><label>Choose your avatar</label>${avatarPickerHtml(p.avatar,locked)}<h2>Personal details</h2><label for="profileName">Full name</label><input id="profileName" value="${val('name',current.name)}" ${locked?'disabled':''} oninput="updateProfileSaveState()"><label>Username</label><input value="${escapeHtml(current.user||p.username||'')}" disabled><label>Email</label><input value="${escapeHtml(current.email||'')}" disabled>
 <h2>Academic details</h2>${select('academicLevel','Academic level',['Secondary','Tertiary'],'academicLevel')}
 <div id="secondaryFields" style="display:${p.academicLevel==='Secondary'?'block':'none'}"><label for="examPreparing">Exams preparing for</label><p class="muted">Select one or more</p><div class="profile-checks">${['UTME','WASSCE'].map(x=>`<label><input type="checkbox" name="examPreparing" value="${x}" ${(p.exams||[]).includes(x)?'checked':''} ${locked?'disabled':''} onchange="renderRegisteredCourseChoices();updateProfileSaveState()"> <span>${x}</span></label>`).join('')}</div></div>
 <div id="tertiaryFields" style="display:${p.academicLevel==='Tertiary'?'block':'none'}">${select('profileClass','Class',['100 level','200 level','300 level'],'class')}${select('profileFaculty','Faculty',['Engineering','Medical Sciences','Clinical Sciences','Computing and Informatics','Education','Environmental Sciences','Health Professions','Life Sciences','Pharmacy','Physical and Earth Science'],'faculty')}<label for="profileDepartment">Department</label><input id="profileDepartment" value="${val('department')}" placeholder="Type your department" ${locked?'disabled':''} oninput="updateProfileSaveState()"></div>
 <div class="registered-subjects-section"><button type="button" class="btn light" id="registerSubjectsToggle" ${locked?'disabled':''} onclick="toggleRegisteredCoursePicker()">Register Subjects/Courses　+</button><div id="registeredCoursePicker" style="display:none"></div><div id="registeredCourseSummary" class="registered-course-summary"></div></div>
 <div class="form-actions">${locked?`<button class="btn light" type="button" onclick="showProfile(true)">✏️ Edit</button>`:`<button class="btn green" id="saveProfileButton" type="button" onclick="saveUserProfile()" disabled>💾 Save</button>`}</div></div></section>`;
 if(locked){document.querySelectorAll('#academicLevel').forEach(el=>el.disabled=true)}
 if(!locked){document.querySelectorAll('#profileClass,#profileFaculty').forEach(el=>el?.addEventListener('change',()=>{renderRegisteredCourseChoices();updateProfileSaveState()}));}
 renderRegisteredCourseChoices();renderRegisteredCourseSummary();updateProfileSaveState();
}
const LEGACY_AVATARS=[
 ['av01','🦁','#f59e0b,#b45309'],['av02','🦉','#6366f1,#3730a3'],['av03','🐯','#fb923c,#c2410c'],['av04','🦊','#f97316,#9a3412'],
 ['av05','🐼','#64748b,#1e293b'],['av06','🐬','#06b6d4,#0e7490'],['av07','🦅','#0ea5e9,#075985'],['av08','🐺','#94a3b8,#334155'],
 ['av09','🦄','#ec4899,#9d174d'],['av10','🐢','#22c55e,#166534'],['av11','🦋','#a855f7,#6b21a8'],['av12','🐙','#e11d48,#9f1239'],
 ['av13','🚀','#3b82f6,#1e3a8a'],['av14','🎓','#1d4ed8,#172554'],['av15','🔬','#14b8a6,#115e59'],['av16','📚','#d97706,#78350f'],
 ['av17','💡','#eab308,#a16207'],['av18','🧠','#f472b6,#be185d'],['av19','⚡','#facc15,#ca8a04'],['av20','🏆','#f59e0b,#92400e'],
 ['av21','🌟','#8b5cf6,#4c1d95'],['av22','🎯','#ef4444,#991b1b'],['av23','🧬','#10b981,#064e3b'],['av24','🔭','#6366f1,#1e1b4b']
].map(([id,emoji,bg])=>({id,emoji,bg}));
const AVATAR_TONES=['\u{1F3FB}','\u{1F3FC}','\u{1F3FD}','\u{1F3FE}','\u{1F3FF}'];
const AVATAR_ROLES=[['\u{1F393}','Graduate','#1d4ed8,#172554'],['\u{1F52C}','Scientist','#14b8a6,#115e59'],['\u{1F3EB}','Teacher','#d97706,#78350f'],['\u{1F4BB}','Coder','#6366f1,#3730a3'],['\u2695\uFE0F','Health','#10b981,#064e3b'],['\u{1F680}','Explorer','#e11d48,#9f1239']];
function buildPeopleAvatars(prefix,base,gender){const out=[];let n=1;AVATAR_ROLES.forEach(([role,label,bg],ri)=>{[ri%5,(ri+2)%5].forEach(t=>{out.push({id:`${prefix}${String(n++).padStart(2,'0')}`,emoji:`${base}${AVATAR_TONES[t]}\u200D${role}`,bg,gender,label});});});return out;}
const AVATARS=[...buildPeopleAvatars('pm','\u{1F468}','Male'),...buildPeopleAvatars('pf','\u{1F469}','Female')];
const ALL_AVATARS=[...AVATARS,...LEGACY_AVATARS];
function avatarById(id){return ALL_AVATARS.find(a=>a.id===id)||null;}
function avatarInnerHtml(id,name){const a=avatarById(id);return a?`<span class="avatar-emoji" aria-hidden="true">${a.emoji}</span>`:escapeHtml(String(name||'?').trim().slice(0,1).toUpperCase()||'?');}
function avatarStyle(id){const a=avatarById(id);return a?` style="background:linear-gradient(135deg,${a.bg})"`:'';}
function avatarPickerHtml(selected,locked){const group=g=>`<div class="avatar-group-title">${g}</div><div class="avatar-picker" role="radiogroup" aria-label="${g} avatars">${AVATARS.filter(a=>a.gender===g).map(a=>`<button type="button" role="radio" aria-checked="${a.id===selected}" aria-label="${g} ${a.label}" title="${a.label}" class="avatar-option${a.id===selected?' selected':''}" data-avatar="${a.id}" style="background:linear-gradient(135deg,${a.bg})" ${locked?'disabled':''} onclick="chooseAvatar('${a.id}')">${a.emoji}</button>`).join('')}</div>`;return group('Male')+group('Female');}
function chooseAvatar(id){if(!avatarById(id))return;window._profileAvatar=id;document.querySelectorAll('.avatar-option').forEach(b=>{const on=b.dataset.avatar===id;b.classList.toggle('selected',on);b.setAttribute('aria-checked',on);});const a=document.getElementById('profileAvatar');if(a){a.innerHTML=avatarInnerHtml(id);a.setAttribute('style',avatarStyle(id).replace(/^ style="|"$/g,''));}updateProfileSaveState();}
function profileConditionalFields(){const l=document.getElementById('academicLevel')?.value;const s=document.getElementById('secondaryFields'),t=document.getElementById('tertiaryFields');if(s)s.style.display=l==='Secondary'?'block':'none';if(t)t.style.display=l==='Tertiary'?'block':'none';renderRegisteredCourseChoices();updateProfileSaveState();}
function currentProfileAcademicChoices(){
 const level=document.getElementById('academicLevel')?.value||'';
 if(level==='Secondary')return {level,categories:[...document.querySelectorAll('[name="examPreparing"]:checked')].map(x=>x.value),faculty:'',cls:''};
 return {level,categories:[],faculty:document.getElementById('profileFaculty')?.value||'',cls:document.getElementById('profileClass')?.value||''};
}
function profileCourseOptions(){
 const a=currentProfileAcademicChoices();if(!a.level||(a.level==='Secondary'&&!a.categories.length))return [];
 const source=availableCourseCatalog.length?availableCourseCatalog:questions;
 const pool=source.filter(q=>String(q.level||'').toLowerCase()===a.level.toLowerCase()&&String(q.subject||'').trim()&&
  (a.level!=='Secondary'||!a.categories.length||a.categories.some(c=>String(c).toLowerCase()===String(q.category||'').toLowerCase()))&&
  (a.level!=='Tertiary'||!String(q.category||'').toLowerCase().includes('level')||!a.cls||String(q.category||'').toLowerCase().includes(a.cls.toLowerCase()))&&
  (a.level!=='Tertiary'||!a.faculty||!splitTags(q.faculty).length||splitTags(q.faculty).includes(a.faculty.toLowerCase())));
 return [...new Set(pool.map(q=>String(q.subject||'General').trim()).filter(Boolean))].sort((x,y)=>x.localeCompare(y));
}
function toggleRegisteredCoursePicker(){const box=document.getElementById('registeredCoursePicker');if(!box)return;const opening=box.style.display==='none';box.style.display=opening?'block':'none';if(opening)renderRegisteredCourseChoices();}
function renderRegisteredCourseChoices(){
 const box=document.getElementById('registeredCoursePicker');if(!box)return;
 const hasRendered=box.querySelectorAll('input[name="registeredSubject"]').length>0;
 const old=[...box.querySelectorAll('input[name="registeredSubject"]:checked')].map(x=>x.value);
 if(hasRendered)window._profileCourseDraft=old;
 const selected=new Set(window._profileCourseDraft||readProfile().registeredSubjects||[]);
 const opts=profileCourseOptions();
 if(!opts.length){box.innerHTML='<p class="muted">No matching subjects yet.</p>';renderRegisteredCourseSummary();return;}
 box.innerHTML=`<div class="registered-course-list">${opts.map(x=>`<label><input type="checkbox" name="registeredSubject" value="${escapeHtml(x)}" ${selected.has(x)?'checked':''} ${document.getElementById('saveProfileButton')?'':'disabled'} onchange="updateProfileCourseDraft()"> ${escapeHtml(x)}</label>`).join('')}</div>`;
 renderRegisteredCourseSummary();
}
function selectedRegisteredCourses(){return [...(document.querySelectorAll('#registeredCoursePicker input[name="registeredSubject"]:checked')||[])].map(x=>x.value);}
function updateProfileCourseDraft(){window._profileCourseDraft=selectedRegisteredCourses();renderRegisteredCourseSummary();updateProfileSaveState();}
function renderRegisteredCourseSummary(){const box=document.getElementById('registeredCourseSummary');if(!box)return;const vals=selectedRegisteredCourses();box.innerHTML=vals.length?`<b>Registered ${document.getElementById('academicLevel')?.value==='Tertiary'?'courses':'subjects'}:</b> ${vals.map(escapeHtml).join(', ')}`:'<span class="muted">No subjects/courses registered yet.</span>';}
function profileFormIsValid(){
 const name=document.getElementById('profileName')?.value.trim(),level=document.getElementById('academicLevel')?.value;
 if(!name||!level)return false;
 if(level==='Secondary'){
  if(!document.getElementById('profileCandidateCategory')?.value.trim())return false;
  if(!document.querySelector('[name="examPreparing"]:checked'))return false;
 }else if(level==='Tertiary'){
  if(!document.getElementById('profileClass')?.value||!document.getElementById('profileFaculty')?.value||!document.getElementById('profileDepartment')?.value.trim())return false;
 }else return false;
 return selectedRegisteredCourses().length>0;
}
function updateProfileSaveState(){const b=document.getElementById('saveProfileButton');if(b)b.disabled=!profileFormIsValid();}
async function saveUserProfile(){
 if(!profileFormIsValid())return alert('Complete every required profile field and register at least one subject/course before saving.');
 const name=document.getElementById('profileName').value.trim(),academicLevel=document.getElementById('academicLevel').value;
 const p={...readProfile(),name,username:current.user||'',academicLevel,registeredSubjects:selectedRegisteredCourses(),completed:true};
 if(window._profileAvatar){p.avatar=window._profileAvatar;window._profileAvatar=null;}delete p.picture;
 if(academicLevel==='Secondary'){p.exams=[...document.querySelectorAll('[name="examPreparing"]:checked')].map(x=>x.value);p.candidateCategory=document.getElementById('profileCandidateCategory').value.trim().toUpperCase();delete p.class;delete p.faculty;delete p.department;}
 else {p.class=document.getElementById('profileClass').value;p.faculty=document.getElementById('profileFaculty').value;p.department=document.getElementById('profileDepartment').value.trim();delete p.exams;delete p.candidateCategory;}
 try{if(!serverReady)throw new Error('The account server is unavailable. Reconnect and try again.');const d=await api('saveProfile',{profile:p});saveProfileData(d.profile||p);await loadSharedData();}catch(e){return alert(`Your profile could not be saved to your account: ${e.message}`)}
 if(!openSharedChallengeFromUrl())showDashboard();window.scrollTo({top:0,behavior:'auto'});
}
function profileComplete(){const p=readProfile();return !!p.completed&&Array.isArray(p.registeredSubjects)&&p.registeredSubjects.length>0}
function gotoChallenges(){if(!requireCompletedProfile())return;showChallenges();}
function gotoCategory(level){if(!requireCompletedProfile())return;showCategory(level);}
function requireCompletedProfile(){if(!profileComplete()){alert('Please complete your profile and register at least one subject/course before taking a quiz, test or quiz challenge.');showProfile();return false}return true}
function toggleMenu(){
 let panel=document.getElementById('sideMenu');
 if(panel){panel.classList.toggle('open');document.getElementById('menuToggle')?.setAttribute('aria-expanded',panel.classList.contains('open')?'true':'false');return}
 panel=document.createElement('aside');panel.id='sideMenu';panel.className='side-menu open';panel.innerHTML=`<button class="menu-close" onclick="toggleMenu()" aria-label="Close menu">×</button><button onclick="menuGo(showHome)"><span class="menu-ico" aria-hidden="true">🏠</span>Home</button><button onclick="menuGo(showDashboard)"><span class="menu-ico" aria-hidden="true">📊</span>Dashboard</button><button onclick="menuGo(showHistory)"><span class="menu-ico" aria-hidden="true">📈</span>History</button><button onclick="menuGo(showProfile)"><span class="menu-ico" aria-hidden="true">👤</span>Profile</button><button onclick="menuGo(showChallenges)"><span class="menu-ico" aria-hidden="true">🏆</span>Leaderboard</button><button onclick="menuGo(showStudyMaterials)"><span class="menu-ico" aria-hidden="true">📚</span>Study materials</button><button onclick="menuGo(showReviews)"><span class="menu-ico" aria-hidden="true">⭐</span>Reviews</button><button onclick="menuGo(showPayments)"><span class="menu-ico" aria-hidden="true">💳</span>Payments</button>${canAdmin?'<button onclick="menuGo(showAdmin)"><span class="menu-ico" aria-hidden="true">🛠️</span>Admin</button>':''}<button id="installAppBtn" onclick="installApp()"><span class="menu-ico" aria-hidden="true">📲</span>Install app</button><button onclick="menuGo(logout)"><span class="menu-ico" aria-hidden="true">🚪</span>Log out</button>`;if(isRunningAsInstalledApp())panel.querySelector('#installAppBtn')?.remove();
 document.body.appendChild(panel);document.getElementById('menuToggle')?.setAttribute('aria-expanded','true');
}
function menuGo(fn){document.getElementById('sideMenu')?.remove();fn();}
function showPayments(challengeId=''){renderPaymentsPage(challengeId);}
function openPaidPackageIfRequested(){const params=new URLSearchParams(location.search),paidLevel=params.get('paidLevel'),paidPackage=params.get('paidPackage'),paidChallenge=params.get('paidChallenge');if(!current)return;if(paidChallenge){if(profileComplete())showChallenges();else showProfile();return;}if(!paidLevel||!paidPackage)return;if(profileComplete())setupQuiz(paidLevel,paidPackage);else showProfile();}

function splitTags(value){return String(value||'').split(',').map(x=>x.trim().toLowerCase()).filter(Boolean)}
function questionVisibleToCurrentUser(q){
 if((q.isPaid===true||String(q.accessType||"").toLowerCase()==="paid")&&(isOffline()||!hasPremiumFor(q.level,q.category)))return false;
 const p=readProfile();
 if(!current||!p.completed)return true;
 const registered=(p.registeredSubjects||[]).map(x=>String(x).toLowerCase());
 if(registered.length&&!registered.includes(String(q.subject||'General').trim().toLowerCase()))return false;
 if(p.academicLevel==='Tertiary'){
   if(String(q.level||'').toLowerCase()!=='tertiary')return false;
   const category=String(q.category||'').toLowerCase(), cls=String(p.class||'').toLowerCase();
   if(category&&category.includes('level')&&category!==cls)return false;
   const qFac=splitTags(q.faculty), qDep=splitTags(q.department), uFac=splitTags(p.faculty), uDep=splitTags(p.department);
   if(qFac.length&&!qFac.some(x=>uFac.includes(x)))return false;
   if(qDep.length&&!qDep.some(x=>uDep.includes(x)))return false;
   return true;
 }
 if(p.academicLevel==='Secondary'){
   if(String(q.level||'').toLowerCase()!=='secondary')return false;
   if(Array.isArray(p.exams)&&p.exams.length&&!p.exams.some(x=>String(q.category||'').toLowerCase()===String(x).toLowerCase()))return false;
   const required=String(p.candidateCategory||'').trim().toLowerCase();
   if(required&&String(q.candidateCategory||q.candidate_category||'').trim().toLowerCase()&&String(q.candidateCategory||q.candidate_category).trim().toLowerCase()!==required)return false;
 }
 return true;
}
function getUserAvailableQuestions(){return questions.filter(questionVisibleToCurrentUser)}
function challengeMatchesUser(c){
 const p=readProfile(); if(!current||!p.completed)return true;
 const registered=(p.registeredSubjects||[]).map(x=>String(x).trim().toLowerCase());
 const challengeSubjects=(Array.isArray(c.subjects)&&c.subjects.length?c.subjects:(Array.isArray(c.questions)?c.questions.map(q=>q.subject||'General'):[])).map(x=>String(x).trim().toLowerCase()).filter(Boolean);
 if(!registered.length||challengeSubjects.some(subject=>!registered.includes(subject)))return false;
 const audience=String(c.requiredCategory||c.audience||'all').trim().toLowerCase();
 if(!audience||audience==='all'||audience==='all eligible users')return true;
 if(['utme','wassce'].includes(audience))return p.academicLevel==='Secondary'&&(p.exams||[]).some(x=>x.toLowerCase()===audience);
 if(['100 level','200 level','300 level'].includes(audience))return p.academicLevel==='Tertiary'&&String(p.class||'').toLowerCase()===audience;
 return p.academicLevel==='Secondary'&&String(p.candidateCategory||'').trim().toLowerCase()===audience;
}
let sessionMonitorStarted=false,sessionMissCount=0;
function startSingleDeviceSessionMonitor(){
 if(sessionMonitorStarted)return;sessionMonitorStarted=true;
 document.addEventListener('visibilitychange',()=>{sessionMissCount=0;});
 setInterval(async()=>{
  if(!current||!serverReady||document.visibilityState!=='visible')return;
  try{
   const r=await fetch('/api/data?ping=1',{cache:'no-store',credentials:'same-origin'});
   // A slow or failed response (idle database, dropped connection, resumed tab) is not a sign-out.
   if(!r.ok)return;
   const d=await r.json();
   if(d.ok===false)return;
   if(d.signedIn){sessionMissCount=0;return;}
   if(++sessionMissCount<3)return;
   sessionMissCount=0;
   current=null;await loadSharedData();current=null;showAuth('This account was signed in on another device. Please sign in again to continue.');
  }catch(e){/* Temporary network failures should not sign the user out. */}
 },12000);
}
startSingleDeviceSessionMonitor();

function showHome(){
 if(!current){showAuth();return}
 app().innerHTML=`<section class="hero hero-compact"><div class="hero-title hero-title-image"><img class="ace-quiz-arena-wordmark" src="assets/ace-quiz-arena-logo.png" alt="ACE Quiz Arena"></div><div class="hero-tagline">Secondary &amp; Tertiary quizzes</div><div class="hero-modes"><span>📝 Practice</span><span>⏱️ Timed exams</span><span>🏆 Challenges</span></div></section>
 <h2 class="section-title">Choose your level</h2><div class="grid">
 <div class="card"><h3>🎓 Tertiary</h3><p>100 Level, 200 Level and 300 Level quizzes across subjects.</p><button class="btn" onclick="gotoCategory('Tertiary')">Explore Tertiary</button></div>
 <div class="card"><h3>📚 Secondary</h3><p>UTME, WASSCE and other secondary-level quizzes.</p><button class="btn" onclick="gotoCategory('Secondary')">Explore Secondary</button></div>
 <div class="card"><h3>🏆 Quiz Challenge</h3><p>Standard quizzes created and timed by ACE Quiz Arena.</p><button class="btn green" onclick="gotoChallenges()">Take a Challenge</button></div></div>`;
 addThemeButton();
 updateThemeButton();
 updateAuth();
}
function showLevels(){showCategory("Secondary")}
function practiceNow(){
 if(!current){showAuth("Please sign in before practicing.");return;}
 if(!requireCompletedProfile()){showProfile();return;}
 const p=readProfile();
 if(p.academicLevel==="Tertiary"){
   // The category list is already filtered by the user's class, faculty, and department.
   showCategory("Tertiary");
 } else if(p.academicLevel==="Secondary"){
   // Only the user's registered examination categories are shown.
   showCategory("Secondary");
 } else { showProfile(); }
}
function showCategory(level){
 const visibleQuestions=getUserAvailableQuestions();const cats=[...new Set(visibleQuestions.filter(x=>x.level===level).map(x=>x.category))];
 app().innerHTML=`<h1>${level} Section</h1><div class="grid">${cats.map(c=>`<div class="card"><h3>${escapeHtml(c)}</h3><p>${visibleQuestions.filter(x=>x.level===level&&x.category===c).length} question(s) available.</p><button class="btn" onclick="setupQuiz('${escapeHtml(level)}','${escapeHtml(c)}')">Start</button></div>`).join("")}</div>`;
}
function setupQuiz(level,category){
 if(!requireCompletedProfile())return;
 const isUTME=category==='UTME';
 const isYearAware=['UTME','WASSCE'].includes(category);
 const years=isYearAware?[...new Set(questions.filter(x=>questionVisibleToCurrentUser(x)&&x.level===level&&x.category===category&&String(x.year||'').trim()).map(x=>String(x.year).trim()))].sort((a,b)=>Number(b)-Number(a)):[];
 const subjects=[...new Set(questions.filter(x=>questionVisibleToCurrentUser(x)&&x.level===level&&x.category===category).map(x=>x.subject||"General"))].sort();
 const isTertiary=level==='Tertiary';
 if(!subjects.length){alert("No questions are available for this quiz.");return}
 quizPicker={level,category,isUTME,yearsSelected:isYearAware?[]:[],subjectsSelected:[],maxSubjects:isUTME?4:(isTertiary?1:subjects.length)};
 app().innerHTML=`<h1>${escapeHtml(category)} Quiz</h1>
 <div class="card quiz-setup">
   <div class="form">
     <label>Mode</label><select id="mode" onchange="toggleQuizTime();updateUTMEModeUI()">${isUTME?`<option value="practice">Practice Mode</option><option value="exam">Exam Mode</option><option value="standard_utme">Standard UTME Mode</option>`:`<option value="practice">Practice Mode</option><option value="exam">Exam Mode</option>`}</select>
     ${isYearAware?`<div class="utme-selection-card"><button class="btn" type="button" onclick="openExamYearPicker()">☰ Select ${escapeHtml(category)} Years & Subjects</button><p id="examYearSelectionSummary" class="muted">No year or subject selected yet.</p></div>`:`<div id="subjectSelection"><label>${isTertiary?'Courses':'Subjects'} <span class="muted">(${isTertiary?'select one':'select one or more'})</span></label>
     <div class="subject-list">${subjects.map(sub=>`<label class="pick-item"><input type="checkbox" class="quiz-subject" value="${escapeHtml(sub)}" onchange="updateQuizSubjectSelection('${escapeHtml(level)}','${escapeHtml(category)}',${subjects.length})"><span><b>${escapeHtml(sub)}</b><small>${questions.filter(x=>questionVisibleToCurrentUser(x)&&x.level===level&&x.category===category&&(x.subject||"General")===sub).length} question(s)</small></span></label>`).join("")}</div></div>`}
     <div id="quizSubjectControls"></div>
     <div id="quizTime"><label>Time limit (minutes) — required for Exam Mode</label><input id="mins" type="number" min="1" value="10"></div>
     <br><button class="btn" onclick="prepareQuiz('${escapeHtml(level)}','${escapeHtml(category)}')">Begin Quiz</button>
   </div>
 </div>
 ${isYearAware?`<div id="examYearPickerModal" class="modal-backdrop" onclick="closeExamYearPicker(event)"><div class="modal-card" onclick="event.stopPropagation()"><div class="modal-head"><h2>Select ${escapeHtml(category)} Years & Subjects</h2><button class="modal-close" type="button" onclick="closeExamYearPicker()">×</button></div><h3>Select years</h3><select id="examYearDropdown" class="exam-year-dropdown" multiple size="1" onchange="updateExamYearSelection()" aria-label="Select exam years">${years.length?years.map(y=>`<option value="${escapeHtml(y)}">${escapeHtml(y)}</option>`).join(''):`<option disabled>No years available</option>`}</select><h3>Subjects ${isUTME?'<span class="muted">(Standard UTME: choose 3 subjects; English is automatically included)</span>':''}</h3><div class="subject-list">${subjects.map(sub=>`<label class="pick-item"><input type="checkbox" class="exam-subject" value="${escapeHtml(sub)}" onchange="updateExamSubjectSelection()"><span><b>${escapeHtml(sub)}</b></span></label>`).join('')}</div><p id="examYearPickerMessage" class="notice" style="display:none"></p><div class="form-actions"><button class="btn" type="button" onclick="applyExamYearPicker()">Apply Selection</button><button class="btn light" type="button" onclick="closeExamYearPicker()">Cancel</button></div></div></div>`:''}`;
 toggleQuizTime();if(isYearAware)updateExamSubjectSelection();if(isUTME)updateUTMEModeUI();
}
let quizPicker={level:'',category:'',isUTME:false,yearsSelected:[],subjectsSelected:[],maxSubjects:4};
function openExamYearPicker(){
 const modal=document.getElementById('examYearPickerModal');if(!modal)return;
 const yearSelect=document.getElementById('examYearDropdown');if(yearSelect)[...yearSelect.options].forEach(o=>o.selected=quizPicker.yearsSelected.includes(o.value));
 document.querySelectorAll('.exam-subject').forEach(x=>x.checked=quizPicker.subjectsSelected.includes(x.value));
 if(quizPicker.isUTME&&isStandardUTMEMode()){const english=document.querySelector('.exam-subject[value="English"]');if(english)english.checked=true;}
 updateExamYearSelection();updateExamSubjectSelection();modal.classList.add('open');
}
function closeExamYearPicker(e){if(e&&e.target!==e.currentTarget)return;document.getElementById('examYearPickerModal')?.classList.remove('open')}
function toggleAllExamYears(checked){const sel=document.getElementById('examYearDropdown');if(sel)[...sel.options].forEach(o=>o.selected=checked);updateExamYearSelection()}
function updateExamYearSelection(){
 const sel=document.getElementById('examYearDropdown');quizPicker.yearsSelected=sel?[...sel.selectedOptions].map(x=>x.value):[];
 updateExamAvailability();
}
function updateExamSubjectSelection(){
 const boxes=[...document.querySelectorAll('.exam-subject')];let checked=boxes.filter(x=>x.checked);
 if(quizPicker.isUTME&&isStandardUTMEMode()){const english=boxes.find(x=>x.value==='English');if(english)english.checked=true;checked=boxes.filter(x=>x.checked);const nonEnglish=checked.filter(x=>x.value!=='English');if(nonEnglish.length>3)nonEnglish.slice(3).forEach(x=>x.checked=false);checked=boxes.filter(x=>x.checked);}
 else if(quizPicker.isUTME&&checked.length>4){checked[checked.length-1].checked=false;checked=boxes.filter(x=>x.checked);}
 quizPicker.subjectsSelected=checked.map(x=>x.value);updateExamAvailability();
}
function updateExamAvailability(){
 const years=quizPicker.yearsSelected,selected=quizPicker.subjectsSelected;
 document.querySelectorAll('.exam-subject').forEach(box=>{const count=questions.filter(x=>x.level===quizPicker.level&&x.category===quizPicker.category&&(x.subject||'General')===box.value&&(!years.length||years.includes(String(x.year||'').trim()))).length;const small=box.parentElement.querySelector('small');if(small)small.textContent=`${count} question(s)`;box.disabled=count===0||(quizPicker.isUTME&&isStandardUTMEMode()&&box.value==='English');});
 const summary=document.getElementById('examYearSelectionSummary');if(summary)summary.textContent=`Years: ${years.length?years.join(', '):'None'} · Subjects: ${selected.length?selected.join(', '):'None'}`;
}
function showExamPickerMessage(msg){const el=document.getElementById('examYearPickerMessage');if(el){el.textContent=msg;el.style.display='block';setTimeout(()=>{if(el)el.style.display='none'},2500)}}
function applyExamYearPicker(){
 const years=[...(document.getElementById('examYearDropdown')?.selectedOptions||[])].map(x=>x.value),subjects=[...document.querySelectorAll('.exam-subject:checked')].map(x=>x.value);
 if(!years.length)return showExamPickerMessage(`Select at least one ${quizPicker.category} exam year.`);
 if(quizPicker.isUTME&&isStandardUTMEMode()){const nonEnglish=subjects.filter(x=>x!=='English');if(!subjects.includes('English')||nonEnglish.length!==3)return showExamPickerMessage('Standard UTME requires English plus exactly 3 other subjects.');}
 else if(!subjects.length)return showExamPickerMessage(`Select at least one ${quizPicker.category} subject.`);
 quizPicker.yearsSelected=years;quizPicker.subjectsSelected=subjects;document.getElementById('examYearPickerModal')?.classList.remove('open');
 updateYearAwareSubjectControls();
 const summary=document.getElementById('examYearSelectionSummary');if(summary)summary.textContent=`Years: ${years.join(', ')} · Subjects: ${subjects.join(', ')}`;
}
function updateYearAwareSubjectControls(){
 const controls=document.getElementById('quizSubjectControls');if(!controls)return;const standard=quizPicker.isUTME&&isStandardUTMEMode();
 controls.innerHTML=quizPicker.subjectsSelected.map(subject=>quizSubjectControlHTML(quizPicker.level,quizPicker.category,subject,quizPicker.yearsSelected,standard)).join('');
 quizPicker.subjectsSelected.forEach(subject=>renderTopicsForSubject(quizPicker.level,quizPicker.category,subject,quizPicker.yearsSelected,standard));
}
function openUTMEPicker(){
 const modal=document.getElementById('utmePickerModal');if(!modal)return;
 document.querySelectorAll('.utme-year').forEach(x=>x.checked=quizPicker.yearsSelected.includes(x.value));
 document.querySelectorAll('.utme-subject').forEach(x=>x.checked=quizPicker.subjectsSelected.includes(x.value));
 if(isStandardUTMEMode()){
   const english=document.querySelector('.utme-subject[value="English"]');
   if(english)english.checked=true;
 }
 updateUTMEYearSelection();updateUTMEModeUI();modal.classList.add('open');
}
function closeUTMEPicker(e){if(e&&e.target!==e.currentTarget)return;document.getElementById('utmePickerModal')?.classList.remove('open')}
function toggleAllUTMEYears(checked){document.querySelectorAll('.utme-year').forEach(x=>x.checked=checked);updateUTMEYearSelection()}
function updateUTMEYearSelection(){
 const years=[...document.querySelectorAll('.utme-year:checked')].map(x=>x.value);
 quizPicker.yearsSelected=years;
 const all=document.getElementById('selectAllUTMEYears');if(all)all.checked=years.length>0&&years.length===document.querySelectorAll('.utme-year').length;
 updateUTMEAvailability();
}
function isStandardUTMEMode(){return quizPicker.isUTME&&document.getElementById('mode')?.value==='standard_utme'}
function updateUTMEModeUI(){
 const standard=isStandardUTMEMode();
 const time=document.getElementById('quizTime');
 if(time)time.style.display=standard?'none':(document.getElementById('mode')?.value==='exam'?'block':'none');
 if(document.querySelector('.exam-subject')){updateExamSubjectSelection();return;}
}
function updateUTMESubjectSelection(){
 const boxes=[...document.querySelectorAll('.utme-subject')];let checked=boxes.filter(x=>x.checked);
 if(isStandardUTMEMode()){
   const english=boxes.find(x=>x.value==='English');
   if(english)english.checked=true;
   checked=boxes.filter(x=>x.checked);
   const nonEnglish=checked.filter(x=>x.value!=='English');
   if(nonEnglish.length>3){nonEnglish.slice(3).forEach(x=>x.checked=false);checked=boxes.filter(x=>x.checked);showUTMEMessage('Standard UTME requires exactly 3 subjects in addition to English.');}
 }else if(checked.length>4){checked[checked.length-1].checked=false;checked=boxes.filter(x=>x.checked);showUTMEMessage('You can select a maximum of 4 subjects.');}
 quizPicker.subjectsSelected=checked.map(x=>x.value);updateUTMEAvailability();
}
function updateUTMEAvailability(){
 const years=quizPicker.yearsSelected, selected=quizPicker.subjectsSelected;
 document.querySelectorAll('.utme-subject').forEach(box=>{const count=questions.filter(x=>questionVisibleToCurrentUser(x)&&x.level==='Secondary'&&x.category==='UTME'&&(x.subject||'General')===box.value&&(!years.length||years.includes(String(x.year||'').trim()))).length;const small=box.parentElement.querySelector('small');if(small)small.textContent=`${count} question(s)`;box.disabled=count===0 || (isStandardUTMEMode()&&box.value==='English');});
 const summary=document.getElementById('utmeSelectionSummary');if(summary)summary.textContent=`Years: ${years.length?years.join(', '):'None'} · Subjects: ${selected.length?selected.join(', '):'None'}`;
}
function showUTMEMessage(msg){const el=document.getElementById('utmePickerMessage');if(el){el.textContent=msg;el.style.display='block';setTimeout(()=>{if(el)el.style.display='none'},2500)}}
function applyUTMEPicker(){
 const years=[...document.querySelectorAll('.utme-year:checked')].map(x=>x.value),subjects=[...document.querySelectorAll('.utme-subject:checked')].map(x=>x.value);
 if(!years.length)return showUTMEMessage('Select at least one UTME year.');
 if(isStandardUTMEMode()){
   const nonEnglish=subjects.filter(x=>x!=='English');
   if(!subjects.includes('English')||nonEnglish.length!==3)return showUTMEMessage('Standard UTME requires English plus exactly 3 other subjects.');
 }else{
   if(!subjects.length)return showUTMEMessage('Select at least one UTME subject.');
   if(subjects.length===4&&!subjects.includes('English'))return showUTMEMessage('English must be one of the subjects when 4 UTME subjects are selected.');
 }
 quizPicker.yearsSelected=years;quizPicker.subjectsSelected=subjects;
 document.getElementById('utmePickerModal')?.classList.remove('open');
 updateUTMESubjectControls();
 const summary=document.getElementById('utmeSelectionSummary');if(summary)summary.textContent=`Years: ${years.join(', ')} · Subjects: ${subjects.join(', ')}`;
}
function updateUTMESubjectControls(){
 const controls=document.getElementById('quizSubjectControls');if(!controls)return;
 const standard=isStandardUTMEMode();
 controls.innerHTML=quizPicker.subjectsSelected.map(subject=>quizSubjectControlHTML('Secondary','UTME',subject,quizPicker.yearsSelected,standard)).join('');
 quizPicker.subjectsSelected.forEach(subject=>renderTopicsForSubject('Secondary','UTME',subject,quizPicker.yearsSelected,standard));
}
function toggleQuizTime(){const mode=document.getElementById('mode')?.value;const box=document.getElementById('quizTime');if(box)box.style.display=mode==='exam'?'block':'none'}
function updateQuizSubjectSelection(level,category,maxSubjects){
 const boxes=[...document.querySelectorAll('.quiz-subject')];let checked=boxes.filter(b=>b.checked);
 if(level==='Tertiary'&&checked.length>1){checked.filter(b=>b.checked).slice(0,-1).forEach(b=>b.checked=false);checked=boxes.filter(b=>b.checked);}
 if(checked.length>maxSubjects){checked[checked.length-1].checked=false;checked=boxes.filter(b=>b.checked);alert(`You can select a maximum of ${maxSubjects} subject${maxSubjects===1?'':'s'}.`)}
 const controls=document.getElementById('quizSubjectControls');if(!controls)return;
 controls.innerHTML=checked.map(b=>quizSubjectControlHTML(level,category,b.value,[])).join('');
 checked.forEach(b=>renderTopicsForSubject(level,category,b.value,[]));
}
function quizSubjectControlHTML(level,category,subject,years=[],standard=false){
 const available=questions.filter(x=>questionVisibleToCurrentUser(x)&&x.level===level&&x.category===category&&(x.subject||'General')===subject&&(!years.length||years.includes(String(x.year||'').trim()))).length;
 const fixed=standard?(subject==='English'?60:40):null;
 return `<div class="quiz-subject-control" data-subject="${escapeHtml(subject)}"><h3>${escapeHtml(subject)}</h3><label>Number of questions</label><input class="subject-count" data-subject="${escapeHtml(subject)}" type="number" min="1" max="${standard?fixed:available}" value="${standard?fixed:Math.min(10,available)}" ${standard?'readonly':''}>${standard?`<p class="muted">Fixed for Standard UTME · ${fixed} questions · All topics selected</p>`:''}<div id="topics_${encodeURIComponent(subject)}" class="topic-picker"><p class="muted">Loading topics…</p></div></div>`;
}
function renderTopicsForSubject(level,category,subject,years=[],standard=false){
 const id='topics_'+encodeURIComponent(subject),box=document.getElementById(id);if(!box)return;
 const topicRows=questions.filter(x=>questionVisibleToCurrentUser(x)&&x.level===level&&x.category===category&&(x.subject||'General')===subject&&(!years.length||years.includes(String(x.year||'').trim())));
 const topics=[...new Set(topicRows.map(x=>String(x.topic||'').trim()).filter(Boolean))].sort();
 box.innerHTML=topics.length?`<label>Topics ${standard?'<span class="muted">(all selected)</span>':'<span class="muted">(required)</span>'}</label>${standard?'':`<label class="pick-item select-all-topic"><input type="checkbox" class="select-all-topic-checkbox" onchange="toggleAllTopics('${escapeHtml(id)}',this.checked)"><span><b>Select All</b></span></label>`}<div class="topic-list">${topics.map(t=>`<label class="pick-item"><input type="checkbox" class="quiz-topic" value="${escapeHtml(t)}" ${standard?'checked':''} ${standard?'disabled':''}><span>${escapeHtml(t)}</span></label>`).join('')}</div>`:`<label>Topics</label><p class="muted">No topic has been assigned to these questions yet.</p>`;
}
function toggleAllTopics(containerId,checked){const box=document.getElementById(containerId);box?.querySelectorAll('.quiz-topic').forEach(x=>x.checked=checked)}
function isPassageQuestion(q){return hasPassageContent(q)||/comprehension|passage/i.test(String(q?.topic||''));}
function isComprehensionTopic(topic){return /comprehension|reading\s+comprehension/i.test(String(topic||'').trim());}
function shuffleItems(items){return [...items].sort(()=>Math.random()-.5);}
function passageGroups(items){const groups=new Map();items.filter(hasPassageContent).forEach(q=>{const key=passageGroupKey(q);if(!groups.has(key))groups.set(key,[]);groups.get(key).push(q);});return [...groups.entries()].map(([id,questions])=>({id,questions}));}
function selectEnglishQuizQuestions(items,count,topics=[],allTopics=false,standard=false){
 const available=[...items],groups=passageGroups(available.filter(hasPassageContent));
 const comprehensionOnly=topics.length===1&&isComprehensionTopic(topics[0]);
 if(comprehensionOnly)return available.sort((a,b)=>Number(hasPassageContent(b))-Number(hasPassageContent(a)));
 if(!groups.length)return shuffleItems(available).slice(0,count);
 const chosenGroup=groups[Math.floor(Math.random()*groups.length)],chosenPassage=chosenGroup.questions,nonPassage=shuffleItems(available.filter(q=>!hasPassageContent(q)));
 return [...chosenPassage,...nonPassage.slice(0,Math.max(0,count-chosenPassage.length))].sort((a,b)=>Number(hasPassageContent(b))-Number(hasPassageContent(a)));
}
function prepareQuiz(level,category){
 if(!current){showAuth("Please sign in or create an account before starting a quiz.");return}
 const isUTME=category==='UTME';
 const mode=document.getElementById('mode').value;
 const yearAware=['UTME','WASSCE'].includes(category);
 const subjects=yearAware?quizPicker.subjectsSelected:[...document.querySelectorAll('.quiz-subject:checked')].map(x=>x.value);
 const years=yearAware?quizPicker.yearsSelected:[];
 if(!subjects.length){alert('Select at least one subject.');return}
 if(yearAware&&!years.length){alert(`Select at least one ${category} exam year.`);return}
 if(isUTME&&mode==='standard_utme'){
   const nonEnglish=subjects.filter(s=>s!=='English');
   if(!subjects.includes('English')||nonEnglish.length!==3){alert('Standard UTME requires English plus exactly 3 other subjects.');return}
   const orderedSubjects=[...subjects.filter(s=>s==='English'),...subjects.filter(s=>s!=='English')];
   const requiredPlans=orderedSubjects.map(subject=>({subject,count:subject==='English'?60:40,topics:'ALL',allTopics:true}));
   const pool=[];
   for(const plan of requiredPlans){
     const subjectPool=questions.filter(x=>questionVisibleToCurrentUser(x)&&x.level===level&&x.category===category&&(x.subject||'General')===plan.subject&&(!years.length||years.includes(String(x.year||'').trim())));
     if(subjectPool.length<plan.count){alert(`Standard UTME needs ${plan.count} questions for ${plan.subject}, but only ${subjectPool.length} are available in the selected year(s).`);return}
     const chosen=plan.subject.toLowerCase().includes('english')?selectEnglishQuizQuestions(subjectPool,plan.count,['ALL'],true,true):shuffleItems(subjectPool).slice(0,plan.count);
     if(chosen.length<plan.count){alert(`Standard UTME needs ${plan.count} English questions while using no more than one comprehension passage. The selected years have only ${chosen.length} eligible English questions after keeping passages together.`);return}
     pool.push(...chosen.map(x=>({...x,quizSubject:plan.subject})));
   }
   quiz={pool,index:0,answers:{},mode:'standard_utme',seconds:120*60,title:'UTME Standard Mode',subjectPlans:requiredPlans,subjectIndex:0,level:'Secondary',category:'UTME'};
   renderQuestion();quiz.timer=setInterval(tick,1000);return;
 }
 if(isUTME&&subjects.length===4&&!subjects.includes('English')){alert('English must be one of the subjects when 4 UTME subjects are selected.');return}
 const subjectPlans=[];
 for(const subject of subjects){
   const countEl=document.querySelector(`.subject-count[data-subject="${CSS.escape(subject)}"]`);const count=Math.max(1,Number(countEl?.value||0));
   const topicBox=document.getElementById('topics_'+encodeURIComponent(subject));const topics=[...topicBox?.querySelectorAll('.quiz-topic:checked')||[]].map(x=>x.value);
   const allTopicCount=topicBox?.querySelectorAll('.quiz-topic').length||0;
   if(!topics.length){alert(`Select at least one topic for ${subject}.`);return}
   const available=questions.filter(x=>questionVisibleToCurrentUser(x)&&x.level===level&&x.category===category&&(x.subject||'General')===subject&&(!years.length||years.includes(String(x.year||'').trim())));
   if(count>available.length){alert(`There are not enough questions available for ${subject} in the selected year(s).`);return}
   subjectPlans.push({subject,count,topics,allTopics:topics.length===allTopicCount});
 }
 const mins=mode==='exam'?Number(document.getElementById('mins')?.value||0):null;if(mode==='exam'&&(!mins||mins<1)){alert('Enter a valid exam time limit.');return}
 const pool=[];
 if(isUTME)subjectPlans.sort((a,b)=>(a.subject==='English'?-1:b.subject==='English'?1:0));
 for(const plan of subjectPlans){
   const allSubjectPool=questions.filter(x=>questionVisibleToCurrentUser(x)&&x.level===level&&x.category===category&&(x.subject||'General')===plan.subject&&(!years.length||years.includes(String(x.year||'').trim())));
   const topicPool=allSubjectPool.filter(x=>plan.topics.includes(String(x.topic||'').trim()));
   let chosen;const comprehensionOnly=plan.topics.length===1&&isComprehensionTopic(plan.topics[0]);
   if(plan.subject.toLowerCase().includes('english')){
     const hasComprehensionTopic=plan.topics.some(isComprehensionTopic)||plan.allTopics;
     const eligiblePassages=hasComprehensionTopic?allSubjectPool.filter(hasPassageContent):[];
     const eligibleNonPassages=topicPool.filter(x=>!hasPassageContent(x));
     const selectionPool=[...eligiblePassages,...eligibleNonPassages];
     chosen=selectEnglishQuizQuestions(selectionPool,plan.count,plan.topics,plan.allTopics,false);
   }else{if(topicPool.length<plan.count){alert(`There are only ${topicPool.length} questions matching the selected years and topics for ${plan.subject}. Reduce the question count or select more years/topics.`);return;}chosen=shuffleItems(topicPool).slice(0,plan.count);}
   if(!comprehensionOnly&&chosen.length<plan.count){alert(`Only ${chosen.length} ${plan.subject} questions can be selected while keeping the full passage together and limiting this quiz to one passage. Reduce the requested question count or add more non-comprehension questions.`);return;}
   pool.push(...chosen.map(x=>({...x,quizSubject:plan.subject})));
 }
 quiz={pool,index:0,answers:{},mode,seconds:mode==='exam'?mins*60:null,title:`${category} ${mode} quiz`,subjectPlans,subjectIndex:0,level,category};
 renderQuestion();if(quiz.seconds!==null)quiz.timer=setInterval(tick,1000);
}
function startQuiz(level,category,standard=null){
 if(!requireCompletedProfile())return;
 if(standard){
   if(!current){showAuth("Please sign in or create an account before starting a quiz.");return}
   const pool=(standard.questions?.length?[...standard.questions]:questions.filter(x=>standard.questionIds?.includes(x.id))).sort(()=>Math.random()-.5).slice(0,standard.count);
   if(!pool.length)return alert('No questions are available for this challenge.');
   quiz={pool,index:0,answers:{},mode:'exam',seconds:standard.minutes*60,title:standard.title,subjectPlans:[]};renderQuestion();quiz.timer=setInterval(tick,1000);return;
 }
 setupQuiz(level,category);
}
function currentQuizSubject(){return quiz?.pool[quiz.index]?.quizSubject||quiz?.pool[quiz.index]?.subject||''}
function solutionBlock(q){
 if(!q||!(q.explanation||q.solutionImage))return '';
 return `<div class="explanation"><div class="explanation-head"><span class="explanation-icon" aria-hidden="true">💡</span><strong>Solution</strong></div>${q.solutionImage?`<div class="solution-image"><img src="${escapeHtml(q.solutionImage)}" alt="Solution image"></div>`:''}${q.explanation?`<p>${escapeHtml(q.explanation)}</p>`:''}</div>`;
}
function resultHeroHtml(scoreText,pct,subtitle){
 const msg=pct>=80?'Outstanding work!':pct>=60?'Great job!':pct>=40?'Good effort. Keep practising.':'Every attempt makes you stronger.';
 return `<div class="result-hero"><div class="score-ring" style="--pct:${pct}"><div class="score-ring-inner"><strong>${escapeHtml(scoreText)}</strong><span>${pct}%</span></div></div><div class="result-msg"><span class="eyebrow">Quiz complete</span><h1>${escapeHtml(subtitle||'Quiz')}</h1><p class="result-verdict">${msg}</p></div></div>`;
}
function subjectRowHtml(subject,correct,total){
 const pct=total?Math.round(correct/total*100):0;
 return `<div class="subject-row"><div class="subject-row-top"><b>${escapeHtml(subject)}</b><span>${correct}/${total} · ${pct}%</span></div><div class="bar"><i style="width:${pct}%"></i></div></div>`;
}
function persistPracticeQuiz(){try{if(quiz&&quiz.mode==='practice')localStorage.setItem(PRACTICE_KEY,JSON.stringify({t:Date.now(),quiz:{...quiz,timer:null}}));}catch{}}
function clearPracticeQuiz(){try{localStorage.removeItem(PRACTICE_KEY);}catch{}}
function renderQuestion(){
 persistPracticeQuiz();
 const x=quiz.pool[quiz.index],selected=quiz.answers[x.id],subject=currentQuizSubject();quiz.subjectPos=quiz.subjectPos||{};if(subject)quiz.subjectPos[subject]=quiz.index;
 // Prevent the browser from carrying focus/highlight from the previous question.
 if(document.activeElement && document.activeElement.classList?.contains('option'))document.activeElement.blur();
 const isPractice=quiz.mode==='practice';
 const hasAnswer=selected!==undefined && selected!==null;
 app().innerHTML=`<div class="quiz"><div class="quiz-head"><div><span class="badge">${quiz.mode==='practice'?'Practice':'Exam'} Mode</span><h1>${escapeHtml(quiz.title)}</h1><p class="muted">${subject?`Subject: <strong>${escapeHtml(subject)}</strong> · `:''}Question ${quiz.index+1} of ${quiz.pool.length}</p>${quizSubjectNavHtml()}</div>${quiz.seconds!==null?`<div class="timer" id="timer">${fmt(quiz.seconds)}</div>`:''}</div>
 <div class="question-box">${hasPassageContent(x)&&passageTextOf(x)?`<section class="comprehension-passage"><div class="passage-heading">${escapeHtml(x.passageTitle||'Comprehension Passage')}</div><div class="passage-text">${escapeHtml(passageTextOf(x))}</div></section>`:''}<h2>${escapeHtml(x.q)}</h2>${x.image?`<div class="quiz-image"><img src="${x.image}" alt="Question diagram"></div>`:''}${x.options.map((o,i)=>{
   const correct=Number(i)===Number(x.answer);
   const wrongPicked=hasAnswer && Number(selected)===Number(i) && !correct;
   const cls=isPractice&&hasAnswer?(correct?'correct':wrongPicked?'wrong':''):(hasAnswer&&Number(selected)===Number(i)?'selected':'');
   const mark=isPractice&&hasAnswer?(correct?' ✓ Correct':wrongPicked?' ✕ Your answer':'') : '';
   return `<button class="option ${cls}" onclick="answer(${i})" ${isPractice&&hasAnswer?'disabled':''}>${optionLabel(i)}. ${escapeHtml(optionText(o))}${mark?`<span class="answer-mark">${mark}</span>`:''}</button>`;
 }).join('')}
 ${isPractice&&hasAnswer?solutionBlock(x):''}
 ${quizPaletteHtml()}<div class="quiz-nav-actions">${quizIsMultiSubject()&&quiz.index>0?'<button class="btn light" type="button" onclick="prevQuestion()">← Previous</button>':''}<button class="btn" onclick="nextQuestion()">${quiz.index===quiz.pool.length-1?'Finish':'Next'}</button></div></div><button class="calculator-toggle btn light" type="button" onclick="toggleQuizCalculator()">🧮 Calculator</button><div id="quizCalculator" class="quiz-calculator" hidden><div class="calculator-display" id="calculatorDisplay">0</div><div class="calculator-keys">${['7','8','9','÷','4','5','6','×','1','2','3','−','0','.','C','+','=','⌫'].map(k=>`<button type="button" onclick="calculatorPress('${k}')">${k}</button>`).join('')}</div></div></div>`;
}
function quizSubjectList(){const seen=[];(quiz?.pool||[]).forEach(q=>{const s=q.quizSubject||q.subject||'General';if(!seen.includes(s))seen.push(s);});return seen;}
function quizIsMultiSubject(){return quizSubjectList().length>1;}
function quizSubjectNavHtml(){
 if(!quizIsMultiSubject())return '';
 const cur=currentQuizSubject();
 return `<div class="quiz-subject-nav" role="tablist" aria-label="Subjects">${quizSubjectList().map(s=>{const qs=quiz.pool.filter(q=>(q.quizSubject||q.subject||'General')===s),done=qs.filter(q=>quiz.answers[q.id]!==undefined&&quiz.answers[q.id]!==null).length;return `<button class="subject-tab${s===cur?' active':''}" type="button" role="tab" aria-selected="${s===cur}" onclick="goQuizSubject(${escapeHtml(JSON.stringify(s))})">${escapeHtml(s)}<small>${done}/${qs.length}</small></button>`}).join('')}</div>`;
}
function quizPaletteHtml(){
 if(!quizIsMultiSubject())return '';
 const cur=currentQuizSubject();
 return `<div class="quiz-palette" aria-label="Questions in ${escapeHtml(cur)}">${quiz.pool.map((q,i)=>({q,i})).filter(o=>(o.q.quizSubject||o.q.subject||'General')===cur).map((o,n)=>{const a=quiz.answers[o.q.id];const done=a!==undefined&&a!==null;return `<button type="button" class="palette-btn${done?' done':''}${o.i===quiz.index?' current':''}" onclick="goQuizIndex(${o.i})" aria-label="Question ${n+1}${done?' answered':''}">${n+1}</button>`}).join('')}</div>`;
}
function goQuizIndex(i){if(!quiz||i<0||i>=quiz.pool.length)return;quiz.index=i;renderQuestion();}
function goQuizSubject(subject){
 const pos=quiz.subjectPos?.[subject];
 const idx=Number.isInteger(pos)&&(quiz.pool[pos]?.quizSubject||quiz.pool[pos]?.subject||'General')===subject?pos:quiz.pool.findIndex(q=>(q.quizSubject||q.subject||'General')===subject);
 if(idx>=0){quiz.index=idx;renderQuestion();}
}
function prevQuestion(){if(quiz&&quiz.index>0){quiz.index--;renderQuestion();}}
function answer(i){
 if(quiz.mode==='practice' && quiz.answers[quiz.pool[quiz.index].id]!==undefined)return;
 quiz.answers[quiz.pool[quiz.index].id]=i;
 renderQuestion();
}
function nextQuestion(){if(quiz.index===quiz.pool.length-1){if(quizIsMultiSubject()&&quiz.mode!=='practice'){const left=quiz.pool.filter(q=>quiz.answers[q.id]===undefined||quiz.answers[q.id]===null).length;if(left&&!confirm(`You have ${left} unanswered question(s) across your subjects. Submit anyway?`))return;}finishQuiz()}else{quiz.index++;renderQuestion()}}
function tick(){quiz.seconds--;let el=document.getElementById('timer');if(el)el.textContent=fmt(quiz.seconds);if(quiz.seconds<=0)finishQuiz()}
function finishQuiz(){
 if(!quiz)return;
 clearPracticeQuiz();
 if(quiz.timer){clearInterval(quiz.timer);quiz.timer=null;}
 const total=quiz.pool.length;
 let score=0;
 const subjectScores={};
 quiz.pool.forEach(q=>{
   const subject=q.quizSubject||q.subject||'General';
   if(!subjectScores[subject])subjectScores[subject]={correct:0,total:0};
   subjectScores[subject].total++;
   if(Number(quiz.answers[q.id])===Number(q.answer)){score++;subjectScores[subject].correct++;}
 });
 const isStandard=quiz.mode==='standard_utme';
 if(isStandard){
   const rawTotal=180;
   const scaled=Math.round(score/rawTotal*400);
   const overallPercentage=Math.round(score/rawTotal*100);
   saveQuizResult(score,rawTotal,quiz);
   lastExamReview={pool:quiz.pool.map(q=>({...q})),answers:{...quiz.answers},title:quiz.title,returnLevel:'Secondary'};
   const ordered=['English',...Object.keys(subjectScores).filter(s=>s!=='English')];
   const rows=ordered.filter(s=>subjectScores[s]).map(subject=>{const s=subjectScores[subject];return subjectRowHtml(subject,s.correct,s.total)}).join('');
   app().innerHTML=`<div class="card result-card">${resultHeroHtml(scaled+'/400',overallPercentage,'UTME Standard Mode')}<h2 class="result-subhead">Subject breakdown</h2><div class="subject-rows">${rows}${subjectRowHtml('Total',score,180)}</div><div class="form-actions"><button class="btn" onclick="showExamCorrections()">Review Corrections</button><button class="btn" onclick="showCategory('Secondary')">Take Another Quiz</button><button class="btn light" onclick="showHome()">Home</button></div></div>`;
   quiz=null;return;
 }
 const isFourSubjectUTME=String(quiz.category||'').toUpperCase()==='UTME' && new Set(quiz.pool.map(q=>String(q.quizSubject||q.subject||'').trim().toLowerCase())).size===4;
 const displayScore=isFourSubjectUTME?Math.round(score/Math.max(1,total)*400):score;
 const displayTotal=isFourSubjectUTME?400:total;
 const percentage=total?Math.round(score/total*100):0;
 saveQuizResult(displayScore,displayTotal,quiz);
 const rows=Object.entries(subjectScores).map(([subject,s])=>subjectRowHtml(subject,s.correct,s.total)).join('');
 const returnLevel=quiz.level||'Secondary';
 lastExamReview={pool:quiz.pool.map(q=>({...q})),answers:{...quiz.answers},title:quiz.title,returnLevel,challengeId:quiz.challengeId||''};
 const canSeeResults=!quiz.challengeId||challengeSetting(quiz.challengeId,'showResults');
 const canSeeCorrections=!quiz.challengeId||challengeSetting(quiz.challengeId,'showCorrections');
 const corrBtn=canSeeCorrections?'<button class="btn" onclick="showExamCorrections()">Review Corrections</button>':'';
 if(!canSeeResults){
   app().innerHTML=`<div class="card result-card"><div class="result-hero"><div class="result-msg"><span class="eyebrow">Quiz complete</span><h1>${escapeHtml(quiz.title||'Quiz')}</h1><p class="result-verdict">Your answers have been submitted. Results for this challenge have not been released yet.</p></div></div><div class="form-actions">${corrBtn}<button class="btn" onclick="gotoChallenges()">Browse Challenges</button><button class="btn light" onclick="showHome()">Home</button></div></div>`;
   quiz=null;return;
 }
 app().innerHTML=`<div class="card result-card">${resultHeroHtml(displayScore+'/'+displayTotal,percentage,quiz.title||'Quiz')}<h2 class="result-subhead">Subject breakdown</h2><div class="subject-rows">${rows||'<p class="muted">No questions were available.</p>'}</div><div class="form-actions">${corrBtn}<button class="btn" onclick="showCategory(${escapeHtml(JSON.stringify(returnLevel))})">Take Another Quiz</button><button class="btn light" onclick="showHome()">Home</button></div></div>`;
 quiz=null;
}
function showExamCorrections(){
 if(!lastExamReview)return;
 if(lastExamReview.challengeId&&!challengeSetting(lastExamReview.challengeId,'showCorrections')){alert('Corrections are not available for this challenge.');return;}
 const {pool,answers,title,returnLevel}=lastExamReview;
 const stat=q=>{const a=answers[q.id];return a===undefined||a===null?'skipped':Number(a)===Number(q.answer)?'correct':'wrong';};
 const label={correct:'Correct',wrong:'Incorrect',skipped:'Skipped'};
 const counts={correct:0,wrong:0,skipped:0};pool.forEach(q=>counts[stat(q)]++);
 const cards=pool.map((q,idx)=>{
  const st=stat(q),picked=answers[q.id];
  const opts=q.options.map((o,i)=>{
   const correct=Number(i)===Number(q.answer),mine=Number(picked)===Number(i)&&picked!==undefined&&picked!==null;
   const cls=correct?'is-correct':mine?'is-wrong':'';
   const tag=correct?(mine?'Your answer · Correct':'Correct answer'):mine?'Your answer':'';
   return `<div class="review-opt ${cls}"><span class="opt-letter">${optionLabel(i)}</span><span class="opt-text">${escapeHtml(optionText(o))}</span>${tag?`<span class="opt-tag">${tag}</span>`:''}</div>`;
  }).join('');
  return `<article class="review-q ${st}" data-status="${st}"><div class="review-q-head"><span class="q-num">${idx+1}</span><span class="status-pill ${st}">${label[st]}</span></div>${hasPassageContent(q)&&passageTextOf(q)?`<section class="comprehension-passage"><div class="passage-heading">${escapeHtml(q.passageTitle||'Comprehension Passage')}</div><div class="passage-text">${escapeHtml(passageTextOf(q))}</div></section>`:''}<p class="review-q-text">${escapeHtml(q.q)}</p>${q.image?`<div class="quiz-image"><img src="${q.image}" alt="Question diagram"></div>`:''}<div class="review-opts">${opts}</div>${solutionBlock(q)}</article>`;
 }).join('');
 app().innerHTML=`<div class="review-page" data-filter="all"><header class="review-hero"><div><span class="eyebrow">Review</span><h1>Corrections</h1><p>${escapeHtml(title||'Exam')}</p></div><div class="review-stats"><div class="stat ok"><b>${counts.correct}</b><span>Correct</span></div><div class="stat bad"><b>${counts.wrong}</b><span>Incorrect</span></div><div class="stat skip"><b>${counts.skipped}</b><span>Skipped</span></div></div></header><div class="review-filters" role="group" aria-label="Filter questions"><button type="button" class="chip active" onclick="filterCorrections('all',this)">All (${pool.length})</button><button type="button" class="chip" onclick="filterCorrections('wrong',this)">Incorrect (${counts.wrong})</button><button type="button" class="chip" onclick="filterCorrections('skipped',this)">Skipped (${counts.skipped})</button><button type="button" class="chip" onclick="filterCorrections('correct',this)">Correct (${counts.correct})</button></div><div class="review-list">${cards}</div><div class="form-actions">${lastExamReview.fromHistory?'<button class="btn" onclick="showHistory()">← Back to History</button>':`<button class="btn" onclick="showCategory(${escapeHtml(JSON.stringify(returnLevel))})">Take Another Quiz</button>`}<button class="btn light" onclick="showHome()">Home</button></div></div>`;
}
function filterCorrections(kind,btn){
 const page=document.querySelector('.review-page');if(!page)return;
 page.dataset.filter=kind;
 page.querySelectorAll('.review-filters .chip').forEach(b=>b.classList.toggle('active',b===btn));
}

function fmt(s){return `${Math.floor(s/60)}:${String(s%60).padStart(2,'0')}`}

async function saveQuizResult(score,total,finishedQuiz){
 try{recordAttempt(score,total,finishedQuiz);}catch(e){console.warn('History save failed:',e.message);}
 if(!finishedQuiz?.challengeId||!current)return;
 const spent=Math.max(0,(finishedQuiz.totalSeconds??(finishedQuiz.seconds??0))-Math.max(0,finishedQuiz.seconds??0));
 const result={id:'result_'+Date.now()+'_'+Math.random().toString(36).slice(2,8),challengeId:String(finishedQuiz.challengeId),quizTitle:finishedQuiz.title||'Quiz',username:current.user||current.username||current.name||'Unknown',score,total,timeSpentSeconds:spent,completedAt:Date.now()};
 quizResults.push(result);localStorage.setItem('ace_quiz_results',JSON.stringify(quizResults));
 if(serverReady&&navigator.onLine!==false){try{const data=await api('saveResult',{result});if(Array.isArray(data.results)){quizResults=data.results;localStorage.setItem('ace_quiz_results',JSON.stringify(quizResults));}return;}catch(e){console.warn('Result sync failed:',e.message);if(!/Failed to fetch|NetworkError|Load failed|Request failed \(5/i.test(String(e.message||'')))return;}}
writePendingResults([...readPendingResults(),result]);
}
function formatSpent(seconds){seconds=Math.max(0,Number(seconds)||0);return `${Math.floor(seconds/60)}m ${String(seconds%60).padStart(2,'0')}s`}

function getChallengeQuestions(c){return c.questions?.length?[...c.questions]:questions.filter(q=>c.questionIds?.map(String).includes(String(q.id)));}

const WHATSAPP_CHANNEL_URL='https://whatsapp.com/channel/0029Vb7E9dT7YSd2nsF0Bd0z';
// Short, stable code derived from the challenge ID (no data migration needed; old long links still work).
function challengeCode(c){
 const s=String(c&&typeof c==='object'?c.id:c??'');let h=2166136261;
 for(let i=0;i<s.length;i++){h^=s.charCodeAt(i);h=Math.imul(h,16777619)>>>0;}
 return (h%2176782336).toString(36).padStart(6,'0');
}
function findChallengeByCode(code){
 const key=String(code||'').trim().toLowerCase();if(!key)return null;
 return getActiveChallenges().find(c=>String(c.id).toLowerCase()===key||challengeCode(c)===key)||null;
}
function getChallengeShareUrl(id){
 const url=new URL(window.location.href);
 return `${url.origin}${url.pathname.replace(/index\.html$/,'')}?c=${challengeCode(id)}`;
}
function challengeSetting(ref,key){
 const c=(ref&&typeof ref==='object')?ref:sharedChallenges.find(x=>String(x.id)===String(ref));
 return !c||c[key]!==false; // undefined (older challenges) counts as "shown"
}
function waKey(){return 'ace_wa_follow_'+String(current?.email||current?.user||'').toLowerCase();}
function hasFollowedWhatsApp(){try{return localStorage.getItem(waKey())==='1'}catch{return false}}
function whatsAppOpened(){try{sessionStorage.setItem(waKey()+'_opened','1')}catch{}const b=document.getElementById('waContinueBtn');if(b)b.disabled=false;}
function confirmWhatsAppFollow(id){try{localStorage.setItem(waKey(),'1')}catch{}showSharedChallenge(id);}
function renderWhatsAppGate(c){
 let opened=false;try{opened=sessionStorage.getItem(waKey()+'_opened')==='1'}catch{}
 app().innerHTML=`<div class="card wa-gate"><span class="badge">One quick step</span><h1>${escapeHtml(c.title)}</h1><p>Follow the ACE Quiz Arena WhatsApp channel for updates, results and new challenges, then come back and continue to the quiz.</p><div class="form-actions"><a class="btn green" href="${WHATSAPP_CHANNEL_URL}" target="_blank" rel="noopener noreferrer" onclick="whatsAppOpened()">Follow on WhatsApp ↗</a><button id="waContinueBtn" class="btn" type="button" ${opened?'':'disabled'} onclick="confirmWhatsAppFollow('${escapeHtml(c.id)}')">I've followed, continue</button></div></div>`;
}
function myResultLineHtml(c){
 if(!current)return '';
 const u=String(current.user||current.username||'').toLowerCase();
 const mine=quizResults.filter(r=>String(r.challengeId)===String(c.id)&&String(r.username||'').toLowerCase()===u);
 if(!mine.length)return '';
 if(!challengeSetting(c,'showResults'))return '<div class="notice">You have completed this challenge. Results have not been released yet.</div>';
 const best=mine.reduce((a,b)=>Number(b.score)>Number(a.score)?b:a);
 return `<div class="notice">Your best score: <b>${escapeHtml(best.score)}/${escapeHtml(best.total)}</b></div>`;
}
async function shareChallenge(id){
 const c=sharedChallenges.find(x=>String(x.id)===String(id))||window._challenges?.find(x=>String(x.id)===String(id));
 if(!c)return alert('This quiz link is no longer available.');
 const url=getChallengeShareUrl(c.id),text=`Join the ACE Quiz Arena quiz challenge: ${c.title}`;
 try{
  if(navigator.share){await navigator.share({title:c.title,text,url});return;}
  if(navigator.clipboard&&window.isSecureContext){await navigator.clipboard.writeText(url);alert('Quiz link copied. Share it with your friends.');return;}
  window.prompt('Copy this quiz link and share it:',url);
 }catch(e){if(e?.name!=='AbortError')window.prompt('Copy this quiz link and share it:',url);}
}
function openSharedChallengeFromUrl(){
 const qp=new URLSearchParams(window.location.search);const id=qp.get('c')||qp.get('challenge');
 if(!id)return false;
 if(!current){showAuth('Sign in or create an account to view this shared quiz challenge.');return true;}
 showSharedChallenge(id);return true;
}
function showSharedChallenge(id){
 const c=findChallengeByCode(id);
 if(!c){app().innerHTML=`<div class="card"><h1>Quiz challenge unavailable</h1><p class="notice">This challenge may have expired or the link may be incorrect.</p><button class="btn light" onclick="gotoChallenges()">Browse Challenges</button></div>`;return;}
 const pool=getChallengeQuestions(c);
 if(!hasFollowedWhatsApp()){renderWhatsAppGate(c);return;}
 const paid=c.isPaid&&!hasPremiumFor('Quiz Challenge',c.id);
 app().innerHTML=`<div class="card"><span class="badge">${c.isPaid?'Premium':'Free'}</span><h1>${escapeHtml(c.title)}</h1><p>${Number(c.count)||pool.length} questions · ${Number(c.minutes)||0} minutes · ${Number(c.attemptsAllowed)||1} attempt(s) allowed</p>${myResultLineHtml(c)}${closesInText(c)?`<p class="muted">${closesInText(c)}</p>`:''}${c.locked?'<div class="notice">This quiz is currently locked by the administrator.</div>':''}${paid?'<div class="notice">This is a paid challenge. Payment and access approval are required before you can start.</div>':''}<div class="form-actions"><button class="btn green" onclick="startChallengeById('${escapeHtml(c.id)}',true)">${paid?'View Payment Options':'Start Challenge'}</button><button class="btn light" onclick="shareChallenge('${escapeHtml(c.id)}')">🔗 Share Quiz</button><button class="btn light" onclick="gotoChallenges()">Browse Challenges</button></div></div>`;
}
function challengePackageFor(c,settings){const t=String(c?.title||'').trim().toLowerCase();return ((settings&&settings.packages)||[]).find(x=>x.academicLevel==='Quiz Challenge'&&String(x.packageName||'').trim().toLowerCase()===t);}
function challengePriceBadge(c){if(!c.isPaid)return '<span class="badge badge-free">Free</span>';const row=challengePackageFor(c,publicPaymentSettings);const label=row&&Number(row.amount)>0?`Paid · ₦${Number(row.amount).toLocaleString('en-NG')}`:'Paid';return `<span class="badge badge-paid" data-paid-title="${escapeHtml(c.title||'')}">${label}</span>`;}
async function fillChallengePrices(){
 if(!document.querySelector('.badge-paid'))return;
 const settings=await getPaymentSettings();
 document.querySelectorAll('.badge-paid').forEach(el=>{const row=challengePackageFor({title:el.dataset.paidTitle},settings);if(row&&Number(row.amount)>0)el.textContent=`Paid · ₦${Number(row.amount).toLocaleString('en-NG')}`;});
}
function showChallenges(){
 const saved=getActiveChallenges().filter(challengeMatchesUser);
 const defaults=[
 {id:"default_utme",leaderboardLocked:false,title:"UTME Mathematics Challenge",level:"Secondary",category:"UTME",subjects:[...new Set((availableCourseCatalog.length?availableCourseCatalog:questions).filter(x=>x.level==="Secondary"&&x.category==="UTME").map(x=>x.subject||"General"))],count:Math.min(2,questions.filter(x=>x.level==="Secondary"&&x.category==="UTME").length),minutes:5,questionIds:questions.filter(x=>x.level==="Secondary"&&x.category==="UTME").slice(0,2).map(x=>x.id)},
 {id:"default_100",leaderboardLocked:false,title:"100 Level General Challenge",level:"Tertiary",category:"100 Level",subjects:[...new Set((availableCourseCatalog.length?availableCourseCatalog:questions).filter(x=>x.level==="Tertiary"&&x.category==="100 Level").map(x=>x.subject||"General"))],count:Math.min(1,questions.filter(x=>x.level==="Tertiary"&&x.category==="100 Level").length),minutes:3,questionIds:questions.filter(x=>x.level==="Tertiary"&&x.category==="100 Level").slice(0,1).map(x=>x.id)}
 ];
 const all=[...defaults,...saved].filter(challengeMatchesUser);
 app().innerHTML=`<h1>🏆 Quiz Challenge</h1><div class="grid">${all.map((c,i)=>`<div class="card"><h3>${escapeHtml(c.title)}</h3><p>${challengePriceBadge(c)} · ${c.count} questions · ${c.minutes} minutes · ${Number(c.attemptsAllowed)||1} attempt(s) allowed</p>${closesInText(c)?`<p class="muted">${closesInText(c)}</p>`:""}<div class="form-actions"><button class="btn green" onclick="startSavedChallenge(${i})">Start Challenge</button>${String(c.id).startsWith('default_')?'':`<button class="btn light" onclick="shareChallenge('${escapeHtml(c.id)}')">🔗 Share Quiz</button>`}<button class="btn light" onclick="showChallengeLeaderboard('${escapeHtml(c.id)}')">${c.leaderboardLocked?'Leaderboard Locked':'Leaderboard'}</button></div></div>`).join("")}</div>`;
 window._challenges=all;
 fillChallengePrices();
}
function startSavedChallenge(index){const c=window._challenges?.[index];if(!c)return;startChallenge(c);}
function showChallengeLeaderboard(id){
 const c=sharedChallenges.find(x=>String(x.id)===String(id))||window._challenges?.find(x=>String(x.id)===String(id));
 if(!c)return;
 if(c.leaderboardLocked){
   app().innerHTML=`<div class="card"><h1>${escapeHtml(c.title)} — Leaderboard</h1><div class="notice">The leaderboard for this quiz has been locked by the administrator.</div><div class="form-actions"><button class="btn light" onclick="showChallenges()">← Back to Challenges</button></div></div>`;return;
 }
 const rows=quizResults.filter(r=>String(r.challengeId)===String(id)).sort((a,b)=>Number(b.score||0)-Number(a.score||0)||Number(a.timeSpentSeconds||0)-Number(b.timeSpentSeconds||0));
 app().innerHTML=`<div class="card"><h1>${escapeHtml(c.title)} — Leaderboard</h1><div class="leaderboard-table"><div class="leaderboard-row leaderboard-head"><b>#</b><b>Username</b><b>Score</b><b>Time</b></div>${rows.length?rows.map((r,i)=>`<div class="leaderboard-row rank-${i+1}"><span class="rank">${['🥇','🥈','🥉'][i]||i+1}</span><span>${escapeHtml(r.username)}</span><span class="badge">${r.score}/${r.total}</span><span>${formatSpent(r.timeSpentSeconds)}</span></div>`).join(''):'<p class="muted leaderboard-empty">No completed attempts yet.</p>'}</div><div class="form-actions"><button class="btn light" onclick="showChallenges()">← Back to Challenges</button></div></div>`;
}
function showAuth(msg=""){
 const hasAccounts=users.length>0;
 if(hasAccounts){
   loginForm(msg);
 }else{
   signupForm(msg||"Create your account to get started.");
 }
}
const GOOGLE_G_SVG='<svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.9 6.1C12.4 13.6 17.7 9.5 24 9.5z"/><path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.5 5.8c4.4-4.1 7.1-10.1 7.1-17.5z"/><path fill="#FBBC05" d="M10.5 28.7A14.5 14.5 0 0 1 9.5 24c0-1.6.3-3.2.8-4.7l-7.9-6.1A24 24 0 0 0 0 24c0 3.9.9 7.5 2.6 10.8l7.9-6.1z"/><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.5-5.8c-2.1 1.4-4.8 2.3-8.4 2.3-6.3 0-11.6-4.1-13.5-9.8l-7.9 6.1C6.5 42.6 14.6 48 24 48z"/></svg>';
function loadGoogleScript(){
 if(window.google?.accounts?.id)return Promise.resolve();
 return new Promise((res,rej)=>{const s=document.createElement('script');s.src='https://accounts.google.com/gsi/client';s.async=true;s.onload=res;s.onerror=()=>rej(new Error('Google could not be loaded'));document.head.appendChild(s);});
}
async function mountGoogleButton(text='continue_with'){
 const slot=document.getElementById('googleBtnSlot');if(!slot)return;
 const fallback=msg=>{slot.innerHTML=`<button class="google-btn" type="button">${GOOGLE_G_SVG}<span>Continue with Google</span></button>`;slot.firstChild.onclick=()=>alert(msg);};
 if(!googleClientId)return fallback('Google sign-in is not set up yet.');
 try{
  await loadGoogleScript();
  google.accounts.id.initialize({client_id:googleClientId,callback:r=>googleSignIn(r.credential),ux_mode:'popup'});
  slot.innerHTML='';
  google.accounts.id.renderButton(slot,{type:'standard',theme:document.documentElement.dataset.theme==='dark'?'filled_black':'outline',size:'large',text,shape:'pill',logo_alignment:'left',width:Math.max(200,Math.min(360,slot.clientWidth||320))});
 }catch(e){fallback('Google sign-in is unavailable right now. Please try again.');}
}
async function googleSignIn(credential){
 try{
  const data=await api('googleAuth',{credential});
  const account=data.user;
  current={name:account.name,user:account.user||account.username,email:account.email};
  await loadSharedData();
  users=[...users.filter(x=>x.email!==account.email),account];
  saveLocal();if(!openSharedChallengeFromUrl()){showDashboard();openPaidPackageIfRequested();}
 }catch(e){alert(e.message)}
}
function googleBlock(){return '<div class="auth-divider"><span>or</span></div><div id="googleBtnSlot" class="google-slot"></div>';}
function loginForm(msg=""){
 app().innerHTML=`<div class="form auth-card"><h1>Sign In</h1>${msg?`<div class="notice">${escapeHtml(msg)}</div>`:""}<label>Email</label><input id="email" type="email" autocomplete="email"><label>Password</label><div class="password-field"><input id="pass" type="password" autocomplete="current-password"><button class="password-toggle" type="button" onclick="togglePassword('pass',this)" aria-label="Show password" title="Show password">👁</button></div><button class="btn auth-submit" onclick="login()">Sign In</button>${googleBlock()}<p class="auth-switch">New here? <button class="link-btn" type="button" onclick="signupForm()">Create an account</button></p></div>`;
 mountGoogleButton('signin_with');
}
function signupForm(msg=""){
 app().innerHTML=`<div class="form auth-card"><h1>Create Account</h1>${msg?`<div class="notice">${escapeHtml(msg)}</div>`:""}<label>Full name</label><input id="name" autocomplete="name"><label>Username</label><input id="user" autocomplete="username" maxlength="15" autocapitalize="none" spellcheck="false" oninput="this.value=this.value.replace(/[^A-Za-z0-9_.]/g,'')"><p class="muted field-hint">3–15 characters: letters, numbers, _ or . (no spaces)</p><label>Email</label><input id="email" type="email" autocomplete="email"><label>Password</label><div class="password-field"><input id="pass" type="password" autocomplete="new-password"><button class="password-toggle" type="button" onclick="togglePassword('pass',this)" aria-label="Show password" title="Show password">👁</button></div><button class="btn auth-submit" onclick="signup()">Create Account</button>${googleBlock()}<p class="auth-switch">Already have an account? <button class="link-btn" type="button" onclick="loginForm()">Sign In</button></p></div>`;
 mountGoogleButton('signup_with');
}
function togglePassword(inputId, button){
 const input=document.getElementById(inputId);
 if(!input)return;
 const showing=input.type==='text';
 input.type=showing?'password':'text';
 button.textContent=showing?'👁':'🙈';
 button.setAttribute('aria-label',showing?'Show password':'Hide password');
 button.setAttribute('title',showing?'Show password':'Hide password');
}
async function signup(){
 const nameEl=document.getElementById("name"), userEl=document.getElementById("user"), emailEl=document.getElementById("email"), passEl=document.getElementById("pass");
 const u={name:nameEl.value.trim(),user:userEl.value.trim(),email:emailEl.value.trim().toLowerCase(),password:passEl.value};
 if(!u.name||!u.user||!u.email||!u.password)return alert("Please complete every field.");
 if(!/^[A-Za-z0-9_.]{3,15}$/.test(u.user))return alert("Username must be 3 to 15 characters and use only letters, numbers, _ or . (no spaces).");
 try{
   const data=serverReady?await api('signup',u):null;
   if(!data?.user)throw new Error("The account server is unavailable. Please try again.");
   const account=data.user;
   current={name:account.name,user:account.username||u.user,email:account.email};
   await loadSharedData();
   users=[...users.filter(x=>x.email!==account.email),account];
   saveLocal();if(!openSharedChallengeFromUrl()){showDashboard();openPaidPackageIfRequested();}
 }catch(e){alert(e.message)}
}
async function login(){
 const emailEl=document.getElementById("email"), passEl=document.getElementById("pass");
 const email=emailEl.value.trim().toLowerCase(), password=passEl.value;
 try{
   if(serverReady){
     const data=await api('login',{email,password});
     current={name:data.user.name,user:data.user.username||data.user.user,email:data.user.email};
     await loadSharedData();
     users=[...users.filter(x=>x.email!==data.user.email),data.user];
   }else{
     return alert("The account server is unavailable. Please reconnect to the internet and try again.");
   }
   saveLocal();if(!openSharedChallengeFromUrl()){showDashboard();openPaidPackageIfRequested();}
 }catch(e){alert(e.message)}
}
async function logout(){try{if(serverReady)await api("logout");}catch(e){console.warn(e.message)}try{localStorage.removeItem(SESSION_HINT_KEY);localStorage.removeItem(LAST_VIEW_KEY);localStorage.removeItem(PRACTICE_KEY);}catch{}current=null;isAdmin=false;canAdmin=false;await loadSharedData();saveLocal();showAuth("You have been signed out.");}
function getActiveChallenges(){
 const now=Date.now();
 const active=sharedChallenges.filter(c=>!c.expiresAt||c.expiresAt>now);
 if(active.length!==sharedChallenges.length){sharedChallenges=active;save();}
 return active;
}
function showDashboard(){
 if(!current){showAuth("Please sign in before entering your dashboard.");return}
 if(!current)return showAuth();
 const userKey=getCurrentUserKey();
 const challenges=getActiveChallenges().filter(c=>challengeMatchesUser(c)&&c.createdAt&&Date.now()-c.createdAt<48*60*60*1000&&!(c.participants||[]).includes(userKey));
 const challengeHtml=challenges.length?`<section class="dashboard-challenges"><div class="section-head"><div><h2>🆕 New Challenges</h2></div><button class="btn light" onclick="gotoChallenges()">View All</button></div><div class="grid">${challenges.map(c=>{const left=Math.max(0,48*60*60*1000-(Date.now()-c.createdAt));return `<div class="card challenge-card"><span class="badge">New</span><h3>${escapeHtml(c.title)}</h3><p>${challengePriceBadge(c)} · ${c.count} questions · ${c.minutes} minutes · ${Number(c.attemptsAllowed)||1} attempt(s) allowed</p><p class="muted">Challenge closes in ${formatRemaining(Math.max(0,c.expiresAt-Date.now()))}. Alert ends in ${formatRemaining(left)}.</p><button class="btn green" onclick="startChallengeById(${escapeHtml(JSON.stringify(c.id))})">Start Challenge</button></div>`}).join("")}</div></section>`:`<section class="card"><h2>No new challenge alerts</h2><p class="muted">You're all caught up.</p><button class="btn green" onclick="gotoChallenges()">Browse Challenges</button></section>`;
 app().innerHTML=`${!profileComplete()?`<div class="notice">Complete your profile before taking quizzes or challenges. <button class="btn" onclick="showProfile()">Complete profile</button></div>`:""}<h1>Hello, ${escapeHtml(current.name.split(" ")[0])} 👋</h1>${challengeHtml}<br><div class="grid"><div class="card"><h3>Practice</h3><p>Choose a section and practice without a time limit.</p><button class="btn" onclick="practiceNow()">Practice Now</button></div><div class="card"><h3>Quiz Challenge</h3><p>Take a standard timed challenge.</p><button class="btn green" onclick="gotoChallenges()">Challenges</button></div><div class="card"><h3>Account</h3><p>${escapeHtml(current.email)}</p><button class="btn light" onclick="showProfile()">View Profile</button></div></div>`;
}
function closesInText(c){if(!c||String(c.id).startsWith('default_'))return '';return c.expiresAt?`Closes in: ${formatRemaining(Math.max(0,c.expiresAt-Date.now()))}`:'Closes in: TBD';}
function formatRemaining(ms){ms=Math.max(0,ms);const d=Math.floor(ms/86400000),h=Math.floor((ms%86400000)/3600000),m=Math.floor((ms%3600000)/60000);return (d?d+"d ":"")+h+"h "+m+"m"}
function hasPremiumFor(level,packageName){const userKey=String(current?.email||current?.user||current?.username||"").toLowerCase();if(!userKey)return false;const now=Date.now();return premiumEntitlements.some(e=>String(e.userKey||e.email||e.username||"").toLowerCase()===userKey&&String(e.academicLevel||"").toLowerCase()===String(level||"").toLowerCase()&&String(e.packageName||"").toLowerCase()===String(packageName||"").toLowerCase()&&Number(e.expiresAt)>now);}
function getCurrentUserKey(){return String(current?.email||current?.user||current?.username||current?.name||'').trim().toLowerCase();}
function buildChallengeQuestionSet(c,pool){
 const clean=q=>({...q,quizSubject:draftSubjectName(q.subject)});
 const bySubject=new Map();
 pool.forEach(q=>{const s=draftSubjectName(q.subject);if(!bySubject.has(s))bySubject.set(s,[]);bySubject.get(s).push(q);});
 const pick=(items,n)=>{const english=items.some(q=>String(q.subject||'').toLowerCase().includes('english'))&&items.some(hasPassageContent);return english?selectEnglishQuizQuestions(items,n,['ALL'],true,false):shuffleItems(items).slice(0,n);};
 const plans=Array.isArray(c.subjectPlans)&&c.subjectPlans.length?c.subjectPlans:null;
 let ordered;
 if(plans){
   const order=[...plans.map(p=>draftSubjectName(p.subject))];
   bySubject.forEach((_,s)=>{if(!order.some(o=>o.toLowerCase()===s.toLowerCase()))order.push(s);});
   ordered=order.map(name=>{const key=[...bySubject.keys()].find(k=>k.toLowerCase()===name.toLowerCase());if(!key)return [];const plan=plans.find(p=>draftSubjectName(p.subject).toLowerCase()===name.toLowerCase());const n=plan?Math.max(1,Number(plan.count)||bySubject.get(key).length):bySubject.get(key).length;return pick(bySubject.get(key),n).map(q=>({...q,subject:key}));});
 }else if(bySubject.size<=1){
   return pick(pool,c.count).map(clean);
 }else{
   // older multi-subject quizzes: keep the random selection but group it by subject so students can navigate subjects
   const chosen=pick(pool,c.count),groups=new Map();
   chosen.forEach(q=>{const s=draftSubjectName(q.subject);if(!groups.has(s))groups.set(s,[]);groups.get(s).push(q);});
   ordered=[...groups.values()];
 }
 return ordered.flat().map(clean);
}
function startChallengeById(id,viaLink){const c=getActiveChallenges().find(x=>String(x.id)===String(id));if(!c)return alert("This challenge has expired.");startChallenge(c,{viaLink:!!viaLink});}
function startChallenge(c,opts){if(!requireOnline(c?.isPaid?"Premium challenges":"Challenges"))return;if(c.isPaid&&!hasPremiumFor("Quiz Challenge",c.id)){alert("This is a paid quiz challenge. Please complete payment for this specific challenge in Payments first.");showPayments(c.id);return;}if(!opts?.viaLink&&!requireCompletedProfile())return;if(!challengeMatchesUser(c))return alert('This challenge is not available for your academic category.');if(c.locked)return alert('This quiz is currently locked by the administrator.');if(c.expiresAt&&c.expiresAt<=Date.now())return alert('This challenge has closed.');if(!current){showAuth("Please sign in or create an account before starting a challenge.");return}const used=quizResults.filter(r=>String(r.challengeId)===String(c.id)&&String(r.username||'').toLowerCase()===String(current.user||current.username||'').toLowerCase()).length;const allowed=Math.max(1,Number(c.attemptsAllowed)||1);if(used>=allowed)return alert(`You have used all ${allowed} allowed attempt(s) for this challenge.`);const pool=c.questions?.length?[...c.questions]:questions.filter(x=>c.questionIds.includes(x.id));if(!pool.length)return alert("The questions for this challenge are no longer available.");if(c.createdAt){const key=getCurrentUserKey();c.participants=Array.isArray(c.participants)?c.participants:[];if(key&&!c.participants.includes(key))c.participants.push(key);save();}const chosen=buildChallengeQuestionSet(c,pool);quiz={subjectPlans:[...new Set(chosen.map(q=>q.quizSubject))].map(subject=>({subject})),pool:chosen,index:0,answers:{},mode:"exam",seconds:c.minutes*60,totalSeconds:c.minutes*60,title:c.title,challengeId:c.id,challengeSecurity:!!c.securityEnabled,challengeAttemptsAllowed:allowed,level:c.level||chosen[0]?.level||'Secondary',category:c.category||chosen[0]?.category||''};window._quizHiddenCount=0;window._quizSecurityWarningShown=false;renderQuestion();quiz.timer=setInterval(tick,1000);}

function optionLabel(index){
 let n=Number(index)+1,label='';
 while(n>0){n--;label=String.fromCharCode(65+(n%26))+label;n=Math.floor(n/26);}
 return label;
}

function optionText(value){
 if(value===null||value===undefined)return '';
 if(typeof value==='string'||typeof value==='number'||typeof value==='boolean')return String(value).trim();
 if(typeof value==='object'){
   // Support common option-object formats produced by question converters.
   const nested=value.text??value.option??value.value??value.label??value.content??value.name;
   if(nested!==undefined)return optionText(nested);
 }
 return '';
}
function optionIsCorrect(value){
 if(!value||typeof value!=='object')return false;
 const flag=value.isCorrect??value.correct??value.is_correct??value.isAnswer??value.is_answer;
 return flag===true||String(flag??'').trim().toLowerCase()==='true';
}
// base: 0 = numeric answers count from 0 (0 = A), 1 = they count from 1 (1 = A).
function answerIndex(value, opts=[], base=1){
 if(value&&typeof value==='object'){
   const nested=value.index??value.optionIndex??value.value??value.answer??value.correctAnswer??value.text??value.label;
   if(nested!==undefined)value=nested;
 }
 if(typeof value==='string'){
   const clean=value.trim().toUpperCase();
   const map={};opts.forEach((_,i)=>{const label=optionLabel(i);map[label]=i;map['OPTION '+label]=i;map['('+label+')']=i;map[label+')']=i;map[label+'.']=i;});
   if(map[clean]!==undefined)return map[clean];
   // An answer written out as the option's text wins over reading it as a number (options "2","3","4","5" with answer "4").
   const match=opts.findIndex(o=>optionText(o).toUpperCase()===clean);
   if(match>=0)return match;
   const numeric=Number(clean);
   if(clean!==''&&Number.isFinite(numeric))value=numeric;
 }
 if(typeof value==='number'&&Number.isInteger(value)){
   const i=base===0?value:value-1;
   if(i>=0&&i<opts.length)return i;
 }
 return -1;
}
// Decide once per file whether numeric answers count from 0 or 1, instead of guessing question by question.

function ensureUniqueQuestionIds(list){
 const seen=new Set();
 return list.map((q,index)=>{
   if(!q||typeof q!=="object")return q;
   const original=String(q.id??"").trim();
   if(original && !seen.has(original)){seen.add(original);return q;}
   let id;
   do{id="q_"+Date.now().toString(36)+"_"+index.toString(36)+"_"+Math.random().toString(36).slice(2,8);}while(seen.has(id));
   seen.add(id);
   return {...q,id};
 });
}
function optionKeyIndex(key){const letters=String(key).replace(/^option[_ ]?/i,'').toUpperCase();let n=0;for(const c of letters)n=n*26+c.charCodeAt(0)-64;return n-1;}
function normalizeStoredQuestion(x){
 if(!x||typeof x!=='object')return x;
 const rawOpts=Array.isArray(x.options)?x.options:(Object.keys(x).filter(k=>/^option[_ ]?[a-z]+$/i.test(k)).sort((a,b)=>{const ai=optionKeyIndex(a),bi=optionKeyIndex(b);return ai-bi;}).map(k=>x[k]).length?Object.keys(x).filter(k=>/^option[_ ]?[a-z]+$/i.test(k)).sort((a,b)=>optionKeyIndex(a)-optionKeyIndex(b)).map(k=>x[k]):[x.optionA??x.option_a??x.A??x.a,x.optionB??x.option_b??x.B??x.b,x.optionC??x.option_c??x.C??x.c,x.optionD??x.option_d??x.D??x.d]);
 const opts=rawOpts.map(optionText);
 let answer=Number.isInteger(x.answer)&&x.answer>=0&&x.answer<opts.length?x.answer:answerIndex(x.answer??x.correctAnswer??x.correct_answer??x.correct??'',rawOpts,0);
 if(answer<0)answer=rawOpts.findIndex(optionIsCorrect);
 return {...x,options:opts,answer,topic:String(x.topic??x.topicName??'').trim()||'Uncategorized',year:String(x.year??x.examYear??'').trim()};
}

function hasPassageContent(q){return !!(String(q?.passageId||'').trim()||String(q?.passage||q?.passageText||'').trim());}
function passageTextOf(q){return String(q?.passage??q?.passageText??q?.passage_text??'').trim();}
function passageGroupKey(q){const id=String(q?.passageId||'').trim();return id?`${String(q?.year||'')}|${id}`:`${String(q?.year||'')}|${passageTextOf(q)}`;}

/* ===== Quiz Studio: one quiz, many subjects, many sources ===== */

        // question snapshots that make up the quiz
   // subject -> number of questions to ask (missing = all)
     // id of the quiz being edited, or null when creating

function draftSubjectName(s){return String(s||'General').trim()||'General';}

function enforceQuizSecurity(reason='leaving the quiz'){
 if(!quiz||!quiz.challengeId||!quiz.challengeSecurity||window._securitySubmitting)return;
 if(window._quizHiddenCount===undefined)window._quizHiddenCount=0;
 window._quizHiddenCount++;
 if(window._quizHiddenCount===1){window._quizSecurityWarningShown=true;alert('Warning: leaving the quiz, switching tabs/apps, or device interruption has been detected. If this happens again, your quiz will be submitted immediately. Return to the quiz now.');return;}
 window._securitySubmitting=true;alert('Quiz submitted automatically because the quiz was left again.');finishQuiz();window._securitySubmitting=false;
}
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden')enforceQuizSecurity('tab hidden');});
window.addEventListener('pagehide',()=>{if(quiz?.challengeId&&quiz.challengeSecurity){if(window._quizHiddenCount>=1){if(!window._securitySubmitting){window._securitySubmitting=true;finishQuiz();}}else enforceQuizSecurity('page hidden');}});

async function paymentApi(action,body={}){const r=await fetch('/api/payment',{method:'POST',headers:{'Content-Type':'application/json'},credentials:'same-origin',body:JSON.stringify({action,...body})});const d=await r.json().catch(()=>({ok:false,error:'Invalid payment server response'}));if(!r.ok||d.ok===false)throw new Error(d.error||`Payment request failed (${r.status})`);return d;}
async function getPaymentSettings(){try{const r=await fetch('/api/payment?action=publicSettings',{cache:'no-store',credentials:'same-origin'});const d=await r.json();if(!r.ok||!d.ok)throw new Error(d.error||'Payment settings unavailable');publicPaymentSettings=d.settings||{packages:[]};return publicPaymentSettings;}catch(e){console.warn(e);return publicPaymentSettings||{packages:[]};}}
async function renderPaymentsPage(challengeId=''){
 window.paymentTargetChallengeId=String(challengeId||'');
 if(!current){showAuth('Please sign in before making a payment.');return;}
 const settings=await getPaymentSettings();const packages=(settings.packages||[]).filter(x=>x&&x.academicLevel&&x.packageName&&Number(x.amount)>0);
 app().innerHTML=`<h1>Payments</h1>${packages.length?'':'<div class="notice">Payments are not configured yet. Please check back later.</div>'}<div class="card"><div class="form"><label>Academic level<select id="paymentLevel" onchange="window.paymentTargetChallengeId='';updatePaymentPackageOptions()"><option value="">Choose academic level</option>${[...new Set(packages.map(x=>x.academicLevel))].map(x=>`<option>${escapeHtml(x)}</option>`).join('')}</select></label><label id="paymentPackageLabel">Exam / Class / Quiz Challenge<select id="paymentPackage" onchange="window.paymentTargetChallengeId='';renderPaymentAccountDetails()"><option value="">Choose exam, class or challenge</option></select></label><div id="paymentDetails" class="payment-account-details"><p class="muted">Select a package to see the amount.</p></div><div id="paymentConfirmation" style="display:none"><p><b>Have you made the transfer?</b></p><div class="form-actions"><button class="btn green" onclick="submitPaymentRequest()">Yes, I have paid</button><button class="btn light" onclick="alert('No problem. Make the transfer only when you are ready, then return here.')">No</button></div></div></div></div><div class="form-actions"><button class="btn light" onclick="showDashboard()">Back to dashboard</button></div>`;
 updatePaymentPackageOptions(challengeId);
}
function updatePaymentPackageOptions(challengeId=''){const settings=publicPaymentSettings||{packages:[]},sel=document.getElementById('paymentPackage');let level=document.getElementById('paymentLevel')?.value||'';if(!sel)return;const targetId=String(challengeId||window.paymentTargetChallengeId||'');const targetChallenge=sharedChallenges.find(c=>String(c.id)===targetId);if(targetChallenge&&level!=='Quiz Challenge'){document.getElementById('paymentLevel').value='Quiz Challenge';level='Quiz Challenge';}const old=sel.value;const rows=(settings.packages||[]).filter(x=>x.academicLevel===level);sel.innerHTML='<option value="">Choose exam, class or challenge</option>'+rows.map(x=>{const matches=sharedChallenges.filter(c=>String(c.title||'').toLowerCase()===String(x.packageName||'').toLowerCase()&&c.isPaid);const c=targetId?matches.find(c=>String(c.id)===targetId):matches[0];return `<option value="${escapeHtml(x.packageName)}" data-challenge-id="${escapeHtml(c?.id||'')}">${escapeHtml(x.packageName)}</option>`}).join('');if(targetChallenge&&level==='Quiz Challenge'&&rows.some(x=>x.packageName===targetChallenge.title))sel.value=targetChallenge.title;else if(rows.some(x=>x.packageName===old))sel.value=old;renderPaymentAccountDetails();}
function renderPaymentAccountDetails(){const settings=publicPaymentSettings||{},level=document.getElementById('paymentLevel')?.value||'',pkg=document.getElementById('paymentPackage')?.value||'',row=(settings.packages||[]).find(x=>x.academicLevel===level&&x.packageName===pkg),box=document.getElementById('paymentDetails'),confirmBox=document.getElementById('paymentConfirmation');if(!box)return;if(!row){box.innerHTML='<p class="muted">Select a package to see the amount.</p>';if(confirmBox)confirmBox.style.display='none';return;}const isChallenge=level==='Quiz Challenge';box.innerHTML=`<h3>Payment details</h3>${isChallenge?`<p><b>Paid quiz challenge:</b> ${escapeHtml(pkg)}</p>`:''}<p><b>Amount:</b> ₦${Number(row.amount).toLocaleString('en-NG')}</p><p><b>Account number:</b> ${escapeHtml(settings.accountNumber||'Not configured')}</p><p><b>Bank:</b> ${escapeHtml(settings.bank||'Not configured')}</p><p><b>Account name:</b> ${escapeHtml(settings.accountName||'Not configured')}</p>`;if(confirmBox)confirmBox.style.display='block';}
async function submitPaymentRequest(){if(!current)return showAuth('Please sign in first.');const academicLevel=document.getElementById('paymentLevel')?.value||'',packageName=document.getElementById('paymentPackage')?.value||'',selected=document.getElementById('paymentPackage')?.selectedOptions?.[0],challengeId=academicLevel==='Quiz Challenge'?(String(window.paymentTargetChallengeId||'')||String(selected?.dataset.challengeId||'')):'';if(!academicLevel||!packageName)return alert('Choose your academic level and exam, class or quiz challenge first.');if(academicLevel==='Quiz Challenge'&&!challengeId)return alert('Could not identify that challenge. Please open Payments from the challenge card and try again.');if(!confirm('Have you completed the bank transfer for the exact amount shown?'))return;try{const d=await paymentApi('submitPayment',{academicLevel,packageName,challengeId});alert(d.message||'Your payment confirmation request has been sent. Access will be granted after verification.');showDashboard();}catch(e){alert(e.message||'Could not submit payment confirmation.');}}

function showStudyMaterials(){app().innerHTML=`<h1>Study materials</h1><div class="card form-card"><div class="form-grid"><label>Academic level<input id="studyFilterLevel" placeholder="Filter academic level" oninput="renderStudyMaterials()"></label><label>Class<input id="studyFilterClass" placeholder="Filter class" oninput="renderStudyMaterials()"></label><label>Subject/course<input id="studyFilterSubject" placeholder="Filter subject/course" oninput="renderStudyMaterials()"></label></div></div><div id="studyMaterialsList" class="grid"></div><div class="form-actions"><button class="btn light" onclick="showHome()">Back Home</button></div>`;renderStudyMaterials();}
function renderStudyMaterials(){const box=document.getElementById('studyMaterialsList');if(!box)return;const l=(document.getElementById('studyFilterLevel')?.value||'').toLowerCase(),c=(document.getElementById('studyFilterClass')?.value||'').toLowerCase(),s=(document.getElementById('studyFilterSubject')?.value||'').toLowerCase();const list=studyMaterials.filter(x=>String(x.academicLevel).toLowerCase().includes(l)&&String(x.className).toLowerCase().includes(c)&&String(x.subject).toLowerCase().includes(s));box.innerHTML=list.map(x=>`<article class="card"><div class="badge">${escapeHtml(x.academicLevel)}</div><h3>${escapeHtml(x.name)}</h3><p>${escapeHtml(x.className)} · ${escapeHtml(x.subject)}</p><a class="btn green study-link" href="${escapeHtml(x.url)}" target="_blank" rel="noopener noreferrer">Open study material ↗</a></article>`).join('')||'<div class="card empty-state"><span class="empty-icon">📚</span><p class="muted">No study materials match your search yet.</p></div>';}

function toggleQuizCalculator(){const el=document.getElementById('quizCalculator');if(el)el.hidden=!el.hidden;}
let calculatorExpression='';let calculatorJustEvaluated=false;
function calculatorPress(k){const d=document.getElementById('calculatorDisplay');if(!d)return;if(k==='C'){calculatorExpression='';calculatorJustEvaluated=false;d.textContent='0';return;}if(k==='⌫'){calculatorExpression=calculatorExpression.slice(0,-1);d.textContent=calculatorExpression||'0';return;}if(k==='='){try{const expr=calculatorExpression.replace(/×/g,'*').replace(/÷/g,'/').replace(/−/g,'-');if(!expr||!/^[0-9+*/.()\-\s]+$/.test(expr))throw Error();const result=Function('"use strict";return ('+expr+')')();if(!Number.isFinite(result))throw Error();calculatorExpression=String(Number(result.toPrecision(12)));d.textContent=calculatorExpression;calculatorJustEvaluated=true;}catch{d.textContent='Error';calculatorExpression='';}return;}if(calculatorJustEvaluated&&!'+−×÷'.includes(k)){calculatorExpression='';}calculatorJustEvaluated=false;if('+-−×÷'.includes(k)&&!calculatorExpression&&k!=='−')return;calculatorExpression+=k;d.textContent=calculatorExpression||'0';}
async function refreshReviews(){try{const r=await fetch('/api/data',{cache:'no-store',credentials:'same-origin'});const d=await r.json();if(Array.isArray(d.reviews)){siteReviews=d.reviews;localStorage.setItem('ace_reviews',JSON.stringify(siteReviews));}}catch(e){console.warn('Reviews unavailable',e)}}
function timeAgo(ts){const d=Math.max(0,Date.now()-Number(ts||Date.now())),m=Math.floor(d/60000);if(m<1)return 'Just now';if(m<60)return m+' min ago';const h=Math.floor(m/60);if(h<24)return h+' hr ago';const dd=Math.floor(h/24);if(dd<30)return dd+' day'+(dd===1?'':'s')+' ago';return new Date(ts).toLocaleDateString(undefined,{year:'numeric',month:'short',day:'numeric'});}
async function showReviews(){
 await refreshReviews();
 app().innerHTML=`<header class="page-hero"><span class="eyebrow">Community</span><h1>Reviews</h1><p id="reviewsCount" class="page-hero-sub"></p></header>${current?`<div class="card review-composer"><label for="reviewText">Write a review</label><textarea id="reviewText" rows="4" maxlength="2000" placeholder="Tell us about your experience..." oninput="document.getElementById('reviewCount').textContent=this.value.length+' / 2000'"></textarea><div class="composer-foot"><span id="reviewCount" class="muted">0 / 2000</span><button class="btn green" onclick="submitReview()">Post review</button></div></div>`:`<div class="notice">Sign in to write a review.</div>`}<div id="reviewsList" class="reviews-list"></div><div class="form-actions"><button class="btn light" onclick="showHome()">Back Home</button></div>`;
 renderReviews();
}
function renderReviews(){
 const box=document.getElementById('reviewsList');if(!box)return;
 const me=String(current?.user||'').toLowerCase();
 const count=document.getElementById('reviewsCount');if(count)count.textContent=siteReviews.length?`${siteReviews.length} review${siteReviews.length===1?'':'s'} from the ACE community`:'';
 box.innerHTML=siteReviews.slice().sort((a,b)=>Number(b.createdAt)-Number(a.createdAt)).map(r=>{
  const likes=(r.likes||[]),liked=me&&likes.some(x=>String(x).toLowerCase()===me),mine=current&&String(r.username).toLowerCase()===me;
  return `<article class="card review-card"><div class="review-author"><span class="review-avatar"${avatarStyle(reviewAvatarId(r))}>${avatarInnerHtml(reviewAvatarId(r),r.name||r.username)}</span><div class="review-meta"><b>${escapeHtml(r.name||r.username||'User')}</b><span class="muted">@${escapeHtml(r.username||'user')} · ${timeAgo(r.createdAt)}${r.editedAt?' · edited':''}</span></div></div><p class="review-body">${escapeHtml(r.text||'')}</p>${r.adminReply?`<div class="review-reply"><span class="reply-badge">ACE Academy</span><p>${escapeHtml(r.adminReply)}</p></div>`:''}<div class="review-actions"><button class="like-btn${liked?' liked':''}" type="button" aria-pressed="${liked?'true':'false'}" onclick="likeReview(${escapeHtml(JSON.stringify(String(r.id)))})"><span aria-hidden="true">${liked?'♥':'♡'}</span> ${likes.length}</button>${mine?`<button class="text-btn" type="button" onclick="editReview(${escapeHtml(JSON.stringify(String(r.id)))})">Edit</button><button class="text-btn danger" type="button" onclick="deleteReview(${escapeHtml(JSON.stringify(String(r.id)))})">Delete</button>`:''}${isAdmin?`<button class="text-btn" type="button" onclick="replyReview(${escapeHtml(JSON.stringify(String(r.id)))})">Reply</button>`:''}</div></article>`;
 }).join('')||'<div class="empty-state"><span aria-hidden="true">💬</span><p>No reviews yet.</p></div>';
}
async function reviewAction(action,extra={}){if(!current&&!isAdmin)return alert('Please sign in first.');try{const d=await api(action,extra);if(Array.isArray(d.reviews)){siteReviews=d.reviews;localStorage.setItem('ace_reviews',JSON.stringify(siteReviews));renderReviews();}}catch(e){alert(e.message||'Could not save review.');}}
function reviewAvatarId(r){try{if(current&&r.username&&r.username===current.user){const mine=readProfile().avatar;if(mine)return mine;}}catch{}return r.avatar||'';}
function submitReview(){const text=document.getElementById('reviewText')?.value.trim();if(!text)return alert('Write your review first.');reviewAction('createReview',{review:{text,avatar:(()=>{try{return readProfile().avatar||''}catch{return ''}})()}})}
function editReview(id){const r=siteReviews.find(x=>String(x.id)===String(id));if(!r)return;const text=prompt('Edit your review:',r.text);if(text===null)return;if(!text.trim())return alert('Review cannot be empty.');reviewAction('editReview',{id,text:text.trim()});}
function deleteReview(id){if(confirm('Delete this review?'))reviewAction('deleteReview',{id});}
function likeReview(id){reviewAction('likeReview',{id});}

function updateAuth(){document.getElementById("authBtn").textContent=current?"Profile":"Sign In"}
function scrollPageTop(){window.scrollTo({top:0,behavior:'smooth'});}
function scrollPageBottom(){window.scrollTo({top:document.documentElement.scrollHeight,behavior:'smooth'});}
let lastPageScrollY=window.scrollY||document.documentElement.scrollTop||0;
let pageScrollDirection='down';
function updatePageScrollControls(){
 const topControl=document.getElementById('scrollTopControl');
 const bottomControl=document.getElementById('scrollBottomControl');
 if(!topControl||!bottomControl)return;
 const doc=document.documentElement;
 const maxScroll=Math.max(0,doc.scrollHeight-window.innerHeight);
 const long=maxScroll>Math.max(240,window.innerHeight*.35);
 const y=window.scrollY||doc.scrollTop||0;
 if(y>lastPageScrollY+2)pageScrollDirection='down';
 else if(y<lastPageScrollY-2)pageScrollDirection='up';
 lastPageScrollY=y;
 // Show only the control matching the user's latest scroll direction.
 const showBottom=long&&pageScrollDirection==='down'&&maxScroll-y>80;
 const showTop=long&&pageScrollDirection==='up'&&y>80;
 topControl.classList.toggle('visible',showTop);
 bottomControl.classList.toggle('visible',!showTop&&showBottom);
 const topBtn=topControl.querySelector('button[aria-label="Go to top"]');
 const bottomBtn=bottomControl.querySelector('button[aria-label="Go to bottom"]');
 if(topBtn)topBtn.disabled=y<80;
 if(bottomBtn)bottomBtn.disabled=maxScroll-y<80;
}
window.addEventListener('scroll',updatePageScrollControls,{passive:true});
window.addEventListener('resize',updatePageScrollControls);
let pendingScrollRestore=null;
document.addEventListener('click',ev=>{const b=ev.target.closest('button');if(b&&b.id!=='menuToggle'&&!b.closest('#sideMenu'))pendingScrollRestore=window.scrollY||document.documentElement.scrollTop||0;},true);
new MutationObserver(()=>requestAnimationFrame(()=>{updatePageScrollControls();if(pendingScrollRestore!==null){const y=pendingScrollRestore;pendingScrollRestore=null;window.scrollTo({top:y,behavior:'auto'});}})).observe(document.getElementById('app'),{childList:true,subtree:true});
requestAnimationFrame(updatePageScrollControls);

// Mathematics: write LaTeX in questions, options and solutions, e.g. $\frac{3}{4}$, $x^{2}+1$, $\sqrt{x}$, $\sqrt[3]{8}$,
// $$\int_0^1 x\,dx$$, \(\alpha\), \[ ... \]. Rendered with KaTeX after every screen change.
let mathTimer=null,mathBusy=false;
function renderMath(){
 if(mathBusy||typeof window.renderMathInElement!=='function')return;
 const root=document.getElementById('app');if(!root)return;
 mathBusy=true;
 try{renderMathInElement(root,{delimiters:[{left:'$$',right:'$$',display:true},{left:'\\[',right:'\\]',display:true},{left:'\\(',right:'\\)',display:false},{left:'$',right:'$',display:false}],ignoredClasses:['katex','no-math'],ignoredTags:['script','style','textarea','pre','code','option','input'],throwOnError:false,strict:'ignore'});}
 catch(e){console.warn('Math rendering failed',e);}
 finally{setTimeout(()=>{mathBusy=false;},0);}
}
function scheduleMath(){clearTimeout(mathTimer);mathTimer=setTimeout(renderMath,40);}
new MutationObserver(m=>{if(!mathBusy)scheduleMath();}).observe(document.getElementById('app'),{childList:true,subtree:true,characterData:true});
window.addEventListener('load',()=>{scheduleMath();setTimeout(scheduleMath,1200);});

// ===== History: progress summary + attempt list =====
// Every finished attempt (Practice, Timed Exam, UTME, Challenge) is saved on this device, per user.
const HISTORY_MAX_ATTEMPTS=200,HISTORY_MAX_REVIEWS=40;
const ATTEMPT_TYPES={practice:{label:'Practice',icon:'📝'},exam:{label:'Timed Exam',icon:'⏱️'},utme:{label:'UTME',icon:'🎓'},challenge:{label:'Challenge',icon:'🏆'}};
function historyKey(){return 'ace_attempts_'+getCurrentUserKey();}
function readAttempts(){try{const a=JSON.parse(localStorage.getItem(historyKey())||'[]');return Array.isArray(a)?a:[];}catch{return [];}}
function writeAttempts(list){
 list=list.slice(0,HISTORY_MAX_ATTEMPTS);
 for(let keep=HISTORY_MAX_REVIEWS;keep>=0;keep-=10){
  const out=list.map((a,i)=>i<keep?a:(a.review?{...a,review:undefined}:a));
  try{localStorage.setItem(historyKey(),JSON.stringify(out));return;}catch{}
 }
}
function attemptTypeOf(q){
 if(q.challengeId)return 'challenge';
 if(q.mode==='standard_utme')return 'utme';
 if(q.mode==='practice')return 'practice';
 const subs=new Set((q.pool||[]).map(x=>String(x.quizSubject||x.subject||'').trim().toLowerCase()));
 if(String(q.category||'').toUpperCase()==='UTME'&&subs.size===4)return 'utme';
 return 'exam';
}
function smallHash(s){let h=0;for(let i=0;i<s.length;i++)h=(h*31+s.charCodeAt(i))|0;return (h>>>0).toString(36);}
function recordAttempt(score,total,fq){
 if(!fq||!current||fq._recorded||!Array.isArray(fq.pool)||!fq.pool.length)return;
 fq._recorded=true;
 const type=attemptTypeOf(fq),N=fq.pool.length;
 let correct=0,answered=0;const subjects={},topics={},passages={};
 const review={pool:[],answers:{},passages};
 fq.pool.forEach(q=>{
  const a=fq.answers[q.id],did=a!==undefined&&a!==null,ok=did&&Number(a)===Number(q.answer);
  if(did)answered++;if(ok)correct++;
  const sub=q.quizSubject||q.subject||'General',tp=String(q.topic||'').trim()||'General';
  const s=subjects[sub]||(subjects[sub]=[0,0]);s[1]++;if(ok)s[0]++;
  const tk=sub+'||'+tp,t=topics[tk]||(topics[tk]={s:sub,tp,c:0,t:0,lv:q.level||fq.level||'',cat:q.category||fq.category||''});t.t++;if(ok)t.c++;
  const ptxt=passageTextOf(q);let pid=String(q.passageId||'').trim();
  if(ptxt){pid=pid||('t'+smallHash(ptxt));if(!passages[pid])passages[pid]=ptxt;}
  review.pool.push({id:q.id,q:q.q,options:q.options,answer:q.answer,explanation:q.explanation||'',subject:q.subject,quizSubject:q.quizSubject,topic:q.topic,passageTitle:q.passageTitle||'',passageId:pid||undefined,image:(q.image&&!String(q.image).startsWith('data:'))?q.image:undefined});
  if(did)review.answers[q.id]=a;
 });
 let dScore=score,dTotal=total,scaled=false;
 if(type==='utme'){dScore=Math.round(correct/N*400);dTotal=400;scaled=true;}
 const spent=fq.totalSeconds!=null||fq.seconds!=null?Math.max(0,(fq.totalSeconds??fq.seconds??0)-Math.max(0,fq.seconds??0)):null;
 const rec={id:'att_'+Date.now()+'_'+Math.random().toString(36).slice(2,7),ts:Date.now(),type,title:fq.title||'Quiz',level:fq.level||'',category:fq.category||'',challengeId:fq.challengeId?String(fq.challengeId):'',score:dScore,total:dTotal,scaled,correct,n:N,answered,pct:Math.round(correct/N*100),spent,subjects,topics:Object.values(topics),returnLevel:fq.level||'Secondary',review};
 writeAttempts([rec,...readAttempts()]);
}
function attemptHidden(a){return a.type==='challenge'&&a.challengeId&&!challengeSetting(a.challengeId,'showResults');}
function historyDayKey(ts){const d=new Date(ts);return d.getFullYear()+'-'+(d.getMonth()+1)+'-'+d.getDate();}
function practiceStreak(list){
 const days=new Set(list.map(a=>historyDayKey(a.ts)));let d=new Date(),n=0;
 if(!days.has(historyDayKey(d.getTime())))d.setDate(d.getDate()-1);
 while(days.has(historyDayKey(d.getTime()))){n++;d.setDate(d.getDate()-1);}
 return n;
}
function trendChartSvg(points,max,unit){
 if(!points.length)return '<p class="muted">No attempts of this kind yet.</p>';
 const W=320,H=150,L=34,R=12,T=12,B=22,iw=W-L-R,ih=H-T-B;
 const x=i=>L+(points.length===1?iw/2:i*iw/(points.length-1)),y=v=>T+ih-(Math.max(0,Math.min(max,v))/max)*ih;
 const grid=[0,.5,1].map(f=>`<line x1="${L}" x2="${W-R}" y1="${y(max*f)}" y2="${y(max*f)}" stroke="var(--border)" stroke-width="1"/><text x="${L-6}" y="${y(max*f)+4}" text-anchor="end" font-size="10" fill="var(--muted-strong)">${Math.round(max*f)}</text>`).join('');
 const line=points.length>1?`<polyline fill="none" stroke="var(--info-accent,#1769aa)" stroke-width="2.5" stroke-linejoin="round" points="${points.map((p,i)=>x(i)+','+y(p.v)).join(' ')}"/>`:'';
 const dots=points.map((p,i)=>`<circle cx="${x(i)}" cy="${y(p.v)}" r="4" fill="var(--info-accent,#1769aa)"><title>${escapeHtml(p.label)}: ${p.v}${unit}</title></circle>`).join('');
 const last=points[points.length-1];
 return `<svg viewBox="0 0 ${W} ${H}" class="hist-svg" role="img" aria-label="Score trend">${grid}${line}${dots}<text x="${W-R}" y="${H-6}" text-anchor="end" font-size="10" fill="var(--muted-strong)">Latest ${last.v}${unit}</text></svg>`;
}
function historyScoreText(a){return a.scaled?`${a.score}/400`:`${a.correct}/${a.n}`;}
function showHistory(){
 if(!current){showAuth('Please sign in to see your history.');return;}
 const all=readAttempts(),vis=all.filter(a=>!attemptHidden(a));
 window._histAll=all;
 const asc=[...vis].sort((a,b)=>a.ts-b.ts);
 const totalQ=vis.reduce((s,a)=>s+a.answered,0),avg=vis.length?Math.round(vis.reduce((s,a)=>s+a.pct,0)/vis.length):0;
 const timed=asc.filter(a=>a.type==='exam'||a.type==='challenge'),utme=asc.filter(a=>a.type==='utme'),prac=asc.filter(a=>a.type==='practice');
 const bestTimed=timed.length?Math.max(...timed.map(a=>a.pct)):null,bestUtme=utme.length?Math.max(...utme.map(a=>a.score)):null;
 const streak=practiceStreak(all);
 const sub={};vis.forEach(a=>Object.entries(a.subjects||{}).forEach(([k,v])=>{const s=sub[k]||(sub[k]=[0,0]);s[0]+=v[0];s[1]+=v[1];}));
 const subRows=Object.entries(sub).filter(([,v])=>v[1]).sort((a,b)=>a[1][0]/a[1][1]-b[1][0]/b[1][1]).map(([k,v])=>subjectRowHtml(k,v[0],v[1])).join('');
 const tp={};vis.forEach(a=>(a.topics||[]).forEach(t=>{const k=t.s+'||'+t.tp,o=tp[k]||(tp[k]={...t,c:0,t:0});o.c+=t.c;o.t+=t.t;}));
 const weak=Object.values(tp).filter(t=>t.t>=3).sort((a,b)=>a.c/a.t-b.c/b.t||b.t-a.t).slice(0,5);
 window._histWeak=weak;
 const weakHtml=weak.length?weak.map((t,i)=>{const p=Math.round(t.c/t.t*100);return `<div class="hist-weak"><div><b>${escapeHtml(t.s)}</b><small>${t.tp==='General'?'All topics':escapeHtml(t.tp)} · ${t.c}/${t.t} · ${p}%</small></div><button class="btn light" type="button" onclick="practiseWeak(${i})">Practise this</button></div>`;}).join(''):'<p class="muted">Answer at least 3 questions in a topic and your weakest areas will appear here.</p>';
 const trendSets={practice:{label:'Practice',pts:prac.map(a=>({v:a.pct,label:a.title})),max:100,unit:'%'},timed:{label:'Timed & Challenges',pts:timed.map(a=>({v:a.pct,label:a.title})),max:100,unit:'%'},utme:{label:'UTME /400',pts:utme.map(a=>({v:a.score,label:a.title})),max:400,unit:''}};
 window._histTrend=trendSets;
 const lastType=asc.length?(asc[asc.length-1].type==='practice'?'practice':asc[asc.length-1].type==='utme'?'utme':'timed'):'timed';
 const stat=(v,l)=>`<div class="hist-stat"><b>${v}</b><span>${l}</span></div>`;
 const summary=vis.length?`<div class="hist-stats">${stat(vis.length,'Attempts')}${stat(totalQ,'Questions answered')}${stat(avg+'%','Average score')}${stat('🔥 '+streak,streak===1?'Day streak':'Day streak')}${stat(bestTimed===null?'–':bestTimed+'%','Best timed score')}${stat(bestUtme===null?'–':bestUtme+'/400','Best UTME')}</div>
 <section class="card"><div class="section-head"><h2>📈 Score trend</h2></div><div class="review-filters" id="histTrendChips">${Object.entries(trendSets).map(([k,v])=>`<button type="button" class="chip${k===lastType?' active':''}" onclick="setHistTrend('${k}',this)">${v.label}</button>`).join('')}</div><div id="histTrendChart"></div><p class="muted hist-note">Practice is untimed, so it is charted separately from timed exams, challenges and UTME.</p></section>
 <section class="card"><h2>📚 Accuracy by subject</h2><div class="subject-rows">${subRows}</div></section>
 <section class="card"><h2>🎯 Weak spots</h2>${weakHtml}</section>`:`<section class="card"><h2>No attempts yet</h2><p class="muted">Finish a practice quiz, timed exam, UTME or challenge and your progress will show up here. Attempts taken before this feature was added were not recorded.</p><button class="btn" onclick="practiceNow()">Start practising</button></section>`;
 const counts={all:all.length};Object.keys(ATTEMPT_TYPES).forEach(k=>counts[k]=all.filter(a=>a.type===k).length);
 app().innerHTML=`<div class="history-page"><h1>📈 History</h1><p class="muted">Your progress and every quiz you have finished on this device.</p>${summary}
 <h2 class="section-title">All attempts</h2><div class="review-filters" id="histFilterChips"><button type="button" class="chip active" onclick="setHistFilter('all',this)">All (${counts.all})</button>${Object.entries(ATTEMPT_TYPES).map(([k,v])=>`<button type="button" class="chip" onclick="setHistFilter('${k}',this)">${v.icon} ${v.label} (${counts[k]})</button>`).join('')}</div><div id="histList"></div></div>`;
 window._histFilter='all';window._histShown=30;
 if(vis.length)setHistTrend(lastType);
 renderHistList();
 addThemeButton();updateThemeButton();
}
function setHistTrend(k,btn){
 const t=window._histTrend?.[k];const box=document.getElementById('histTrendChart');if(!t||!box)return;
 document.querySelectorAll('#histTrendChips .chip').forEach(b=>b.classList.toggle('active',btn?b===btn:b.textContent===t.label));
 box.innerHTML=trendChartSvg(t.pts.slice(-15),t.max,t.unit);
}
function setHistFilter(k,btn){window._histFilter=k;window._histShown=30;document.querySelectorAll('#histFilterChips .chip').forEach(b=>b.classList.toggle('active',b===btn));renderHistList();}
function showMoreHistory(){window._histShown+=30;renderHistList();}
function renderHistList(){
 const box=document.getElementById('histList');if(!box)return;
 const f=window._histFilter,list=(window._histAll||[]).filter(a=>f==='all'||a.type===f);
 if(!list.length){box.innerHTML='<div class="card"><p class="muted">No attempts to show here yet.</p></div>';return;}
 const shown=list.slice(0,window._histShown);
 box.innerHTML=shown.map(a=>{
  const T=ATTEMPT_TYPES[a.type]||ATTEMPT_TYPES.practice,hid=attemptHidden(a);
  const when=new Date(a.ts).toLocaleDateString(undefined,{day:'numeric',month:'short',year:'numeric'})+' · '+new Date(a.ts).toLocaleTimeString(undefined,{hour:'numeric',minute:'2-digit'});
  const score=hid?'<span class="badge">Awaiting results</span>':`<span class="hist-score">${historyScoreText(a)}</span><small>${a.pct}%</small>`;
  return `<div class="card hist-row" role="button" tabindex="0" onclick="openAttempt('${a.id}')" onkeydown="if(event.key==='Enter')openAttempt('${a.id}')"><div class="hist-row-main"><span class="badge">${T.icon} ${T.label}</span><h3>${escapeHtml(a.title)}</h3><p class="muted">${when}${a.spent?' · '+formatSpent(a.spent):''}</p></div><div class="hist-row-score">${score}</div></div>`;
 }).join('')+(list.length>shown.length?`<button class="btn light" type="button" onclick="showMoreHistory()">Show more (${list.length-shown.length})</button>`:'');
}
function openAttempt(id){
 const a=readAttempts().find(x=>x.id===id);if(!a)return;
 if(!a.review?.pool?.length){alert('Corrections were not kept for this older attempt.');return;}
 if(a.challengeId&&!challengeSetting(a.challengeId,'showCorrections')){alert('Corrections are not available for this challenge.');return;}
 const ps=a.review.passages||{};
 lastExamReview={pool:a.review.pool.map(q=>({...q,passage:q.passageId&&ps[q.passageId]?ps[q.passageId]:''})),answers:{...a.review.answers},title:a.title,returnLevel:a.returnLevel||'Secondary',challengeId:a.challengeId||'',fromHistory:true};
 showExamCorrections();window.scrollTo(0,0);
}
function practiseWeak(i){
 const t=window._histWeak?.[i];if(!t)return;
 if(!requireCompletedProfile())return;
 const pool0=questions.filter(x=>questionVisibleToCurrentUser(x)&&(!t.lv||x.level===t.lv)&&(!t.cat||x.category===t.cat)&&(x.subject||'General')===t.s&&(t.tp==='General'||String(x.topic||'').trim()===t.tp));
 if(!pool0.length){alert('No questions are currently available for this topic.');return;}
 const count=Math.min(10,pool0.length);
 let chosen=t.s.toLowerCase().includes('english')?selectEnglishQuizQuestions(pool0,count,t.tp==='General'?['ALL']:[t.tp],t.tp==='General',false):shuffleItems(pool0).slice(0,count);
 if(!chosen||!chosen.length)chosen=shuffleItems(pool0).slice(0,count);
 quiz={pool:chosen.map(x=>({...x,quizSubject:t.s})),index:0,answers:{},mode:'practice',seconds:null,title:`${t.s}${t.tp==='General'?'':' · '+t.tp} practice`,subjectPlans:[{subject:t.s}],subjectIndex:0,level:t.lv||'Secondary',category:t.cat||''};
 renderQuestion();
}
// ===== end History =====

// Keep the user signed in and on the same page while they are away. Timed exams and security-enabled
// challenges are the only things that react to leaving the page (see enforceQuizSecurity above).
const RESTORABLE_VIEWS=['showHome','showDashboard','showProfile','showChallenges','showStudyMaterials','showReviews','showPayments','showHistory'];
RESTORABLE_VIEWS.forEach(name=>{const fn=window[name];if(typeof fn!=='function')return;window[name]=function(...args){try{localStorage.setItem(LAST_VIEW_KEY,JSON.stringify({name,t:Date.now()}));}catch{}clearPracticeQuiz();return fn.apply(this,args);};});
function restoreSavedPage(){
 try{
  const p=JSON.parse(localStorage.getItem(PRACTICE_KEY)||'null');
  if(p?.quiz?.pool?.length&&current&&Date.now()-p.t<2*3600*1000){quiz=p.quiz;quiz.timer=null;renderQuestion();return true;}
  const v=JSON.parse(localStorage.getItem(LAST_VIEW_KEY)||'null');
  if(v&&current&&RESTORABLE_VIEWS.includes(v.name)&&v.name!=='showHome'&&Date.now()-v.t<12*3600*1000&&typeof window[v.name]==='function'){window[v.name]();return true;}
 }catch{}
 return false;
}
async function keepSessionAlive(){
 if(!current||document.visibilityState!=='visible')return;
 if(quiz&&quiz.mode!=='practice')return;
 try{await fetch('/api/data?ping=1',{cache:'no-store',credentials:'same-origin'});}catch{}
}
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')keepSessionAlive();});
window.addEventListener('online',keepSessionAlive);
/* Offline indicator + auto-sync when the connection returns */
function updateOfflineBanner(){
 let b=document.getElementById('offlineBanner');
 if(navigator.onLine===false){
  if(!b){b=document.createElement('div');b.id='offlineBanner';b.className='offline-banner';b.setAttribute('role','status');b.textContent="📴 You're offline. Practice quizzes and timed exams still work. Premium, payments and challenges need internet.";document.body.appendChild(b);}
 }else b?.remove();
}
window.addEventListener('offline',updateOfflineBanner);
window.addEventListener('online',async()=>{updateOfflineBanner();const d=await loadSharedData();await flushPendingResults();if(d&&!quiz&&!document.getElementById('sideMenu')&&/Loading/.test(app().textContent||''))showHome();});
['showPayments','showAdmin'].forEach(n=>{const fn=window[n];if(typeof fn!=='function')return;window[n]=function(...a){if(!requireOnline({showPayments:'Payments',showAdmin:'The admin area'}[n]))return;return fn.apply(this,a);};});

(async function initApp(){
 app().innerHTML='<div class="loading-card" role="status"><span class="spinner" aria-hidden="true"></span><span>Loading…</span></div>';
 let data=await loadSharedData();
 updateOfflineBanner();flushPendingResults();
 if(!openSharedChallengeFromUrl()&&!restoreSavedPage())showHome();
 setTimeout(()=>{const p=new URLSearchParams(location.search);if(!p.has('challenge')&&!p.has('c')&&(p.has('paidLevel')||p.has('paidChallenge')))openPaidPackageIfRequested();},0);
 // If the server was unreachable, the page above is already showing; retry quietly and refresh once it answers.
 for(let i=0;!data&&i<4;i++){
  await new Promise(r=>setTimeout(r,3000));
  if(quiz)return;
  data=await loadSharedData();
  if(data&&!quiz&&!openSharedChallengeFromUrl()&&!restoreSavedPage())showHome();
 }
})();

/* ===== Install as an app (PWA) ===== */
let deferredInstallPrompt=null;
function isRunningAsInstalledApp(){return window.matchMedia('(display-mode: standalone)').matches||window.matchMedia('(display-mode: window-controls-overlay)').matches||window.navigator.standalone===true;}
window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();deferredInstallPrompt=e;setTimeout(showInstallBanner,2500);});
window.addEventListener('appinstalled',()=>{deferredInstallPrompt=null;document.getElementById('installAppBtn')?.remove();hideInstallBanner();});
/* Install pop-up banner: shown once per 7 days unless dismissed/installed */
const INSTALL_BANNER_KEY='aceInstallBannerDismissed';
function hideInstallBanner(){document.getElementById('installBanner')?.remove();}
function dismissInstallBanner(){try{localStorage.setItem(INSTALL_BANNER_KEY,String(Date.now()));}catch{}hideInstallBanner();}
async function installFromBanner(){hideInstallBanner();await installApp();}
function showInstallBanner(){
 if(isRunningAsInstalledApp()||document.getElementById('installBanner'))return;
 try{const t=Number(localStorage.getItem(INSTALL_BANNER_KEY)||0);if(t&&Date.now()-t<7*24*3600*1000)return;}catch{}
 const ios=/iPad|iPhone|iPod/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
 const el=document.createElement('div');el.id='installBanner';el.className='install-banner';el.setAttribute('role','dialog');el.setAttribute('aria-label','Install ACE Quiz Arena');
 el.innerHTML=`<img src="/assets/icons/icon-192.png" alt="" width="44" height="44"><div class="install-banner-text"><strong>Install ACE Quiz Arena</strong><span>${ios?'Tap Share, then "Add to Home Screen".':'Get quick access from your home screen.'}</span></div>${ios?'':'<button class="install-banner-yes" onclick="installFromBanner()">Install</button>'}<button class="install-banner-no" onclick="dismissInstallBanner()" aria-label="Not now">Not now</button>`;
 document.body.appendChild(el);
}
window.addEventListener('load',()=>{const ios=/iPad|iPhone|iPod/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);if(ios&&!isRunningAsInstalledApp())setTimeout(showInstallBanner,3500);});
async function installApp(){
 if(deferredInstallPrompt){deferredInstallPrompt.prompt();try{await deferredInstallPrompt.userChoice;}catch{}deferredInstallPrompt=null;return;}
 const ua=navigator.userAgent,ios=/iPad|iPhone|iPod/.test(ua)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1),mac=/Macintosh/.test(ua)&&!ios,android=/Android/.test(ua),firefox=/Firefox/.test(ua),safari=/Safari/.test(ua)&&!/Chrome|Chromium|CriOS|FxiOS|Edg/.test(ua);
 let msg;
 if(ios)msg='On iPhone/iPad: open this site in Safari, tap the Share button, then choose "Add to Home Screen".';
 else if(mac&&safari)msg='In Safari on Mac: choose File → Add to Dock.';
 else if(firefox)msg='Firefox does not install web apps on computers. Open this site in Chrome or Edge and use the Install option, or on Android use the browser menu → Install app.';
 else if(android)msg='On Android: open the browser menu (⋮) and tap "Install app" or "Add to Home screen".';
 else msg='In Chrome or Edge (Windows, macOS, Linux): click the install icon at the right of the address bar, or open the browser menu → "Install ACE Quiz Arena". If you do not see it, open the site in Chrome or Edge.';
 alert(msg);
}
if('serviceWorker' in navigator){window.addEventListener('load',()=>{navigator.serviceWorker.register('/sw.js').catch(()=>{});});}
