import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { AdminEntry } from './admin/AdminEntry';
import { App } from './app/App';
import './styles/index.css';

const root = document.getElementById('root');
if (!root) throw new Error('Root element not found');

const isAdmin = /^\/admin(\/|$)/.test(window.location.pathname);

createRoot(root).render(<StrictMode>{isAdmin ? <AdminEntry /> : <App />}</StrictMode>);
