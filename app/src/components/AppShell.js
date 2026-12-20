import SiteFooter from './SiteFooter';
import{useEffect,useState}from'react';import{useNavigate,useLocation}from'react-router-dom';
import{useAuth}from'../context/AuthContext';
import{LayoutDashboard,Zap,Map,TrendingUp,MessageSquare,Award,LogOut,User,Sun,Moon,BookOpen,Flame,Trophy,Menu,X}from'lucide-react';
const NAV=[{path:'/dashboard',icon:LayoutDashboard,label:'Overview',color:'#111111'},{path:'/courses',icon:BookOpen,label:'Explore Courses',color:'#268271'},{path:'/agni-lab',icon:Flame,label:'Agni Lab',color:'#ed5a23'},{path:'/agni-meter',icon:Trophy,label:'Agni Meter',color:'#ed5a23'},{path:'/analyze',icon:Zap,label:'AI Skill Scan',color:'#111111'},{path:'/roadmap',icon:Map,label:'Roadmap Generator',color:'#111111'},{path:'/market',icon:TrendingUp,label:'Market Intel',color:'#111111'},{path:'/chat',icon:MessageSquare,label:'Margdarshak AI',color:'#111111'},{path:'/badges',icon:Award,label:'Achievements',color:'#111111'}];

export default function AppShell({children}){
  const{user,logout}=useAuth();const navigate=useNavigate();const{pathname}=useLocation();const[dark,setDark]=useState(()=>document.documentElement.dataset.theme==='dark');
  useEffect(()=>{document.documentElement.dataset.theme=dark?'dark':'light';try{localStorage.setItem('mg_theme',dark?'dark':'light');}catch{/* Theme changes still apply to this tab. */}},[dark]);
  const [menu,setMenu]=useState(false);
  useEffect(()=>{setMenu(false);},[pathname]);
  const xp=user?.xp||0;const level=Math.floor(xp/100)+1;const pct=xp%100;const init=(user?.name||'U')[0].toUpperCase();
  return<div style={{minHeight:'100vh',background:'var(--cream)'}}>
    <nav className="nav">
      <button className="mg-menu" aria-label="Toggle navigation" aria-expanded={menu} onClick={()=>setMenu(!menu)}>{menu?<X/>:<Menu/>}</button>
      <a className="nav-logo mg-brand" href="/dashboard"><img alt="Margdarshak" src="/assets/margdarshak-brand.png"/></a>
      <div style={{display:'flex',alignItems:'center',gap:12}}>
        <button className="theme-toggle" onClick={()=>setDark(v=>!v)} title={dark?'Use light mode':'Use dark mode'}>{dark?<Sun size={15}/>:<Moon size={15}/>}</button>
        <span className="apple-xp">✦ {xp} XP</span>
        {user?.avatar?<div onClick={()=>navigate('/profile')} style={{width:34,height:34,borderRadius:'50%',overflow:'hidden',cursor:'pointer',border:'2px solid var(--teal)',flexShrink:0}}><img src={user.avatar} alt="" style={{width:'100%',height:'100%',objectFit:'cover'}}/></div>:<div className="ava ava-sm" onClick={()=>navigate('/profile')} style={{cursor:'pointer',width:34,height:34,fontSize:13}}>{init}</div>}
      </div>
    </nav>
    <div className="app-shell">
      {menu&&<button aria-label="Close navigation" className="mg-backdrop" onClick={()=>setMenu(false)}/>}
      <aside className={menu?"sidebar mg-open":"sidebar"}>
        <div className="ss">Main</div>
        {NAV.map(n=><button key={n.path} className={'si '+((pathname===n.path||pathname.startsWith(n.path+'/'))?'active':'')} onClick={()=>{setMenu(false);navigate(n.path);}}><div className="si-icon" style={{background:(pathname===n.path||pathname.startsWith(n.path+'/'))?n.color+'12':'transparent'}}><n.icon size={16} color={(pathname===n.path||pathname.startsWith(n.path+'/'))?n.color:'var(--muted)'}/></div>{n.label}</button>)}
        <div className="ss">Account</div>
        <button className={'si '+(pathname==='/profile'?'active':'')} onClick={()=>navigate('/profile')}><div className="si-icon"><User size={16} color={pathname==='/profile'?'var(--teal)':'var(--muted)'}/></div>Profile</button>
        <button className="si" onClick={logout} style={{color:'var(--muted2)'}}><div className="si-icon"><LogOut size={16} color="var(--muted2)"/></div>Sign Out</button>
        <div style={{marginTop:'auto',padding:14,background:'var(--cream2)',borderRadius:14,border:'1px solid var(--border)'}}>
          <div style={{display:'flex',justifyContent:'space-between',marginBottom:7,fontSize:12}}><span style={{color:'var(--muted)',fontWeight:700}}>Level {level}</span><span style={{color:'var(--teal)',fontWeight:900}}>{xp} XP</span></div>
          <div className="xp-track"><div className="xp-fill" style={{width:pct+'%'}}/></div>
          <div style={{fontSize:11,color:'var(--muted2)',marginTop:5}}>{100-pct} XP to Level {level+1}</div>
        </div>
      </aside>
      <main className="main">{children}</main>
    </div>
    <SiteFooter/>
  </div>;
}
