/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState, type FormEvent } from 'react';
import { ArrowLeft, Lock, Mail, User } from 'lucide-react';
import { requestAdminAccess } from '@mmgia/shared/adminApi';
import { Banner, Button, Field, Input } from '@mmgia/shared/design-system';

const MIN_LENGTH = 12;

interface AdminRequestAccessProps {
  onBack: () => void;
}

/**
 * Formulário "Solicitar acesso", dentro do card de login. Cria a conta com
 * acesso pendente: só vale depois de confirmar o e-mail E de um super_admin
 * aprovar em Gestão de usuários (infra/supabase/migrations/010_admin_approval.sql).
 */
export default function AdminRequestAccess({ onBack }: AdminRequestAccessProps) {
  const [nome, setNome] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [errorText, setErrorText] = useState('');
  const [sent, setSent] = useState(false);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorText('');
    if (nome.trim().length < 3) {
      setErrorText('Informe seu nome completo.');
      return;
    }
    if (password.length < MIN_LENGTH) {
      setErrorText(`A senha precisa ter pelo menos ${MIN_LENGTH} caracteres.`);
      return;
    }
    if (password !== confirm) {
      setErrorText('As duas senhas não são iguais.');
      return;
    }
    setLoading(true);
    const result = await requestAdminAccess(nome.trim(), email.trim(), password);
    setLoading(false);
    if ('error' in result) {
      setErrorText(result.error);
      return;
    }
    setSent(true);
  };

  if (sent) {
    return (
      <div className="mg-stack" style={{ gap: 16 }}>
        <Banner tone="good" title="Pedido enviado">
          Se o e-mail ainda não tinha conta, enviamos um link de confirmação. Depois de confirmar, seu acesso
          fica aguardando a aprovação de um administrador da plataforma.
        </Banner>
        <Button variant="secondary" fullWidth icon={ArrowLeft} onClick={onBack}>Voltar para o login</Button>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="mg-stack" style={{ gap: 16 }} id="admin-request-access-form">
      <p className="mg-small mg-muted">
        O acesso só é liberado depois que você confirmar o e-mail e um administrador aprovar o pedido.
      </p>
      <Field label="Nome completo">
        {({ id }) => <Input id={id} required autoComplete="name" icon={User} value={nome} onChange={(e) => setNome(e.target.value)} />}
      </Field>
      <Field label="E-mail corporativo">
        {({ id }) => <Input id={id} type="email" required autoComplete="email" icon={Mail} value={email} onChange={(e) => setEmail(e.target.value)} placeholder="voce@orgao.gov.br" />}
      </Field>
      <Field label="Senha" help={`Mínimo de ${MIN_LENGTH} caracteres.`}>
        {({ id }) => <Input id={id} type="password" required autoComplete="new-password" icon={Lock} value={password} onChange={(e) => setPassword(e.target.value)} />}
      </Field>
      <Field label="Repita a senha">
        {({ id }) => <Input id={id} type="password" required autoComplete="new-password" icon={Lock} value={confirm} onChange={(e) => setConfirm(e.target.value)} />}
      </Field>

      {errorText && <Banner tone="critical" title="Não foi possível enviar">{errorText}</Banner>}

      <Button type="submit" variant="primary" fullWidth disabled={loading}>
        {loading ? 'Enviando…' : 'Solicitar acesso'}
      </Button>
      <Button type="button" variant="ghost" fullWidth icon={ArrowLeft} onClick={onBack}>Voltar para o login</Button>
    </form>
  );
}
