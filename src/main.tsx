import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/noto-sans-sc';
import '@fontsource-variable/noto-serif-sc';
import '@fontsource-variable/jetbrains-mono';
import '@fontsource-variable/space-grotesk';
import 'katex/dist/katex.min.css';
import './styles/base.css';
import './styles/chapter.css';
import './styles/lab-base.css';
import './styles/labs-a.css';
import './styles/labs-b.css';
import './styles/labs-c.css';
import './styles/ai.css';
import App from './App';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
