/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Card, CardBody, PageHeader } from '@mmgia/shared/design-system';

/**
 * Aba "Infraestrutura MMGIA": mapa de onde cada parte do sistema roda e como
 * elas conversam. Conteúdo estático, documental — reflete o estado descrito em
 * infra/supabase/README.md. Nunca colocar aqui senha, chave, IP ou ID de conta:
 * qualquer admin (inclusive leitor) vê esta aba.
 */

const FLOWS: { title: string; text: string }[] = [
  { title: 'Avaliação anônima', text: 'A organização responde as 45 práticas no site. O score é calculado no navegador e só as respostas, sem identidade, são gravadas no banco. Ela recebe um código de edição.' },
  { title: 'Editar com código', text: 'O navegador transforma o código em hash e busca a avaliação por ele. O código em texto nunca chega ao banco, então não há como recuperá-lo se for perdido.' },
  { title: 'Painel público', text: 'O site pede ao banco só agregados: mapa por UF, evolução mensal e comparativos. O sigilo k ≥ 5 é aplicado dentro do próprio banco.' },
  { title: 'Pedido de acesso ao admin', text: 'A pessoa pede acesso no login do painel, confirma o e-mail pelo link enviado via Resend e fica pendente até um super_admin aprovar e escolher o perfil.' },
  { title: 'Esqueceu a senha', text: 'O Auth envia o link pelo Resend. O link abre o painel admin direto na tela de nova senha.' },
  { title: 'Consulta e exportação', text: 'O admin vê e exporta dados das avaliações em PDF, Excel, CSV ou JSON, sempre sem colunas de identidade. Os arquivos são gerados no próprio navegador.' },
  { title: 'Backup diário', text: 'Às 00:30 o servidor faz o pg_dump do banco inteiro, guarda 14 dias na VPS e envia uma cópia para o Cloudflare R2, que guarda 60 dias. A restauração foi testada.' },
  { title: 'Publicação', text: 'Os dois apps são arquivos estáticos servidos pela própria VPS. A versão nova é enviada por uma chave de deploy que só consegue gravar na pasta dos sites.' },
];

const PIECES: { piece: string; where: string; purpose: string }[] = [
  { piece: 'Site público', where: 'VPS · governancadeia.ia.br', purpose: 'Avaliação, resultado, painel público, metodologia' },
  { piece: 'Painel admin', where: 'VPS · admin.governanca.tech', purpose: 'Gestão de dados, aprovação de contas, base legal, exportações' },
  { piece: 'Supabase (Auth, API, Realtime, Storage, Studio)', where: 'VPS Hostinger, em Docker', purpose: 'Login dos admins e API que os dois apps usam' },
  { piece: 'PostgreSQL', where: 'VPS Hostinger, em Docker', purpose: 'Avaliações anônimas, contas admin, base legal' },
  { piece: 'Caddy', where: 'VPS · stack edge', purpose: 'HTTPS do site, do admin e da API; o endereço antigo do site redireciona para o novo' },
  { piece: 'E-mail', where: 'Resend', purpose: 'Confirmação de pedido de acesso e nova senha' },
  { piece: 'Backup', where: 'VPS (14 dias) + Cloudflare R2 (60 dias)', purpose: 'Cópia diária do banco inteiro' },
  { piece: 'DNS', where: 'Registro.br e Hostinger', purpose: 'Aponta os domínios para a VPS e o Resend' },
  { piece: 'Código', where: 'GitHub', purpose: 'Repositório único (monorepo) dos dois apps' },
];

export default function AdminInfra() {
  return (
    <div id="tab-infra-root">
      <PageHeader
        level="h1"
        title="Infraestrutura MMGIA"
        description="Onde cada parte do sistema roda, como elas conversam e por onde passam os dados — do navegador da organização avaliada até o banco, o e-mail e o backup."
      />

      <figure className="mg-infra-figure" style={{ marginTop: 24 }}>
        <Card>
          <div className="mg-infra-scroller">
        <svg className="mg-infra-svg" viewBox="0 0 1400 790" role="img" aria-label="Arquitetura do MMGIA: usuários acessam o site público e o painel admin, servidos como arquivos estáticos pela VPS; ambos falam por HTTPS com o Supabase numa VPS da Hostinger, onde o PostgreSQL separa o mundo público anônimo do mundo admin; o login envia e-mails pelo Resend e o banco é copiado todo dia para o Cloudflare R2.">
                <defs>
                  <marker id="mg-infra-ah" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                    <path d="M0,0 L10,5 L0,10 z" className="mg-infra-head"/>
                  </marker>
                  <marker id="mg-infra-ahk" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                    <path d="M0,0 L10,5 L0,10 z" className="mg-infra-head-key"/>
                  </marker>
                </defs>

                {/* Topo: GitHub e DNS */}
                <rect className="mg-infra-box" x="246" y="34" width="218" height="58" rx="10"/>
                <text className="mg-infra-t-title" x="262" y="58">GitHub</text>
                <text className="mg-infra-t-mono" x="262" y="78">repositório mmgia</text>

                <rect className="mg-infra-box" x="526" y="26" width="364" height="88" rx="10"/>
                <text className="mg-infra-t-title" x="542" y="50">DNS · Hostinger</text>
                <text className="mg-infra-t-mono" x="542" y="70">site, admin, supabase → VPS</text>
                <text className="mg-infra-t-mono" x="542" y="86">governancadeia.ia.br · Registro.br</text>
                <text className="mg-infra-t-mono" x="542" y="102">DKIM · SPF · DMARC → Resend</text>
                <text className="mg-infra-t" x="874" y="70" textAnchor="end">governanca.tech (raiz)</text>
                <text className="mg-infra-t" x="874" y="86" textAnchor="end">ainda sem site</text>

                {/* Zonas */}
                <rect className="mg-infra-zone" x="20" y="130" width="190" height="430" rx="14"/>
                <text className="mg-infra-t-zone" x="36" y="156">USUÁRIOS</text>
                <rect className="mg-infra-zone" x="230" y="130" width="250" height="430" rx="14"/>
                <text className="mg-infra-t-zone" x="246" y="156">APPS · MESMA VPS</text>
                <rect className="mg-infra-zone" x="510" y="130" width="590" height="640" rx="14"/>
                <text className="mg-infra-t-zone" x="526" y="156">VPS · HOSTINGER · UBUNTU</text>
                <text className="mg-infra-t" x="1084" y="156" textAnchor="end">entrada única (Caddy) pronta para outros projetos</text>
                <rect className="mg-infra-zone" x="1115" y="130" width="275" height="640" rx="14"/>
                <text className="mg-infra-t-zone" x="1130" y="156">SERVIÇOS EXTERNOS</text>

                {/* Deploy */}
                <path className="mg-infra-arrow" d="M420,92 L420,166" markerEnd="url(#mg-infra-ah)"/>
                <text className="mg-infra-t-arrow" x="410" y="124" textAnchor="end">push na main publica</text>
                <text className="mg-infra-t-flow" x="430" y="124">8</text>

                {/* Usuários */}
                <rect className="mg-infra-box" x="36" y="190" width="158" height="96" rx="10"/>
                <text className="mg-infra-t-title" x="52" y="214">Organização</text>
                <text className="mg-infra-t-title" x="52" y="232">avaliada</text>
                <text className="mg-infra-t" x="52" y="254">anônima</text>
                <text className="mg-infra-t" x="52" y="270">sem login, sem cadastro</text>

                <rect className="mg-infra-box" x="36" y="400" width="158" height="96" rx="10"/>
                <text className="mg-infra-t-title" x="52" y="424">Administrador</text>
                <text className="mg-infra-t" x="52" y="446">e-mail + senha</text>
                <text className="mg-infra-t" x="52" y="462">super_admin, gestor</text>
                <text className="mg-infra-t" x="52" y="478">ou leitor</text>

                {/* Apps */}
                <rect className="mg-infra-box" x="246" y="170" width="218" height="150" rx="10"/>
                <text className="mg-infra-t-title" x="262" y="195">Site público</text>
                <text className="mg-infra-t-mono" x="262" y="214">governancadeia.ia.br</text>
                <text className="mg-infra-t" x="262" y="238">8 telas · React + Vite</text>
                <text className="mg-infra-t" x="262" y="256">score calculado no navegador</text>
                <text className="mg-infra-t" x="262" y="274">nenhum dado de identidade</text>
                <text className="mg-infra-t-flow" x="262" y="304">fluxos 1 · 2 · 3</text>

                <rect className="mg-infra-box" x="246" y="380" width="218" height="160" rx="10"/>
                <text className="mg-infra-t-title" x="262" y="405">Painel admin</text>
                <text className="mg-infra-t-mono" x="262" y="424">admin.governanca.tech</text>
                <text className="mg-infra-t" x="262" y="448">app separado do site</text>
                <text className="mg-infra-t" x="262" y="466">aprovação de contas</text>
                <text className="mg-infra-t" x="262" y="484">PDF e Excel no navegador</text>
                <text className="mg-infra-t-flow" x="262" y="524">fluxos 4 · 5 · 6</text>

                <path className="mg-infra-arrow" d="M194,238 L244,238" markerEnd="url(#mg-infra-ah)"/>
                <text className="mg-infra-t-arrow" x="219" y="230" textAnchor="middle">usa</text>
                <path className="mg-infra-arrow" d="M194,448 L244,448" markerEnd="url(#mg-infra-ah)"/>
                <text className="mg-infra-t-arrow" x="219" y="440" textAnchor="middle">entra</text>

                {/* Apps → VPS */}
                <path className="mg-infra-arrow-key" d="M464,240 L524,240" markerEnd="url(#mg-infra-ahk)"/>
                <path className="mg-infra-arrow-key" d="M464,462 L496,462 L496,262 L524,262" markerEnd="url(#mg-infra-ahk)"/>
                <text className="mg-infra-t-arrow" x="494" y="232" textAnchor="middle">HTTPS</text>

                {/* VPS: borda e gateway */}
                <text className="mg-infra-t-mono" x="526" y="194">supabase.governanca.tech</text>
                <rect className="mg-infra-box" x="526" y="205" width="130" height="72" rx="10"/>
                <text className="mg-infra-t-title" x="542" y="228">Caddy</text>
                <text className="mg-infra-t" x="542" y="248">HTTPS automático</text>
                <text className="mg-infra-t" x="542" y="264">Let&apos;s Encrypt</text>

                <rect className="mg-infra-box" x="690" y="205" width="130" height="72" rx="10"/>
                <text className="mg-infra-t-title" x="706" y="228">Gateway</text>
                <text className="mg-infra-t" x="706" y="248">Envoy</text>
                <text className="mg-infra-t" x="706" y="264">roteia por caminho</text>
                <path className="mg-infra-arrow" d="M656,241 L688,241" markerEnd="url(#mg-infra-ah)"/>

                <rect className="mg-infra-box" x="690" y="300" width="130" height="50" rx="10"/>
                <text className="mg-infra-t" x="755" y="321" textAnchor="middle">Realtime · Storage</text>
                <text className="mg-infra-t" x="755" y="338" textAnchor="middle">Studio · Pooler</text>
                <path className="mg-infra-arrow" d="M755,277 L755,298" markerEnd="url(#mg-infra-ah)"/>

                <rect className="mg-infra-box" x="860" y="172" width="220" height="58" rx="10"/>
                <text className="mg-infra-t-title" x="876" y="195">Auth (GoTrue)</text>
                <text className="mg-infra-t" x="876" y="214">login · confirmação · nova senha</text>
                <rect className="mg-infra-box" x="860" y="242" width="220" height="58" rx="10"/>
                <text className="mg-infra-t-title" x="876" y="265">API REST + funções RPC</text>
                <text className="mg-infra-t" x="876" y="284">PostgREST</text>
                <path className="mg-infra-arrow" d="M820,226 L840,226 L840,201 L858,201" markerEnd="url(#mg-infra-ah)"/>
                <path className="mg-infra-arrow" d="M820,256 L840,256 L840,271 L858,271" markerEnd="url(#mg-infra-ah)"/>

                <path className="mg-infra-arrow-key" d="M970,300 L970,378" markerEnd="url(#mg-infra-ahk)"/>
                <text className="mg-infra-t-arrow" x="980" y="340">lê e grava, sob RLS</text>

                {/* Banco */}
                <rect className="mg-infra-box-db" x="526" y="380" width="554" height="192" rx="12"/>
                <text className="mg-infra-t-title" x="542" y="404">PostgreSQL</text>
                <text className="mg-infra-t-mono" x="1064" y="404" textAnchor="end">Row Level Security</text>

                <rect className="mg-infra-panel-pub" x="542" y="416" width="255" height="112" rx="8"/>
                <text className="mg-infra-t-strong" x="556" y="438">Mundo público · anônimo</text>
                <text className="mg-infra-t-mono" x="556" y="456">submissions</text>
                <text className="mg-infra-t" x="556" y="474">sem nome, CNPJ, e-mail ou IP</text>
                <text className="mg-infra-t" x="556" y="491">código de edição só em hash</text>
                <text className="mg-infra-t-mono" x="556" y="514">legal_refs · leitura pública</text>

                <line className="mg-infra-divider" x1="805" y1="416" x2="805" y2="528"/>

                <rect className="mg-infra-panel-adm" x="813" y="416" width="251" height="112" rx="8"/>
                <text className="mg-infra-t-strong" x="827" y="438">Mundo admin · identificado</text>
                <text className="mg-infra-t-mono" x="827" y="456">admin_profiles</text>
                <text className="mg-infra-t" x="827" y="474">conta nasce pendente, sem acesso</text>
                <text className="mg-infra-t" x="827" y="491">super_admin aprova e dá o perfil</text>
                <text className="mg-infra-t" x="827" y="514">nenhuma ligação com submissions</text>

                <rect className="mg-infra-bridge" x="542" y="538" width="522" height="24" rx="6"/>
                <text className="mg-infra-t-bridge" x="803" y="555" textAnchor="middle">Única ponte entre os mundos: agregados anônimos com sigilo k ≥ 5</text>

                {/* Backup */}
                <text className="mg-infra-t-zone" x="526" y="600">BACKUP DIÁRIO</text>
                <rect className="mg-infra-box" x="526" y="610" width="160" height="64" rx="10"/>
                <text className="mg-infra-t-title" x="542" y="634">Agendamento</text>
                <text className="mg-infra-t" x="542" y="654">00:30 (Brasília)</text>
                <rect className="mg-infra-box" x="716" y="610" width="160" height="64" rx="10"/>
                <text className="mg-infra-t-mono" x="732" y="634" fontWeight={700}>pg_dump</text>
                <text className="mg-infra-t" x="732" y="654">banco inteiro</text>
                <rect className="mg-infra-box" x="906" y="610" width="174" height="64" rx="10"/>
                <text className="mg-infra-t-title" x="922" y="634">Cópia na VPS</text>
                <text className="mg-infra-t" x="922" y="654">guarda 14 dias</text>
                <path className="mg-infra-arrow" d="M686,642 L714,642" markerEnd="url(#mg-infra-ah)"/>
                <path className="mg-infra-arrow" d="M876,642 L904,642" markerEnd="url(#mg-infra-ah)"/>
                <path className="mg-infra-arrow" d="M796,572 L796,608" markerEnd="url(#mg-infra-ah)"/>
                <text className="mg-infra-t-arrow" x="806" y="594">lê</text>

                {/* Proteções */}
                <text className="mg-infra-t-zone" x="526" y="704">PROTEÇÃO DO SERVIDOR</text>
                <rect className="mg-infra-chip" x="526" y="714" width="174" height="36" rx="18"/>
                <text className="mg-infra-t-strong" x="613" y="736" textAnchor="middle">Firewall: só 22, 80, 443</text>
                <rect className="mg-infra-chip" x="714" y="714" width="174" height="36" rx="18"/>
                <text className="mg-infra-t-strong" x="801" y="736" textAnchor="middle">Portas internas só locais</text>
                <rect className="mg-infra-chip" x="902" y="714" width="178" height="36" rx="18"/>
                <text className="mg-infra-t-strong" x="991" y="736" textAnchor="middle">SSH só por chave + fail2ban</text>

                {/* Externos */}
                <rect className="mg-infra-box" x="1130" y="172" width="245" height="94" rx="10"/>
                <text className="mg-infra-t-title" x="1146" y="195">Resend · SMTP</text>
                <text className="mg-infra-t-mono" x="1146" y="214">nao-responda@governanca.tech</text>
                <text className="mg-infra-t" x="1146" y="233">porta 465 · domínio verificado</text>
                <text className="mg-infra-t-flow" x="1146" y="254">fluxos 4 · 5</text>
                <path className="mg-infra-arrow" d="M1080,201 L1128,201" markerEnd="url(#mg-infra-ah)"/>
                <text className="mg-infra-t-arrow" x="1104" y="193" textAnchor="middle">envia</text>

                <rect className="mg-infra-box" x="1130" y="300" width="245" height="62" rx="10"/>
                <text className="mg-infra-t-title" x="1146" y="324">Caixa do administrador</text>
                <text className="mg-infra-t" x="1146" y="344">o link volta ao painel admin</text>
                <path className="mg-infra-arrow" d="M1252,266 L1252,298" markerEnd="url(#mg-infra-ah)"/>
                <text className="mg-infra-t-arrow" x="1262" y="286">entrega</text>

                <rect className="mg-infra-box" x="1130" y="604" width="245" height="84" rx="10"/>
                <text className="mg-infra-t-title" x="1146" y="628">Cloudflare R2</text>
                <text className="mg-infra-t-mono" x="1146" y="647">bucket mmgia-backups</text>
                <text className="mg-infra-t" x="1146" y="666">guarda 60 dias · plano gratuito</text>
                <text className="mg-infra-t-flow" x="1146" y="682">fluxo 7</text>
                <path className="mg-infra-arrow-key" d="M1080,642 L1128,642" markerEnd="url(#mg-infra-ahk)"/>
                <text className="mg-infra-t-arrow" x="1104" y="634" textAnchor="middle">rclone</text>
              </svg>
          </div>
        </Card>
        <figcaption className="mg-small mg-muted">
          As setas azuis marcam o caminho dos dados entre os apps, o banco e o backup. O PostgreSQL é dividido em
          dois mundos que não se cruzam: do mundo público só saem números agregados, e o banco esconde qualquer
          recorte com menos de 5 avaliações. Em telas estreitas, arraste o diagrama para o lado.
        </figcaption>
      </figure>

      <section style={{ marginTop: 32 }} aria-labelledby="infra-flows-title">
        <h2 className="mg-h4" id="infra-flows-title" style={{ marginBottom: 12 }}>Os fluxos, passo a passo</h2>
        <ol className="mg-infra-flows">
          {FLOWS.map((flow, i) => (
            <li key={flow.title}>
              <Card>
                <CardBody>
                  <div className="mg-infra-flow">
                    <span className="mg-infra-num" aria-hidden="true">{i + 1}</span>
                    <div>
                      <p className="mg-title">{flow.title}</p>
                      <p className="mg-small mg-muted" style={{ marginTop: 4 }}>{flow.text}</p>
                    </div>
                  </div>
                </CardBody>
              </Card>
            </li>
          ))}
        </ol>
      </section>

      <section style={{ marginTop: 32 }} aria-labelledby="infra-pieces-title">
        <h2 className="mg-h4" id="infra-pieces-title" style={{ marginBottom: 12 }}>Onde roda cada peça</h2>
        <Card>
          <div style={{ overflowX: 'auto' }}>
            <table className="mg-table">
              <thead>
                <tr><th scope="col">Peça</th><th scope="col">Onde roda</th><th scope="col">Para que serve</th></tr>
              </thead>
              <tbody>
                {PIECES.map((p) => (
                  <tr key={p.piece}><td>{p.piece}</td><td className="mg-mono">{p.where}</td><td>{p.purpose}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
        <p className="mg-small mg-muted" style={{ marginTop: 12 }}>
          Este mapa não inclui senhas, chaves, endereços IP nem identificadores de conta. Detalhes de operação
          (deploy, backup, restauração) em <span className="mg-code">infra/supabase/README.md</span>.
        </p>
      </section>
    </div>
  );
}
