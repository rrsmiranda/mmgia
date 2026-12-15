-- 011_seed_legal_refs.sql (Postgres / Supabase)
-- Carga inicial da base legal.
--
-- Até aqui a referência legal de cada prática era um texto fixo no código
-- (`legalReference` em packages/shared/src/types.ts) e a tabela legal_refs
-- estava vazia em produção — o que o admin editava em "Base legal" não
-- aparecia no site. Esta migration copia as 24 referências que existiam no
-- código; a partir dela, legal_refs é a única fonte (o site lê daqui e o
-- campo foi removido do código). As práticas sem referência continuam sem —
-- preencher pela tela "Base legal" do admin.
--
-- `descricao` fica vazia: o texto original só tinha norma + artigo. A
-- correlação ("como a prática se relaciona com a norma") deve ser escrita
-- por quem revisa a base legal, não inventada aqui.
--
-- Idempotente: não duplica se a mesma (prática, norma, artigo) já existir.

insert into public.legal_refs (practice_id, norma, artigo, descricao)
select v.practice_id, v.norma, v.artigo, ''
from (values
  ('1.1', 'LGPD', 'Art. 6º'),
  ('1.2', 'ISO/IEC 42001', 'Cl. 5.2'),
  ('1.3', 'ISO/IEC 42001', 'Cl. 5.3'),
  ('1.4', 'ENIA', 'Meta 4.1'),
  ('1.5', 'ISO/IEC 23894', ''),
  ('1.6', 'ISO/IEC 42001', 'Cl. 9.1'),
  ('1.7', 'ISO/IEC 42001', 'Cl. 9.2'),
  ('1.8', 'ISO/IEC 42001', 'Cl. 10'),
  ('1.9', 'ENIA', 'Pilar 3'),
  ('2.3', 'ISO/IEC 42001', 'Cl. 8.1'),
  ('2.5', 'ISO/IEC 38507', ''),
  ('2.9', 'Lei de Inovação', 'Art. 9º'),
  ('3.1', 'LGPD', 'Art. 46'),
  ('3.2', 'LGPD', 'Art. 38'),
  ('3.3', 'ISO/IEC 27001', 'Cl. A.8.12'),
  ('3.4', 'LGPD', 'Art. 20'),
  ('3.6', 'NIST AI RMF', '3.4'),
  ('3.9', 'LGPD', 'Art. 20 §1º'),
  ('4.1', 'ENIA', 'Diretriz 3'),
  ('4.4', 'ISO/IEC 42001', 'Cl. 7.2'),
  ('5.3', 'LGPD', 'Art. 39'),
  ('5.4', 'Lei de Inovação', 'Art. 9º'),
  ('5.8', 'OCDE', 'Princípios de IA'),
  ('5.9', 'ENIA', 'Pilar 3')
) as v(practice_id, norma, artigo)
where not exists (
  select 1 from public.legal_refs lr
  where lr.practice_id = v.practice_id and lr.norma = v.norma and lr.artigo = v.artigo
);
