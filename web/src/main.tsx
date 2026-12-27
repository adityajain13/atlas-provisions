import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App';
import { installMotion } from './components/motion';
import './index.css';

installMotion();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter basename="/provisions">
      <App />
    </BrowserRouter>
  </StrictMode>,
);
