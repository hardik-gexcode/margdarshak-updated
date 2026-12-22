import AgniAdmin from './AgniAdmin';
import {ReceiptDownload,ReceiptRegister} from '../components/Receipts';
import {useCallback,useEffect,useRef,useState} from 'react';
import {ArrowLeft,ArrowRight,ArrowUpRight,Award,Bell,Check,Clipboard,Compass,Eye,EyeOff,KeyRound,LogOut,MapPin,RefreshCw,Search,ShieldCheck,UsersRound} from 'lucide-react';
import {timeLabel} from '../components/CourseSyllabus';
import './admin.css';

async function request(path,body,signal) {
  const controller=new AbortController();
  const cancel=()=>controller.abort();
  const timer=setTimeout(cancel,20000);
  signal?.addEventListener('abort',cancel);
  try {
    const headers={'Content-Type':'application/json'};
    if(path.endsWith('/reset'))headers['X-Admin-Action']='reset';
    if(path.startsWith('admin/agni/'))headers['X-Admin-Action']='competition';
    if(path.startsWith('admin/payments/'))headers['X-Admin-Action']='review';
    const r=await fetch('/api/'+path,{
      method:body?'POST':'GET',credentials:'same-origin',cache:'no-store',signal:controller.signal,
      ...(body && {headers,body:JSON.stringify(body)})
    });
    const data=await r.json();
    if(!r.ok)throw Object.assign(new Error(data.error||'Request failed.'),{status:r.status});
    return data;
  }catch(err){
    if(err.status)throw err;
    if(controller.signal.aborted)throw new Error('The server took too long. Check your connection and retry.');
    throw new Error('Could not reach Margdarshak. Check your connection and try again.');
  }finally{
    clearTimeout(timer);
    signal?.removeEventListener('abort',cancel);
  }
}
const admin=(path,body,signal)=>request('admin/'+path,body,signal);
function date(value){
  if(!value)return '—';
  const d=new Date(typeof value==='string'&&/^\d{4}-\d\d-\d\d /.test(value)?value.replace(' ','T')+'Z':value);
  return d.toLocaleString('en-IN',{day:'numeric',month:'short',year:'numeric',hour:'numeric',minute:'2-digit',timeZone:'Asia/Kolkata'});
}
const money=new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR'});
const Brand=()=> <a href="/" className="mg-brand"><img src="/assets/margdarshak-brand.png" alt="Margdarshak"/></a>;
const Warning=({error})=>error?<p className="adm-error" role="alert">{error}</p>:null;
function Identity({user}){
  return <span className="adm-person"><span className="adm-avatar">{(user.name||'').trim().slice(0,1).toUpperCase()}</span>
    <span><strong>{user.name}</strong><small>{user.email}</small></span></span>;
}

function Access({children}){
  return <main className="adm adm-access"><div><Brand/>{children}
    <small style={{textAlign:'center',marginTop:12}}>Need help? <a href="/contact" target="_blank" rel="noopener">Contact support</a></small>
  </div></main>;
}

export function ResetPassword(){
  const [token]=useState(()=>window.location.hash.slice(1));
  const [error,setError]=useState(''),[busy,setBusy]=useState(false),[done,setDone]=useState(false);
  useEffect(()=>{window.history.replaceState(window.history.state,'',window.location.pathname);},[]);
  async function change(e){
    e.preventDefault();
    const form=new FormData(e.currentTarget),password=form.get('newPassword');
    if(password!==form.get('confirm'))return setError('Passwords do not match.');
    setBusy(true);
    try{
      await request('auth/reset-password',{token,password});
      localStorage.removeItem('mg_tok');localStorage.removeItem('mg_usr');
      setDone(true);setError('');
    }catch(err){setError(err.message);}finally{setBusy(false);}
  }
  return <Access><h1>{done?'Password updated':'Reset your password'}</h1>
    {done?<><p>Your existing sessions have ended.</p><a href="/auth">Sign in with your new password</a></>:
    <form onSubmit={change}>
      <label>New password<input required type="password" autoComplete="new-password" name="newPassword" minLength={12} maxLength={512} placeholder="At least 12 characters"/></label>
      <label>Confirm password<input required type="password" autoComplete="new-password" name="confirm" minLength={12} maxLength={512}/></label>
      <Warning error={error}/><button className="primary" disabled={busy}>Save password</button>
    </form>}</Access>;
}

function Recovery({id,onError}){
  const [url,setUrl]=useState(''),[busy,setBusy]=useState(false),[copied,setCopied]=useState(false);
  const [error,setError]=useState('');
  const input=useRef(null);
  async function issue(e){
    e.preventDefault();
    const password=e.currentTarget.elements.adminPassword.value;
    e.currentTarget.reset();setBusy(true);setError('');
    try{
      const data=await admin('learners/'+encodeURIComponent(id)+'/reset',{password});
      setUrl(window.location.origin+'/reset-password#'+data.token);
    }catch(err){if(err.status===401)onError(err);else setError(err.message);}
    finally{setBusy(false);}
  }
  async function copy(){
    try{await navigator.clipboard.writeText(url);setCopied(true);}
    catch{input.current.select();setError('Copy the selected link manually.');}
  }
  return <details className="adm-recovery"><summary><KeyRound size={16}/> Password recovery</summary>
    <p>Verify the learner’s identity before sharing a link privately. It expires in 15 minutes, works once and replaces any earlier link.</p>
    {url?<><input ref={input} readOnly aria-label="Reset link" value={url} onClick={e=>e.target.select()}/>
      <button onClick={copy}>{copied?<Check size={16}/>:<Clipboard size={16}/>}{copied?'Copied':'Copy link'}</button>
      <button onClick={()=>{setUrl('');setCopied(false);}}>Hide link</button></>:
    <form onSubmit={issue}><label>Confirm your admin password<input required type="password" name="adminPassword" autoComplete="off"/></label>
      <button disabled={busy}>Create reset link</button></form>}<Warning error={error}/>
  </details>;
}

function Activity({learner='',open,onError}){
  const [events,setEvents]=useState(null),[busy,setBusy]=useState(false);
  const load=useCallback(async (before=0)=>{
    setBusy(true);
    try{
      const page=await admin('activity?learner='+encodeURIComponent(learner)+'&before='+before);
      setEvents(prev=>before?{...page,rows:[...prev.rows,...page.rows]}:page);
    }catch(err){onError(err);}finally{setBusy(false);}
  },[learner,onError]);
  useEffect(()=>{load();},[load]);
  return <section className="adm-panel adm-activity">
    <div className="adm-line"><h2>{learner?'Activity history':'Recent activity'}</h2>
      <button className="plain" onClick={()=>load()} disabled={busy} aria-label="Refresh activity"><RefreshCw size={16}/></button></div>
    <small>Times shown in India Standard Time</small>
    {events?.rows.length?<ol>{events.rows.map(event=><li key={event.id}>
      {!learner&&<button className="plain" onClick={()=>open(event.learner)}>{event.name}</button>}
      <strong>{event.action}</strong>{event.detail&&<p>{event.detail}</p>}<small>{date(event.created_at)}</small>
    </li>)}</ol>:<p className="empty">{busy?'Loading activity…':'New activity will appear here.'}</p>}
    {events?.more&&<button disabled={busy} onClick={()=>load(events.rows.at(-1).id)}>Show earlier activity</button>}
  </section>;
}

function PaymentInbox({login,refresh,onError,onDecided,open}){
  const [tab,setTab]=useState(''),[offset,setOffset]=useState(0),[page,setPage]=useState(null);
  const [decision,setDecision]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const [notice,setNotice]=useState(''),[unread,setUnread]=useState(false);
  useEffect(()=>{
    let active=true,running=false;
    async function load(){
      if(running||document.hidden)return;
      running=true;
      try{
        const data=await admin('payments?'+(tab?'history='+(tab==='history')+'&offset='+offset:'summary=true'));
        if(!active)return;
        if(offset&&data.rows?.length===0){setOffset(Math.max(offset-20,0));return;}
        setPage(data);
        const key='mg_payments_'+data.mode+'_'+login;
        let seen=0;
        try {
          seen=Number(localStorage.getItem(key)||0);
          if(tab&&data.newest)localStorage.setItem(key,String(data.newest));
        }catch{ /* Keep the queue usable when the browser disables site storage. */ }
        setUnread(!tab&&data.newest>seen);
      }catch(e){
        if(active){if(e.status===401)onError(e);else setError('Unable to refresh payment requests. Try Refresh.');}
      }finally{running=false;}
    }
    load();
    const timer=setInterval(load,20000);
    window.addEventListener('focus',load);
    document.addEventListener('visibilitychange',load);
    return ()=>{active=false;clearInterval(timer);window.removeEventListener('focus',load);document.removeEventListener('visibilitychange',load);};
  },[login,offset,tab,refresh,onError]);
  function change(next,start=0){
    setTab(next);setOffset(start);setDecision(null);setNotice('');setError('');
    setPage(prev=>prev&&{...prev,rows:null});
  }
  async function decide(e){
    e.preventDefault();
    const reason=new FormData(e.currentTarget).get('reason');
    setBusy(true);setError('');setNotice('');
    try{
      const result=await admin('payments/'+encodeURIComponent(decision.id),{decision:decision.action,reason});
      setNotice(decision.action==='approve'?<>Approved. The learner can now enroll.
        {result.receipt&&<ReceiptDownload number={result.receipt} office/>}</>:'Declined. The learner can see your reason.');
      setPage(prev=>({...prev,rows:prev.rows.filter(o=>o.order_id!==decision.id)}));
      setDecision(null);onDecided();
    }catch(err){
      if(err.status===401)onError(err);
      else {setError(err.message);if(err.status===409){setDecision(null);onDecided();}}
    }finally{setBusy(false);}
  }
  return <section className="adm-panel adm-inbox" aria-label="Coordinator payment requests">
    <div className="adm-line">
      <div><h2><Bell size={19}/>Payment requests {page?.mode==='test'?'· Test':''}</h2>
        <span role="status">{unread?'New coordinator payment request · ':''}{page?page.total+' awaiting approval':'Checking requests…'}</span>
      </div>
      <button disabled={busy} aria-expanded={!!tab} className={page?.total&&!tab?'primary':''}
        onClick={()=>change(tab?'':page?.total?'queue':'history')}>{tab?'Close':'Review payments'}</button>
    </div>
    <Warning error={error}/>
    {tab&&<>
      <div className="adm-actions">{[['queue','Pending'],['history','History']].map(([key,title])=>
        <button key={key} disabled={busy} aria-pressed={tab===key} onClick={()=>{if(tab!==key)change(key);}}>{title}</button>)}</div>
      {notice&&<div role="status">{notice}</div>}
      {!page?.rows?<p>Loading…</p>:!page.rows.length?<p className="empty">{tab==='queue'?'No requests awaiting approval.':'No decisions yet.'}</p>:
        page.rows.map(o=><article key={o.order_id}>
          <div className="adm-line"><button className="plain" onClick={()=>{change('');open(o.learner);}}><Identity user={o}/></button>
            <strong>{money.format(o.amount/100)}</strong></div>
          <strong>{o.title}</strong>{o.coupon&&<span> · {o.coupon}</span>}
          <p>Coordinator · {o.coordinator}{o.reference?' · '+o.reference:''}</p>
          <small>Submitted {date(o.created_at)} IST</small>
          {tab==='history'?<><p>{o.status==='paid'?'Approved':'Declined'} by {o.reviewed_by} · {date(o.reviewed_at)} IST {o.reason&&' · '+o.reason}</p>
            {o.receipt&&<ReceiptDownload number={o.receipt} office/>}</>:
          decision?.id===o.order_id?<form onSubmit={decide}>
            {decision.action==='approve'?<p>Confirm you verified {money.format(o.amount/100)} with {o.coordinator}. This grants access immediately.</p>:
            <label>Reason shown to the learner<input required name="reason" maxLength={180} pattern=".*\S.*"/></label>}
            <div className="adm-actions"><button className="primary" disabled={busy}>{decision.action==='approve'?'Confirm approval':'Send decision'}</button>
              <button type="button" disabled={busy} onClick={()=>setDecision(null)}>Cancel</button></div>
          </form>:<div className="adm-actions">
            {['approve','reject'].map(action=><button key={action} className={action==='approve'?'primary':''} disabled={busy}
              onClick={()=>{setDecision({id:o.order_id,action});setNotice('');setError('');}}>{action==='approve'?'Approve':'Decline'}</button>)}
          </div>}
        </article>)}
      {(page?.more||offset>0)&&<div className="adm-actions">
        <button disabled={busy||!offset} onClick={()=>change(tab,offset-20)}>Previous</button>
        <button disabled={busy||!page?.more} onClick={()=>change(tab,offset+20)}>Next</button>
      </div>}
    </>}
  </section>;
}

function Directory({open,onError}){
  const [search,setSearch]=useState(''),[offset,setOffset]=useState(0),[page,setPage]=useState(null);
  useEffect(()=>{
    let active=true;
    setPage(null);
    const timer=setTimeout(()=>admin('learners?offset='+offset+'&q='+encodeURIComponent(search))
      .then(data=>{if(active)setPage(data);}).catch(err=>{if(active)onError(err);}),search?240:0);
    return ()=>{active=false;clearTimeout(timer);};
  },[search,offset,onError]);
  return <section className="adm-panel adm-directory">
    <h2>Registered learners</h2>
    <label className="adm-search"><Search size={17}/><input aria-label="Search learners" type="search" value={search} placeholder="Search name, email, city or ID" onChange={e=>{setSearch(e.target.value);setOffset(0);}}/></label>
    <div className="adm-row adm-labels"><span>Learner</span><span>Courses</span><span>Last activity · IST</span><span/></div>
    {page?.rows.length?page.rows.map(u=><button key={u.id} className="adm-row" onClick={()=>open(u.id)}>
      <Identity user={u}/><span>{u.courses}</span><small>{date(u.lastActivity)}</small><ArrowUpRight size={16}/></button>):
      <p className="empty">{page?(search?'No learners match this search.':'No learners registered yet.'):'Loading learners…'}</p>}
    {(offset>0||page?.more)&&<div className="adm-line adm-pages">
      <button disabled={!offset||!page} onClick={()=>setOffset(offset-page.pageSize)}>Previous</button>
      <small>{page?'Page '+(offset/page.pageSize+1):''}</small>
      <button disabled={!page?.more} onClick={()=>setOffset(offset+page.pageSize)}>Next</button></div>}
  </section>;
}

function Learner({id,onError}){
  const [record,setRecord]=useState(null);
  useEffect(()=>{
    let active=true;
    admin('learners/'+encodeURIComponent(id)).then(d=>{if(active)setRecord(d);}).catch(err=>{if(active)onError(err);});
    return ()=>{active=false;};
  },[id,onError]);
  if(!record)return <p>Loading learner…</p>;
  const {profile:u,orders,courses}=record;
  return <div className="adm-columns"><div className="adm-stack">
    <section className="adm-panel adm-profile">
      <Identity user={u}/>
      <dl>{[
        ['Learner ID',u.learnerId],['Account ID',u.id],['Joined · IST',date(u.created_at)],['City',u.city],['Background',u.background],['Career goal',u.goal],
        ['Progress',u.xp+' XP · Level '+u.level],['Badges',u.badges.map(b=>b.replaceAll('_',' ')).join(', ')],
        ['Skill scan',u.scanned?'Completed':'Pending'],['Roadmap',u.planned?'Generated':'Pending'],['Signed-in sessions',u.sessions]
      ].map(([key,value])=><div key={key}><dt>{key}</dt><dd>{value||value===0?value:'—'}</dd></div>)}</dl>
      <Recovery id={id} onError={onError}/>
    </section>
    <section className="adm-panel"><h2>Courses and certificates</h2>
      {!courses.length&&<p className="empty">No enrollments yet.</p>}
      {courses.map((c,i)=><article key={i}><strong>{c.title}</strong>
        {c.count&&<><progress max={c.total} value={c.credited}/>
        <p>{timeLabel(c.credited)} of {timeLabel(c.total)} completed · {c.ended}/{c.count} lectures finished</p>
        <p>Recorded playback · {timeLabel(c.watched)}</p>
        <p>{c.submitted}/{c.count} checkpoints · {c.correct}/{c.questions} total points</p></>}
        {c.started&&<small>Enrolled {date(c.started)}</small>}
        {c.certificate&&<a href={'/verify/'+c.certificate} target="_blank" rel="noreferrer">Certificate issued {date(c.issued)} ↗</a>}
      </article>)}
    </section>
    <section className="adm-panel"><h2>Payments</h2>
      {!orders.length&&<p className="empty">No orders yet.</p>}
      {orders.map(o=><article key={o.order_id}><div className="adm-line"><strong>{o.product}</strong><b>{money.format(o.amount/100)}</b></div>
        <p>{o.mode==='test'?'Test · ':''}{o.status==='review'?'Awaiting approval':o.status} · {o.channel==='gateway_qr'?'UPI QR':o.channel}{o.reviewed_by?' · '+o.reviewed_by:''}{o.coupon?' · '+o.coupon:''}</p><small>{date(o.created_at)} · {o.order_id}</small>
        {o.receipt&&<ReceiptDownload number={o.receipt} office/>}</article>)}
    </section>
  </div><Activity learner={id} onError={onError}/></div>;
}

export default function District(){
  const [data,setData]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const [learner,setLearner]=useState(''),[refresh,setRefresh]=useState(0);
  const handleError=useCallback(err=>{
    if(err.status===401){setData(null);setLearner('');}
    setError(err.message);
  },[]);
  const pendingCheck=useRef(null);
  const [showPassword,setShowPassword]=useState(false);
  useEffect(()=>{
    // A slow session lookup must never block sign-in or overwrite a newer session.
    const check=new AbortController();
    pendingCheck.current=check;
    admin('overview',undefined,check.signal)
      .then(d=>{if(!check.signal.aborted)setData(d);})
      .catch(e=>{if(!check.signal.aborted&&(e.status!==401||refresh>0))handleError(e);});
    return ()=>check.abort();
  },[handleError,refresh]);
  async function submit(e){
    e.preventDefault();
    if(busy)return;
    pendingCheck.current?.abort();
    const form=new FormData(e.currentTarget);
    setBusy(true);setShowPassword(false);setError('');
    let signedIn=false;
    try{
      await admin('login',{login:form.get('login'),password:form.get('password')});
      signedIn=true;
      setData(await admin('overview'));
    }catch(err){
      if(signedIn&&err.status===401)setError('Your browser did not keep the admin session. Allow cookies for this site and sign in again.');
      else handleError(err);
    }finally{setBusy(false);}
  }
  async function logout(){
    pendingCheck.current?.abort();
    try{await admin('logout',{});setData(null);setLearner('');setError('');}
    catch(err){handleError(err);}
  }
  function open(id){
    setError('');setLearner(id);window.scrollTo({top:0,behavior:'instant'});
  }
  if(!data)return <Access><div className="adm-kicker"><ShieldCheck size={17}/> Staff access</div>
    <h1>Admin sign-in</h1>
    <form onSubmit={submit}>
      <label>Admin login ID<input name="login" required autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder="Your staff ID"/></label>
      <div className="adm-secret">
        <label htmlFor="staff-password">Password</label>
        <input id="staff-password" name="password" required type={showPassword?'text':'password'} autoComplete="current-password" spellCheck={false} autoCapitalize="none" autoCorrect="off"/>
        <button type="button" aria-label={showPassword?'Hide password':'Show password'} onClick={()=>setShowPassword(v=>!v)}>
          {showPassword?<EyeOff size={18}/>:<Eye size={18}/>}
        </button>
      </div>
      <Warning error={error}/><button disabled={busy} className="primary">{busy?'Signing in…':'Sign in'} <ArrowRight size={17}/></button>
    </form><a href="/auth">Learner sign-in</a></Access>;
  const totals=[['Learners',data.totalLearners,UsersRound],['Skill scans',data.scansCompleted,Search],['Roadmaps',data.roadmapsCreated,Compass],
    ['Certificates',data.certificates,Award],['Cities',data.activeCities,MapPin]];
  return <main className="adm"><header><div className="adm-wrap adm-line"><Brand/>
    <div className="adm-line"><span className="adm-login"><ShieldCheck size={16}/>{data.login}</span>
      <button onClick={logout}><LogOut size={15}/>Sign out</button></div></div></header>
    <div className="adm-wrap adm-main">
      <div className="adm-line adm-title"><div>
        {learner?<button className="plain" onClick={()=>open('')}><ArrowLeft size={16}/>All learners</button>:<div className="adm-kicker">Administration</div>}
        <h1>{learner?'Learner details':'Learner overview'}</h1></div>
        <button onClick={()=>{setError('');setRefresh(r=>r+1);}}><RefreshCw size={15}/>Refresh</button>
      </div>
      <Warning error={error}/>
      {!learner&&<AgniAdmin api={admin} onError={handleError}/>}
      <PaymentInbox key={data.login} login={data.login} refresh={refresh} onError={handleError} onDecided={()=>setRefresh(r=>r+1)} open={open}/>
      {!learner&&<ReceiptRegister admin={admin} refresh={refresh} onError={handleError}/>}
      {learner?<Learner key={learner+refresh} id={learner} onError={handleError}/>:<>
        <section className="adm-totals">{totals.map(([name,value,Icon])=><article key={name}>
          <span><Icon size={17}/>{name}</span><b>{value}</b></article>)}</section>
        <div className="adm-columns" key={refresh}>
          <div className="adm-stack"><Directory open={open} onError={handleError}/>
            {data.topGoals.length>0&&<section className="adm-panel"><h2>Top learner goals</h2>
              {data.topGoals.map(g=><article className="adm-line" key={g.goal}>{g.goal}<strong>{g.learners}</strong></article>)}</section>}
          </div><Activity open={open} onError={handleError}/>
        </div></>}
    </div>
  </main>;
}
