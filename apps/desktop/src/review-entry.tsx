import { createRoot } from 'react-dom/client';
import './styles.css';
import { ReviewView } from './components/ReviewView';
import { RiotNotice } from './components/Brand';

createRoot(document.getElementById('root')!).render(<><ReviewView/><RiotNotice/></>);
