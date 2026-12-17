// ACE Quiz Arena — admin screens.
// This file is NOT a public page: it lives in /api with an underscore so Vercel never serves it directly.
// The data API sends its contents only to signed-in accounts listed in ADMIN_EMAILS (see adminUi in api/data.js).
// Edit the admin code inside the function below as normal JavaScript; the function itself is never called on the server.
module.exports=function adminUi(){
window.__aceAdminLoaded=true;
async function syncLocalBankAfterAdminLogin(){
 try{
   const data=await loadSharedData();
   if(data && data.questions===null && questions.length){
     await api('bootstrap',{questions,challenges:sharedChallenges});
     await loadSharedData();
   }else if(data && Array.isArray(data.questions)){
     questions=ensureUniqueQuestionIds(data.questions.map(normalizeStoredQuestion));
     saveLocal();
   }
 }catch(e){alert(`The shared question bank could not be synchronized: ${e.message}`)}
}
function showCurrentQuizzes(){
 const challenges=getActiveChallenges();
 app().innerHTML=`<h1>Explore Current Quizzes</h1><div class="card"><label>Search quizzes</label><input id="currentQuizSearch" placeholder="Search quiz titles..." oninput="renderCurrentQuizzes()"></div><div id="currentQuizList" style="margin-top:18px"></div><div class="form-actions"><button class="btn light" onclick="adminDashboard()">Back to Admin Dashboard</button></div>`;
 renderCurrentQuizzes();
}
function renderCurrentQuizzes(){
 const box=document.getElementById('currentQuizList');if(!box)return;
 const term=document.getElementById('currentQuizSearch')?.value.trim().toLowerCase()||'';
 const list=getActiveChallenges().filter(c=>!term||String(c.title||'').toLowerCase().includes(term));
 box.innerHTML=list.length?list.map(c=>`<div class="card current-quiz-card"><div class="section-head"><div><h2>${escapeHtml(c.title)}</h2><p class="muted">${c.count} questions · ${c.minutes} minutes · ${c.locked?'Locked':'Open'}</p>${quizSubjectChips(c)}<p class="muted">Results: ${c.showResults===false?'Hidden':'Shown'} · Corrections: ${c.showCorrections===false?'Hidden':'Shown'}</p></div><div class="form-actions"><button class="btn ${c.locked?'green':'red'}" onclick="toggleQuizLock('${escapeHtml(c.id)}')">${c.locked?'Open Quiz':'Lock Quiz'}</button><button class="btn ${c.leaderboardLocked?'green':'red'}" onclick="toggleLeaderboardLock('${escapeHtml(c.id)}')">${c.leaderboardLocked?'Open Leaderboard':'Lock Leaderboard'}</button><button class="btn ${c.showResults===false?'green':'red'}" onclick="toggleChallengeFlag('${escapeHtml(c.id)}','showResults')">${c.showResults===false?'Show Results':'Hide Results'}</button><button class="btn ${c.showCorrections===false?'green':'red'}" onclick="toggleChallengeFlag('${escapeHtml(c.id)}','showCorrections')">${c.showCorrections===false?'Show Corrections':'Hide Corrections'}</button><button class="btn" onclick="editChallenge('${escapeHtml(c.id)}')">✏️ Edit Quiz</button><button class="btn light" onclick="duplicateChallenge('${escapeHtml(c.id)}')">⧉ New quiz from this</button><button class="btn light" onclick="openCurrentQuiz('${escapeHtml(c.id)}')">Explore Questions</button><button class="btn light" onclick="shareChallenge('${escapeHtml(c.id)}')">🔗 Share Quiz</button><button class="btn light" onclick="editChallengeRules('${escapeHtml(c.id)}')">Attempts &amp; Security</button><button class="btn ${c.isPaid?'red':'green'}" onclick="toggleChallengePaid('${escapeHtml(c.id)}')">${c.isPaid?'Set Free':'Set Paid'}</button></div></div></div>`).join(''):'<div class="card"><p class="muted">No current quizzes matched your search.</p></div>';
}
function quizSubjectChips(c){const m=new Map();getChallengeQuestions(c).forEach(q=>{const s=draftSubjectName(q.subject);m.set(s,(m.get(s)||0)+1);});if(!m.size)return '';const plan=new Map((c.subjectPlans||[]).map(p=>[String(p.subject).toLowerCase(),p.count]));return `<p class="subject-chips">${[...m].map(([s,n])=>`<span class="badge">${escapeHtml(s)} · ${plan.has(s.toLowerCase())?plan.get(s.toLowerCase())+' of '+n:n}</span>`).join(' ')}</p>`;}
function editChallenge(id){const c=sharedChallenges.find(x=>String(x.id)===String(id));if(!c)return;showChallengeBuilder({edit:c});}
function duplicateChallenge(id){const c=sharedChallenges.find(x=>String(x.id)===String(id));if(!c)return;showChallengeBuilder({copyFrom:c});}
function openCurrentQuiz(id){
 const c=sharedChallenges.find(x=>String(x.id)===String(id));if(!c)return;
 const pool=getChallengeQuestions(c);window.currentQuizExploreId=c.id;
 app().innerHTML=`<h1>${escapeHtml(c.title)}</h1><p class="muted">${c.locked?'This quiz is locked.':'This quiz is open.'} · ${c.minutes} minute time limit · ${pool.length} question(s)</p><div class="card"><div class="question-bank-filters"><div><label>Search questions</label><input id="exploreQuestionSearch" placeholder="Type words from a question..." oninput="renderCurrentQuizQuestions()"></div><div><label>Filter by subject</label><select id="exploreSubject" onchange="renderCurrentQuizQuestions()"><option value="">All subjects</option>${[...new Set(pool.map(q=>q.subject||'General'))].sort().map(v=>`<option>${escapeHtml(v)}</option>`).join('')}</select></div><div><label>Filter by topic</label><select id="exploreTopic" onchange="renderCurrentQuizQuestions()"><option value="">All topics</option>${[...new Set(pool.map(q=>q.topic||'Uncategorized'))].sort().map(v=>`<option>${escapeHtml(v)}</option>`).join('')}</select></div></div></div><div id="currentQuizQuestionList" class="card" style="margin-top:18px"></div><div class="form-actions"><button class="btn light" onclick="showCurrentQuizzes()">← Back to Current Quizzes</button></div>`;
 renderCurrentQuizQuestions();
}
function renderCurrentQuizQuestions(){
 const box=document.getElementById('currentQuizQuestionList');if(!box)return;const c=sharedChallenges.find(x=>String(x.id)===String(window.currentQuizExploreId));if(!c)return;const pool=getChallengeQuestions(c);const term=document.getElementById('exploreQuestionSearch')?.value.trim().toLowerCase()||'',sub=document.getElementById('exploreSubject')?.value||'',topic=document.getElementById('exploreTopic')?.value||'';const list=pool.filter(q=>(!term||String(q.q||'').toLowerCase().includes(term))&&(!sub||String(q.subject||'General')===sub)&&(!topic||String(q.topic||'Uncategorized')===topic));box.innerHTML=`<h2>${list.length} Question(s)</h2>`+(list.length?list.map(q=>`<div class="admin-item"><div class="question-bank-copy"><b>${escapeHtml(q.q)}</b><br><span class="muted">${escapeHtml(q.subject||'General')} · ${escapeHtml(q.topic||'Uncategorized')}${q.year?` · ${escapeHtml(q.year)}`:''}</span></div><div class="form-actions admin-question-actions"><button class="btn" onclick="editCurrentQuizQuestion('${escapeHtml(q.id)}')">Edit</button><button class="btn red" onclick="deleteCurrentQuizQuestion('${escapeHtml(q.id)}')">Delete</button></div></div>`).join(''):'<p class="muted">No questions matched your filters.</p>');
}
function editCurrentQuizQuestion(id){
 const c=sharedChallenges.find(x=>String(x.id)===String(window.currentQuizExploreId));if(!c)return;const q=getChallengeQuestions(c).find(x=>String(x.id)===String(id));if(!q)return;
 const bankQ=questions.find(x=>String(x.id)===String(id));
 if(bankQ){editQuestion(id);return;}
 app().innerHTML=`<h1>Edit Quiz Question</h1>${questionFormHTML('challengeEdit')}<div class="form-actions"><button class="btn green" onclick="saveCurrentQuizQuestion('${escapeHtml(id)}')">Save Changes</button><button class="btn light" onclick="openCurrentQuiz('${escapeHtml(c.id)}')">Cancel</button></div>`;fillQuestionForm('challengeEdit',q);
}
function saveCurrentQuizQuestion(id){const c=sharedChallenges.find(x=>String(x.id)===String(window.currentQuizExploreId));if(!c)return;const q=getChallengeQuestions(c).find(x=>String(x.id)===String(id));if(!q)return;const updated=readQuestionFields('challengeEdit');if(!updated.q||updated.options.length<2||updated.options.some(o=>!o)||!Number.isInteger(updated.answer)||updated.answer<0||updated.answer>=updated.options.length||!updated.category||!updated.subject)return alert('Complete the question fields, including at least two options and a valid correct answer.');Object.assign(q,updated,{id:q.id});save();openCurrentQuiz(c.id);}
function deleteCurrentQuizQuestion(id){
 const c=sharedChallenges.find(x=>String(x.id)===String(window.currentQuizExploreId));if(!c)return;
 const overlay=document.createElement('div');overlay.className='delete-popover-backdrop confirm-modal';overlay.innerHTML=`<div class="delete-confirm-card"><h2>Are you sure?</h2><p>This will remove the selected question from this quiz.</p><div class="delete-popover-actions"><button class="btn red" type="button" id="challengeDeleteYes">Yes</button><button class="btn light" type="button" id="challengeDeleteNo">No</button></div></div>`;document.body.appendChild(overlay);
 overlay.querySelector('#challengeDeleteNo').onclick=()=>overlay.remove();
 overlay.querySelector('#challengeDeleteYes').onclick=()=>{overlay.remove();if(c.questions?.length)c.questions=c.questions.filter(q=>String(q.id)!==String(id));else c.questionIds=(c.questionIds||[]).filter(qid=>String(qid)!==String(id));c.count=Math.min(Number(c.count)||0,getChallengeQuestions(c).length);save();openCurrentQuiz(c.id);};
}
function toggleQuizLock(id){const c=sharedChallenges.find(x=>String(x.id)===String(id));if(!c)return;c.locked=!c.locked;save();renderCurrentQuizzes();}
function toggleChallengeFlag(id,key){const c=sharedChallenges.find(x=>String(x.id)===String(id));if(!c||!['showResults','showCorrections'].includes(key))return;c[key]=c[key]===false;save();renderCurrentQuizzes();}
function toggleLeaderboardLock(id){const c=sharedChallenges.find(x=>String(x.id)===String(id));if(!c)return;c.leaderboardLocked=!c.leaderboardLocked;save();renderCurrentQuizzes();}
function showQuizResults(){
 app().innerHTML=`<h1>Check Quiz Results</h1><div class="card"><label>Search quizzes</label><input id="resultsQuizSearch" placeholder="Search quiz titles..." oninput="renderQuizResultsList()"></div><div id="quizResultsList" style="margin-top:18px"></div><div class="form-actions"><button class="btn light" onclick="adminDashboard()">Back to Admin Dashboard</button></div>`;renderQuizResultsList();
}
function renderQuizResultsList(){const box=document.getElementById('quizResultsList');if(!box)return;const term=document.getElementById('resultsQuizSearch')?.value.trim().toLowerCase()||'';const list=getActiveChallenges().filter(c=>!term||String(c.title||'').toLowerCase().includes(term));box.innerHTML=list.length?list.map(c=>{const rs=quizResults.filter(r=>String(r.challengeId)===String(c.id));return `<div class="card result-quiz-row" onclick="showQuizResultDetail('${escapeHtml(c.id)}')" style="cursor:pointer"><div class="section-head"><div><h2>${escapeHtml(c.title)}</h2><p class="muted">${rs.length} result(s) · ${c.minutes} minute limit</p></div><span class="badge">View Results →</span></div></div>`}).join(''):'<div class="card"><p class="muted">No quizzes matched your search.</p></div>';}
function showQuizResultDetail(id){const c=sharedChallenges.find(x=>String(x.id)===String(id));if(!c)return;const rs=quizResults.filter(r=>String(r.challengeId)===String(id)).sort((a,b)=>b.completedAt-a.completedAt);app().innerHTML=`<div class="printable-results"><h1>${escapeHtml(c.title)} — Results</h1><p class="muted">Quiz results · ${rs.length} result(s) · ${c.minutes} minute limit</p><div class="card"><div class="admin-item"><b>Username</b><b>Score</b><b>Time spent</b></div>${rs.length?rs.map(r=>`<div class="admin-item"><span>${escapeHtml(r.username)}</span><span class="badge">${r.score}/${r.total}</span><span>${formatSpent(r.timeSpentSeconds)}</span></div>`).join(''):'<p class="muted">No results have been recorded for this quiz yet.</p>'}</div></div><div class="form-actions result-page-actions"><button class="btn" onclick="printQuizResults()">🖨 Print results</button><button class="btn light" onclick="showQuizResults()">← Back to Results</button></div>`;}
function printQuizResults(){window.print();}
function showAdmin(){
 if(!canAdmin){showHome();return;}
 if(!requireOnline('The admin area'))return;
 app().innerHTML=`<div class="form admin-login-form"><h1>Admin Login</h1><label for="adminPassword">Admin / Supreme Owner Password</label><input id="adminPassword" type="password" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="Enter password"> <div class="form-actions"><button class="btn green" type="button" onclick="adminLogin()">Sign In</button><button class="btn light" type="button" onclick="showHome()">Cancel</button></div></div>`;
 setTimeout(()=>document.getElementById("adminPassword")?.focus(),0);
}
let adminApprovalPollTimer=null;
async function waitForAdminApproval(requestId,pollToken){
 if(adminApprovalPollTimer)clearTimeout(adminApprovalPollTimer);
 const paint=(message)=>{const box=document.getElementById('adminApprovalStatus');if(box)box.textContent=message;};
 const poll=async()=>{
  try{
   const d=await api('adminLoginStatus',{requestId,pollToken});
   if(d.status==='approved'&&d.isAdmin){adminApprovalPollTimer=null;isAdmin=true;await syncLocalBankAfterAdminLogin();adminDashboard();return;}
   if(['denied','expired','consumed'].includes(d.status)){adminApprovalPollTimer=null;paint(d.message||'This request is no longer active.');const b=document.getElementById('adminApprovalRetry');if(b)b.hidden=false;return;}
   paint('Waiting for approval');
   adminApprovalPollTimer=setTimeout(poll,3000);
  }catch(e){adminApprovalPollTimer=setTimeout(poll,5000);paint('Still waiting for confirmation. Connection issue: '+e.message);}
 };
 poll();
}
async function adminLogin(){
 const field=document.getElementById("adminPassword");
 const password=field ? field.value : "";
 if(!password){alert("Enter the administrator password.");field?.focus();return;}
 try{
   if(!serverReady)await loadSharedData();
   const data=await api('adminLogin',{password});
   if(data.approvalRequired){
    app().innerHTML=`<div class="form admin-login-form"><h1>Admin Access Confirmation</h1><div id="adminApprovalStatus" class="notice" role="status">Waiting for approval</div><div class="form-actions"><button class="btn light" onclick="cancelAdminApprovalWait()">Stop waiting</button><button id="adminApprovalRetry" class="btn green" hidden onclick="showAdmin()">Try again</button></div></div>`;
    waitForAdminApproval(data.requestId,data.pollToken);return;
   }
   isAdmin=!!data.isAdmin;
   await syncLocalBankAfterAdminLogin();
   adminDashboard();
 }catch(e){alert(e.message);field?.focus();}
}
function cancelAdminApprovalWait(){if(adminApprovalPollTimer)clearTimeout(adminApprovalPollTimer);adminApprovalPollTimer=null;showAdmin();}
function adminDashboard(){
 app().innerHTML=`<h1>Admin Dashboard</h1>
 <div class="grid">
   <div class="card"><h3>📚 Questions Bank</h3><button class="btn" onclick="showQuestionBank()">Open Questions Bank</button></div>
   <div class="card"><h3>🏆 Create Quiz Challenge</h3><button class="btn green" onclick="showChallengeBuilder()">Create Quiz Challenge</button></div>
   <div class="card"><h3>🔎 Explore Current Quizzes</h3><button class="btn" onclick="showCurrentQuizzes()">Explore Current Quizzes</button></div>
   <div class="card"><h3>📊 Check Quiz Results</h3><button class="btn" onclick="showQuizResults()">Check Quiz Results</button></div>
   <div class="card"><h3>📖 Study Materials</h3><button class="btn" onclick="showStudyMaterialsAdmin()">Manage Study Materials</button></div>
   <div class="card"><h3>💳 Payments & Premium Access</h3><button class="btn green" onclick="showPaymentSettings()">Manage Payments</button></div>
   ${isSupremeOwner?'<div class="card"><h3>👥 Admins</h3><button class="btn" onclick="showAdminEmails()">Manage admin emails</button></div><div class="card"><h3>🛡️ Supreme Owner Controls</h3><button class="btn" onclick="revokeAdminAccess()">Sign out all regular admins</button></div>':''}
 </div>`;
}
async function revokeAdminAccess(){
 if(!isSupremeOwner){alert('Only the Supreme Owner can revoke administrator access.');return;}
 if(!confirm('Sign out all regular administrators now? They will need the admin password to sign in again.'))return;
 try{const r=await api('revokeAdminAccess',{});alert(r.message||'All regular administrators have been signed out.');}
 catch(e){alert(e.message||'Could not revoke administrator access.');}
}
function showQuestionBank(){
 questionDeleteSelection.clear();
 app().innerHTML=`<h1>Questions Bank</h1>
 <div class="card">
   <div class="question-bank-filters">
     <div><label>Search questions</label><input id="questionSearch" placeholder="Type words from a question..." oninput="renderQuestionBank()"></div>
     <div><label>Filter by section</label><select id="questionLevel" onchange="renderQuestionBank()"><option value="">All sections</option><option>Secondary</option><option>Tertiary</option></select></div>
     <div><label>Filter by exam type</label><select id="questionCategory" onchange="renderQuestionBank()"></select></div>
     <div><label>Filter by subject</label><select id="questionSubject" onchange="renderQuestionBank()"></select></div>
     <div><label>Filter by topic</label><select id="questionTopic" onchange="renderQuestionBank()"></select></div>
     <div><label>Exam year</label><select id="questionYearFilter" onchange="renderQuestionBank()"></select></div>
   </div>
   <div class="bank-actions">
     <button class="btn" onclick="showAddQuestion()">＋ Add Question</button>
     <button class="btn light" type="button" onclick="clearQuestionBankFilters()">Clear Filters</button>
     <button class="btn light" onclick="adminDashboard()">Back to Admin Dashboard</button>
   </div>
 </div>
 <div id="questionBankList" class="card" style="margin-top:18px"></div>
 <div id="questionDeleteOverlay"></div>`;
 renderQuestionBank();
}
function questionBankFilterOptions(field, selected){
 const values=[...new Set(questions.map(x=>String(x[field]??'').trim()).filter(Boolean))].sort((a,b)=>a.localeCompare(b,undefined,{numeric:true,sensitivity:'base'}));
 const label=field==='category'?'All exam types':field==='subject'?'All subjects':'All topics';
 return `<option value="">${label}</option>`+values.map(v=>`<option value="${escapeHtml(v)}"${v===selected?' selected':''}>${escapeHtml(v)}</option>`).join('');
}
function questionMatchesBankFilters(x){
 const q=document.getElementById("questionSearch")?.value.trim().toLowerCase()||"";
 const level=document.getElementById("questionLevel")?.value||"";
 const category=document.getElementById("questionCategory")?.value||"";
 const subject=document.getElementById("questionSubject")?.value||"";
 const topic=document.getElementById("questionTopic")?.value||"";
 const year=document.getElementById("questionYearFilter")?.value||"";
 return (!q||String(x.q||'').toLowerCase().includes(q)) &&
   (!level||x.level===level) &&
   (!category||String(x.category||'')===category) &&
   (!subject||String(x.subject||'General')===subject) &&
   (!topic||String(x.topic||'Uncategorized')===topic) &&
   (!year||String(x.year||'')===year);
}
function renderQuestionBank(){
 const category=document.getElementById("questionCategory")?.value||"";
 const subject=document.getElementById("questionSubject")?.value||"";
 const topic=document.getElementById("questionTopic")?.value||"";
 const year=document.getElementById("questionYearFilter")?.value||"";
 const categorySelect=document.getElementById("questionCategory");
 const subjectSelect=document.getElementById("questionSubject");
 const topicSelect=document.getElementById("questionTopic");
 const yearSelect=document.getElementById("questionYearFilter");
 if(categorySelect)categorySelect.innerHTML=questionBankFilterOptions('category',category);
 if(subjectSelect)subjectSelect.innerHTML=questionBankFilterOptions('subject',subject);
 if(topicSelect)topicSelect.innerHTML=questionBankFilterOptions('topic',topic);
 if(yearSelect){const years=[...new Set(questions.map(x=>String(x.year||'').trim()).filter(Boolean))].sort((a,b)=>Number(b)-Number(a));yearSelect.innerHTML='<option value="">All years</option>'+years.map(v=>`<option value="${escapeHtml(v)}"${v===year?' selected':''}>${escapeHtml(v)}</option>`).join('');}

 const filtered=questions.filter(questionMatchesBankFilters);
 const box=document.getElementById("questionBankList");
 if(!box)return;
 const bar=`<div class="qb-bar">
   <div class="qb-bar-top"><h2>${filtered.length} Question(s)</h2>
     <label class="qb-selectall"><input type="checkbox" class="qb-check" id="qbSelectAll" onchange="selectAllShownQuestions(this.checked)"> Select all shown</label></div>
   <div class="qb-count" id="qbCount"></div>
   <div class="qb-actions">
     <button class="btn red" type="button" id="qbDeleteSelected" onclick="confirmQuestionDelete([...questionDeleteSelection])">Delete selected</button>
     <button class="btn light" type="button" onclick="openDeleteEntireSelection()">Delete an entire selection</button>
     <button class="btn light" type="button" onclick="confirmDeleteAllQuestions()">Delete all</button>
     <button class="btn light" type="button" id="qbClear" onclick="clearQuestionSelection()">Clear</button>
   </div></div>`;
 box.innerHTML=bar+(filtered.length ? filtered.map(x=>{
   // Use the question's actual position in the source array for edit actions so an edited
   // question can never resolve to another question that shares its ID.
   const index=questions.indexOf(x);
   const selected=questionDeleteSelection.has(String(x.id));
   return `<div class="admin-item question-bank-item${selected?' question-delete-selected':''}" data-question-index="${index}" data-question-id="${escapeHtml(x.id)}">
     <input type="checkbox" class="qb-check" aria-label="Select this question" ${selected?'checked':''} onchange="setQuestionSelected(${index},this.checked)">
     <div class="question-bank-copy" onclick="toggleQuestionRow(${index})"><b>${escapeHtml(x.q)}</b><br><span class="muted">${escapeHtml(x.level)} · ${escapeHtml(x.category)} · ${escapeHtml(x.subject||"General")} · ${escapeHtml(x.topic||"Uncategorized")}${x.year?` · ${escapeHtml(x.year)}`:""}${x.passageId?` · Passage ID: ${escapeHtml(x.passageId)}`:""} · ${x.isPaid?"Paid / Premium":"Free"}</span><br><span class="badge">Correct: ${x.answer>=0&&x.answer<x.options.length?optionLabel(x.answer):"Not set"}</span></div>
     <div class="form-actions admin-question-actions">
       <button class="btn" type="button" onclick="editQuestionAtIndex(${index})">Edit</button>
       <button class="btn red" type="button" onclick="confirmQuestionDelete([${escapeHtml(JSON.stringify(String(x.id)))}])">Delete</button>
     </div>
   </div>`;
 }).join("") : `<p class='muted'>No questions matched your filters.</p>`);
 updateQuestionBulkBar();
}
function shownQuestionIds(){return questions.filter(questionMatchesBankFilters).map(x=>String(x.id));}
function syncQuestionRows(){
 document.querySelectorAll('#questionBankList .question-bank-item').forEach(row=>{
   const on=questionDeleteSelection.has(String(row.dataset.questionId));
   row.classList.toggle('question-delete-selected',on);
   const cb=row.querySelector('.qb-check');if(cb)cb.checked=on;
 });
 updateQuestionBulkBar();
}
function updateQuestionBulkBar(){
 const n=questionDeleteSelection.size,shown=shownQuestionIds(),shownSel=shown.filter(id=>questionDeleteSelection.has(id)).length;
 const count=document.getElementById('qbCount');
 if(count){count.textContent=n?`${n} selected`:'Tick the boxes to select questions';count.classList.toggle('has',n>0);}
 const del=document.getElementById('qbDeleteSelected');
 if(del){del.disabled=!n;del.textContent=n?`Delete selected (${n})`:'Delete selected';}
 const clr=document.getElementById('qbClear');if(clr)clr.disabled=!n;
 const all=document.getElementById('qbSelectAll');
 if(all){all.checked=shown.length>0&&shownSel===shown.length;all.indeterminate=shownSel>0&&shownSel<shown.length;}
}
function setQuestionSelected(index,on){
 const q=questions[Number(index)];if(!q)return;
 const key=String(q.id);
 if(on)questionDeleteSelection.add(key);else questionDeleteSelection.delete(key);
 syncQuestionRows();
}
function toggleQuestionRow(index){
 const q=questions[Number(index)];if(!q)return;
 if(window.getSelection&&String(window.getSelection()).length)return; // let people select text without toggling
 setQuestionSelected(index,!questionDeleteSelection.has(String(q.id)));
}
function selectAllShownQuestions(on){
 shownQuestionIds().forEach(id=>{if(on)questionDeleteSelection.add(id);else questionDeleteSelection.delete(id);});
 syncQuestionRows();
}
function clearQuestionSelection(){questionDeleteSelection.clear();syncQuestionRows();}
function toggleQuestionDeleteSelection(id){
 const key=String(id);
 if(questionDeleteSelection.has(key))questionDeleteSelection.delete(key);
 else questionDeleteSelection.add(key);
}
function openQuestionDeletePopup(){closeQuestionDeletePopup(false);}
function closeQuestionDeletePopup(clearSelection=false){
 const overlay=document.getElementById("questionDeleteOverlay");
 if(overlay)overlay.innerHTML="";
 if(clearSelection){questionDeleteSelection.clear();syncQuestionRows();}
}
function renderQuestionDeletePopup(){}
function openDeleteEntireSelection(){
 const overlay=document.getElementById("questionDeleteOverlay");if(!overlay)return;
 overlay.innerHTML=`<div class="delete-popover-backdrop confirm-modal" onclick="event.stopPropagation()"><div class="delete-popover delete-selection-card" onclick="event.stopPropagation()"><div class="delete-popover-head"><strong>Delete an entire selection</strong></div><label>Section<select id="deleteSelectionLevel" onchange="refreshDeleteSelectionOptions(true)"><option value="">Select section</option><option value="Secondary">Secondary</option><option value="Tertiary">Tertiary</option></select></label><div id="deleteSelectionDependentFields"></div><div class="delete-popover-actions"><button class="btn red" type="button" onclick="confirmDeleteEntireSelection()">Delete</button><button class="btn light" type="button" onclick="closeQuestionDeletePopup(false)">Back</button></div></div></div>`;
 refreshDeleteSelectionOptions(true);
}
function deleteSelectionCurrentValues(id){return [...(document.querySelectorAll(`#${id} input[type="checkbox"]:checked`)||[])].map(x=>x.value);}
function renderDeleteMultiDropdown(id,label,values,selected){
 const chosen=new Set(selected||[]);return `<details class="delete-multi-dropdown" id="details_${id}"><summary>${escapeHtml(label)} (${chosen.size?`${chosen.size} selected`:'all'})</summary><div class="delete-multi-options"><label><input type="checkbox" value="__ALL__" ${chosen.size===0||chosen.size===values.length?'checked':''} onchange="toggleDeleteDropdownAll('${id}',this)"> All</label>${values.map(v=>`<label><input type="checkbox" value="${escapeHtml(v)}" ${chosen.has(v)?'checked':''} onchange="deleteDropdownChanged('${id}')"> ${escapeHtml(v)}</label>`).join('')}</div></details>`;
}
function toggleDeleteDropdownAll(id,box){const holder=document.getElementById(id);if(!holder)return;holder.querySelectorAll('input[type="checkbox"]').forEach(x=>{if(x!==box)x.checked=false;});refreshDeleteSelectionOptions(false,id);}
function deleteDropdownChanged(id){const holder=document.getElementById(id);if(!holder)return;const boxes=[...holder.querySelectorAll('input[type="checkbox"]')].filter(x=>x.value!=='__ALL__'),all=holder.querySelector('input[value="__ALL__"]'),count=boxes.filter(x=>x.checked).length;if(all)all.checked=count===0||count===boxes.length;refreshDeleteSelectionOptions(false,id);}
function refreshDeleteSelectionOptions(resetDownstream=false,changedId=''){
 const holder=document.getElementById('deleteSelectionDependentFields'),level=document.getElementById('deleteSelectionLevel')?.value;if(!holder)return;if(!level){holder.innerHTML='<p class="muted">Select a section.</p>';return;}
 const previous={category:deleteSelectionCurrentValues('deleteSelectionCategory').filter(x=>x!=='__ALL__'),subject:deleteSelectionCurrentValues('deleteSelectionSubject').filter(x=>x!=='__ALL__'),topic:deleteSelectionCurrentValues('deleteSelectionTopic').filter(x=>x!=='__ALL__')};
 const pool=questions.filter(q=>!level||String(q.level||'').toLowerCase()===level.toLowerCase());
 const categoryValues=[...new Set(pool.map(x=>String(x.category||'').trim()).filter(Boolean))].sort();
 const chosenCategories=changedId==='deleteSelectionCategory'?previous.category:previous.category.filter(x=>categoryValues.includes(x));
 const catsForNext=chosenCategories.length?chosenCategories:categoryValues;
 const afterCategory=pool.filter(q=>!catsForNext.length||catsForNext.includes(String(q.category||'')));
 const subjectValues=[...new Set(afterCategory.map(x=>String(x.subject||'General').trim()).filter(Boolean))].sort();
 const chosenSubjects=changedId==='deleteSelectionSubject'?previous.subject:previous.subject.filter(x=>subjectValues.includes(x));
 const subjectsForNext=chosenSubjects.length?chosenSubjects:subjectValues;
 const afterSubject=afterCategory.filter(q=>!subjectsForNext.length||subjectsForNext.includes(String(q.subject||'General')));
 const topicValues=[...new Set(afterSubject.map(x=>String(x.topic||'Uncategorized').trim()).filter(Boolean))].sort();
 const chosenTopics=previous.topic.filter(x=>topicValues.includes(x));
 holder.innerHTML=`<label>Exam type / Class${renderDeleteMultiDropdown('deleteSelectionCategory','Choose exam type(s) or class(es)',categoryValues,chosenCategories)}</label><label>Subject(s) / Course(s)${renderDeleteMultiDropdown('deleteSelectionSubject','Choose subjects/courses',subjectValues,chosenSubjects)}</label><label>Topic(s)${renderDeleteMultiDropdown('deleteSelectionTopic','Choose topics',topicValues,chosenTopics)}</label>`;
}
function getSelectedDeleteValues(id){const values=deleteSelectionCurrentValues(id).filter(x=>x!=='__ALL__');if(values.length){const all=questions.filter(q=>{const l=document.getElementById('deleteSelectionLevel')?.value;return (!l||String(q.level||'').toLowerCase()===l.toLowerCase())&&(id!=='deleteSelectionCategory'||true)});const possible=id==='deleteSelectionCategory'?[...new Set(all.map(q=>String(q.category||'').trim()).filter(Boolean))]:id==='deleteSelectionSubject'?[...new Set(all.map(q=>String(q.subject||'General').trim()).filter(Boolean))]:[...new Set(all.map(q=>String(q.topic||'Uncategorized').trim()).filter(Boolean))];if(values.length===possible.length&&possible.every(x=>values.includes(x)))return [];return values;}return [];}
function getDeleteEntireSelectionIds(){
 const level=document.getElementById('deleteSelectionLevel')?.value||'';if(!level)return [];
 const categories=getSelectedDeleteValues('deleteSelectionCategory'),subjects=getSelectedDeleteValues('deleteSelectionSubject'),topics=getSelectedDeleteValues('deleteSelectionTopic');
 return questions.filter(x=>String(x.level||'').toLowerCase()===level.toLowerCase()&&(!categories.length||categories.includes(String(x.category||'')))&&(!subjects.length||subjects.includes(String(x.subject||'General')))&&(!topics.length||topics.includes(String(x.topic||'Uncategorized')))).map(x=>String(x.id));
}
function confirmDeleteEntireSelection(){const level=document.getElementById('deleteSelectionLevel')?.value;if(!level)return alert('Choose Secondary or Tertiary first.');const ids=getDeleteEntireSelectionIds();if(!ids.length){alert('No questions match the selected criteria.');return;}confirmQuestionDelete(ids);}
function confirmDeleteAllQuestions(){
 if(!questions.length){alert("The Questions Bank is already empty.");return;}
 confirmQuestionDelete(questions.map(x=>String(x.id)),"all");
}
function confirmQuestionDelete(ids,mode="selected"){
 const uniqueIds=[...new Set((ids||[]).map(String))];
 if(!uniqueIds.length)return;
 const overlay=document.getElementById("questionDeleteOverlay");
 if(!overlay)return;
 const label=mode==="all"?"all questions":`${uniqueIds.length} selected question${uniqueIds.length===1?"":"s"}`;
 overlay.innerHTML=`<div class="delete-popover-backdrop confirm-modal" onclick="event.stopPropagation()">
   <div class="delete-confirm-card" role="alertdialog" aria-modal="true" onclick="event.stopPropagation()">
     <h2>Delete ${escapeHtml(label)}?</h2>
     <p>This cannot be undone.</p>
     <div class="delete-popover-actions">
       <button class="btn red" type="button" onclick="finalizeQuestionDelete(${escapeHtml(JSON.stringify(uniqueIds))})">Yes</button>
       <button class="btn light" type="button" onclick="closeQuestionDeletePopup(false)">No</button>
     </div>
   </div>
 </div>`;
}
function finalizeQuestionDelete(ids){
 const idSet=new Set((ids||[]).map(String));
 questions=questions.filter(x=>!idSet.has(String(x.id)));
 questionDeleteSelection.clear();
 save();
 showQuestionBank();
}
function clearQuestionBankFilters(){
 ['questionSearch','questionLevel','questionCategory','questionSubject','questionTopic','questionYearFilter'].forEach(id=>{const el=document.getElementById(id);if(el)el.value='';});
 renderQuestionBank();
}
function showAddQuestion(){
 app().innerHTML=`<h1>Add Questions to Bank</h1>
 <div class="card import-card">
   <h2>📁 Upload Question File</h2>
   
   <label class="file-picker-label" for="questionFile">1. Choose your question file</label>
   <input id="questionFile" type="file" accept=".json,.csv,application/json,text/csv" onchange="importQuestionFile(event)">
   <div id="importControls" class="import-controls">
     <h3>2. Choose where these questions belong</h3>
     <div class="form-grid">
       <label>Category / Section
         <select id="importLevel">
           <option value="">Select category</option>
           <option value="Secondary">Secondary</option>
           <option value="Tertiary">Tertiary</option>
         </select>
       </label>
       <label>Exam Type / Class
         <select id="importExamType" onchange="toggleImportYearField()">
           <option value="">Select exam type</option>
           <option>UTME</option><option>WASSCE</option>
           <option>100 Level</option><option>200 Level</option><option>300 Level</option><option>Other</option>
         </select>
       </label>
       <label>Subject
         <input id="importSubject" placeholder="e.g. Mathematics">
       </label>
       <label>Topic (optional if each JSON question has a topic)
         <input id="importTopic" placeholder="e.g. Algebra">
       </label>
       <label>Access for imported questions<select id="importAccess"><option value="free">Free</option><option value="paid">Paid / Premium</option></select></label>
       <label>Faculty (optional)
         <input id="importFaculty" placeholder="e.g. Engineering">
       </label>
       <label>Department (optional)
         <input id="importDepartment" placeholder="e.g. Mechanical Engineering">
       </label>
       <label id="importYearWrap">Exam year (UTME/WASSCE)
         <input id="importYear" type="number" min="1970" max="2100" placeholder="e.g. 2025">
       </label>
     </div>
     <div id="importStatus" class="import-status" role="status">Choose a JSON or CSV file. For comprehension, use a passages array and place each passage's questions inside it; passage IDs are generated/validated automatically. For UTME/WASSCE, provide an exam year if any imported question lacks one.</div>
     <div id="passageImportPreview" class="passage-import-preview"></div>
     <div class="form-actions">
       <button class="btn green" type="button" onclick="confirmQuestionFileImport()">3. Import Questions to Bank</button>
       <button class="btn light" type="button" onclick="cancelQuestionFileImport()">Cancel</button>
     </div>
   </div>
 </div>
 <script></script>
 <h2>Or add a question manually</h2>${questionFormHTML("addQuestionToBank")}
 <div id="addQuestionStatus" class="studio-notice" style="display:none" role="status"></div>
 <div class="form-actions add-question-actions"><button class="btn green" type="button" onclick="addQuestionToBank()">⬆ Upload Question</button><button class="btn add-another-btn" type="button" onclick="addQuestionToBank(true)" title="Save this question and start a new one"><span class="add-another-icon" aria-hidden="true">＋</span> Add another question</button><button class="btn light" type="button" onclick="showQuestionBank()">← Back to Questions Bank</button></div>`;
 toggleImportYearField();renderQuestionOptionFields("addQuestionToBank",["","","",""],"");toggleManualExamYearField("addQuestionToBank");
}
function questionFormHTML(prefix = "", includeBankCheckbox = false) {
  return `
    <div class="form">
      <label>Question<textarea id="${prefix}questionText" rows="3" placeholder="Enter the question"></textarea></label>
      <div id="${prefix}optionsContainer" class="dynamic-options"></div>
      <div class="form-actions"><button class="btn light" type="button" onclick="addQuestionOption('${prefix}')">＋ Add option</button><button class="btn light" type="button" onclick="removeQuestionOption('${prefix}')">− Remove last option</button></div>
      <label>Correct answer<select id="${prefix}correctAnswer"><option value="">Select the correct option</option></select></label>
      <label>Level<select id="${prefix}questionLevel"><option value="Secondary">Secondary</option><option value="Tertiary">Tertiary</option></select></label>
      <label>Category / Exam Type<input id="${prefix}questionCategory" type="text" placeholder="e.g. UTME, WASSCE, 100 Level" oninput="toggleManualExamYearField('${prefix}')"></label>
      <label id="${prefix}questionYearWrap">Exam year<input id="${prefix}questionYear" type="number" min="1970" max="2100" placeholder="e.g. 2025"></label>
      <label>Subject<input id="${prefix}questionSubject" type="text" placeholder="e.g. Mathematics"></label>
      <label>Topic<input id="${prefix}questionTopic" type="text" placeholder="e.g. Algebra" required></label>
      <label>Access<select id="${prefix}questionAccess"><option value="free">Free</option><option value="paid">Paid / Premium</option></select></label>
      <label>Faculty (optional)<input id="${prefix}questionFaculty" type="text" placeholder="e.g. Engineering"></label>
      <label>Department (optional)<input id="${prefix}questionDepartment" type="text" placeholder="e.g. Mechanical Engineering"></label>
      <label>Explanation (optional)<textarea id="${prefix}questionExplanation" rows="3" placeholder="Optional explanation for the correct answer"></textarea></label>
      <label>Solution image (optional) <input id="${prefix}solutionImage" type="file" accept="image/*" onchange="previewQuestionImage(event,'${prefix}solutionImagePreview')"></label>
      <div id="${prefix}solutionImagePreview" class="image-preview"></div>
      <label>Question image / diagram <input id="${prefix}questionImage" type="file" accept="image/*" onchange="previewQuestionImage(event,'${prefix}imagePreview')"></label>
      <div id="${prefix}imagePreview" class="image-preview"></div>
      ${includeBankCheckbox?`<label class="check"><input id="${prefix}addToBank" type="checkbox"> Add uploaded questions to the original Questions Bank</label>`:""}
    </div>`;
}
function renderQuestionOptionFields(prefix, values = ['','','',''], selectedAnswer = ''){
 const container=document.getElementById(prefix+'optionsContainer');if(!container)return;
 const opts=Array.isArray(values)?values.map(optionText):[];
 while(opts.length<2)opts.push('');
 container.innerHTML=opts.map((value,i)=>`<label class="dynamic-option-label"><span>Option ${optionLabel(i)}</span><textarea data-option-index="${i}" rows="2" placeholder="Enter option ${optionLabel(i)}">${escapeHtml(value)}</textarea></label>`).join('');
 const select=document.getElementById(prefix+'correctAnswer');if(select){select.innerHTML='<option value="">Select the correct option</option>'+opts.map((_,i)=>`<option value="${i}"${String(i)===String(selectedAnswer)?' selected':''}>Option ${optionLabel(i)}</option>`).join('');}
}
function addQuestionOption(prefix){const container=document.getElementById(prefix+'optionsContainer');if(!container)return;const vals=[...container.querySelectorAll('[data-option-index]')].map(el=>el.value);vals.push('');renderQuestionOptionFields(prefix,vals,document.getElementById(prefix+'correctAnswer')?.value);}
function removeQuestionOption(prefix){const container=document.getElementById(prefix+'optionsContainer');if(!container)return;const vals=[...container.querySelectorAll('[data-option-index]')].map(el=>el.value);if(vals.length<=2)return alert('A question must have at least two options.');vals.pop();const selected=Number(document.getElementById(prefix+'correctAnswer')?.value);renderQuestionOptionFields(prefix,vals,selected<vals.length?selected:'');}
function previewQuestionImage(event,targetId){const file=event.target.files?.[0],box=document.getElementById(targetId);if(!file||!box)return;const r=new FileReader();r.onload=()=>{box.innerHTML=`<img src="${r.result}" alt="Question diagram preview">`;box.dataset.dataUrl=r.result};r.readAsDataURL(file);}
function readQuestionFields(prefix = "") {
 const id=n=>document.getElementById(prefix+n);
 return {q:id("questionText")?.value.trim()||"",options:[...(document.getElementById(prefix+"optionsContainer")?.querySelectorAll('[data-option-index]')||[])].map(el=>el.value.trim()),answer:id("correctAnswer")?.value===""||id("correctAnswer")?.value==null?NaN:Number(id("correctAnswer").value),level:id("questionLevel")?.value||"",category:id("questionCategory")?.value.trim()||"",subject:id("questionSubject")?.value.trim()||"",topic:id("questionTopic")?.value.trim()||"",isPaid:(id("questionAccess")?.value||"free")==="paid",faculty:id("questionFaculty")?.value.trim()||"",department:id("questionDepartment")?.value.trim()||"",year:id("questionYear")?.value.trim()||"",explanation:id("questionExplanation")?.value.trim()||"",solutionImage:document.getElementById(prefix+"solutionImagePreview")?.dataset.dataUrl||"",image:document.getElementById(prefix+"imagePreview")?.dataset.dataUrl||""};
}
function toggleManualExamYearField(prefix=''){const cat=document.getElementById(prefix+'questionCategory')?.value.trim().toUpperCase()||'';const wrap=document.getElementById(prefix+'questionYearWrap');if(wrap)wrap.style.display=['UTME','WASSCE'].includes(cat)?'block':'none';}
let bankQuestionsAddedThisSession=0;
function addQuestionToBank(stay=false){
 const x=readQuestionFields("addQuestionToBank");
 if(!x.q||x.options.length<2||x.options.some(o=>!o)||!Number.isInteger(x.answer)||x.answer<0||x.answer>=x.options.length||!x.category||!x.subject||!x.topic)return alert("Complete the question fields, including subject and topic.");
 if(['UTME','WASSCE'].includes(x.category.trim().toUpperCase())&&!/^\d{4}$/.test(x.year))return alert(`Enter the 4-digit ${x.category.trim().toUpperCase()} exam year.`);
 x.id=nextQuestionId();questions.push(x);save();
 if(stay!==true){bankQuestionsAddedThisSession=0;showQuestionBank();return;}
 bankQuestionsAddedThisSession++;
 // Clear only the question-specific fields; category, subject, topic etc. stay for the next question.
 const P="addQuestionToBank",el=n=>document.getElementById(P+n);
 ['questionText','questionExplanation'].forEach(n=>{const e=el(n);if(e)e.value='';});
 renderQuestionOptionFields(P,["","","",""],"");
 ['solutionImage','questionImage'].forEach(n=>{const e=el(n);if(e)e.value='';});
 ['solutionImagePreview','imagePreview'].forEach(n=>{const e=el(n);if(e){e.innerHTML='';delete e.dataset.dataUrl;}});
 const st=document.getElementById('addQuestionStatus');
 if(st){st.textContent=`✓ Question saved to the bank (${bankQuestionsAddedThisSession} added in this session). Fill in the next one below.`;st.className='studio-notice ok';st.style.display='block';}
 el('questionText')?.scrollIntoView({behavior:'smooth',block:'center'});el('questionText')?.focus();
}
function nextQuestionId(){
 const numericIds=questions.map(x=>Number(x?.id)).filter(Number.isFinite);
 const next=(numericIds.length?Math.max(...numericIds):0)+1;
 return questions.some(x=>String(x?.id)===String(next))?"q_"+Date.now().toString(36)+"_"+Math.random().toString(36).slice(2,8):next;
}
function importQuestionFile(event){
 const file=event.target.files?.[0],controls=document.getElementById("importControls"),status=document.getElementById("importStatus");
 if(!file||!controls||!status)return;
 status.textContent="Reading file…";
 const r=new FileReader();
 r.onload=()=>{
   try{
     let rows;
     if(file.name.toLowerCase().endsWith('.json')){
       const data=JSON.parse(r.result);
       if(Array.isArray(data?.passages)){const missing=data.passages.findIndex(p=>!String(p.passageText??p.passage??p.text??p.content??'').trim());if(missing>=0)throw new Error(`Passage ${missing+1} is missing its passage text.`);}
       rows=flattenQuestionFile(data);
     }else{rows=parseQuestionCSV(String(r.result));}
     if(!rows.length)throw new Error('No questions found in the file.');
     const base=detectAnswerBase(rows,file.name);const imported=propagatePassageMetadata(rows.map(x=>normalizeImportedQuestion(x,base)));
     const bad=imported.findIndex(x=>!x.q||x.options.length<2||x.options.some(o=>!o)||!Number.isInteger(x.answer)||x.answer<0||x.answer>=x.options.length);
     if(bad!==-1)throw new Error(`Question ${bad+1} must contain a question, at least two non-empty options, and a valid correct answer.`);
     const missingPassage=imported.findIndex(x=>String(x.passageId||'').trim()&&!passageTextOf(x));
     if(missingPassage!==-1)throw new Error(`Question ${missingPassage+1} refers to a passage ID that has no matching passage text. Include the passage in the passages array or add its passage text.`);
     window.pendingQuestionFileImport=imported;
     window.pendingQuestionFileName=file.name;
     renderQuestionImportPreview(imported);
     controls.style.display='block';
     toggleImportYearField();
     const passageCount=new Set(imported.filter(hasPassageContent).map(x=>x.passageId||`${x.year}|${x.passage}`)).size;status.textContent=`✓ ${imported.length} question(s) loaded from ${file.name}${passageCount?` · ${passageCount} passage group(s) detected`:''}. Select the category, exam type and subject, then import.`;
   }catch(e){
     // Keep the selected file available so the user can correct the format or select another file.
     window.pendingQuestionFileImport=null;
     window.pendingQuestionFileName=file.name;
     controls.style.display='block';
     status.textContent='Could not import this file: '+e.message+' Choose another file or correct the file format and select it again.';
   }
 };
 r.readAsText(file);
}
function renderQuestionImportPreview(imported){
 const box=document.getElementById('passageImportPreview');if(!box)return;
 const groups=new Map();
 imported.filter(hasPassageContent).forEach(q=>{const text=passageTextOf(q),source=String(q.passageId||'').trim(),year=String(q.year||'').trim(),part=source?`${source}|${q.passageOrder??text}`:text,key=`${year}|${part}`;if(!groups.has(key))groups.set(key,{q,count:0});groups.get(key).count++;});
 if(!groups.size){box.innerHTML='';return;}
 box.innerHTML=`<h3>Comprehension passage preview</h3><p class="muted">${groups.size} passage group(s) detected. Questions within each group will remain connected after import.</p>${[...groups.values()].map((g,i)=>`<div class="passage-preview-item"><b>${escapeHtml(g.q.passageTitle||`Passage ${i+1}`)}</b><div class="muted">${escapeHtml(g.q.year||'Year supplied in upload form')} · ${g.count} question(s) · ${g.q.passageId?`Source ID: ${escapeHtml(g.q.passageId)}`:'Passage ID will be generated automatically'}</div><p>${escapeHtml(passageTextOf(g.q).slice(0,320))}${passageTextOf(g.q).length>320?'…':''}</p></div>`).join('')}`;
}
function confirmQuestionFileImport(){
 const imported=window.pendingQuestionFileImport||[];
 const level=document.getElementById('importLevel')?.value||'';
 const examType=document.getElementById('importExamType')?.value||'';
 const subject=document.getElementById('importSubject')?.value.trim()||'';
 const topic=document.getElementById('importTopic')?.value.trim()||'';
 const faculty=document.getElementById('importFaculty')?.value.trim()||'';
 const department=document.getElementById('importDepartment')?.value.trim()||'';
 const year=document.getElementById('importYear')?.value.trim()||'';
 const isPaid=(document.getElementById('importAccess')?.value||'free')==='paid';
 const status=document.getElementById('importStatus');
 if(!imported.length){if(status)status.textContent='Please select a valid JSON or CSV question file first. If a file was already selected, check the message above for the formatting problem.';return;}
 if(!level||!examType||!subject){if(status)status.textContent='Please select the level, exam type and subject before importing.';return;}
 const allHaveYears=imported.length>0&&imported.every(x=>/^\d{4}$/.test(String(x.year||'').trim()));
 if(!topic && !imported.every(x=>String(x.topic||'').trim())){if(status)status.textContent='Enter a topic, or include a topic in every JSON question.';return;}
 if(['UTME','WASSCE'].includes(examType)&&!allHaveYears&&!/^\d{4}$/.test(year)){if(status)status.textContent=`For ${examType}, enter the 4-digit exam year because at least one question has no year.`;return;}
 let nextImportedNumericId=questions.map(q=>Number(q?.id)).filter(Number.isFinite).reduce((m,n)=>Math.max(m,n),0)+1;const importedIdSet=new Set(questions.map(q=>String(q.id)));
 imported.forEach(x=>{let newId;do{newId=nextImportedNumericId++;}while(importedIdSet.has(String(newId)));x.id=newId;importedIdSet.add(String(newId));x.isPaid=isPaid;x.accessType=isPaid?'paid':'free';x.level=level;x.category=examType;x.subject=subject;x.topic=topic||x.topic||(hasPassageContent(x)?'Comprehension':'Uncategorized');x.faculty=faculty||x.faculty||'';x.department=department||x.department||'';x.examType=x.category||examType;if(['UTME','WASSCE'].includes(String(x.category||examType).toUpperCase())&&!x.year)x.year=year;});
 assignUniquePassageIds(imported, questions, examType, subject, year);
 questions.push(...imported);save();window.pendingQuestionFileImport=null;
 const yearSummary=['UTME','WASSCE'].includes(examType)?` · Years: ${[...new Set(imported.map(x=>x.year).filter(Boolean))].join(', ')}`:'';
 const passageSummary=[...new Set(imported.filter(hasPassageContent).map(x=>x.passageId))].length;
 if(status)status.textContent=`Imported ${imported.length} question(s) into ${level} → ${examType} → ${subject}${yearSummary}${passageSummary?` · ${passageSummary} passage group(s) saved with unique IDs`:''}.`;
 setTimeout(showQuestionBank,600);
}
function toggleImportYearField(){const wrap=document.getElementById('importYearWrap'),type=document.getElementById('importExamType')?.value,imported=window.pendingQuestionFileImport||[],allHaveYears=imported.length>0&&imported.every(x=>/^\d{4}$/.test(String(x.year||'').trim()));if(wrap)wrap.style.display=['UTME','WASSCE'].includes(type)&&!allHaveYears?'block':'none';}
function cancelQuestionFileImport(){
 window.pendingQuestionFileImport=null;
 const controls=document.getElementById('importControls');
 const input=document.getElementById('questionFile');
 if(controls)controls.style.display='block';
 if(input)input.value='';
 const status=document.getElementById('importStatus');if(status)status.textContent="Choose a JSON or CSV file. For comprehension, use a passages array and place each passage's questions inside it; passage IDs are generated/validated automatically. For UTME/WASSCE, provide an exam year if any imported question lacks one.";const preview=document.getElementById('passageImportPreview');if(preview)preview.innerHTML='';
}
function rawAnswerValue(x){let v=x?.answer??x?.correctAnswer??x?.correct_answer??x?.correct;if(v&&typeof v==='object')v=v.index??v.optionIndex??v.value??v.answer??v.correctAnswer;return v;}
function rawOptionCount(x){if(Array.isArray(x?.options))return x.options.length;const named=Object.keys(x||{}).filter(k=>/^option[_ ]?[a-z]+$/i.test(k)).length;return named||4;}
function detectAnswerBase(rows,fileName=''){
 const nums=rows.map(x=>{const v=rawAnswerValue(x),o=Array.isArray(x?.options)?x.options.map(optionText):[];if(typeof v==='string'&&o.some(t=>t.toUpperCase()===v.trim().toUpperCase()))return null;const n=typeof v==='number'?v:(typeof v==='string'&&/^\s*\d+\s*$/.test(v)?Number(v):null);return Number.isInteger(n)?{n,len:rawOptionCount(x)}:null;}).filter(Boolean);
 if(!nums.length)return 1;
 if(nums.some(a=>a.n===0))return 0;
 if(nums.some(a=>a.n===a.len))return 1;
 return confirm(`${fileName?fileName+': ':''}the correct answers in this file are numbers, and they could be counted either way.\n\nOK = counted from 0 (0 is option A, 1 is B, 2 is C…)\nCancel = counted from 1 (1 is option A, 2 is B, 3 is C…)`)?0:1;
}
function flattenQuestionFile(data){
 const root=Array.isArray(data)?{}:(data&&typeof data==='object'?data:{});
 if(Array.isArray(data))return data;
 const topPassages=Array.isArray(root.passages)?root.passages:[];
 const flatRows=Array.isArray(root.questions)?root.questions:[];
 if(!topPassages.length)return flatRows.map(q=>({...root,...q}));
 const passageLookup=new Map();const rows=[];
 topPassages.forEach((passage,index)=>{
   const passageText=String(passage.passageText??passage.passage??passage.text??passage.content??'').trim();
   const sourceId=String(passage.passageId??passage.passage_id??passage.id??'').trim();
   const year=String(passage.year??passage.examYear??root.year??root.examYear??'').trim();
   const base={...root,...passage,year,passage:passageText,passageId:sourceId,passageTitle:String(passage.passageTitle??passage.title??`Passage ${index+1}`),topic:String(passage.topic??root.topic??'Comprehension')};
   if(sourceId){passageLookup.set(`${year}|${sourceId}`,base);passageLookup.set(`|${sourceId}`,base);}
   const nested=Array.isArray(passage.questions)?passage.questions:[];
   nested.forEach(q=>rows.push({...base,...q,year:String(q.year??q.examYear??year).trim(),topic:String(q.topic??base.topic??'Comprehension'),passage:String(q.passage??q.passageText??passageText).trim(),passageId:String(q.passageId??q.passage_id??sourceId).trim(),passageTitle:String(q.passageTitle??base.passageTitle),passageOrder:index+1}));
 });
 flatRows.forEach(q=>{
   const sourceId=String(q.passageId??q.passage_id??'').trim();const yearHint=String(q.year??q.examYear??root.year??root.examYear??'').trim();
   const parent=sourceId?passageLookup.get(`${yearHint}|${sourceId}`)||passageLookup.get(`|${sourceId}`):null;const year=String(q.year??q.examYear??root.year??root.examYear??parent?.year??'').trim();
   rows.push({...root,...parent,...q,year,passage:String(q.passage??q.passageText??parent?.passage??'').trim(),passageId:sourceId||String(parent?.passageId||'').trim(),passageTitle:String(q.passageTitle??parent?.passageTitle??'')});
 });
 return rows;
}
function normalizeImportedQuestion(x,base=1){
 const namedOptions=Object.keys(x).filter(k=>/^option[_ ]?[a-z]+$/i.test(k)).sort((a,b)=>optionKeyIndex(a)-optionKeyIndex(b)).map(k=>x[k]);
 const opts=Array.isArray(x.options)?x.options:(namedOptions.length?namedOptions:[x.A??x.a,x.B??x.b,x.C??x.c,x.D??x.d]);
 let a=answerIndex(x.answer??x.correctAnswer??x.correct_answer??x.correct??'',opts,base);if(a<0)a=opts.findIndex(optionIsCorrect);
 const passage=String(x.passage??x.passageText??x.passage_text??'').trim();
 return {q:String(x.q??x.question??x.questionText??'').trim(),options:opts.map(optionText),answer:a,
 level:String(x.level??'').trim(),category:String(x.category??x.examType??x.exam_type??'').trim(),subject:String(x.subject??'').trim(),
 topic:String(x.topic??x.topicName??'').trim()||(passage?'Comprehension':''),explanation:String(x.explanation??x.correction??x.solutionText??'').trim(),
 image:String(x.image??x.diagram??x.imageUrl??x.image_url??'').trim(),solutionImage:String(x.solutionImage??x.solution_image??x.solutionImageUrl??x.solution_image_url??x.solution??'').trim(),
 year:String(x.year??x.examYear??x.exam_year??'').trim(),faculty:String(x.faculty??x.facultyName??x.faculty_name??'').trim(),department:String(x.department??x.departmentName??x.department_name??'').trim(),
 passage,passageId:String(x.passageId??x.passage_id??'').trim(),passageTitle:String(x.passageTitle??x.passage_title??'').trim(),passageOrder:x.passageOrder??x.passage_order??null,questionNumber:x.questionNumber??x.question_number??x.number??x.no??null};
}
function propagatePassageMetadata(items){const groups=new Map();items.forEach(q=>{const id=String(q.passageId||'').trim();if(!id)return;const key=`${String(q.year||'')}|${id}`;if(!groups.has(key))groups.set(key,{text:'',title:'',topic:'Comprehension'});const g=groups.get(key);if(!g.text&&passageTextOf(q))g.text=passageTextOf(q);if(!g.title&&q.passageTitle)g.title=q.passageTitle;if(q.topic)g.topic=q.topic;});items.forEach(q=>{const id=String(q.passageId||'').trim();if(!id)return;const g=groups.get(`${String(q.year||'')}|${id}`);if(g){if(!passageTextOf(q)&&g.text)q.passage=g.text;if(!q.passageTitle&&g.title)q.passageTitle=g.title;if(!q.topic)q.topic=g.topic||'Comprehension';}});return items;}
function safePassageToken(value){return String(value||'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/[^A-Z0-9]+/g,'_').replace(/^_+|_+$/g,'').slice(0,12)||'SUBJECT';}
function passageSubjectToken(subject){const s=String(subject||'').trim().toLowerCase();if(s.includes('english'))return 'ENG';if(s.includes('mathemat'))return 'MTH';return safePassageToken(subject);}
function assignUniquePassageIds(imported, existingQuestions=[], fallbackCategory='', fallbackSubject='', fallbackYear=''){
 const groups=new Map();imported.forEach(q=>{if(!hasPassageContent(q))return;const year=String(q.year||fallbackYear||'').trim(),text=passageTextOf(q),sourceId=String(q.passageId||'').trim(),key=`${year}|${sourceId}|${text}`;if(!groups.has(key))groups.set(key,{year,text,sourceId,questions:[]});groups.get(key).questions.push(q);});
 const used=new Set(existingQuestions.map(q=>String(q?.passageId||'').trim()).filter(Boolean)),importUsed=new Set();
 for(const group of groups.values()){
   const first=group.questions[0],cat=safePassageToken(first.category||fallbackCategory||'UTME'),subj=passageSubjectToken(first.subject||fallbackSubject||'English'),yr=group.year||'YEAR_UNKNOWN',prefix=`${cat}_${subj}_${yr}_P`;
   let id=group.sourceId;const validProvided=id&&id.startsWith(prefix)&&!used.has(id)&&!importUsed.has(id);
   if(!validProvided){let max=0;const re=new RegExp('^'+prefix.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'(\\d+)$');[...used,...importUsed].forEach(old=>{const m=old.match(re);if(m)max=Math.max(max,Number(m[1])||0);});let n=max+1;do{id=`${prefix}${String(n++).padStart(2,'0')}`;}while(used.has(id)||importUsed.has(id));}
   importUsed.add(id);group.questions.forEach(q=>{q.passageId=id;if(!q.year&&group.year)q.year=group.year;if(!passageTextOf(q)&&group.text)q.passage=group.text;if(!q.topic)q.topic='Comprehension';});
 }
}
function parseQuestionCSV(text){const lines=text.split(/\r?\n/).filter(Boolean);if(lines.length<2)return[];const headers=splitCSVLine(lines[0]).map(x=>x.trim().toLowerCase());return lines.slice(1).map(line=>{const vals=splitCSVLine(line),o={};headers.forEach((h,i)=>o[h]=vals[i]??'');return o;});}
function splitCSVLine(line){const out=[];let cur='',quote=false;for(let i=0;i<line.length;i++){const c=line[i];if(c==='"'&&line[i+1]==='"'){cur+='"';i++;}else if(c==='"')quote=!quote;else if(c===','&&!quote){out.push(cur);cur='';}else cur+=c;}out.push(cur);return out;}
function editQuestionAtIndex(index){
 const numericIndex=Number(index);
 const x=Number.isInteger(numericIndex)?questions[numericIndex]:null;
 if(!x){alert("Question not found.");return;}
 window.editingQuestionIndex=numericIndex;
 app().innerHTML=`<h1>Edit Question</h1>
 
 ${questionFormHTML("editQuestion")}
 <div class="form-actions">
   <button class="btn green" type="button" onclick="saveEditedQuestionAtIndex(${numericIndex})">Save Changes</button>
   <button class="btn light" type="button" onclick="showQuestionBank()">Cancel</button>
 </div>`;
 fillQuestionForm("editQuestion",x);
}
function editQuestion(id){
 const index=questions.findIndex(q=>String(q.id)===String(id));
 if(index<0){alert("Question not found.");return;}
 editQuestionAtIndex(index);
}
function fillQuestionForm(prefix,x){
 const set=(name,value)=>{const el=document.getElementById(prefix+name);if(el)el.value=value??"";};
 set("questionText",x.q);
 renderQuestionOptionFields(prefix, x.options?.length ? x.options : ['', '', '', ''], String(x.answer??""));
 set("questionLevel",x.level||"Secondary");
 set("questionCategory",x.category||"");
 set("questionYear",x.year||"");
 set("questionSubject",x.subject||"");
 set("questionTopic",x.topic||"");
 set("questionAccess",x.isPaid===true||String(x.accessType||"").toLowerCase()==="paid"?"paid":"free");
 set("questionFaculty",x.faculty||"");
 set("questionDepartment",x.department||"");
 set("questionExplanation",x.explanation||"");
 const solutionPreview=document.getElementById(prefix+"solutionImagePreview");
 if(solutionPreview && x.solutionImage){ solutionPreview.dataset.dataUrl=x.solutionImage; solutionPreview.innerHTML=`<img src="${escapeHtml(x.solutionImage)}" alt="Solution image preview">`; }
 toggleManualExamYearField(prefix);
 toggleManualExamYearField(prefix);
 const preview=document.getElementById(prefix+"imagePreview");
 if(preview && x.image){
   preview.dataset.dataUrl=x.image;
   preview.innerHTML=`<img src="${escapeHtml(x.image)}" alt="Question diagram preview">`;
 }
}
function saveEditedQuestionAtIndex(index){
 const numericIndex=Number(index);
 const existing=Number.isInteger(numericIndex)?questions[numericIndex]:null;
 if(!existing){alert("Question not found.");return;}
 const updated=readQuestionFields("editQuestion");
 if(!updated.q||updated.options.length<2||updated.options.some(o=>!o)||!Number.isInteger(updated.answer)||updated.answer<0||updated.answer>=updated.options.length||!updated.category||!updated.subject||!updated.topic){
   return alert("Complete the question fields, including subject and topic.");
 }
 if(['UTME','WASSCE'].includes(updated.category.trim().toUpperCase())&&!/^\d{4}$/.test(updated.year)){
   return alert(`Enter the 4-digit ${updated.category.trim().toUpperCase()} exam year.`);
 }
 // Keep the existing image when the editor is opened without selecting a replacement.
 if(!updated.image)updated.image=existing.image||"";
 if(!updated.solutionImage)updated.solutionImage=existing.solutionImage||"";
 Object.assign(existing,updated,{id:existing.id});
 save();
 showQuestionBank();
}
function saveEditedQuestion(id){
 const index=questions.findIndex(q=>String(q.id)===String(id));
 if(index<0){alert("Question not found.");return;}
 saveEditedQuestionAtIndex(index);
}
function deleteQuestion(id){confirmQuestionDelete([String(id)])}
let challengeSource="bank";
let challengeSelected=[];
let challengeUploaded=[];
let challengeDraft=[];
let challengeSubjectAsk={};
let challengeEditId=null;
let challengeManualAdded=0;
const $id=id=>document.getElementById(id);
function draftSubjectMap(){const m=new Map();challengeDraft.forEach(q=>{const s=draftSubjectName(q.subject);if(!m.has(s))m.set(s,[]);m.get(s).push(q);});return m;}
function canonicalDraftSubject(name){const n=draftSubjectName(name);return [...draftSubjectMap().keys()].find(k=>k.toLowerCase()===n.toLowerCase())||n;}
function newChallengeQuestionId(){return `cq_${Date.now().toString(36)}_${Math.random().toString(36).slice(2,9)}`;}
function addToChallengeDraft(list){
 let added=0,skipped=0;
 list.forEach(q=>{
   const src=q.sourceId!==undefined?String(q.sourceId):'';
   if(src&&challengeDraft.some(d=>String(d.sourceId||'')===src)){skipped++;return;}
   challengeDraft.push({...q,subject:canonicalDraftSubject(q.subject),id:newChallengeQuestionId()});added++;
 });
 renderChallengeDraft();
 return {added,skipped};
}
function challengeAskFor(subject,available){const n=Number(challengeSubjectAsk[subject]);return Number.isFinite(n)&&n>=1?Math.min(Math.floor(n),available):available;}
function challengeTotals(){const m=draftSubjectMap();let total=0;m.forEach((list,s)=>total+=challengeAskFor(s,list.length));return {subjects:m.size,total,pool:challengeDraft.length};}
function renderChallengeDraft(){
 const box=$id('challengeDraftArea');if(!box)return;
 const groups=[...draftSubjectMap()];window._draftSubjectNames=groups.map(g=>g[0]);
 Object.keys(challengeSubjectAsk).forEach(k=>{if(!groups.some(g=>g[0]===k))delete challengeSubjectAsk[k];});
 const t=challengeTotals();
 box.innerHTML=`<div class="studio-summary"><b>${t.total}</b> question${t.total===1?'':'s'} will be asked across <b>${t.subjects}</b> subject${t.subjects===1?'':'s'} <span class="muted">(${t.pool} in the pool)</span></div>`+
 (groups.length?groups.map(([subject,list],i)=>`<div class="studio-subject"><div class="studio-subject-head"><div class="studio-subject-name"><b>${escapeHtml(subject)}</b><span class="muted">${list.length} in pool</span></div><label class="studio-ask">Ask <input type="number" min="1" max="${list.length}" value="${challengeAskFor(subject,list.length)}" onchange="setChallengeSubjectAsk(${i},this.value)"> of ${list.length}</label><div class="studio-subject-actions"><button class="btn light" type="button" onclick="renameChallengeSubject(${i})">Rename</button><button class="btn red" type="button" onclick="removeChallengeSubject(${i})">Remove</button></div></div><details><summary>View / remove questions</summary>${list.map(q=>`<div class="studio-q"><span>${escapeHtml(q.q)}<small class="muted"> ${escapeHtml(q.topic||'Uncategorized')}${q.year?' · '+escapeHtml(q.year):''}</small></span><button class="btn light" type="button" title="Remove question" aria-label="Remove question" onclick="removeChallengeDraftQuestion('${q.id}')">✕</button></div>`).join('')}</details></div>`).join(''):'<p class="muted">No questions yet. Add them from the Questions Bank, a JSON file, manually, or from an existing quiz.</p>');
}
function setChallengeSubjectAsk(i,v){const s=window._draftSubjectNames?.[i];if(s===undefined)return;const len=draftSubjectMap().get(s)?.length||0;const n=Math.max(1,Math.min(len,Math.floor(Number(v))||len));if(n>=len)delete challengeSubjectAsk[s];else challengeSubjectAsk[s]=n;renderChallengeDraft();}
function removeChallengeSubject(i){const s=window._draftSubjectNames?.[i];if(s===undefined)return;if(!confirm(`Remove ${s} and its ${draftSubjectMap().get(s)?.length||0} question(s) from this quiz?`))return;challengeDraft=challengeDraft.filter(q=>draftSubjectName(q.subject)!==s);renderChallengeDraft();}
function renameChallengeSubject(i){const s=window._draftSubjectNames?.[i];if(s===undefined)return;const n=prompt('Rename subject (use an existing subject name to merge them):',s);if(n===null)return;const name=n.trim();if(!name)return;const target=canonicalDraftSubject(name);const ask=challengeSubjectAsk[s];challengeDraft.forEach(q=>{if(draftSubjectName(q.subject)===s)q.subject=target;});delete challengeSubjectAsk[s];if(ask&&target===name&&target!==s&&!draftSubjectMap().has(s)){}renderChallengeDraft();}
function removeChallengeDraftQuestion(id){challengeDraft=challengeDraft.filter(q=>String(q.id)!==String(id));renderChallengeDraft();}
function challengeNotice(msg,ok=true){const el=$id('challengeSourceNotice');if(!el)return;el.textContent=msg;el.className='studio-notice '+(ok?'ok':'warn');el.style.display='block';clearTimeout(window._challengeNoticeTimer);window._challengeNoticeTimer=setTimeout(()=>{el.style.display='none'},4000);}
function showChallengeBuilder(options={}){
 const edit=options.edit||null,copyFrom=options.copyFrom||null;
 challengeEditId=edit?edit.id:null;challengeSource='bank';challengeSelected=[];challengeUploaded=[];challengeSubjectAsk={};challengeManualAdded=0;challengeDraft=[];
 const base=edit||copyFrom;
 if(base){
   getChallengeQuestions(base).forEach(q=>challengeDraft.push({...q,sourceId:undefined,subject:canonicalDraftSubject(q.subject),id:newChallengeQuestionId()}));
   (base.subjectPlans||[]).forEach(p=>{const s=[...draftSubjectMap().keys()].find(k=>k.toLowerCase()===String(p.subject).toLowerCase());const len=s?draftSubjectMap().get(s).length:0;if(s&&Number(p.count)>=1&&Number(p.count)<len)challengeSubjectAsk[s]=Number(p.count);});
 }
 const v=(k,d)=>base&&base[k]!==undefined?base[k]:d;
 const audience=String(v('requiredCategory','all'));
 const opt=(val,label)=>`<option value="${val}"${audience.toLowerCase()===val.toLowerCase()?' selected':''}>${label}</option>`;
 app().innerHTML=`<h1>${edit?'Edit Quiz Challenge':'Create Quiz Challenge'}</h1>
 <div class="form quiz-studio">
 <label>Challenge title</label><input id="challengeTitle" placeholder="e.g. 2026 UTME Mock: Physics, Chemistry, Biology, English" value="${escapeHtml(edit?edit.title:copyFrom?('Copy of '+copyFrom.title):'')}">
 <label>Required category for challenge alerts and access</label><select id="challengeAudience">${opt('all','All eligible users')}${opt('UTME','UTME candidates')}${opt('WASSCE','WASSCE candidates')}${opt('100 level','100 level')}${opt('200 level','200 level')}${opt('300 level','300 level')}</select>
 <h2 class="studio-step">1 · Add questions <small class="muted">(mix sources and subjects freely)</small></h2>
 <div class="source-choice">
   <button type="button" class="source-card" id="bankChoice" onclick="selectChallengeSource('bank')"><b>📚 Questions Bank</b><span>Pick existing questions, any subject.</span></button>
   <button type="button" class="source-card" id="uploadChoice" onclick="selectChallengeSource('upload')"><b>⬆️ Upload JSON</b><span>One file per subject, or one file with many subjects.</span></button>
   <button type="button" class="source-card" id="manualChoice" onclick="selectChallengeSource('manual')"><b>✍️ Add manually</b><span>Type questions one by one.</span></button>
   <button type="button" class="source-card" id="quizChoice" onclick="selectChallengeSource('quiz')"><b>🔁 From an existing quiz</b><span>Reuse whole subjects from another quiz.</span></button>
 </div>
 <div id="challengeSourceNotice" class="studio-notice" style="display:none" role="status"></div>
 <div id="challengeSourceArea"></div>
 <h2 class="studio-step">2 · Quiz contents by subject</h2>
 <div id="challengeDraftArea"></div>
 <h2 class="studio-step">3 · Settings</h2>
 <div class="row"><div><label>Standard time limit (minutes, whole quiz)</label><input id="challengeMinutes" type="number" min="1" value="${Number(v('minutes',10))||10}"></div><div><label>Challenge availability (days, or TBD)</label><input id="challengeDurationDays" type="text" inputmode="numeric" placeholder="e.g. 2 or TBD" value="${base&&(base.availabilityTBD||(!base.expiresAt&&!base.durationDays))?'TBD':(Number(v('durationDays',2))||2)}"></div><div><label>Attempts allowed per user</label><input id="challengeAttempts" type="number" min="1" max="100" value="${Number(v('attemptsAllowed',1))||1}"></div></div>
 <label>Challenge access<select id="challengeAccess"><option value="free"${v('isPaid',false)?'':' selected'}>Free</option><option value="paid"${v('isPaid',false)?' selected':''}>Paid / Premium</option></select></label>
 <label><input id="challengeSecurity" type="checkbox"${v('securityEnabled',true)?' checked':''}> Enable quiz security (submit when leaving quiz/tab or losing quiz visibility)</label>
 <label><input id="challengeShowResults" type="checkbox"${v('showResults',true)!==false?' checked':''}> Show results (score) to participants after they finish</label>
 <label><input id="challengeShowCorrections" type="checkbox"${v('showCorrections',true)!==false?' checked':''}> Show corrections (answers and explanations) after they finish</label>
 <br><div class="form-actions">
 ${edit?`<button class="btn green" type="button" onclick="saveChallenge('update')">Save changes</button><button class="btn" type="button" onclick="saveChallenge('new')">Save as a new quiz</button><button class="btn light" type="button" onclick="showCurrentQuizzes()">Cancel</button>`:`<button class="btn green" type="button" onclick="saveChallenge('new')">Create Challenge</button><button class="btn light" type="button" onclick="adminDashboard()">Back</button>`}
 </div></div>`;
 renderChallengeDraft();
 selectChallengeSource(copyFrom||edit?'quiz':'bank');
}
function selectChallengeSource(source){
 challengeSource=source;challengeSelected=[];challengeUploaded=[];
 ['bank','upload','manual','quiz'].forEach(k=>$id(k+'Choice')?.classList.toggle('selected',source===k));
 const area=$id('challengeSourceArea');if(!area)return;
 if(source==='bank'){
   area.innerHTML=`<div class="challenge-picker"><h3>Select questions from the Questions Bank</h3><div class="challenge-filters"><label class="wide">Search questions<input id="challengeSearch" placeholder="Search question bank..." oninput="renderChallengeBankPicker()"></label><label>Section<select id="challengeLevelFilter" onchange="renderChallengeBankPicker()"><option value="">All sections</option><option>Secondary</option><option>Tertiary</option></select></label><label>Exam type / class<select id="challengeCategoryFilter" onchange="renderChallengeBankPicker()"></select></label><label>Subject / course<select id="challengeSubjectFilter" onchange="renderChallengeBankPicker()"></select></label><label>Topic<select id="challengeTopicFilter" onchange="renderChallengeBankPicker()"></select></label><label>Exam year<select id="challengeYearFilter" onchange="renderChallengeBankPicker()"></select></label><label>Access<select id="challengeAccessFilter" onchange="renderChallengeBankPicker()"><option value="">Free and paid</option><option value="free">Free only</option><option value="paid">Paid / Premium only</option></select></label></div><div class="picker-toolbar"><span class="picker-count" id="challengePickerCount"></span><div class="picker-btns"><button class="btn light" type="button" onclick="selectAllChallengeShown(true)">Select all shown</button><button class="btn light" type="button" onclick="selectAllChallengeShown(false)">Unselect shown</button><button class="btn light" type="button" onclick="clearChallengeFilters()">Clear filters</button></div></div><div id="challengePickerList"></div><div class="form-actions"><button class="btn green" type="button" onclick="addBankSelectionToQuiz()">＋ Add selected to quiz</button></div><p class="muted">Tip: filter by subject, select, add, then change the subject filter and add more. Each question joins its own subject.</p></div>`;
   renderChallengeBankPicker();
 }else if(source==='upload'){
   area.innerHTML=`<div class="challenge-picker"><h3>Upload JSON questions</h3><p class="muted">Upload one file per subject, or a single file where each question has its own <code>subject</code> field. Questions are grouped into subjects automatically.</p><input id="challengeJsonFiles" type="file" accept=".json,application/json" multiple onchange="loadChallengeJsonFiles(event)"><div id="challengeFileGroups"></div><div class="form-actions"><button class="btn green" type="button" onclick="addUploadedFilesToQuiz()">＋ Add uploaded file(s) to quiz</button><button class="btn light" type="button" onclick="clearChallengeJsonFiles()">Clear uploaded files</button></div></div>`;
 }else if(source==='manual'){
   area.innerHTML=`<div class="challenge-picker"><h3>Add a question manually</h3>${questionFormHTML('challengeManual')}<div class="form-actions"><button class="btn green" type="button" onclick="addManualQuestionToQuiz()">＋ Add question to quiz</button></div><p class="muted" id="challengeManualCount">Subject, category and topic stay filled after each question so you can add the next one quickly.</p></div>`;
   renderQuestionOptionFields('challengeManual',['','','',''],'');toggleManualExamYearField('challengeManual');
 }else{
   renderChallengeExistingPanel();
 }
}
function addBankSelectionToQuiz(){
 const picked=questions.filter(x=>challengeSelected.map(String).includes(String(x.id)));
 if(!picked.length)return challengeNotice('Select at least one question from the Questions Bank first.',false);
 const passageKeys=new Set(picked.filter(hasPassageContent).map(passageGroupKey));
 const pool=questions.filter(x=>picked.some(y=>String(y.id)===String(x.id))||(hasPassageContent(x)&&passageKeys.has(passageGroupKey(x))));
 const r=addToChallengeDraft(pool.map(q=>({...q,sourceId:q.id})));
 challengeSelected=[];renderChallengeBankPicker();
 challengeNotice(`Added ${r.added} question(s) to the quiz${r.skipped?` · ${r.skipped} already in the quiz were skipped`:''}.`);
}
function addManualQuestionToQuiz(){
 const x=readQuestionFields('challengeManual');
 if(!x.q||x.options.length<2||x.options.some(o=>!o)||!Number.isInteger(x.answer)||x.answer<0||x.answer>=x.options.length||!x.category||!x.subject)return alert('Complete the question, all options, the correct answer, category and subject.');
 if(['UTME','WASSCE'].includes(x.category.toUpperCase())&&!/^\d{4}$/.test(x.year))return alert(`Enter the 4-digit ${x.category.toUpperCase()} exam year.`);
 x.topic=x.topic||'Uncategorized';x.examType=x.category;
 addToChallengeDraft([x]);challengeManualAdded++;
 // keep the metadata, clear only the question-specific fields
 const clear=id=>{const el=$id('challengeManual'+id);if(el)el.value='';};
 clear('questionText');clear('questionExplanation');
 renderQuestionOptionFields('challengeManual',['','','',''],'');
 ['solutionImage','questionImage'].forEach(id=>{const el=$id('challengeManual'+id);if(el)el.value='';});
 ['solutionImagePreview','imagePreview'].forEach(id=>{const el=$id('challengeManual'+id);if(el){el.innerHTML='';delete el.dataset.dataUrl;}});
 const c=$id('challengeManualCount');if(c)c.textContent=`${challengeManualAdded} question(s) added manually. Subject, category and topic stay filled for the next one.`;
 challengeNotice(`Added to ${canonicalDraftSubject(x.subject)}. Ready for the next question.`);
 $id('challengeManualquestionText')?.focus();
}
function renderChallengeExistingPanel(){
 const area=$id('challengeSourceArea');if(!area)return;
 const list=sharedChallenges.filter(c=>String(c.id)!==String(challengeEditId));
 area.innerHTML=`<div class="challenge-picker"><h3>Reuse subjects from an existing quiz</h3>${list.length?`<label>Choose a quiz<select id="challengeFromQuiz" onchange="renderExistingQuizSubjects()"><option value="">Select a quiz</option>${list.map(c=>`<option value="${escapeHtml(c.id)}">${escapeHtml(c.title)}</option>`).join('')}</select></label><div id="challengeFromQuizSubjects"></div>`:'<p class="muted">No other quizzes exist yet.</p>'}</div>`;
}
function renderExistingQuizSubjects(){
 const box=$id('challengeFromQuizSubjects');if(!box)return;
 const c=sharedChallenges.find(x=>String(x.id)===String($id('challengeFromQuiz')?.value));
 if(!c){box.innerHTML='';return;}
 const m=new Map();getChallengeQuestions(c).forEach(q=>{const s=draftSubjectName(q.subject);m.set(s,(m.get(s)||0)+1);});
 window._fromQuizSubjects=[...m.keys()];
 box.innerHTML=`<div class="studio-pick-list">${[...m].map(([s,n],i)=>`<label class="pick-item"><input type="checkbox" class="from-quiz-subject" value="${i}"><span><b>${escapeHtml(s)}</b><small>${n} question(s)</small></span></label>`).join('')}</div><div class="form-actions"><button class="btn light" type="button" onclick="document.querySelectorAll('.from-quiz-subject').forEach(x=>x.checked=true)">Select all subjects</button><button class="btn green" type="button" onclick="addExistingQuizSubjects()">＋ Add selected subjects</button></div>`;
}
function addExistingQuizSubjects(){
 const c=sharedChallenges.find(x=>String(x.id)===String($id('challengeFromQuiz')?.value));if(!c)return;
 const chosen=[...document.querySelectorAll('.from-quiz-subject:checked')].map(x=>window._fromQuizSubjects[Number(x.value)]);
 if(!chosen.length)return challengeNotice('Tick at least one subject to add.',false);
 const stamp=`${c.id}`;
 const rows=getChallengeQuestions(c).filter(q=>chosen.includes(draftSubjectName(q.subject))).map(q=>({...q,sourceId:`${stamp}:${q.id}`}));
 const r=addToChallengeDraft(rows);
 challengeNotice(`Added ${r.added} question(s) from “${c.title}”${r.skipped?` · ${r.skipped} already in the quiz were skipped`:''}.`);
}
function loadChallengeJsonFiles(event){
 const files=[...(event.target.files||[])];
 const box=$id('challengeFileGroups'); if(!box)return;
 challengeUploaded=[];
 if(!files.length){box.innerHTML='';return;}
 box.innerHTML='<p class="muted">Reading JSON files…</p>';
 Promise.all(files.map(file=>new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>{try{const data=JSON.parse(r.result);if(Array.isArray(data?.passages)){const missing=data.passages.findIndex(p=>!String(p.passageText??p.passage??p.text??p.content??'').trim());if(missing>=0)throw new Error(`Passage ${missing+1} is missing its passage text.`);}const rows=flattenQuestionFile(data);if(!rows.length)throw new Error('No questions found');const base=detectAnswerBase(rows,file.name);const imported=propagatePassageMetadata(rows.map(x=>normalizeImportedQuestion(x,base)));const bad=imported.findIndex(x=>!x.q||x.options.length<2||x.options.some(o=>!o)||!Number.isInteger(x.answer)||x.answer<0||x.answer>=x.options.length);if(bad>=0)throw new Error(`Question ${bad+1} is incomplete or has an invalid answer`);const missingPassage=imported.findIndex(x=>String(x.passageId||'').trim()&&!passageTextOf(x));if(missingPassage>=0)throw new Error(`Question ${missingPassage+1} refers to a passage ID without matching passage text.`);resolve({name:file.name,questions:imported});}catch(e){reject(new Error(`${file.name}: ${e.message}`));}};r.onerror=()=>reject(new Error(`${file.name}: could not be read`));r.readAsText(file);}))).then(groups=>{challengeUploaded=groups;renderChallengeFileGroups();}).catch(e=>{challengeUploaded=[];box.innerHTML=`<div class="notice">${escapeHtml(e.message)}</div>`;});
}
function renderChallengeFileGroups(){
 const box=$id('challengeFileGroups');if(!box)return;
 box.innerHTML=challengeUploaded.map((g,i)=>{
  const own=[...new Set(g.questions.map(q=>q.subject).filter(Boolean))];
  const allOwn=g.questions.every(q=>q.subject);
  return `<div class="upload-file-group" data-file-index="${i}"><div class="section-head"><div><h4>${escapeHtml(g.name)}</h4><span class="muted">${g.questions.length} question(s)${own.length?` · subjects in file: ${escapeHtml(own.join(', '))}`:''}</span></div></div><div class="form-grid"><label>Section<select data-meta="level"><option value="">Select section</option><option>Secondary</option><option>Tertiary</option></select></label><label>Exam type / class<input data-meta="category" placeholder="e.g. UTME, WASSCE, 100 Level"></label><label>Subject${allOwn?' (optional)':''}<input data-meta="subject" placeholder="${allOwn?"Leave blank to use each question's own subject":'e.g. Mathematics'}"></label><label>Topic (optional)<input data-meta="topic" placeholder="Leave blank to keep each question's topic"></label><label>Faculty (optional)<input data-meta="faculty" placeholder="e.g. Engineering"></label><label>Department (optional)<input data-meta="department" placeholder="e.g. Mechanical Engineering"></label><label>Exam year (UTME/WASSCE)<input data-meta="year" type="number" min="1970" max="2100" placeholder="Used when questions do not each have a year"></label></div><details><summary>Preview questions</summary><div class="file-question-preview">${g.questions.slice(0,8).map(q=>`<div class="admin-item"><div><b>${escapeHtml(q.q)}</b><br><span class="muted">${escapeHtml(q.subject||'No subject')} · ${escapeHtml(q.year||'No year')} · ${escapeHtml(q.topic||'No topic')}</span></div></div>`).join('')}${g.questions.length>8?`<p class="muted">+ ${g.questions.length-8} more…</p>`:''}</div></details></div>`;}).join('');
}
function clearChallengeJsonFiles(){challengeUploaded=[];const input=$id('challengeJsonFiles');if(input)input.value='';const box=$id('challengeFileGroups');if(box)box.innerHTML='';}
function addUploadedFilesToQuiz(){
 if(!challengeUploaded.length)return challengeNotice('Choose at least one JSON file first.',false);
 const groups=[...document.querySelectorAll('.upload-file-group')];
 const built=[];
 for(const group of groups){
   const v=k=>group.querySelector(`[data-meta="${k}"]`)?.value.trim()||'';
   const src=challengeUploaded[Number(group.dataset.fileIndex)];
   const level=v('level'),category=v('category'),subject=v('subject'),topic=v('topic'),faculty=v('faculty'),department=v('department'),year=v('year');
   if(!level||!category)return alert(`Choose the section and exam type/class for ${src?.name||'the selected file'}.`);
   if(!subject&&!src.questions.every(q=>q.subject))return alert(`Enter a subject for ${src.name}, or give every question in the file its own subject.`);
   const allHaveYears=src.questions.length>0&&src.questions.every(q=>/^\d{4}$/.test(String(q.year||'').trim()));
   if(['UTME','WASSCE'].includes(category.toUpperCase())&&!allHaveYears&&!/^\d{4}$/.test(year))return alert(`Enter the 4-digit ${category.toUpperCase()} exam year for ${src.name}, or provide a year in every question.`);
   const fileQuestions=src.questions.map(q=>({...q,level,category,subject:subject||q.subject,topic:topic||q.topic||(hasPassageContent(q)?'Comprehension':'Uncategorized'),faculty:faculty||q.faculty||'',department:department||q.department||'',examType:category,year:q.year||(['UTME','WASSCE'].includes(category.toUpperCase())?year:'')}));
   assignUniquePassageIds(fileQuestions,[...questions,...challengeDraft,...built],category,subject||fileQuestions[0].subject,year);
   fileQuestions.forEach(q=>built.push(q));
 }
 const r=addToChallengeDraft(built);
 clearChallengeJsonFiles();
 challengeNotice(`Added ${r.added} question(s) from ${groups.length} file(s).`);
}
function challengeFilteredQuestions(){
 const v=id=>document.getElementById(id)?.value||'';
 const term=v('challengeSearch').trim().toLowerCase(),level=v('challengeLevelFilter'),cat=v('challengeCategoryFilter'),sub=v('challengeSubjectFilter'),top=v('challengeTopicFilter'),year=v('challengeYearFilter'),access=v('challengeAccessFilter');
 return questions.filter(x=>(!term||String(x.q||'').toLowerCase().includes(term))&&(!level||x.level===level)&&(!cat||String(x.category||'')===cat)&&(!sub||String(x.subject||'General')===sub)&&(!top||String(x.topic||'Uncategorized')===top)&&(!year||String(x.year||'')===year)&&(!access||(access==='paid'?!!x.isPaid:!x.isPaid)));
}
function renderChallengeBankPicker(){
 const box=document.getElementById("challengePickerList");if(!box)return;
 const v=id=>document.getElementById(id)?.value||'';
 // Cascading filters: each list only offers values that exist under the choices above it.
 const uniq=(arr,numeric)=>[...new Set(arr.filter(Boolean))].sort((a,b)=>numeric?Number(b)-Number(a):String(a).localeCompare(String(b),undefined,{numeric:true,sensitivity:'base'}));
 const fill=(id,label,values,keep,numeric)=>{const el=document.getElementById(id);if(!el)return '';const val=values.includes(keep)?keep:'';el.innerHTML=`<option value="">${label}</option>`+values.map(x=>`<option value="${escapeHtml(x)}"${x===val?' selected':''}>${escapeHtml(x)}</option>`).join('');return val;};
 const level=v('challengeLevelFilter');
 let pool=questions.filter(x=>!level||x.level===level);
 const cat=fill('challengeCategoryFilter','All exam types / classes',uniq(pool.map(x=>String(x.category||'').trim())),v('challengeCategoryFilter'));
 pool=pool.filter(x=>!cat||String(x.category||'')===cat);
 const sub=fill('challengeSubjectFilter','All subjects / courses',uniq(pool.map(x=>String(x.subject||'General').trim())),v('challengeSubjectFilter'));
 pool=pool.filter(x=>!sub||String(x.subject||'General')===sub);
 const top=fill('challengeTopicFilter','All topics',uniq(pool.map(x=>String(x.topic||'Uncategorized').trim())),v('challengeTopicFilter'));
 pool=pool.filter(x=>!top||String(x.topic||'Uncategorized')===top);
 fill('challengeYearFilter','All exam years',uniq(pool.map(x=>String(x.year||'').trim()),true),v('challengeYearFilter'));
 const list=challengeFilteredQuestions();
 box.innerHTML=list.map(x=>`<label class="pick-item"><input type="checkbox" data-qid="${escapeHtml(x.id)}" ${challengeSelected.some(id=>String(id)===String(x.id))?"checked":""} onchange="toggleChallengeQuestion(${escapeHtml(JSON.stringify(x.id))},this.checked);updateChallengePickerCount()"><span><b>${escapeHtml(x.q)}</b><small>${escapeHtml(x.level)} · ${escapeHtml(x.category)} · ${escapeHtml(x.subject||"General")} · ${escapeHtml(x.topic||"Uncategorized")}${x.year?` · ${escapeHtml(x.year)}`:""} · ${x.isPaid?"Paid":"Free"}</small></span></label>`).join("")||"<p class='muted'>No questions found.</p>";
 updateChallengePickerCount(list.length);
}
function updateChallengePickerCount(shown){
 const el=document.getElementById('challengePickerCount');if(!el)return;
 const n=typeof shown==='number'?shown:challengeFilteredQuestions().length;
 el.textContent=`${n} shown · ${challengeSelected.length} selected`;
}
function selectAllChallengeShown(on){
 challengeFilteredQuestions().forEach(x=>toggleChallengeQuestion(x.id,on));
 document.querySelectorAll('#challengePickerList input[type="checkbox"]').forEach(cb=>cb.checked=on);
 updateChallengePickerCount();
}
function clearChallengeFilters(){
 ['challengeSearch','challengeLevelFilter','challengeCategoryFilter','challengeSubjectFilter','challengeTopicFilter','challengeYearFilter','challengeAccessFilter'].forEach(id=>{const el=document.getElementById(id);if(el)el.value='';});
 renderChallengeBankPicker();
}
function toggleChallengeQuestion(id,checked){const has=challengeSelected.some(x=>String(x)===String(id));if(checked&&!has)challengeSelected.push(id);if(!checked)challengeSelected=challengeSelected.filter(x=>String(x)!==String(id))}
function createChallenge(){saveChallenge('new');}
function saveChallenge(mode='new'){
 const title=$id('challengeTitle').value.trim();
 const minutes=Math.max(1,+$id('challengeMinutes').value||1);
 const availRaw=String($id('challengeDurationDays')?.value||'').trim();const availabilityTBD=!availRaw||/^tbd$/i.test(availRaw);if(!availabilityTBD&&!(Number(availRaw)>=1))return alert('Enter the availability as a whole number of days, or TBD.');const durationDays=availabilityTBD?null:Math.max(1,Math.floor(Number(availRaw)));
 if(!title)return alert('Enter a challenge title.');
 if(!challengeDraft.length)return alert('Add at least one question to the quiz first (Questions Bank, JSON upload, manual entry, or an existing quiz).');
 const groups=[...draftSubjectMap()];
 const subjectPlans=groups.map(([subject,list])=>({subject,count:challengeAskFor(subject,list.length),available:list.length}));
 const count=subjectPlans.reduce((n,p)=>n+p.count,0);
 const pool=challengeDraft.map(q=>{const c={...q};delete c.sourceId;return c;});
 const fields={title,count,minutes,requiredCategory:$id('challengeAudience')?.value||'all',level:pool[0]?.level||'Secondary',category:pool[0]?.category||'',subjects:subjectPlans.map(p=>p.subject),subjectPlans,source:'studio',questionIds:[],questions:pool,durationDays,availabilityTBD,showResults:$id('challengeShowResults')?.checked!==false,showCorrections:$id('challengeShowCorrections')?.checked!==false,attemptsAllowed:Math.max(1,Math.floor(Number($id('challengeAttempts')?.value)||1)),securityEnabled:!!$id('challengeSecurity')?.checked,isPaid:($id('challengeAccess')?.value||'free')==='paid'};
 const existing=mode==='update'&&challengeEditId?sharedChallenges.find(x=>String(x.id)===String(challengeEditId)):null;
 if(existing){
   const wasTBD=!existing.expiresAt,daysChanged=availabilityTBD?!wasTBD:(wasTBD||Number(existing.durationDays||0)!==durationDays);
   Object.assign(existing,fields);
   if(daysChanged)existing.expiresAt=availabilityTBD?null:(wasTBD?Date.now():(existing.createdAt||Date.now()))+durationDays*86400000;
   save();alert('Quiz updated successfully.');showCurrentQuizzes();return;
 }
 const createdAt=Date.now();
 sharedChallenges.push({id:'challenge_'+createdAt+'_'+Math.random().toString(36).slice(2,8),...fields,createdAt,expiresAt:availabilityTBD?null:createdAt+durationDays*86400000,participants:[],locked:false,leaderboardLocked:false});
 save();alert('Quiz Challenge created successfully.');showCurrentQuizzes();
}
function toggleChallengePaid(id){const c=sharedChallenges.find(x=>String(x.id)===String(id));if(!c)return;c.isPaid=!c.isPaid;save();renderCurrentQuizzes();}
function editChallengeRules(id){const c=sharedChallenges.find(x=>String(x.id)===String(id));if(!c)return;const attempts=prompt('Attempts allowed per user (1–100):',String(c.attemptsAllowed||1));if(attempts===null)return;const n=Math.floor(Number(attempts));if(!Number.isFinite(n)||n<1||n>100)return alert('Enter a whole number from 1 to 100.');const security=confirm(`Turn quiz security ON?

Current setting: ${c.securityEnabled?'ON':'OFF'}
Choose OK to turn ON, or Cancel to turn OFF.`);c.attemptsAllowed=n;c.securityEnabled=security;save();renderCurrentQuizzes();}
async function showPaymentSettings(){if(!isAdmin)return alert('Administrator authorization required.');let d;try{const r=await fetch('/api/payment?action=adminSettings',{cache:'no-store',credentials:'same-origin'});d=await r.json();if(!r.ok||!d.ok)throw new Error(d.error||'Could not load payment settings');}catch(e){return alert(e.message)}const s=d.settings||{};window.adminPaymentPackages=Array.isArray(s.packages)?s.packages:[];app().innerHTML=`<h1>Payments Settings</h1><div class="card"><div class="form-grid"><label>Account number<input id="payAccountNumber" value="${escapeHtml(s.accountNumber||'')}"></label><label>Bank<input id="payBank" value="${escapeHtml(s.bank||'')}"></label><label>Account name<input id="payAccountName" value="${escapeHtml(s.accountName||'')}"></label><label>Payment-review email<input id="payRecipientEmail" type="email" value="${escapeHtml(s.recipientEmail||'')}"></label></div><h2>Premium packages and prices</h2><div id="paymentPackageAdminRows"></div><div class="form-actions"><button class="btn light" onclick="addPaymentPackageRow()">＋ Add package</button></div><label>Separate payments settings password<input id="paymentSettingsPassword" type="password" autocomplete="new-password" placeholder="Enter payments settings password"></label><div class="form-actions"><button class="btn green" onclick="savePaymentSettings()">Save payment settings</button><button class="btn light" onclick="adminDashboard()">Back to Admin Dashboard</button></div></div>`;window.adminPaymentPackages.forEach(x=>addPaymentPackageRow(x));if(!window.adminPaymentPackages.length)addPaymentPackageRow();}
function addPaymentPackageRow(row={}){const box=document.getElementById('paymentPackageAdminRows');if(!box)return;const id='pkg_'+Date.now()+'_'+Math.random().toString(36).slice(2,7);const div=document.createElement('div');div.className='admin-item payment-package-row';div.dataset.packageRow='1';div.innerHTML=`<label>Academic level<select data-field="academicLevel"><option value="Secondary"${row.academicLevel==='Secondary'?' selected':''}>Secondary</option><option value="Tertiary"${row.academicLevel==='Tertiary'?' selected':''}>Tertiary</option><option value="Quiz Challenge"${row.academicLevel==='Quiz Challenge'?' selected':''}>Quiz Challenge</option></select></label><label>Exam / Class / Challenge title<input data-field="packageName" value="${escapeHtml(row.packageName||'')}" placeholder="e.g. UTME, 200 Level, or challenge title"></label><label>Amount (₦)<input data-field="amount" type="number" min="1" step="1" value="${Number(row.amount)||''}" placeholder="e.g. 5000"></label><button class="btn red" type="button" onclick="this.closest('[data-package-row]').remove()">Remove</button>`;box.appendChild(div);}
async function savePaymentSettings(){const packages=[...document.querySelectorAll('[data-package-row]')].map(el=>({academicLevel:el.querySelector('[data-field="academicLevel"]').value,packageName:el.querySelector('[data-field="packageName"]').value.trim(),amount:Number(el.querySelector('[data-field="amount"]').value)}));const body={accountNumber:document.getElementById('payAccountNumber')?.value.trim(),bank:document.getElementById('payBank')?.value.trim(),accountName:document.getElementById('payAccountName')?.value.trim(),recipientEmail:document.getElementById('payRecipientEmail')?.value.trim(),packages,password:document.getElementById('paymentSettingsPassword')?.value||''};try{const d=await paymentApi('savePaymentSettings',body);alert('Payment settings saved.');publicPaymentSettings=d.publicSettings||publicPaymentSettings;adminDashboard();}catch(e){alert(e.message||'Could not save payment settings.');}}
function showStudyMaterialsAdmin(){if(!isAdmin)return alert('Administrator authorization required.');app().innerHTML=`<h1>Manage Study Materials</h1><div class="card form-card"><div class="form-grid"><label>Academic level<input id="smLevel" placeholder="e.g. Secondary, Tertiary"></label><label>Class<input id="smClass" placeholder="e.g. SS 2, 200 Level"></label><label>Subject/course<input id="smSubject" placeholder="e.g. Mathematics"></label><label>Name of link<input id="smName" placeholder="e.g. Algebra revision notes"></label><label style="grid-column:1/-1">Link URL<input id="smUrl" type="url" placeholder="https://..."></label></div><div class="form-actions"><button class="btn green" onclick="addStudyMaterial()">Add link</button><button class="btn light" onclick="adminDashboard()">Back to Admin Dashboard</button></div></div><div id="adminStudyMaterialsList" class="grid"></div>`;renderStudyMaterialsAdminList();}
function renderStudyMaterialsAdminList(){const box=document.getElementById('adminStudyMaterialsList');if(!box)return;box.innerHTML=studyMaterials.map(x=>`<article class="card"><h3>${escapeHtml(x.name)}</h3><p>${escapeHtml(x.academicLevel)} · ${escapeHtml(x.className)} · ${escapeHtml(x.subject)}</p><p><a href="${escapeHtml(x.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(x.url)}</a></p><div class="form-actions"><button class="btn light" onclick="editStudyMaterial('${escapeHtml(x.id)}')">Edit</button><button class="btn red" onclick="deleteStudyMaterial('${escapeHtml(x.id)}')">Delete</button></div></article>`).join('')||'<div class="card empty-state"><span class="empty-icon">🔗</span><p class="muted">No study material links added yet.</p></div>';}
async function persistStudyMaterials(){const d=await api('saveStudyMaterials',{studyMaterials});studyMaterials=d.studyMaterials||studyMaterials;localStorage.setItem('ace_study_materials',JSON.stringify(studyMaterials));renderStudyMaterialsAdminList();}
async function addStudyMaterial(){const academicLevel=document.getElementById('smLevel').value.trim(),className=document.getElementById('smClass').value.trim(),subject=document.getElementById('smSubject').value.trim(),name=document.getElementById('smName').value.trim(),url=document.getElementById('smUrl').value.trim();if(!academicLevel||!className||!subject||!name||!url)return alert('Complete every field.');if(!/^https?:\/\//i.test(url))return alert('Enter a valid link starting with http:// or https://');studyMaterials.push({id:'study_'+Date.now()+'_'+Math.random().toString(36).slice(2,7),academicLevel,className,subject,name,url});try{await persistStudyMaterials();['smLevel','smClass','smSubject','smName','smUrl'].forEach(id=>document.getElementById(id).value='');}catch(e){studyMaterials.pop();alert(e.message||'Could not save study material.');}}
async function editStudyMaterial(id){const x=studyMaterials.find(y=>String(y.id)===String(id));if(!x)return;const academicLevel=prompt('Academic level:',x.academicLevel);if(academicLevel===null)return;const className=prompt('Class:',x.className);if(className===null)return;const subject=prompt('Subject/course:',x.subject);if(subject===null)return;const name=prompt('Name of link:',x.name);if(name===null)return;const url=prompt('Link URL:',x.url);if(url===null)return;const before={...x};Object.assign(x,{academicLevel:academicLevel.trim(),className:className.trim(),subject:subject.trim(),name:name.trim(),url:url.trim()});try{await persistStudyMaterials();}catch(e){Object.assign(x,before);alert(e.message||'Could not update link.');}}
async function deleteStudyMaterial(id){if(!confirm('Delete this study material link?'))return;const old=studyMaterials;studyMaterials=studyMaterials.filter(x=>String(x.id)!==String(id));try{await persistStudyMaterials();}catch(e){studyMaterials=old;alert(e.message||'Could not delete link.');}}
function replyReview(id){const text=prompt('Write an admin reply:');if(text===null||!text.trim())return;reviewAction('replyReview',{id,text:text.trim()});}

/* ===== Supreme Owner: manage admin emails ===== */
let adminEmailList={permanent:[],added:[]};
async function showAdminEmails(){
 if(!isSupremeOwner){alert('Only the Supreme Owner can manage admin emails.');return;}
 app().innerHTML=`<h1>Admin emails</h1><p class="muted">People signed in with these emails can open the admin area with the admin password. Changes work immediately.</p>
 <div class="card"><label for="newAdminEmail">Add an admin</label><div class="admin-email-add"><input id="newAdminEmail" type="email" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="name@example.com" onkeydown="if(event.key==='Enter')addAdminEmail()"><button class="btn green" type="button" onclick="addAdminEmail()">Add</button></div><p id="adminEmailStatus" class="studio-notice" style="display:none" role="status"></p></div>
 <div class="card" id="adminEmailList"><p class="muted">Loading…</p></div>
 <div class="form-actions"><button class="btn light" type="button" onclick="adminDashboard()">Back to Admin Dashboard</button></div>`;
 await adminEmailCall('listAdminEmails',{});
}
function adminEmailNotice(msg,ok=true){const el=document.getElementById('adminEmailStatus');if(!el)return;el.textContent=msg;el.className='studio-notice '+(ok?'ok':'warn');el.style.display='block';}
async function adminEmailCall(action,body){
 try{const d=await api(action,body);adminEmailList={permanent:d.permanent||[],added:d.added||[]};renderAdminEmails();return true;}
 catch(e){adminEmailNotice(e.message||'Could not update the admin list.',false);if(action==='listAdminEmails'){const box=document.getElementById('adminEmailList');if(box)box.innerHTML='<p class="muted">The admin list could not be loaded.</p>';}return false;}
}
function renderAdminEmails(){
 const box=document.getElementById('adminEmailList');if(!box)return;
 const me=String(current?.email||'').toLowerCase();
 const row=(email,tag,removable)=>`<div class="admin-email-row"><div><b>${escapeHtml(email)}</b>${email===me?' <span class="badge">You</span>':''}<small class="muted">${tag}</small></div>${removable?`<button class="btn red" type="button" onclick="removeAdminEmail(${escapeHtml(JSON.stringify(email))})">Remove</button>`:''}</div>`;
 const perm=adminEmailList.permanent.map(e=>row(e,'Permanent · set in ADMIN_EMAILS on Vercel',false));
 const added=adminEmailList.added.slice().sort((a,b)=>Number(b.addedAt)-Number(a.addedAt)).map(x=>row(String(x.email).toLowerCase(),'Added '+new Date(Number(x.addedAt)).toLocaleDateString(undefined,{day:'numeric',month:'short',year:'numeric'}),true));
 box.innerHTML=`<h2>${perm.length+added.length} admin email${perm.length+added.length===1?'':'s'}</h2>${[...perm,...added].join('')}`;
}
async function addAdminEmail(){
 const input=document.getElementById('newAdminEmail');const email=String(input?.value||'').trim().toLowerCase();
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)){adminEmailNotice('Enter a valid email address.',false);input?.focus();return;}
 if(await adminEmailCall('addAdminEmail',{email})){input.value='';adminEmailNotice(`${email} can now open the admin area (they also need the admin password).`);}
}
async function removeAdminEmail(email){
 if(!confirm(`Remove ${email} from the admins? They lose admin access immediately.`))return;
 if(await adminEmailCall('removeAdminEmail',{email}))adminEmailNotice(`${email} is no longer an admin.`);
}
};

