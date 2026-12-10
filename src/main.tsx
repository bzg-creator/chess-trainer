import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import '@fontsource-variable/inter';
import '@fontsource-variable/cormorant-garamond';
import './styles.css';
import { RequireUser } from './components/Shell.tsx';
import { AuthProvider } from './lib/auth.tsx';
import Auth from './pages/Auth.tsx';
import Friends from './pages/Friends.tsx';
import Home from './pages/Home.tsx';
import Learn from './pages/Learn.tsx';
import Messages from './pages/Messages.tsx';
import Profile from './pages/Profile.tsx';
import Puzzle from './pages/Puzzle.tsx';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <AuthProvider>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/learn" element={<Learn />} />
          <Route path="/learn/:slug" element={<Learn />} />
          <Route path="/puzzle" element={<Puzzle />} />
          <Route path="/login" element={<Auth mode="login" />} />
          <Route path="/register" element={<Auth mode="register" />} />
          <Route path="/profile" element={<RequireUser><Profile /></RequireUser>} />
          <Route path="/friends" element={<RequireUser><Friends /></RequireUser>} />
          <Route path="/messages" element={<RequireUser><Messages /></RequireUser>} />
          <Route path="/messages/:publicId" element={<RequireUser><Messages /></RequireUser>} />
          <Route path="*" element={<Home />} />
        </Routes>
      </AuthProvider>
    </BrowserRouter>
  </StrictMode>,
);
