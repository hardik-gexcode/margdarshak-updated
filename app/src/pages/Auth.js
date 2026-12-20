import{useEffect}from'react';import{useSearchParams}from'react-router-dom';
// The real login/signup experience now lives on the landing page as a modal
// (paper-roll video that resolves into the sign-in card). This route just
// forwards old/direct links to it so every entry point stays consistent.
export default function Auth(){
  const[p]=useSearchParams();
  useEffect(()=>{
    const mode=p.get('s')==='1'?'signup':'login';
    const next=p.get('next')||'';
    window.location.replace('/?auth='+mode+(/^\/courses(?:\/[a-z0-9-]+)?$/.test(next)||['/chat','/analyze','/roadmap','/market','/agni-lab','/agni-meter'].includes(next)?'&next='+encodeURIComponent(next):''));
  },[p]);
  return<div style={{minHeight:'100vh',display:'flex',alignItems:'center',justifyContent:'center',background:'var(--cream)',color:'var(--muted)',fontSize:14}}>Redirecting…</div>;
}
