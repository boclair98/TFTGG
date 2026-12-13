import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './styles.css';
import './starlight.css';
import './components/opening.css';

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
