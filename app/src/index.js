import React from 'react';
import ReactDOM from 'react-dom/client';
import './index.css';
import App from './App';
import District from './pages/District';

class StaffBoundary extends React.Component {
  state={failed:false};
  static getDerivedStateFromError(){return {failed:true};}
  render(){
    if(!this.state.failed)return this.props.children;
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
if(!staff)document.documentElement.dataset.theme = localStorage.getItem('mg_theme')==='dark' ? 'dark' : 'light';
ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>{staff?<StaffBoundary><District/></StaffBoundary>:<App/>}</React.StrictMode>
);
