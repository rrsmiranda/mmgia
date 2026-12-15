/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState, type FormEvent } from 'react';
import { KeyRound, Lock } from 'lucide-react';
import { updateAdminPassword } from '@mmgia/shared/adminApi';
import { Banner, Button, Card, DsRoot, Field, Input, Page } from '@mmgia/shared/design-system';

const MIN_LENGTH = 12;

interface AdminResetPasswordProps {
  /** Chamado depois que a senha foi salva — o app segue para o login normal. */
  onDone: () => void;
}

/**
 * Tela aberta pelo link do e-mail de "Esqueceu?". O supabase-js já trocou o
 * token do link por uma sessão de recuperação; aqui só se define a nova senha.
 */
export default function AdminResetPassword({ onDone }: AdminResetPasswordProps) {
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [errorText, setErrorText] = useState('');
  const [saved, setSaved] = useState(false);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorText('');
    if (password.length < MIN_LENGTH) {
      setErrorText(`A senha precisa ter pelo menos ${MIN_LENGTH} caracteres.`);
      return;
    }
    if (password !== confirm) {
      setErrorText('As duas senhas não são iguais.');
      return;
    }
    setLoading(true);
    const result = await updateAdminPassword(password);
    setLoading(false);
    if ('error' in result) {
      setErrorText(result.error);
      return;
    }
    setSaved(true);
  };

  return (
    <DsRoot>
      <main>
        <Page>
          <div style={{ maxWidth: 400, margin: '80px auto' }}>
            <Card large>
              <div style={{ textAlign: 'center', marginBottom: 32 }}>
                <span style={{ display: 'grid', placeItems: 'center', width: 40, height: 40, borderRadius: 'var(--radius-md)', background: 'var(--brand)', color: 'var(--on-brand)', margin: '0 auto' }}>
                  <KeyRound className="mg-ico mg-ico-sm" aria-hidden="true" />
                </span>
                <h1 className="mg-h3" style={{ marginTop: 12 }}>Definir nova senha</h1>
                <p className="mg-small mg-muted" style={{ marginTop: 4 }}>Mínimo de {MIN_LENGTH} caracteres.</p>
              </div>

              {saved ? (
                <div className="mg-stack" style={{ gap: 16 }}>
                  <Banner tone="good" title="Senha alterada">Sua nova senha já está valendo.</Banner>
                  <Button variant="primary" fullWidth onClick={onDone}>Continuar para o painel</Button>
                </div>
              ) : (
                <form onSubmit={handleSubmit} className="mg-stack" style={{ gap: 16 }}>
                  <Field label="Nova senha">
                    {({ id }) => (
                      <Input id={id} type="password" autoComplete="new-password" required icon={Lock} value={password} onChange={(e) => setPassword(e.target.value)} />
                    )}
                  </Field>
                  <Field label="Repita a nova senha">
                    {({ id }) => (
                      <Input id={id} type="password" autoComplete="new-password" required icon={Lock} value={confirm} onChange={(e) => setConfirm(e.target.value)} />
                    )}
                  </Field>

                  {errorText && <Banner tone="critical" title="Não foi possível salvar">{errorText}</Banner>}

                  <Button type="submit" variant="primary" fullWidth disabled={loading}>
                    {loading ? 'Salvando…' : 'Salvar nova senha'}
                  </Button>
                </form>
              )}
            </Card>
          </div>
        </Page>
      </main>
    </DsRoot>
  );
}
