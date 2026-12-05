import { useEffect } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useAssistantName } from './lib/identity.js';
import Layout from './components/Layout.jsx';
import useAuth from './hooks/useAuth.js';
import { useAccount, isSuperAdmin } from './lib/account.js';
import Login from './pages/Login.jsx';
import Home from './pages/Home.jsx';
import LiveMessages from './pages/LiveMessages.jsx';
import Contacts from './pages/Contacts.jsx';
import Settings from './pages/Settings.jsx';
import Logs from './pages/Logs.jsx';
import Profile from './pages/Profile.jsx';
import Knowledge from './pages/Knowledge.jsx';
import Invoices from './pages/Invoices.jsx';
import Admin from './pages/Admin.jsx';
import Landing from './pages/Landing.jsx';
import Faq from './pages/Faq.jsx';
import BuyCredit from './pages/BuyCredit.jsx';
import Account from './pages/Account.jsx';
import Calendar from './pages/Calendar.jsx';
import Products from './pages/Products.jsx';
import Orders from './pages/Orders.jsx';
import Email from './pages/Email.jsx';
import Broadcast from './pages/Broadcast.jsx';
import ForgotPassword from './pages/ForgotPassword.jsx';
import ResetPassword from './pages/ResetPassword.jsx';
import Terms from './pages/legal/Terms.jsx';
import Privacy from './pages/legal/Privacy.jsx';
import Cookies from './pages/legal/Cookies.jsx';
import { Refunds, AcceptableUse, DataDeletion, Disclaimer } from './pages/legal/Policies.jsx';

function LoadingScreen() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-page text-muted">
      <p className="animate-pulse">Loading…</p>
    </div>
  );
}

// Pages that belong to a WhatsApp assistant; a super admin has none.
function ProtectedRoute({ children }) {
  const { authenticated, checking } = useAuth();
  const { user } = useAccount();

  if (checking || authenticated === null) return <LoadingScreen />;
  if (!authenticated) return <Navigate to="/login" replace />;
  if (isSuperAdmin(user)) return <Navigate to="/" replace />;

  return <Layout>{children}</Layout>;
}

// Broadcast, email, products and orders exist only on business accounts.
function BusinessRoute({ children }) {
  const { user } = useAccount();
  return (
    <ProtectedRoute>
      {user?.accountType === 'business' ? children : <Navigate to="/account" replace />}
    </ProtectedRoute>
  );
}

// Visitors see the landing page; anyone signed in goes to the dashboard.
function HomeRoute() {
  const { authenticated, checking } = useAuth();
  const { search } = useLocation();
  if (checking || authenticated === null) return <LoadingScreen />;
  if (!authenticated) return <Landing />;
  return <Navigate to={`/dashboard${search}`} replace />;
}

// Users get their assistant's dashboard, super admins the account management one.
function DashboardRoute() {
  const { authenticated, checking } = useAuth();
  const { user } = useAccount();
  if (checking || authenticated === null) return <LoadingScreen />;
  if (!authenticated) return <Navigate to="/login" replace />;
  return <Layout>{isSuperAdmin(user) ? <Admin /> : <Home />}</Layout>;
}

export default function App() {
  const assistant = useAssistantName();
  const { user } = useAccount();
  const admin = isSuperAdmin(user);
  useEffect(() => {
    document.title = admin ? 'Sheuli — Super admin' : `${assistant} — WhatsApp AI Assistant`;
  }, [assistant, admin]);

  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route path="/register" element={<Navigate to="/login?mode=signup" replace />} />
      <Route path="/forgot-password" element={<ForgotPassword />} />
      <Route path="/reset-password" element={<ResetPassword />} />
      <Route path="/faq" element={<Faq />} />
      <Route path="/terms" element={<Terms />} />
      <Route path="/privacy" element={<Privacy />} />
      <Route path="/cookies" element={<Cookies />} />
      <Route path="/refunds" element={<Refunds />} />
      <Route path="/acceptable-use" element={<AcceptableUse />} />
      <Route path="/data-deletion" element={<DataDeletion />} />
      <Route path="/disclaimer" element={<Disclaimer />} />
      <Route path="/pricing" element={<Navigate to="/#pricing" replace />} />
      <Route path="/" element={<HomeRoute />} />
      <Route path="/dashboard" element={<DashboardRoute />} />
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
        path="/profile"
        element={
          <ProtectedRoute>
            <Profile />
          </ProtectedRoute>
        }
      />
      <Route
        path="/invoices"
        element={
          <BusinessRoute>
            <Invoices />
          </BusinessRoute>
        }
      />
      <Route
        path="/knowledge"
        element={
          <ProtectedRoute>
            <Knowledge />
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
        path="/billing"
        element={
          <ProtectedRoute>
            <BuyCredit />
          </ProtectedRoute>
        }
      />
      <Route
        path="/account"
        element={
          <ProtectedRoute>
            <Account />
          </ProtectedRoute>
        }
      />
      <Route
        path="/calendar"
        element={
          <ProtectedRoute>
            <Calendar />
          </ProtectedRoute>
        }
      />
      <Route
        path="/products"
        element={
          <BusinessRoute>
            <Products />
          </BusinessRoute>
        }
      />
      <Route
        path="/email"
        element={
          <BusinessRoute>
            <Email />
          </BusinessRoute>
        }
      />
      <Route
        path="/orders"
        element={
          <BusinessRoute>
            <Orders />
          </BusinessRoute>
        }
      />
      <Route
        path="/broadcast"
        element={
          <BusinessRoute>
            <Broadcast />
          </BusinessRoute>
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
