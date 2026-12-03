import { useEffect, useState } from 'react';
import { Outlet } from 'react-router-dom';
import { useAuth } from '@/lib/AuthContext';
import UserNotRegisteredError from '@/components/UserNotRegisteredError';
import BrandLoadingScreen from '@/components/system/BrandLoadingScreen';

import { normalizeSubscription } from '@/lib/subscriptionPlans';

const DefaultFallback = () => <BrandLoadingScreen fullScreen />;

export default function ProtectedRoute({ fallback = <DefaultFallback />, unauthenticatedElement }) {
  const { user, isAuthenticated, isLoadingAuth, authChecked, authError, checkUserAuth } = useAuth();
  const [expiryTick, tick] = useState(0);
  useEffect(() => {
    const access = normalizeSubscription(user);
    const expiry = Math.max(access.hasActiveTrial ? Date.parse(user.trial_end_date) : 0, access.hasPaidSubscription ? Date.parse(user.subscription_valid_until) : 0);
    if (expiry <= Date.now()) return;
    const timer = setTimeout(() => tick(n => n + 1), Math.min(expiry - Date.now() + 5, 2147483647));
    return () => clearTimeout(timer);
  }, [user, expiryTick]);

  useEffect(() => {
    if (!authChecked && !isLoadingAuth) {
      checkUserAuth();
    }
  }, [authChecked, isLoadingAuth, checkUserAuth]);

  if (isLoadingAuth || !authChecked) {
    return fallback;
  }

  if (authError) {
    if (authError.type === 'user_not_registered') {
      return <UserNotRegisteredError />;
    }
    return unauthenticatedElement;
  }

  if (!isAuthenticated) {
    return unauthenticatedElement;
  }

  // Bloqueio comercial concentrado apenas sobre relatórios e orçamentos (ModuleAccessGate / PreviewModeWrapper).
  // Usuários autenticados podem navegar e montar projetos livremente antes de assinar.
  return <Outlet />;
}
