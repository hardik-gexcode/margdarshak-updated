import {AgniLab,AgniMeter} from './pages/Agni';
import{BrowserRouter,Routes,Route,Navigate,useLocation}from'react-router-dom';
import{Toaster}from'react-hot-toast';
import{AuthProvider,useAuth}from'./context/AuthContext';
import Auth from'./pages/Auth';
import Dashboard from'./pages/Dashboard';
import Analyze from'./pages/Analyze';
import Roadmap from'./pages/Roadmap';
import Market from'./pages/Market';
import Chat,{ChatProvider} from'./pages/Chat';
import Badges from'./pages/Badges';
import Profile from'./pages/Profile';
import District,{ResetPassword} from'./pages/District';
import Courses from './pages/Courses';
const TS={background:'#fff',color:'#141210',border:'1px solid #D8D0C4',fontFamily:'Cabinet Grotesk,system-ui,sans-serif',fontSize:'14px',fontWeight:'700',borderRadius:'12px',boxShadow:'0 4px 20px rgba(0,0,0,0.08)'};
function Guard({children}){
  const {pathname}=useLocation();
  const {user,ready,sessionError}=useAuth();
  if(!ready)return <main className="adm adm-access"><div role="status">Loading your profile…</div></main>;
  if(sessionError)return <main className="adm adm-access"><div>
    <h1>Your dashboard</h1>
    <p role="alert">{sessionError}</p>
    <a href={window.location.href}>Try again</a>
    <a href="/?auth=login">Sign in again</a>
    <a href="/contact">Contact support</a>
  </div></main>;
  const resume=pathname.startsWith('/courses')||['/chat','/analyze','/roadmap','/market','/agni-meter'].includes(pathname);
  return user?children:<Navigate to={resume?'/auth?next='+encodeURIComponent(pathname):'/auth'} replace/>;
}
function AppRoutes(){
  const {user,ready}=useAuth();
  return <Routes>
    <Route path="/" element={<Navigate to="/dashboard" replace/>}/>
    <Route path="/learner.html" element={<Navigate to="/dashboard" replace/>}/>
    <Route path="/auth" element={!ready?<p role="status">Checking your session…</p>:user?<Navigate to="/dashboard" replace/>:<Auth/>}/>
    <Route path="/dashboard" element={<Guard><Dashboard/></Guard>}/>
    <Route path="/agni-lab" element={<AgniLab/>}/>
    <Route path="/agni-meter" element={<Guard><AgniMeter/></Guard>}/>
    <Route path="/courses" element={<Courses/>}/>
    <Route path="/courses/:courseId" element={<Courses/>}/>
    <Route path="/reset-password" element={<ResetPassword/>}/>
    <Route path="/admin" element={<District/>}/>
    <Route path="/district" element={<Navigate to="/admin" replace/>}/>
    <Route path="/analyze" element={<Guard><Analyze/></Guard>}/>
    <Route path="/roadmap" element={<Guard><Roadmap/></Guard>}/>
    <Route path="/market" element={<Guard><Market/></Guard>}/>
    <Route path="/chat" element={<Guard><Chat/></Guard>}/>
    <Route path="/badges" element={<Guard><Badges/></Guard>}/>
    <Route path="/profile" element={<Guard><Profile/></Guard>}/>
    <Route path="*" element={<main className="adm adm-access"><div>
      <h1>Page not found</h1><a href="/">Return home</a><a href="/courses">Explore courses</a>
    </div></main>}/>
  </Routes>;
}
export default function App(){return<BrowserRouter><AuthProvider><ChatProvider><AppRoutes/></ChatProvider><Toaster position="top-right" toastOptions={{style:TS,success:{iconTheme:{primary:'#2B9E96',secondary:'#fff'}},error:{iconTheme:{primary:'#E8601A',secondary:'#fff'}}}}/></AuthProvider></BrowserRouter>;}
