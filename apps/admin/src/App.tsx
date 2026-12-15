import { lazy, Suspense, useEffect, useState } from 'react';
import AdminLogin from './components/AdminLogin';
import AdminResetPassword from './components/AdminResetPassword';
import {
  onPasswordRecovery,
  openedFromRecoveryLink,
  openedFromSignupConfirmation,
  restoreAdminSession,
  signOutAdmin,
  type AdminProfile,
} from '@mmgia/shared/adminApi';

const AdminDashboard = lazy(() => import('./components/AdminDashboard'));

export default function App() {
  const [adminProfile, setAdminProfile] = useState<AdminProfile | null>(null);
  const [checkingSession, setCheckingSession] = useState(true);
  // Link do e-mail de "Esqueceu?": mostra a tela de nova senha antes de
  // qualquer outra coisa (a sessão de recuperação já autentica o usuário,
  // então sem isso ele cairia direto no dashboard sem trocar a senha).
  const [recovering, setRecovering] = useState(openedFromRecoveryLink);

  useEffect(() => onPasswordRecovery(() => setRecovering(true)), []);

  // Restaura a sessão ao recarregar a página — sem isso, todo F5 forçaria um novo login.
  useEffect(() => {
    restoreAdminSession().then((profile) => {
      setAdminProfile(profile);
      setCheckingSession(false);
    });
  }, []);

  if (checkingSession) {
    return <main className="mg-page" style={{ paddingBlock: 48 }} aria-live="polite">Carregando…</main>;
  }

  if (recovering) {
    return (
      <AdminResetPassword
        onDone={() => {
          setRecovering(false);
          // Revalida o perfil: conta sem admin_profile ativo volta para o login.
          restoreAdminSession().then(setAdminProfile);
        }}
      />
    );
  }

  if (!adminProfile) {
    return (
      <AdminLogin
        onSuccessLogin={(profile) => setAdminProfile(profile)}
        notice={openedFromSignupConfirmation
          ? 'Seu pedido de acesso agora aguarda a aprovação de um administrador. Você poderá entrar assim que ele for aprovado.'
          : undefined}
      />
    );
  }

  return (
    <Suspense fallback={<main className="mg-page" style={{ paddingBlock: 48 }} aria-live="polite">Carregando…</main>}>
      <AdminDashboard
        adminProfile={adminProfile}
        onLogout={() => {
          signOutAdmin();
          setAdminProfile(null);
        }}
      />
    </Suspense>
  );
}
