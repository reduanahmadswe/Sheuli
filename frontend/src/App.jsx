import { useEffect } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { useAssistantName } from './lib/identity.js';
import Layout from './components/Layout.jsx';
import useAuth from './hooks/useAuth.js';
import Login from './pages/Login.jsx';
import Overview from './pages/Overview.jsx';
import LiveMessages from './pages/LiveMessages.jsx';
import Contacts from './pages/Contacts.jsx';
import Settings from './pages/Settings.jsx';
import Logs from './pages/Logs.jsx';
import Profile from './pages/Profile.jsx';
import Admin from './pages/Admin.jsx';
import Landing from './pages/Landing.jsx';

function LoadingScreen() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-page text-muted">
      <p className="animate-pulse">Loading…</p>
    </div>
  );
}

function ProtectedRoute({ children }) {
  const { authenticated, checking } = useAuth();

  if (checking || authenticated === null) return <LoadingScreen />;
  if (!authenticated) return <Navigate to="/login" replace />;

  return <Layout>{children}</Layout>;
}

// Visitors see the landing page; logged-in users get their dashboard.
function HomeRoute() {
  const { authenticated, checking } = useAuth();
  if (checking || authenticated === null) return <LoadingScreen />;
  if (!authenticated) return <Landing />;
  return (
    <Layout>
      <Overview />
    </Layout>
  );
}

export default function App() {
  const assistant = useAssistantName();
  useEffect(() => {
    document.title = `${assistant} — WhatsApp AI Assistant`;
  }, [assistant]);

  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route path="/register" element={<Navigate to="/login?mode=signup" replace />} />
      <Route path="/" element={<HomeRoute />} />
      <Route
        path="/messages"
        element={
          <ProtectedRoute>
            <LiveMessages />
          </ProtectedRoute>
        }
      />
      <Route
        path="/contacts"
        element={
          <ProtectedRoute>
            <Contacts />
          </ProtectedRoute>
        }
      />
      <Route
        path="/admin"
        element={
          <ProtectedRoute>
            <Admin />
          </ProtectedRoute>
        }
      />
      <Route
        path="/profile"
        element={
          <ProtectedRoute>
            <Profile />
          </ProtectedRoute>
        }
      />
      <Route
        path="/settings"
        element={
          <ProtectedRoute>
            <Settings />
          </ProtectedRoute>
        }
      />
      <Route
        path="/logs"
        element={
          <ProtectedRoute>
            <Logs />
          </ProtectedRoute>
        }
      />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
