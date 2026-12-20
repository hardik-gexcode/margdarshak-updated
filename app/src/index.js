import React from 'react';
import ReactDOM from 'react-dom/client';
import './index.css';
import App from './App';
import District from './pages/District';

class AppBoundary extends React.Component {
  state={failed:false};
  static getDerivedStateFromError(){return {failed:true};}
  render(){
    if(!this.state.failed)return this.props.children;
    if(!this.props.staff)return <main className="adm adm-access"><div>
      <h1>Margdarshak</h1>
      <p role="alert">We couldn’t display this page. Check your connection and try again.</p>
      <a href={window.location.href}>Reload this page</a>
      <a href="/dashboard">Go to dashboard</a>
      <a href="/?auth=login">Sign in again</a>
      <a href="/contact">Contact support</a>
    </div></main>;
    return <main className="adm adm-access"><div>
      <h1>Staff access</h1>
      <p role="alert">The dashboard could not display this page.</p>
      <a href="/admin?refresh=1">Reload admin page</a>
    </div></main>;
  }
}

// Staff sessions use an HttpOnly cookie. Never load learner data, themes
// or the chat provider to display the staff sign-in form.
const staff=/^\/admin(?:\.html)?\/?$/i.test(window.location.pathname);
if(!staff){
  try{document.documentElement.dataset.theme=localStorage.getItem('mg_theme')==='dark'?'dark':'light';}
  catch{document.documentElement.dataset.theme='light';}
}
ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode><AppBoundary staff={staff}>{staff?<District/>:<App/>}</AppBoundary></React.StrictMode>
);
