/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useState } from 'react';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ToastProvider } from './components/Toast';
import { AuthProvider, useAuth } from './context/AuthContext';
import { LandingPage } from './pages/LandingPage';
import { LoginPage } from './pages/LoginPage';
import { DashboardPage } from './pages/DashboardPage';
import { KonfercabLogo } from './components/KonfercabLogo';

type AppRoute = 'landing' | 'login' | 'dashboard';

function AppRouter() {
  const { firebaseUser, profile, authReady } = useAuth();
  const [route, setRoute] = useState<AppRoute>(() => {
    const path = window.location.pathname;
    if (path.startsWith('/masuk')) return 'login';
    if (path.startsWith('/dashboard')) return 'dashboard';
    return 'landing';
  });
  const [loginMode, setLoginMode] = useState<'login' | 'register'>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('mode') === 'register' ? 'register' : 'login';
  });

  const navigate = (nextRoute: AppRoute, mode: 'login' | 'register' = 'login') => {
    setLoginMode(mode);
    setRoute(nextRoute);
    const targetUrl =
      nextRoute === 'landing'
        ? '/'
        : nextRoute === 'login'
          ? mode === 'register'
            ? '/masuk?mode=register'
            : '/masuk'
          : '/dashboard';
    if (window.location.pathname + window.location.search !== targetUrl) {
      window.history.pushState({}, '', targetUrl);
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  useEffect(() => {
    const handlePop = () => {
      const path = window.location.pathname;
      if (path.startsWith('/masuk')) setRoute('login');
      else if (path.startsWith('/dashboard')) setRoute('dashboard');
      else setRoute('landing');
    };
    window.addEventListener('popstate', handlePop);
    return () => window.removeEventListener('popstate', handlePop);
  }, []);

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#F5F8F6] flex flex-col items-center justify-center p-6 gap-4">
        <KonfercabLogo size="md" />
        <p className="text-sm font-medium text-[#064E35]">
          Memuat Sistem Informasi Konfercab XII IPNU Majalengka...
        </p>
      </div>
    );
  }

  if (route === 'dashboard') {
    if (!firebaseUser || !profile) {
      return (
        <LoginPage
          initialMode="login"
          onBackHome={() => navigate('landing')}
          onSuccessLogin={() => navigate('dashboard')}
        />
      );
    }
    return <DashboardPage onBackToLanding={() => navigate('landing')} />;
  }

  if (route === 'login') {
    return (
      <LoginPage
        initialMode={loginMode}
        onBackHome={() => navigate('landing')}
        onSuccessLogin={() => navigate('dashboard')}
      />
    );
  }

  return (
    <LandingPage
      onNavigateLogin={(mode = 'login') => navigate('login', mode)}
      onNavigateDashboard={() => navigate('dashboard')}
    />
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <ToastProvider>
        <AuthProvider>
          <AppRouter />
        </AuthProvider>
      </ToastProvider>
    </ErrorBoundary>
  );
}
