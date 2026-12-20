import { createContext, useContext, useState, useEffect, useCallback } from 'react';

const C = createContext(null);

function profile(data) {
  if(!data || typeof data!=='object' || !data.id || Array.isArray(data))return null;
  const text=value=>typeof value==='string'?value:'';
  const scan=data.skillAnalysis;
  // Older saved scans may contain a structured insight. Never pass it into JSX as a child.
  const skillAnalysis=scan && typeof scan==='object' && !Array.isArray(scan)
    ? {...scan,marketInsight:text(scan.marketInsight)||text(scan.marketInsight?.summary)} : null;
  return {...data, name:text(data.name).trim()||'Learner', goal:text(data.goal),
    avatar:text(data.avatar), xp:Number.isFinite(Number(data.xp))?Number(data.xp):0,
    badges:Array.isArray(data.badges)?data.badges:[],skillAnalysis};
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [token, setToken] = useState(null);
  const [ready, setReady] = useState(false);
  const [sessionError,setSessionError]=useState('');

  useEffect(() => {
    let t,cached;
    try{
      t=localStorage.getItem('mg_tok');
      cached=localStorage.getItem('mg_usr');
    }catch{
      setSessionError('Allow site storage for Margdarshak in this browser, then sign in again.');
      setReady(true);
      return;
    }
    if(!t){setReady(true);return;}
    let saved;
    try{saved=profile(JSON.parse(cached));}catch{/* Recover a partial write using the saved session. */}
    if(saved){
      setToken(t);setUser(saved);setReady(true);
    }
    const controller=new AbortController();
    let active=true;
    const timer=setTimeout(()=>controller.abort(),12000);
    async function restore(){
      try{
        const r=await fetch('/api/me',{headers:{Authorization:'Bearer '+t},cache:'no-store',signal:controller.signal});
        if(!active || localStorage.getItem('mg_tok')!==t)return;
        if(r.status===401){
          localStorage.removeItem('mg_tok');localStorage.removeItem('mg_usr');setUser(null);setToken(null);return;
        }
        if(!r.ok)throw new Error();
        const recovered=profile(await r.json());
        if(!active || localStorage.getItem('mg_tok')!==t)return;
        if(!recovered)throw new Error();
        setToken(t);setUser(recovered);
        try{localStorage.setItem('mg_usr',JSON.stringify(recovered));}catch{/* Use the in-memory profile. */}
      }catch{
        if(active&&!saved)setSessionError('We couldn’t load your profile. Check your connection and try again.');
      }finally{
        clearTimeout(timer);
        if(active)setReady(true);
      }
    }
    restore();
    return ()=>{active=false;clearTimeout(timer);controller.abort();};
  }, []);

  const login = (t, u) => {
    setToken(t);
    setUser(profile(u));
    localStorage.setItem('mg_tok', t);
    localStorage.setItem('mg_usr', JSON.stringify(u));
  };

  const logout = async () => {
    const t = localStorage.getItem('mg_tok');
    if (t) {
      try {
        await fetch('/api/auth/logout', {
          method: 'POST',
          headers: { 'Authorization': 'Bearer ' + t }
        });
      } catch {}
    }
    setToken(null);
    setUser(null);
    localStorage.removeItem('mg_tok');
    localStorage.removeItem('mg_usr');
  };

  const updateUser = u => {
    setUser(profile(u));
    localStorage.setItem('mg_usr', JSON.stringify(u));
  };

  // FIX: always read token from localStorage so it's available even on refresh
  const api = useCallback(async (p, o = {}) => {
    let tok;
    try { tok = localStorage.getItem('mg_tok'); }
    catch {
      // Public listings must still load in browsers that block storage.
      if (p !== '/agni/events' && !/^\/catalog(?:\/|$)/.test(p)) {
        throw new Error('Allow site storage and sign in again.');
      }
    }
    // Only bound page reads. Never retry a submission or interrupt a payment.
    const pageRead = (!o.method || o.method === 'GET') && !o.signal && !p.startsWith('/payments/');
    const controller = pageRead ? new AbortController() : null;
    const timer = controller && setTimeout(() => controller.abort(), 15000);
    try {
      const r = await fetch('/api' + p, {
        ...o,
        signal: controller?.signal || o.signal,
        headers: {
          'Content-Type': 'application/json',
          ...(tok ? {'Authorization':'Bearer '+tok} : {}),
          ...o.headers,
        },
        body: o.body ? JSON.stringify(o.body) : undefined,
      });
      if (r.status === 401 && tok && localStorage.getItem('mg_tok') === tok) {
        localStorage.removeItem('mg_tok');
        localStorage.removeItem('mg_usr');
        setToken(null);
        setUser(null);
      }
      const d = await r.json();
      if (!r.ok) throw new Error(d?.error || 'Request failed');
      return d;
    } catch (error) {
      if (controller?.signal.aborted) throw new Error('Loading took too long. Check your connection and try again.');
      if (pageRead && (error instanceof TypeError || error instanceof SyntaxError)) {
        throw new Error('Couldn’t load this information. Check your connection and try again.');
      }
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }, []);

  return (
    <C.Provider value={{ user, token, ready, sessionError, login, logout, updateUser, api }}>
      {children}
    </C.Provider>
  );
}

export const useAuth = () => useContext(C);
