import React from 'react';
import ReactDOM from 'react-dom/client';
import './index.css';
import App from './App';
document.documentElement.dataset.theme = localStorage.getItem('mg_theme')==='dark' ? 'dark' : 'light';
ReactDOM.createRoot(document.getElementById('root')).render(<React.StrictMode><App/></React.StrictMode>);
