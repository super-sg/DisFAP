import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { AiChatPage } from './AiChatPage.js';
import './ai.css';

const container = document.getElementById('root');
if (!container) throw new Error('DisFAP AI: #root element not found');

createRoot(container).render(
  <StrictMode>
    <AiChatPage />
  </StrictMode>,
);
