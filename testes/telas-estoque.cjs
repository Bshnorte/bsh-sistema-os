/* eslint-disable @typescript-eslint/no-require-imports */
const { chromium } = require('playwright');
const { createClient } = require('@supabase/supabase-js');
const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
// Saída de peça lançada pelo sistema no Bling (gestor, 26/12/2026). Dados FICTÍCIOS (OS 7930xx), só banco
// local e testes/bling-simulado.mjs. Uso: node --env-file=.env.local testes/telas-estoque.cjs
const B = process.env.BASE_URL || 'http://127.0.0.1:3000', S = 'http://127.0.0.1:3999', DB = process.env.DB_URL || 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
const psql = (sql) => require('child_process').execFileSync('psql', [DB, '-v', 'ON_ERROR_STOP=1', '-Atqc', sql]).toString().trim();
const sim = async (c, corpo) => (await fetch(S + c, corpo === undefined ? {} : { method: 'POST', body: JSON.stringify(corpo) })).json();
const PERMISSAO = 'Ordem nº 1: a situação foi alterada de Aprovada para consertar equipamento, mas nem todas as ações automáticas foram executadas. Você não tem permissao para';
const ESCOVA = 6003, ROTOR = 6002;
(async () => {
  let falhas = 0;
  const ok = (c, t, x) => { console.log((c ? 'OK    ' : 'FALHA ') + t + (c || x === undefined ? '' : ` → ${JSON.stringify(x)}`)); if (!c) falhas++; };
  const conta = { gestor: ['marcus.teste@exemplo.com', 'Gestor-12345', 'gestor', 'Marcus Teste'], pcp: ['henrique.pcp@exemplo.com', 'Pcp-12345', 'pcp', 'Henrique Teste'] };
  for (const [email, password, perfil, nome] of Object.values(conta)) {
    if ((await admin.from('usuarios').select('id').eq('email', email).maybeSingle()).data) continue;
    const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { nome }, app_metadata: { perfil } }); if (error) throw error;
    await new Promise((r) => setTimeout(r, 500)); await admin.from('usuarios').update({ perfil, nome }).eq('id', data.user.id);
  }
  const limpar = () => psql("delete from public.oficina_estoque where bling_id between 793000 and 793999 and operacao = 'E'; delete from public.oficina_estoque where bling_id between 793000 and 793999; delete from public.oficina_sugestoes where chave like 'estoque:%'; delete from public.oficina_eventos where bling_id between 793000 and 793999; delete from public.os_bling where bling_id between 793000 and 793999");
  const antes = psql("select valor from public.parametros_loja where chave = 'oficina'");
  const regras = (v) => psql(`insert into public.parametros_loja(chave, valor) values ('oficina', '${JSON.stringify(v)}') on conflict (chave) do update set valor = excluded.valor`);
  limpar();
  const hoje = new Date().toISOString().slice(0, 10), APROV = { id: 9002, valor: 0, nome: 'Aprovada' };
  const criar = async (n, pecas) => {
    await sim('/__teste/os', { id: 793000 + n, numero: String(79300 + n), data: hoje, dataPrevista: hoje, situacao: APROV, contato: { id: 9001 }, equipamento: 'FURADEIRA GSB 13 RE 220V BOSCH', servicos: [], pecas: pecas.map(([id, codigo, quantidade]) => ({ produto: { id, codigo, nome: codigo }, quantidade, valorUnitario: 10 })) });
    await sim('/__teste/os-situacao', { id: 793000 + n, situacao: APROV }); // o simulador guarda a OS da vez anterior
    psql(`delete from public.os_bling where bling_id = ${793000 + n}`); // a leitura do Bling pode ter trazido a OS antes
    let r = await admin.from('os_bling').insert({ bling_id: 793000 + n, numero: String(79300 + n), situacao_nome: 'Aprovada', situacao_id: 9002, data: hoje, data_prevista: hoje, equipamento: 'FURADEIRA GSB 13 RE 220V BOSCH', bruto: {}, origem: 'importacao' }); if (r.error) throw r.error;
    r = await admin.from('os_bling_itens').insert(pecas.map(([, codigo, quantidade], i) => ({ os_bling_id: 793000 + n, tipo: 'peca', ordem: i + 1, codigo, nome: codigo, quantidade }))); if (r.error) throw r.error;
    r = await admin.from('oficina_os').upsert({ bling_id: 793000 + n, liberada_sem_peca_em: new Date().toISOString() }); if (r.error) throw r.error;
  };
  const saldo = async (id) => (await sim('/__teste/estoque', {})).saldos[id];
  const livro = (n) => psql(`select operacao || ':' || situacao || ':' || quantidade::float || ':' || (devolvida_em is not null) from public.oficina_estoque where bling_id = ${793000 + n} order by id`).split('\n').filter(Boolean);
  const situacaoNossa = (n) => psql(`select situacao_nome from public.os_bling where bling_id = ${793000 + n}`);
  const browser = await chromium.launch(), t = (s) => `[data-teste="${s}"]`;
  const entrar = async (c) => { const p = await (await browser.newContext({ viewport: { width: 1366, height: 900 } })).newPage(); p.setDefaultTimeout(15000); await p.goto(B + '/login'); await p.fill('#email', c[0]); await p.fill('#senha', c[1]); await p.click('button[type=submit]'); await p.waitForURL(B + '/'); return p; };
  const aviso = async (p) => { const a = p.locator(t('of-aviso')); await a.waitFor(); const x = await a.innerText(); await a.click(); return x; };
  try {
    const g = await entrar(conta.gestor), r = await g.request.get(B + '/api/bling/conectar', { maxRedirects: 0 });
    await g.goto(`${B}/api/bling/retorno?code=codigo-ok&state=${new URL(r.headers()['location']).searchParams.get('state')}`);
    await criar(1, [[ESCOVA, 'ZT00022', 2], [ROTOR, 'ZT-0001-1', 1]]); await criar(2, [[ESCOVA, 'ZT00022', 1]]); await criar(3, [[ESCOVA, 'ZT00022', 1]]); await criar(4, [[ESCOVA, 'ZT00022', 1]]); await criar(5, [[ESCOVA, 'ZT00022', 1]]); await criar(6, [[ESCOVA, 'ZT00022', 1]]);
    await sim('/__teste/estoque', { alerta: PERMISSAO, falha: 0, saldos: { [ESCOVA]: 5, [ROTOR]: 0 } });
    const h = await entrar(conta.pcp);
    const mandar = async (n) => { await h.goto(B + '/pcp/programacao'); await h.fill(t('mandar-numero'), String(79300 + n)); await h.click(t('mandar')); return aviso(h); };
    const impedir = async (n) => {
      await h.goto(B + '/pcp'); await h.click(`${t('os-' + (79300 + n))} .of-hh button`); const d = h.locator(t('impedida')); await d.locator('summary').click();
      await d.locator('select').selectOption({ index: 1 });
      await d.locator('input').fill('Teste do estoque'); await d.locator('button').last().click(); return aviso(h);
    };
    const tudo = { bling_situacao: ['Consertar equipamento', 'Impedida'], bling_so_os: [] };

    regras(tudo); let x = await mandar(2);
    ok(/ele avisou/.test(x) && await saldo(ESCOVA) === 5 && !livro(2).length, 'desligado: mostra o aviso do Bling e não lança nada', x);
    regras({ ...tudo, bling_estoque: true, bling_so_os: ['79301'] }); x = await mandar(6);
    ok(!livro(6).length && await saldo(ESCOVA) === 5, 'preso à OS do teste: outra OS não lança', x);

    regras({ ...tudo, bling_estoque: true }); x = await mandar(1);
    ok(/Saiu do estoque: 2 de ZT00022\./.test(x) && /1 de ZT-0001-1: saldo no Bling é 0/.test(x), 'baixa o que tem saldo e diz o que não tem', x);
    ok(await saldo(ESCOVA) === 3 && await saldo(ROTOR) === 0 && livro(1).join() === 'S:feito:2:false', 'saldo 5 → 3, um lançamento no registro', livro(1));
    const env = (await sim('/__escritas')).escritas.filter((e) => e.caminho === '/estoques').at(-1).corpo;
    ok(env.operacao === 'S' && env.quantidade === 2 && env.deposito.id === 1 && /OS 79301/.test(env.observacoes), 'pedido ao Bling com depósito padrão e número da OS', env);
    ok(/consertar/i.test(situacaoNossa(1)), 'a situação voltou lida do Bling', situacaoNossa(1));
    const dup = await admin.from('oficina_estoque').insert({ bling_id: 793001, produto_id: ESCOVA, deposito_id: 1, operacao: 'S', quantidade: 2, autor: 'teste' });
    ok(dup.error?.code === '23505', 'o banco recusa a segunda saída da mesma peça');

    x = await impedir(1);
    ok(/Voltou ao estoque: 2 de ZT00022\./.test(x) && await saldo(ESCOVA) === 5 && livro(1).join() === 'S:feito:2:true,E:feito:2:false', 'Impedida devolve só o que o sistema tirou', { x, l: livro(1) });

    // Conserto que volta para Aprovada na tela do Bling, sem passar pelo sistema.
    x = await mandar(3); ok(await saldo(ESCOVA) === 4, '79303 baixou 1', x);
    await sim('/__teste/os-situacao', { id: 793003, situacao: APROV }); psql("update public.os_bling set situacao_nome = 'Aprovada', situacao_id = 9002 where bling_id = 793003; update public.oficina_os set na_oficina_em = null where bling_id = 793003");
    await g.goto(B + '/diagnostico'); await g.click(t('atualizar-agora')); await g.waitForURL(/atualizacao=/, { timeout: 60000 });
    const avisou = () => psql("select count(*) from public.oficina_eventos where bling_id = 793003 and texto like 'Estoque não bate%'");
    ok(avisou() === '1', 'avisa que a OS voltou e a peça não', avisou());
    await g.goto(B + '/diagnostico'); await g.click(t('atualizar-agora')); await g.waitForURL(/atualizacao=/, { timeout: 60000 }); ok(avisou() === '1', 'avisa uma vez só');
    x = await mandar(3); ok(/Nenhuma peça nova/.test(x) && await saldo(ESCOVA) === 4 && livro(3).length === 1, 'mandada de novo: não baixa duas vezes', x);

    await sim('/__teste/estoque', { falha: 403 }); x = await mandar(4);
    ok(/não deixou o sistema lançar/.test(x) && livro(4).join() === 'S:recusado:1:false' && await saldo(ESCOVA) === 4, 'sem permissão também no estoque: diz e não perde', x);
    await sim('/__teste/estoque', { falha: 500 }); x = await mandar(5);
    ok(/não tive a confirmação/.test(x) && livro(5).join() === 'S:incerto:1:false', 'erro no meio: fica incerto, ninguém repete sozinho', x);
    await sim('/__teste/estoque', { falha: 0 }); x = await impedir(5);
    ok(/a saída ficou sem confirmação/.test(x) && await saldo(ESCOVA) === 4, 'incerta não é devolvida sozinha', x);

    // O dia em que o Bling liberar a permissão: sem aviso, quem baixou foi ele.
    await criar(7, [[ESCOVA, 'ZT00022', 1]]); await sim('/__teste/estoque', { alerta: '' }); x = await mandar(7);
    ok(!livro(7).length && !/estoque/i.test(x), 'Bling sem aviso: o sistema não lança', x);
  } catch (e) { ok(false, `parou: ${e.message.split('\n').slice(0, 6).join(' ')}`); } finally {
    await sim('/__teste/estoque', { alerta: '', falha: 0 });
    psql(antes ? `update public.parametros_loja set valor = '${antes}' where chave = 'oficina'` : "delete from public.parametros_loja where chave = 'oficina'"); limpar(); await browser.close();
  }
  console.log(falhas ? `\n${falhas} falha(s)` : '\nTudo certo'); process.exit(falhas ? 1 : 0);
})();
