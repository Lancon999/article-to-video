import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.jsx';
import {AppErrorBoundary} from './components/AppErrorBoundary.jsx';
import './styles.css';
import './audio.css';
import './image-editor.css';
import './rebuild.css';
import './v2.css';
import './quality.css';
import './v4.css';

createRoot(document.getElementById('root')).render(<StrictMode><AppErrorBoundary><App /></AppErrorBoundary></StrictMode>);
