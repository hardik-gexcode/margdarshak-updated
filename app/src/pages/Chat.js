import {createContext, useCallback, useContext, useEffect, useRef, useState} from 'react';
import {Link, useLocation} from 'react-router-dom';
import {ArrowRight, ArrowUp, BookOpen, BarChart3, CreditCard, GraduationCap, Maximize2, MessageCircle, Minimize2, Sparkles, X} from 'lucide-react';
import {useAuth} from '../context/AuthContext';
import AppShell from '../components/AppShell';
import './chat.css';

const Conversation = createContext(null);
const starters = [
  ['Recommend a course for me', BookOpen], ['My progress', BarChart3],
  ['Course fees', CreditCard], ['How do I get a certificate?', GraduationCap],
];

export function ChatProvider({children}) {
  const {user} = useAuth();
  return <Session key={user?.id || 'guest'}>{children}</Session>;
}

function Session({children}) {
  const {api,user,token,updateUser} = useAuth();
  const {pathname,state} = useLocation();
  const [messages,setMessages] = useState([]);
  const [draft,setDraft] = useState('');
  const [busy,setBusy] = useState(false);
  const [open,setOpen] = useState(false);
  const button = useRef(null);
  const courseId = pathname.match(/^\/courses\/(\d+)$/)?.[1];
  const show = user && /^\/(dashboard|courses|analyze|roadmap|market|profile|badges)(\/|$)/.test(pathname);

  useEffect(()=>{
    setOpen(!!state?.showHelp);
    if (pathname==='/chat' && state?.question) setDraft(state.question.slice(0,320));
  },[pathname,state]);

  const close=useCallback(()=>{
    setOpen(false);
    button.current?.focus();
  },[]);
  async function ask(text) {
    const message = text.trim();
    if (busy || !message) return;
    setDraft('');
    setBusy(true);
    setMessages(prev=>[...prev.slice(-38),{question:message}]);
    try {
      const data = await api('/chat',{method:'POST',body:{message,courseId}});
      setMessages(prev=>[...prev,data]);
      if (localStorage.getItem('mg_tok')===token && !user.badges?.includes('first_chat')) {
        const latest=JSON.parse(localStorage.getItem('mg_usr') || 'null');
        if (latest?.id===user.id && data.xp>=latest.xp) updateUser({...latest,xp:data.xp,badges:data.badges});
      }
    } catch (e) {
      setMessages(prev=>[...prev,{reply:e.message || 'Could not reach Margdarshak. Please try again.',suggestions:[message]}]);
    } finally {setBusy(false);}
  }
  return <Conversation.Provider value={{ask,busy,draft,setDraft,messages,courseId,close}}>
    {children}
    {show && <div className="mg-widget">
      {open && <Panel compact/>}
      <button className="mg-launch" aria-label="Margdarshak AI" ref={button} aria-expanded={open}
        aria-controls={open?'mg-assistant':undefined} onClick={()=>open ? close():setOpen(true)}>
        {open?<X size={20}/>:<MessageCircle size={20}/>}<span>Margdarshak AI</span>
      </button>
    </div>}
  </Conversation.Provider>;
}

function Panel({compact=false}) {
  const {ask,busy,draft,setDraft,messages,courseId,close}=useContext(Conversation);
  const field=useRef(null),log=useRef(null);
  const prompts=courseId ? [['What is this course about?',BookOpen],...starters.slice(1)] : starters;
  const last=messages[messages.length-1];
  useEffect(()=>{
    log.current.scrollTop=log.current.scrollHeight;
  },[messages,busy]);
  useEffect(()=>{
    if (compact || window.innerWidth>680) field.current?.focus({preventScroll:true});
    if (!compact) return;
    const escape=e=>{if(e.key==='Escape') close();};
    window.addEventListener('keydown',escape);
    return ()=>window.removeEventListener('keydown',escape);
  },[compact,close]);

  return <section className={'mg-chat'+(compact?' compact':'')} id="mg-assistant"
    aria-label="Margdarshak AI assistant" role={compact?'dialog':'region'}>
    <header>
      <span className="mg-mark"><Sparkles size={20}/></span>
      <div><h1>Margdarshak AI</h1><p>Course and account help</p></div>
      {compact ? <>
        <Link to="/chat" aria-label="Open full chat"><Maximize2 size={17}/></Link>
        <button onClick={close} aria-label="Close chat"><X size={20}/></button>
      </> : <Link to="/dashboard" state={{showHelp:true}} aria-label="Minimize chat" title="Minimize chat"><Minimize2 size={18}/></Link>}
    </header>
    <div ref={log} className="mg-scroll" role="log" aria-label="Conversation" aria-live="polite">
      {!messages.length && <div className="mg-welcome">
        <h2>What can I help you with?</h2>
        <p>Ask about a course, your progress, the all-course pass or a learning plan.</p>
        <div>{prompts.map(([text,Icon])=><button key={text} onClick={()=>ask(text)}><Icon size={18}/>{text}<ArrowRight size={15}/></button>)}</div>
      </div>}
      {messages.map((m,i)=><div key={i} className={m.question?'mg-question':'mg-answer'}>
        {m.question || m.reply}
        {m.links?.map(a=><Link key={a.to} to={a.to} reloadDocument={a.to.startsWith('/verify/')||['/contact','/terms','/refunds','/privacy'].includes(a.to)} onClick={close}>{a.label}<ArrowRight size={14}/></Link>)}
      </div>)}
      {busy && <div role="status" className="mg-thinking">Checking…</div>}
      {!busy && last?.suggestions && <div className="mg-follow">{last.suggestions.map(q=><button key={q} onClick={()=>ask(q)}>{q}</button>)}</div>}
    </div>
    <form onSubmit={e=>{e.preventDefault();ask(draft);}}>
      <input aria-label="Question for your mentor" value={draft} onChange={e=>setDraft(e.target.value)} maxLength={320}
        placeholder="Ask about Margdarshak…" autoComplete="off" ref={field}/>
      <button disabled={busy || !draft.trim()} type="submit" aria-label="Send question"><ArrowUp size={21}/></button>
    </form>
  </section>;
}

export default function Chat() {
  return <AppShell><Panel/></AppShell>;
}
