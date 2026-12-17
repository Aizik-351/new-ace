const { neon } = require('@neondatabase/serverless');
const crypto = require('crypto');

function db(){
  if(!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not configured. Connect a Neon database to this Vercel project.');
  return neon(process.env.DATABASE_URL);
}
function parseCookies(req){
  const out={};
  String(req.headers.cookie||'').split(';').forEach(part=>{
    const i=part.indexOf('=');
    if(i<0)return;
    const k=part.slice(0,i).trim();
    const v=part.slice(i+1).trim();
    try{out[k]=decodeURIComponent(v)}catch{out[k]=v}
  });
  return out;
}
function sessionHash(token){return crypto.createHash('sha256').update(String(token)).digest('hex');}
function newSessionToken(){return crypto.randomBytes(32).toString('hex');}
function setSessionCookie(res,token,name='ace_session',maxAge=60*60*24*30){
  res.setHeader('Set-Cookie',`${name}=${encodeURIComponent(token)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`);
}
function cookieHeader(name,value,maxAge){return `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;}
async function createSession(sql,{userId=null,role='user'}){
  if(userId!==null&&userId!==undefined) await sql`DELETE FROM ace_sessions WHERE user_id=${userId}`;
  const token=newSessionToken();
  await sql`INSERT INTO ace_sessions(token_hash,user_id,role,expires_at) VALUES(${sessionHash(token)},${userId},${role},NOW()+INTERVAL '30 days')`;
  return token;
}
async function renewUserSession(sql,req,res,session){
  // Rolling session: keep active users signed in instead of expiring 30 days after login.
  if(!session?.user_id)return;
  const tok=parseCookies(req).ace_session;
  if(!tok)return;
  const renewed=await sql`UPDATE ace_sessions SET expires_at=NOW()+INTERVAL '30 days' WHERE token_hash=${sessionHash(tok)} AND expires_at<NOW()+INTERVAL '29 days 23 hours' RETURNING id`;
  if(renewed.length)setSessionCookie(res,tok);
}
async function getSession(sql,req,name='ace_session'){
  const cookies=parseCookies(req);
  const token=cookies[name];
  if(!token)return null;
  const rows=await sql`SELECT s.role,s.user_id,s.expires_at,u.name,u.username,u.email FROM ace_sessions s LEFT JOIN ace_users u ON u.id=s.user_id WHERE s.token_hash=${sessionHash(token)} AND s.expires_at>NOW() LIMIT 1`;
  return rows[0]||null;
}
async function destroySession(sql,req,name='ace_session'){
  const cookies=parseCookies(req);
  if(cookies[name]) await sql`DELETE FROM ace_sessions WHERE token_hash=${sessionHash(cookies[name])}`;
}
function hashPassword(password){
  const salt=crypto.randomBytes(16).toString('hex');
  const hash=crypto.scryptSync(password,salt,64).toString('hex');
  return `${salt}:${hash}`;
}
function verifyPassword(password,stored){
  const [salt,hash]=String(stored||'').split(':');
  if(!salt||!hash)return false;
  const test=crypto.scryptSync(password,salt,64).toString('hex');
  return crypto.timingSafeEqual(Buffer.from(hash,'hex'),Buffer.from(test,'hex'));
}

// Admin emails: permanent owners come from ADMIN_EMAILS (or ADMIN_APPROVAL_EMAIL); the Supreme Owner can add more in the app (stored in ace_data 'adminEmails').
function adminEmails(){return String(process.env.ADMIN_EMAILS||process.env.ADMIN_APPROVAL_EMAIL||'').split(',').map(x=>x.trim().toLowerCase()).filter(Boolean);}
async function addedAdminEmails(sql){const r=await sql`SELECT value FROM ace_data WHERE key='adminEmails' LIMIT 1`;return (Array.isArray(r[0]?.value)?r[0].value:[]).filter(x=>x&&x.email);}
async function adminEmailAllowed(sql,email){const e=String(email||'').trim().toLowerCase();if(!e)return false;if(adminEmails().includes(e))return true;return (await addedAdminEmails(sql)).some(x=>String(x.email).toLowerCase()===e);}
async function getAdminSession(sql,req){const user=await getSession(sql,req,'ace_session');if(!user?.user_id||!(await adminEmailAllowed(sql,user.email)))return null;return getSession(sql,req,'ace_admin_session');}
async function init(sql){
  await sql`CREATE TABLE IF NOT EXISTS ace_data (key TEXT PRIMARY KEY, value JSONB NOT NULL)`;
  await sql`CREATE TABLE IF NOT EXISTS ace_users (id BIGSERIAL PRIMARY KEY, name TEXT NOT NULL, username TEXT NOT NULL UNIQUE, email TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`;
  await sql`CREATE TABLE IF NOT EXISTS ace_sessions (id BIGSERIAL PRIMARY KEY, token_hash TEXT NOT NULL UNIQUE, user_id BIGINT REFERENCES ace_users(id) ON DELETE CASCADE, role TEXT NOT NULL DEFAULT 'user', expires_at TIMESTAMPTZ NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`;
  await sql`CREATE INDEX IF NOT EXISTS ace_sessions_token_hash_idx ON ace_sessions(token_hash)`;
  await sql`DELETE FROM ace_sessions a USING ace_sessions b WHERE a.user_id=b.user_id AND a.user_id IS NOT NULL AND a.id < b.id`;
  await sql`CREATE UNIQUE INDEX IF NOT EXISTS ace_sessions_one_user_session_idx ON ace_sessions(user_id) WHERE user_id IS NOT NULL`;
  try{await sql`CREATE UNIQUE INDEX IF NOT EXISTS ace_users_username_lower_idx ON ace_users(LOWER(username))`;}catch(e){console.warn('Case-insensitive username index skipped (existing usernames differ only by capitals):',e.message);}
}
// Usernames: 3-15 characters, letters, numbers, _ and . only. Existing longer usernames keep working.
const USERNAME_RE=/^[A-Za-z0-9_.]{3,15}$/;
async function usernameTaken(sql,username){const r=await sql`SELECT 1 FROM ace_users WHERE LOWER(username)=LOWER(${username}) LIMIT 1`;return !!r[0];}
async function getData(sql){
  const rows=await sql`SELECT key,value FROM ace_data WHERE key IN ('questions','challenges','results','reviews','studyMaterials','entitlements','profiles')`;
  const out={questions:null,challenges:[],results:[],reviews:[],studyMaterials:[],entitlements:[],profiles:[]};
  for(const r of rows) out[r.key]=r.value;
  return out;
}
async function putData(sql,key,value){
  await sql`INSERT INTO ace_data(key,value) VALUES(${key},${JSON.stringify(value)}::jsonb) ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value`;
}
function cleanUser(row){return {name:row.name, user:row.username, email:row.email};}
function escapeHtml(v){return String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
async function sendAdminApprovalEmail({to,name,yesUrl,noUrl}){
  if(!process.env.RESEND_API_KEY||!process.env.FROM_EMAIL)throw new Error('Admin approval email is not configured. Set RESEND_API_KEY and FROM_EMAIL.');
  const html=`<div style="font-family:Arial,sans-serif;max-width:620px;margin:auto;color:#17202a"><h2>Admin access confirmation</h2><p>Allow <strong>${escapeHtml(name)}</strong> access to the admin page?</p><p>Please approve only if you recognize this person and expected the request.</p><p><a href="${yesUrl}" style="display:inline-block;padding:12px 22px;background:#16834a;color:#fff;text-decoration:none;border-radius:6px;margin-right:10px">Yes</a> <a href="${noUrl}" style="display:inline-block;padding:12px 22px;background:#b3261e;color:#fff;text-decoration:none;border-radius:6px">No</a></p><p style="color:#687783;font-size:12px">This one-time request expires in 15 minutes. If you did not expect it, choose No.</p></div>`;
  const r=await fetch('https://api.resend.com/emails',{method:'POST',headers:{Authorization:`Bearer ${process.env.RESEND_API_KEY}`,'Content-Type':'application/json'},body:JSON.stringify({from:process.env.FROM_EMAIL,to:[to],subject:`Admin access confirmation — ${name}`,html,text:`Allow ${name} access to the admin page?

Yes: ${yesUrl}
No: ${noUrl}

This request expires in 15 minutes.`})});
  if(!r.ok){const t=await r.text();throw new Error(`Could not send admin approval email: ${t.slice(0,300)}`);}
}

module.exports=async function handler(req,res){
  res.setHeader('Cache-Control','no-store');
  try{
    const sql=db();
    await init(sql);
    if(req.method==='GET'){
      if(req.query&&req.query.adminUi){
        // Admin screens are sent only to signed-in accounts on the admin email list; everyone else gets an empty script.
        res.setHeader('Content-Type','application/javascript; charset=utf-8');res.setHeader('Cache-Control','private, no-store');
        const viewer=await getSession(sql,req,'ace_session');
        if(!viewer?.user_id||!(await adminEmailAllowed(sql,viewer.email)))return res.status(403).send('/* not available */');
        const fn=require('./_admin-ui.js').toString();
        return res.status(200).send(fn.slice(fn.indexOf('{')+1,fn.lastIndexOf('}')));
      }
      if(req.query&&req.query.ping){
        const pingSession=await getSession(sql,req,'ace_session');
        await renewUserSession(sql,req,res,pingSession);
        return res.status(200).json({ok:true,signedIn:!!pingSession?.user_id});
      }
      const data=await getData(sql);
      const session=await getSession(sql,req,'ace_session');
      const adminSession=await getAdminSession(sql,req);
      const isAdmin=['admin','supreme_owner'].includes(adminSession?.role);
      const user=session?.user_id?{name:session.name,user:session.username,email:session.email}:null;
      await renewUserSession(sql,req,res,session);
      const profileRow=user?(Array.isArray(data.profiles)?data.profiles:[]).find(x=>Number(x.userId)===Number(session.user_id)):null;
      const profile=profileRow&&profileRow.profile&&typeof profileRow.profile==='object'?profileRow.profile:null;
      const allQuestionsForCatalog=Array.isArray(data.questions)?data.questions:[];
      const courseCatalog=allQuestionsForCatalog.map(q=>({level:q.level||'',category:q.category||'',subject:q.subject||'General',faculty:q.faculty||'',department:q.department||''}));
      delete data.profiles;
      const entitlements=(Array.isArray(data.entitlements)?data.entitlements:[]).filter(e=>session?.user_id&&Number(e.userId)===Number(session.user_id)&&Number(e.expiresAt)>Date.now()&&Number(e.startsAt||0)<=Date.now());
      const entitled=(level,packageName)=>entitlements.some(e=>String(e.academicLevel||'').toLowerCase()===String(level||'').toLowerCase()&&String(e.packageName||'').toLowerCase()===String(packageName||'').toLowerCase());
      const isPaid=q=>q?.isPaid===true||String(q?.accessType||'').toLowerCase()==='paid';
      if(!isAdmin){
        if(!user)data.questions=[];
        else if(Array.isArray(data.questions))data.questions=data.questions.filter(q=>!isPaid(q)||entitled(q.level,q.category));
        if(profile?.completed&&Array.isArray(profile.registeredSubjects)){
          const registered=new Set(profile.registeredSubjects.map(x=>String(x).trim().toLowerCase()));
          const tags=v=>String(v||'').split(',').map(x=>x.trim().toLowerCase()).filter(Boolean);
          data.questions=(Array.isArray(data.questions)?data.questions:[]).filter(q=>{
            if(String(q.level||'').toLowerCase()!==String(profile.academicLevel||'').toLowerCase())return false;
            if(!registered.has(String(q.subject||'General').trim().toLowerCase()))return false;
            if(profile.academicLevel==='Secondary'){
              if(Array.isArray(profile.exams)&&profile.exams.length&&!profile.exams.some(x=>String(x).toLowerCase()===String(q.category||'').toLowerCase()))return false;
              const qcat=String(q.candidateCategory||q.candidate_category||'').trim().toLowerCase(),ucat=String(profile.candidateCategory||'').trim().toLowerCase();
              if(qcat&&ucat&&qcat!==ucat)return false;
            }else if(profile.academicLevel==='Tertiary'){
              const category=String(q.category||'').toLowerCase(),cls=String(profile.class||'').toLowerCase();
              if(category.includes('level')&&cls&&!category.includes(cls))return false;
              const qFac=tags(q.faculty),qDep=tags(q.department),uFac=tags(profile.faculty),uDep=tags(profile.department);
              if(qFac.length&&!qFac.some(x=>uFac.includes(x)))return false;
              if(qDep.length&&!qDep.some(x=>uDep.includes(x)))return false;
            }
            return true;
          });
        }
        const fullData=await getData(sql);const allQuestions=Array.isArray(fullData.questions)?fullData.questions:[];
        if(Array.isArray(data.challenges))data.challenges=data.challenges.map(c=>{
          const level=c.level||c.questions?.[0]?.level||'Secondary',category=c.category||c.questions?.[0]?.category||'';
          const pool=Array.isArray(c.questions)&&c.questions.length?c.questions:allQuestions.filter(q=>(c.questionIds||[]).map(String).includes(String(q.id)));
          const subjects=Array.isArray(c.subjects)&&c.subjects.length?c.subjects:[...new Set(pool.map(q=>String(q.subject||'General').trim()).filter(Boolean))];
          const registered=new Set((profile?.registeredSubjects||[]).map(x=>String(x).trim().toLowerCase()));
          if(profile?.completed&&(!subjects.length||subjects.some(x=>!registered.has(String(x).trim().toLowerCase()))))return null;
          const challengeEntitled=entitled('Quiz Challenge',c.id);
          // Keep eligible paid challenge cards visible for purchase, but never send their questions before approval.
          if(c.isPaid===true&&!challengeEntitled)return {...c,subjects,questions:[],questionIds:[],requiresPurchase:true};
          let visiblePool=c.isPaid===true&&challengeEntitled?pool:pool.filter(q=>!isPaid(q)||entitled(q.level||level,q.category||category));
          if(profile?.completed&&Array.isArray(profile.registeredSubjects))visiblePool=visiblePool.filter(q=>registered.has(String(q.subject||'General').trim().toLowerCase()));
          return {...c,subjects,questions:visiblePool,requiresPurchase:false};
        }).filter(Boolean);
        if(!user)data.challenges=data.challenges.map(c=>({...c,questions:[],questionIds:[],requiresLogin:true}));
        data.entitlements=entitlements;
      }else data.entitlements=Array.isArray(data.entitlements)?data.entitlements:[];
      return res.status(200).json({ok:true,...data,courseCatalog,configured:true,googleClientId:process.env.GOOGLE_CLIENT_ID||'',user,profile,isAdmin,canAdmin:!!(session?.user_id&&(await adminEmailAllowed(sql,session.email))),isSupremeOwner:adminSession?.role==='supreme_owner'});
    }
    if(req.method!=='POST')return res.status(405).json({ok:false,error:'Method not allowed'});
    const body=req.body||{};
    const action=body.action;

    if(action==='adminLogin'){
      const password=String(body.password||'');
      const gateUser=await getSession(sql,req,'ace_session');
      if(!gateUser?.user_id||!(await adminEmailAllowed(sql,gateUser.email)))return res.status(403).json({ok:false,error:'The admin area is not available for this account.'});
      // Check Supreme Owner credentials independently from the regular admin password.
      // SUPREME_OWNER_PASSWORD must work even when it differs from ADMIN_PASSWORD.
      if(process.env.SUPREME_OWNER_PASSWORD && password===process.env.SUPREME_OWNER_PASSWORD){
        await destroySession(sql,req,'ace_admin_session');
        const ownerToken=await createSession(sql,{role:'supreme_owner'});
        setSessionCookie(res,ownerToken,'ace_admin_session');
        return res.status(200).json({ok:true,isAdmin:true,supremeOwner:true});
      }
      if(!process.env.ADMIN_PASSWORD || password!==process.env.ADMIN_PASSWORD)return res.status(401).json({ok:false,error:'Incorrect admin password.'});
      const userSession=await getSession(sql,req,'ace_session');
      if(!userSession?.user_id)return res.status(401).json({ok:false,error:'For regular admin access, sign in to a user account first. The Supreme Owner can sign in without a user account or completed profile.'});
      // No email approval step: a listed email plus the admin password opens the admin area.
      await destroySession(sql,req,'ace_admin_session');
      const token=await createSession(sql,{role:'admin'});
      setSessionCookie(res,token,'ace_admin_session');
      return res.status(200).json({ok:true,isAdmin:true});
    }

    if(action==='listAdminEmails'||action==='addAdminEmail'||action==='removeAdminEmail'){
      const owner=await getAdminSession(sql,req);
      if(owner?.role!=='supreme_owner')return res.status(403).json({ok:false,error:'Only the Supreme Owner can manage admin emails.'});
      let added=await addedAdminEmails(sql);const permanent=adminEmails();
      const me=await getSession(sql,req,'ace_session');
      if(action==='addAdminEmail'){
        const email=String(body.email||'').trim().toLowerCase();
        if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>200)return res.status(400).json({ok:false,error:'Enter a valid email address.'});
        if(permanent.includes(email)||added.some(x=>String(x.email).toLowerCase()===email))return res.status(409).json({ok:false,error:'That email is already an admin.'});
        added.push({email,addedAt:Date.now(),addedBy:String(me?.email||'')});await putData(sql,'adminEmails',added.slice(-200));
      }
      if(action==='removeAdminEmail'){
        const email=String(body.email||'').trim().toLowerCase();
        if(permanent.includes(email))return res.status(400).json({ok:false,error:'This email is set in ADMIN_EMAILS on Vercel and can only be removed there.'});
        const before=added.length;added=added.filter(x=>String(x.email).toLowerCase()!==email);
        if(added.length===before)return res.status(404).json({ok:false,error:'That email is not on the admin list.'});
        await putData(sql,'adminEmails',added);
      }
      return res.status(200).json({ok:true,permanent,added});
    }

    if(action==='revokeAdminAccess'){
      const adminSession=await getAdminSession(sql,req);
      if(adminSession?.role!=='supreme_owner')return res.status(403).json({ok:false,error:'Only the Supreme Owner can revoke administrator access.'});
      await sql`DELETE FROM ace_sessions WHERE role='admin'`;
      const approved=await sql`SELECT value FROM ace_data WHERE key='approvedAdminUsers' LIMIT 1`;
      await putData(sql,'approvedAdminUsers',[]);
      const rows=await sql`SELECT value FROM ace_data WHERE key='adminLoginRequests' LIMIT 1`;
      const list=Array.isArray(rows[0]?.value)?rows[0].value:[];
      await putData(sql,'adminLoginRequests',list.filter(x=>x.status!=='pending'&&x.status!=='approved'));
      return res.status(200).json({ok:true,message:'All regular administrators have been signed out. They need the admin password to sign in again.'});
    }

    if(action==='adminLoginStatus'){
      return res.status(410).json({ok:false,error:'Admin email approval has been turned off. Sign in to the admin area with the admin password.'});
      {const gateUser=await getSession(sql,req,'ace_session');if(!gateUser?.user_id||!(await adminEmailAllowed(sql,gateUser.email)))return res.status(403).json({ok:false,error:'The admin area is not available for this account.'});}
      const requestId=String(body.requestId||''),pollToken=String(body.pollToken||'');if(!requestId||!pollToken)return res.status(400).json({ok:false,error:'Invalid admin approval request.'});
      const rows=await sql`SELECT value FROM ace_data WHERE key='adminLoginRequests' LIMIT 1`;const list=Array.isArray(rows[0]?.value)?rows[0].value:[];const row=list.find(x=>x.id===requestId&&x.pollTokenHash===sessionHash(pollToken));
      if(!row)return res.status(404).json({ok:false,error:'Admin approval request not found. Start again.'});
      if(Number(row.expiresAt)<=Date.now()&&row.status!=='consumed'){row.status='expired';row.pollTokenHash='';row.approveTokenHash='';await putData(sql,'adminLoginRequests',list);return res.status(200).json({ok:true,status:'expired',message:'The admin access request expired. Please try again.'});}
      if(row.status==='approved'){
        await destroySession(sql,req,'ace_admin_session');const token=await createSession(sql,{role:'admin'});setSessionCookie(res,token,'ace_admin_session');row.status='consumed';row.pollTokenHash='';row.approveTokenHash='';row.approvedAt=Date.now();await putData(sql,'adminLoginRequests',list);return res.status(200).json({ok:true,status:'approved',isAdmin:true});
      }
      if(row.status==='denied'||row.status==='expired'||row.status==='consumed')return res.status(200).json({ok:true,status:row.status,message:row.status==='denied'?'Admin access was denied.':'This request is no longer active.'});
      return res.status(200).json({ok:true,status:'pending',message:'Waiting for email confirmation.'});
    }

    if(action==='adminAccessReview'){
      return res.status(410).json({ok:false,error:'Admin email approval has been turned off. Sign in to the admin area with the admin password.'});
      const token=String(body.token||''),decision=String(body.decision||'');if(!token||!['yes','no'].includes(decision))return res.status(400).json({ok:false,error:'Invalid approval decision.'});
      const rows=await sql`SELECT value FROM ace_data WHERE key='adminLoginRequests' LIMIT 1`;const list=Array.isArray(rows[0]?.value)?rows[0].value:[];const row=list.find(x=>x.approveTokenHash===sessionHash(token)&&x.status==='pending'&&Number(x.expiresAt)>Date.now());
      if(!row)return res.status(404).json({ok:false,error:'This admin access request has expired or has already been reviewed.'});
      row.status=decision==='yes'?'approved':'denied';row.reviewedAt=Date.now();row.approveTokenHash='';
      if(decision==='yes'){
        const approvedRows=await sql`SELECT value FROM ace_data WHERE key='approvedAdminUsers' LIMIT 1`;
        const approvedUsers=Array.isArray(approvedRows[0]?.value)?approvedRows[0].value:[];
        const existing=approvedUsers.find(x=>Number(x.userId)===Number(row.userId));
        if(existing){existing.name=row.name;existing.username=row.username;existing.email=row.email;existing.approvedAt=Date.now();existing.revoked=false;}
        else approvedUsers.push({userId:Number(row.userId),name:row.name,username:row.username,email:row.email,approvedAt:Date.now(),revoked:false});
        await putData(sql,'approvedAdminUsers',approvedUsers.slice(-1000));
      }
      await putData(sql,'adminLoginRequests',list);
      return res.status(200).json({ok:true,status:row.status,message:decision==='yes'?`Access approved for ${row.name}. This approval is saved, so they can log in to the admin page again after logging out until the Supreme Owner revokes access.`:`Access denied for ${row.name}.`});
    }

    if(action==='logout'){
      await destroySession(sql,req,'ace_session');
      await destroySession(sql,req,'ace_admin_session');
      res.setHeader('Set-Cookie',[cookieHeader('ace_session','',0),cookieHeader('ace_admin_session','',0)]);
      return res.status(200).json({ok:true});
    }

    if(action==='saveProfile'){
      const session=await getSession(sql,req,'ace_session');
      if(!session?.user_id)return res.status(401).json({ok:false,error:'Please sign in to save your profile.'});
      const p=body.profile;
      if(!p||typeof p!=='object'||!p.completed||!Array.isArray(p.registeredSubjects)||!p.registeredSubjects.length||!String(p.name||'').trim()||!['Secondary','Tertiary'].includes(String(p.academicLevel||'')))return res.status(400).json({ok:false,error:'Complete all required profile fields and register at least one subject/course.'});
      if(p.academicLevel==='Secondary'&&(!Array.isArray(p.exams)||!p.exams.length||!String(p.candidateCategory||'').trim()))return res.status(400).json({ok:false,error:'Complete the Secondary academic details.'});
      if(p.academicLevel==='Tertiary'&&(!String(p.class||'').trim()||!String(p.faculty||'').trim()||!String(p.department||'').trim()))return res.status(400).json({ok:false,error:'Complete the Tertiary academic details.'});
      const data=await getData(sql);const profiles=Array.isArray(data.profiles)?data.profiles:[];
      const allQuestions=Array.isArray(data.questions)?data.questions:[];
      const tags=v=>String(v||'').split(',').map(x=>x.trim().toLowerCase()).filter(Boolean);
      const available=new Set(allQuestions.filter(q=>{
        if(String(q.level||'').toLowerCase()!==String(p.academicLevel||'').toLowerCase())return false;
        if(p.academicLevel==='Secondary')return Array.isArray(p.exams)&&p.exams.some(x=>String(x).toLowerCase()===String(q.category||'').toLowerCase());
        const category=String(q.category||'').toLowerCase(),cls=String(p.class||'').toLowerCase();
        if(category.includes('level')&&cls&&!category.includes(cls))return false;
        const qFac=tags(q.faculty),qDep=tags(q.department),uFac=tags(p.faculty),uDep=tags(p.department);
        if(qFac.length&&!qFac.some(x=>uFac.includes(x)))return false;
        if(qDep.length&&!qDep.some(x=>uDep.includes(x)))return false;
        return true;
      }).map(q=>String(q.subject||'General').trim().toLowerCase()));
      const registeredSubjects=[...new Set(p.registeredSubjects.map(x=>String(x).trim()).filter(Boolean))].slice(0,100);
      if(registeredSubjects.some(x=>!available.has(x.toLowerCase())))return res.status(400).json({ok:false,error:'One or more registered subjects/courses no longer match uploaded questions for your selected academic details.'});
      const safeProfile={...p,name:String(p.name).trim().slice(0,120),username:session.username,registeredSubjects,avatar:/^(av|pm|pf)\d{2}$/.test(String(p.avatar||''))?String(p.avatar):''};delete safeProfile.picture;
      const next=profiles.filter(x=>Number(x.userId)!==Number(session.user_id));next.push({userId:Number(session.user_id),profile:safeProfile,updatedAt:Date.now()});await putData(sql,'profiles',next.slice(-10000));
      return res.status(200).json({ok:true,profile:safeProfile});
    }

    if(action==='createReview'||action==='editReview'||action==='deleteReview'||action==='likeReview'||action==='replyReview'){
      const data=await getData(sql); let reviews=Array.isArray(data.reviews)?data.reviews:[];
      if(action==='replyReview'){
        const admin=await getAdminSession(sql,req);
        if(admin?.role!=='admin')return res.status(401).json({ok:false,error:'Administrator authorization required.'});
        const row=reviews.find(x=>String(x.id)===String(body.id));if(!row)return res.status(404).json({ok:false,error:'Review not found.'});
        row.adminReply=String(body.text||'').trim().slice(0,2000);row.repliedAt=Date.now();
      } else {
        const session=await getSession(sql,req,'ace_session');
        if(!session?.user_id)return res.status(401).json({ok:false,error:'Please sign in to manage reviews.'});
        const username=String(session.username||'').toLowerCase();
        if(action==='createReview'){
          const text=String(body.review?.text||'').trim();if(!text)return res.status(400).json({ok:false,error:'Review cannot be empty.'});
          reviews.push({id:'review_'+Date.now()+'_'+crypto.randomBytes(4).toString('hex'),username:session.username,name:session.name||session.username,avatar:/^(av|pm|pf)\d{2}$/.test(String(body.review?.avatar||''))?String(body.review.avatar):'',text:text.slice(0,2000),createdAt:Date.now(),likes:[]});
        } else {
          const row=reviews.find(x=>String(x.id)===String(body.id));if(!row)return res.status(404).json({ok:false,error:'Review not found.'});
          if(action!=='likeReview'&&String(row.username||'').toLowerCase()!==username)return res.status(403).json({ok:false,error:'You can only edit or delete your own review.'});
          if(action==='editReview'){const text=String(body.text||'').trim();if(!text)return res.status(400).json({ok:false,error:'Review cannot be empty.'});row.text=text.slice(0,2000);row.editedAt=Date.now();}
          if(action==='deleteReview')reviews=reviews.filter(x=>String(x.id)!==String(body.id));
          if(action==='likeReview'){row.likes=Array.isArray(row.likes)?row.likes:[];const i=row.likes.findIndex(x=>String(x).toLowerCase()===username);if(i>=0)row.likes.splice(i,1);else row.likes.push(session.username);}
        }
      }
      reviews=reviews.slice(-5000);await putData(sql,'reviews',reviews);return res.status(200).json({ok:true,reviews});
    }

    if(action==='saveResult'){
      const session=await getSession(sql,req,'ace_session');
      if(!session?.user_id)return res.status(401).json({ok:false,error:'Please sign in before submitting a quiz result.'});
      const result=body.result;
      if(!result||!result.challengeId)return res.status(400).json({ok:false,error:'Invalid quiz result.'});
      const data=await getData(sql);
      const existing=Array.isArray(data.results)?data.results:[];
      const username=session.username||session.email||'Unknown';
      const challenge=(Array.isArray(data.challenges)?data.challenges:[]).find(c=>String(c.id)===String(result.challengeId));
      if(challenge){const allowed=Math.max(1,Number(challenge.attemptsAllowed)||1);const used=existing.filter(r=>String(r.challengeId)===String(result.challengeId)&&String(r.username||'').toLowerCase()===String(username).toLowerCase()).length;if(used>=allowed)return res.status(403).json({ok:false,error:'You have used all allowed attempts for this challenge.'});}
      const clean={...result,username};
      const results=[...existing,clean].slice(-10000);
      await putData(sql,'results',results);
      return res.status(200).json({ok:true,results});
    }

    if(action==='signup'){
      const name=String(body.name||'').trim(), username=String(body.user||'').trim(), email=String(body.email||'').trim().toLowerCase(), password=String(body.password||'');
      if(!name||!username||!email||!password)return res.status(400).json({ok:false,error:'Please complete every field.'});
      if(!USERNAME_RE.test(username))return res.status(400).json({ok:false,error:'Username must be 3 to 15 characters and use only letters, numbers, _ or . (no spaces).'});
      if(await usernameTaken(sql,username))return res.status(409).json({ok:false,error:'That username is already taken. Please choose another.'});
      try{
        const rows=await sql`INSERT INTO ace_users(name,username,email,password_hash) VALUES(${name},${username},${email},${hashPassword(password)}) RETURNING id,name,username,email`;
        await destroySession(sql,req);
        await destroySession(sql,req,'ace_admin_session');
        const token=await createSession(sql,{userId:rows[0].id,role:'user'});
        setSessionCookie(res,token);
        return res.status(200).json({ok:true,user:cleanUser(rows[0])});
      }catch(e){
        if(String(e.message).includes('duplicate')||e.code==='23505')return res.status(409).json({ok:false,error:'That email or username is already registered.'});
        throw e;
      }
    }

    if(action==='googleAuth'){
      const clientId=String(process.env.GOOGLE_CLIENT_ID||'').trim();
      if(!clientId)return res.status(503).json({ok:false,error:'Google sign-in is not set up yet.'});
      const credential=String(body.credential||'');
      if(!credential)return res.status(400).json({ok:false,error:'Google sign-in failed. Please try again.'});
      const gr=await fetch('https://oauth2.googleapis.com/tokeninfo?id_token='+encodeURIComponent(credential));
      const info=await gr.json().catch(()=>({}));
      const issuerOk=['https://accounts.google.com','accounts.google.com'].includes(info.iss);
      if(!gr.ok||info.aud!==clientId||!issuerOk||String(info.email_verified)!=='true'||!info.email)return res.status(401).json({ok:false,error:'Google sign-in could not be verified. Please try again.'});
      const email=String(info.email).trim().toLowerCase();
      const name=String(info.name||email.split('@')[0]).trim().slice(0,120)||'User';
      let rows=await sql`SELECT id,name,username,email FROM ace_users WHERE email=${email} LIMIT 1`;
      if(!rows[0]){
        let base=email.split('@')[0].toLowerCase().replace(/[^a-z0-9_.]/g,'').slice(0,10);if(base.length<3)base=('user'+base).slice(0,10);
        for(let i=0;i<8&&!rows[0];i++){
          const candidate=i===0?base:base+crypto.randomInt(100,99999);
          if(await usernameTaken(sql,candidate))continue;
          try{
            rows=await sql`INSERT INTO ace_users(name,username,email,password_hash) VALUES(${name},${candidate},${email},${hashPassword(crypto.randomBytes(32).toString('hex'))}) RETURNING id,name,username,email`;
          }catch(e){
            if(!(String(e.message).includes('duplicate')||e.code==='23505'))throw e;
            rows=await sql`SELECT id,name,username,email FROM ace_users WHERE email=${email} LIMIT 1`;
          }
        }
        if(!rows[0])return res.status(500).json({ok:false,error:'Could not create your account. Please try again.'});
      }
      await destroySession(sql,req);
      await destroySession(sql,req,'ace_admin_session');
      const token=await createSession(sql,{userId:rows[0].id,role:'user'});
      setSessionCookie(res,token);
      return res.status(200).json({ok:true,user:cleanUser(rows[0])});
    }

    if(action==='login'){
      const email=String(body.email||'').trim().toLowerCase(), password=String(body.password||'');
      const rows=await sql`SELECT id,name,username,email,password_hash FROM ace_users WHERE email=${email} LIMIT 1`;
      if(!rows[0]||!verifyPassword(password,rows[0].password_hash))return res.status(401).json({ok:false,error:'Incorrect email or password.'});
      await destroySession(sql,req);
      await destroySession(sql,req,'ace_admin_session');
      const token=await createSession(sql,{userId:rows[0].id,role:'user'});
      setSessionCookie(res,token);
      return res.status(200).json({ok:true,user:cleanUser(rows[0])});
    }

    const adminSession=await getAdminSession(sql,req);
    if(adminSession?.role!=='admin')return res.status(401).json({ok:false,error:'Administrator authorization required.'});

    if(action==='bootstrap'){
      const data=await getData(sql);
      if(data.questions!==null)return res.status(409).json({ok:false,error:'The shared question bank has already been initialized.'});
      if(!Array.isArray(body.questions))return res.status(400).json({ok:false,error:'No questions supplied.'});
      await putData(sql,'questions',body.questions);
      await putData(sql,'challenges',Array.isArray(body.challenges)?body.challenges:[]);
      return res.status(200).json({ok:true});
    }

    if(action==='saveQuestions'){
      if(!Array.isArray(body.questions))return res.status(400).json({ok:false,error:'Invalid question bank.'});
      await putData(sql,'questions',body.questions);
      return res.status(200).json({ok:true,count:body.questions.length});
    }
    if(action==='saveStudyMaterials'){
      if(!Array.isArray(body.studyMaterials))return res.status(400).json({ok:false,error:'Invalid study materials.'});
      const clean=body.studyMaterials.map(x=>({id:String(x.id||''),academicLevel:String(x.academicLevel||'').trim().slice(0,120),className:String(x.className||'').trim().slice(0,120),subject:String(x.subject||'').trim().slice(0,160),name:String(x.name||'').trim().slice(0,200),url:String(x.url||'').trim().slice(0,2000)}));
      if(clean.some(x=>!x.academicLevel||!x.className||!x.subject||!x.name||!/^https?:\/\//i.test(x.url)))return res.status(400).json({ok:false,error:'Complete all fields and provide a valid http(s) link.'});
      await putData(sql,'studyMaterials',clean);
      return res.status(200).json({ok:true,studyMaterials:clean});
    }
    if(action==='saveChallenges'){
      if(!Array.isArray(body.challenges))return res.status(400).json({ok:false,error:'Invalid challenges.'});
      await putData(sql,'challenges',body.challenges);
      return res.status(200).json({ok:true,count:body.challenges.length});
    }
    return res.status(400).json({ok:false,error:'Unknown action.'});
  }catch(error){
    console.error(error);
    return res.status(500).json({ok:false,error:error.message||'Server error'});
  }
};
