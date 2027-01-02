/* eslint-disable @typescript-eslint/no-require-imports */
const { chromium } = require('playwright');
const { createClient } = require('@supabase/supabase-js');
const { createHash, createHmac } = require('crypto');
const fs = require('fs'), os = require('os'), path = require('path'), { spawn, execFileSync } = require('child_process');
const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
// "Entregar à oficina" de ponta a ponta (gestor, 01/01/2027): PCP, fila, o robô DE VERDADE numa tela de OS SIMULADA, e a
// conferência. Dados FICTÍCIOS (OS 7940xx), só banco local e testes/bling-simulado.mjs; nunca fala com o Bling real.
// Uso: node --env-file=.env.local testes/telas-baixa-nativa.cjs [pasta-prints]
const B = process.env.BASE_URL || 'http://127.0.0.1:3000', S = 'http://127.0.0.1:3999', DB = process.env.DB_URL || 'postgresql://postgres:postgres@127.0.0.1:54322/postgres', shots = process.argv[2];
if (!/127\.0\.0\.1/.test(process.env.NEXT_PUBLIC_SUPABASE_URL)) throw new Error('só no banco local');
const psql = (sql) => execFileSync('psql', [DB, '-v', 'ON_ERROR_STOP=1', '-Atqc', sql]).toString().trim();
const sim = async (c, corpo) => (await fetch(S + c, corpo === undefined ? {} : { method: 'POST', body: JSON.stringify(corpo) })).json();
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
const ESCOVA = 6003, ROTOR = 6002, APROV = { id: 9002, valor: 0, nome: 'Aprovada' }, EQ = 'FURADEIRA GSB 13 RE 220V BOSCH';
const CHAVE = 'ab'.repeat(32), pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'robo-'));
fs.writeFileSync(path.join(pasta, 'chave.txt'), CHAVE);
if (!fs.existsSync('robo-estoque/node_modules/playwright')) { fs.mkdirSync('robo-estoque/node_modules', { recursive: true }); fs.symlinkSync(path.dirname(require.resolve('playwright/package.json')), 'robo-estoque/node_modules/playwright'); }
(async () => {
  let falhas = 0;
  const ok = (c, t, x) => { console.log((c ? 'OK    ' : 'FALHA ') + t + (c || x === undefined ? '' : ` → ${JSON.stringify(x)}`)); if (!c) falhas++; };
  const conta = { gestor: ['marcus.teste@exemplo.com', 'Gestor-12345', 'gestor', 'Marcus Teste'], pcp: ['henrique.pcp@exemplo.com', 'Pcp-12345', 'pcp', 'Henrique Teste'] };
  for (const [email, password, perfil, nome] of Object.values(conta)) {
    if ((await admin.from('usuarios').select('id').eq('email', email).maybeSingle()).data) continue;
    const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { nome }, app_metadata: { perfil } }); if (error) throw error;
    await espera(500); await admin.from('usuarios').update({ perfil, nome }).eq('id', data.user.id);
  }
  const limpar = () => psql("delete from public.oficina_baixas where tipo = 'estorno' and bling_id between 794000 and 794999; delete from public.oficina_baixas where bling_id between 794000 and 794999; delete from public.oficina_eventos where bling_id between 794000 and 794999; delete from public.os_bling where bling_id between 794000 and 794999; update public.robo_estoque set visto_em = null, estado = 'nunca'");
  const antes = psql("select valor from public.parametros_loja where chave = 'oficina'");
  const regras = (v) => psql(`insert into public.parametros_loja(chave, valor) values ('oficina', '${JSON.stringify(v)}') on conflict (chave) do update set valor = excluded.valor`);
  limpar(); psql(`update public.robo_estoque set chave_hash = '${createHash('sha256').update(CHAVE).digest('hex')}'`);
  const hoje = new Date().toISOString().slice(0, 10), id = (n) => 794000 + n, num = (n) => String(79400 + n);
  const criar = async (n, pecas, { limpa = true, origem = 'Estoque' } = {}) => {
    await sim('/__teste/os', { id: id(n), numero: num(n), data: hoje, dataPrevista: hoje, situacao: APROV, lancado: false, contato: { id: 9007 }, equipamento: EQ, servicos: [], pecas: pecas.map(([p, codigo, quantidade]) => ({ produto: { id: p, codigo, nome: codigo }, quantidade, valorUnitario: 10 })) });
    await sim('/__teste/os-situacao', { id: id(n), situacao: APROV }); await sim('/__teste/os-campos', { id: id(n), lancado: false });
    psql(`delete from public.os_bling where bling_id = ${id(n)}`);
    let r = await admin.from('os_bling').insert({ bling_id: id(n), numero: num(n), situacao_nome: 'Aprovada', situacao_id: 9002, data: hoje, data_prevista: hoje, equipamento: EQ, bruto: {}, origem: 'importacao' }); if (r.error) throw r.error;
    r = await admin.from('os_bling_itens').insert(pecas.map(([, codigo, quantidade], i) => ({ os_bling_id: id(n), tipo: 'peca', ordem: i + 1, codigo, nome: codigo, quantidade }))); if (r.error) throw r.error;
    await separar(n, pecas.map((p) => p[1]), limpa, origem);
  };
  const separar = async (n, codigos, limpa = true, origem = 'Estoque') => {
    const chave = (c) => c.replace(/[^A-Z0-9]/gi, '').toUpperCase();
    let r = await admin.from('oficina_os').upsert({ bling_id: id(n), sacola: 300 + n, lavada_em: limpa ? new Date().toISOString() : null }); if (r.error) throw r.error;
    r = await admin.from('oficina_pecas').upsert(codigos.map((c) => ({ bling_id: id(n), chave: chave(c), situacao: 'ok', origem }))); if (r.error) throw r.error;
  };
  const saldo = async (p) => (await sim('/__teste/estoque', {})).saldos[p], cliques = async () => (await sim('/__teste/tela')).cliques;
  const estado = (n) => psql(`select coalesce((select tipo || ':' || estado from public.oficina_baixas where bling_id = ${id(n)} order by id desc limit 1), '')`);
  const ate = async (fn, quer, ms = 45000) => { const fim = Date.now() + ms; let x; do { x = await fn(); if (x === quer) return x; await espera(400); } while (Date.now() < fim); return x; };
  const blingSit = async (n) => (await sim(`/__teste/os/${id(n)}`)).situacao.nome, motivo = (n) => psql(`select motivo from public.oficina_baixas where bling_id = ${id(n)} order by id desc limit 1`);
  const browser = await chromium.launch(), t = (s) => `[data-teste="${s}"]`, erros = [];
  const entrar = async (c) => { const p = await (await browser.newContext({ viewport: { width: 1366, height: 900 } })).newPage(); p.on('pageerror', (e) => erros.push(e.message)); p.setDefaultTimeout(15000); await p.goto(B + '/login'); await p.fill('#email', c[0]); await p.fill('#senha', c[1]); await p.click('button[type=submit]'); await p.waitForURL(B + '/'); return p; };
  const aviso = async (p) => { const a = p.locator(t('of-aviso')); await a.waitFor(); const x = await a.innerText(); await a.click(); return x; };
  const foto = async (p, nome) => { if (shots) await p.screenshot({ path: `${shots}/${nome}.png` }); };
  let robo = null; process.on('SIGTERM', () => { robo?.kill('SIGKILL'); process.exit(1); });
  const ligar = async (quer = 'pronto') => {
    robo = spawn('node', ['robo-estoque/robo.mjs'], { env: { ...process.env, ROBO_PASTA: pasta, ROBO_ESCONDIDO: '1', ROBO_SISTEMA: B, ROBO_BLING_SIMULADO: S } });
    robo.stdout.on('data', (d) => { if (process.env.VER) process.stdout.write(`   robô: ${d}`); }); robo.stderr.on('data', (d) => process.stdout.write(`   robô erro: ${d}`));
    return ate(() => psql("select estado from public.robo_estoque"), quer, 20000);
  };
  const desligar = async () => { if (robo) { const r = robo; robo = null; const fim = new Promise((f) => r.on('exit', f)); r.kill('SIGKILL'); await fim; } };
  try {
    const g = await entrar(conta.gestor), r = await g.request.get(B + '/api/bling/conectar', { maxRedirects: 0 });
    await g.goto(`${B}/api/bling/retorno?code=codigo-ok&state=${new URL(r.headers()['location']).searchParams.get('state')}`);
    await sim('/__teste/estoque', { alerta: '', falha: 0, saldos: { [ESCOVA]: 5, [ROTOR]: 1 } }); await sim('/__teste/tela', { modo: '', cliques: 0 });
    await criar(1, [[ESCOVA, 'ZT00022', 2], [ROTOR, 'ZT-0001-1', 1]]); await criar(2, [[ESCOVA, 'ZT00022', 1]], { limpa: false }); await criar(3, [[ROTOR, 'ZT-0001-1', 2]]);
    for (const n of [4, 5, 6, 7, 8]) await criar(n, [[ESCOVA, 'ZT00022', 1]]);
    await criar(9, [[ESCOVA, 'ZT00022', 1]], { origem: 'Hunter OS 1' });
    const h = await entrar(conta.pcp);
    const entregar = async (n) => { await h.goto(B + '/pcp'); await h.fill(t('mandar-numero'), num(n)); await h.click(t('mandar')); return aviso(h); };
    const LIGADO = { bling_situacao: [], bling_baixa_nativa: 'teste', bling_so_os: [1, 2, 3, 4, 5, 6, 7, 9].map(num) };
    let x;

    // ── desligado ──
    regras({}); x = await entregar(8);
    ok(/na oficina/.test(x) && /mude para/.test(x) && estado(8) === '' && await cliques() === 0, 'desligado: entrega como hoje, sem robô e sem mexer no Bling', x);
    ok((await fetch(B + '/api/robo-estoque', { method: 'POST', headers: { Authorization: `Bearer ${'cd'.repeat(32)}` }, body: '{"acao":"pegar"}' })).status === 403, 'chave errada não entra');

    // ── conferências antes de pedir ──
    regras(LIGADO); x = await entregar(1); ok(/robô do estoque está fora do ar/.test(x) && estado(1) === '', 'robô desligado: recusa na hora e nada muda', x);
    ok(await ligar() === 'pronto', 'robô ligado, com a lista de OS aberta');
    x = await entregar(2); ok(/ainda não foi lavada/.test(x) && estado(2) === '', 'sem lavar não entrega', x);
    x = await entregar(3); ok(/a OS pede 2 e o saldo no Bling é 1/.test(x) && estado(3) === '', 'falta saldo: diz a peça, e a OS continua Aprovada', x);
    x = await entregar(9); ok(/Hunter/.test(x) && estado(9) === '', 'peça do Hunter não vai para o robô', x);
    ok(await cliques() === 0, 'nenhuma recusa chegou a clicar no Bling');

    // ── baixa ──
    x = await entregar(1); ok(/pedi a baixa/.test(x), 'entrega pedida', x); await foto(h, 'pedida');
    ok(/já há um pedido|Já há um pedido|sendo acertado/.test(await entregar(1)) || estado(1) === 'baixa:confirmada', 'segundo toque não cria outro pedido');
    ok(await ate(() => estado(1), 'baixa:confirmada') === 'baixa:confirmada', 'baixa conferida pelo marcador e pelos saldos', motivo(1));
    ok(await ate(() => blingSit(1), 'Consertar equipamento') === 'Consertar equipamento', 'só depois a OS vai para Consertar equipamento', await blingSit(1));
    ok(await saldo(ESCOVA) === 3 && await saldo(ROTOR) === 0 && await cliques() === 1, 'escova 5 para 3, rotor 1 para 0, um clique só');
    ok(psql(`select (na_oficina_em is not null) || ':' || (sacola is null) from public.oficina_os where bling_id = ${id(1)}`) === 'true:true', 'máquina na oficina e sacola livre');
    const corpo = JSON.stringify({ event: 'stock.updated', date: new Date().toISOString(), data: { produto: { id: ESCOVA }, saldoFisicoTotal: 3, saldoVirtualTotal: 3 } });
    await fetch(B + '/api/bling-avisos', { method: 'POST', body: corpo, headers: { 'x-bling-signature-256': `sha256=${createHmac('sha256', 'segredo-teste').update(corpo).digest('hex')}` } });
    ok(await ate(() => psql(`select jsonb_array_length(coalesce(evidencia->'avisos','[]')) from public.oficina_baixas where bling_id = ${id(1)}`), '1', 8000) === '1', 'o aviso de estoque do Bling fica guardado na baixa');
    await h.goto(B + '/pcp'); ok(/Baixa conferida/.test(await h.locator(t('baixa-' + num(1))).innerText()), 'o PCP vê a baixa conferida'); await foto(h, 'conferida');
    x = await entregar(1); ok(/já está na oficina/.test(x) && await cliques() === 1, 'entregar de novo não baixa de novo', x);

    // ── volta para Orçada ──
    await h.click(`${t('os-' + num(1))} .of-hh button`); const v = h.locator(t('voltar-orcada')); await v.locator('summary').click();
    await v.locator('input:not([type=checkbox])').fill('Cliente desistiu do conserto'); await v.locator('input[type=checkbox]').first().check();
    ok(await v.locator(t('pedir-volta')).isDisabled(), 'com uma peça sem conferir, não dá para pedir'); await v.locator('input[type=checkbox]').nth(1).check(); await foto(h, 'voltar');
    await v.locator(t('pedir-volta')).click(); x = await aviso(h); ok(/enviado ao gestor/.test(x) && estado(1) === 'estorno:autorizar', 'pedido do PCP espera o gestor', x);
    await espera(3000); ok(await saldo(ESCOVA) === 3 && await cliques() === 1, 'sem autorização o robô não faz nada');
    ok(await h.locator(t('baixa-autorizar')).count() === 0, 'o PCP não vê o botão de autorizar');
    await g.goto(B + '/pcp'); await foto(g, 'autorizar'); await g.click(t('baixa-autorizar')); ok(/autorizada/.test(await aviso(g)), 'gestor autoriza');
    ok(await ate(() => estado(1), 'estorno:confirmada') === 'estorno:confirmada' && await ate(() => blingSit(1), 'Orçada') === 'Orçada', 'estorno conferido e OS em Orçada', [estado(1), await blingSit(1), motivo(1)]);
    const sits = (await sim('/__escritas')).escritas.filter((e) => e.caminho.startsWith(`/ordens/servico/${id(1)}/`)).slice(-3).map((e) => e.caminho.split('/').pop());
    ok(sits.length === 3 && sits[1] === '9002', 'passou por Aprovada antes de Orçada', sits);
    ok(await saldo(ESCOVA) === 5 && await saldo(ROTOR) === 1, 'saldos de volta ao começo');
    ok(psql(`select count(*) from public.oficina_pecas where bling_id = ${id(1)}`) === '0', 'a separação recomeça do zero');

    // ── nova baixa na mesma OS, e estorno pedido pelo gestor ──
    await sim('/__teste/os-situacao', { id: id(1), situacao: APROV }); psql(`update public.os_bling set situacao_nome = 'Aprovada', situacao_id = 9002 where bling_id = ${id(1)}`); await separar(1, ['ZT00022', 'ZT-0001-1']);
    x = await entregar(1); ok(await ate(() => estado(1), 'baixa:confirmada') === 'baixa:confirmada' && await saldo(ESCOVA) === 3, 'aprovada de novo: nova baixa conferida', x);
    await ate(() => blingSit(1), 'Consertar equipamento');

    // ── a resposta do Bling se perde depois do clique ──
    let c = await cliques(); await sim('/__teste/tela', { modo: 'cai' }); x = await entregar(4);
    ok(await ate(() => estado(4), 'baixa:confirmada') === 'baixa:confirmada' && await cliques() === c + 1 && await saldo(ESCOVA) === 2, 'caiu depois do clique: olha de novo, confirma e não repete', [estado(4), motivo(4)]);

    // ── o robô morre com o clique dado ──
    c = await cliques(); await desligar();
    psql(`insert into public.oficina_baixas (bling_id, numero, tipo, itens, deposito_id, deposito, estado, autor, pegou_em, clicou_em) values (${id(5)}, '${num(5)}', 'baixa', '[{"produto":${ESCOVA},"codigo":"ZT00022","nome":"ESCOVA","qtd":1,"antes":2}]', 1, 'Geral', 'clicando', 'Henrique', now() - interval '5 minutes', now() - interval '5 minutes')`);
    await sim('/__tela/estoque', { id: id(5), sinal: -1 }); await ligar();
    ok(await ate(() => estado(5), 'baixa:incerta') === 'baixa:incerta', 'robô sumiu no meio: fica em dúvida'); await espera(3000); ok(await cliques() === c + 1 && estado(5) === 'baixa:incerta', 'e ninguém repete sozinho');
    ok(/acertado|em aberto/.test(await entregar(5)), 'com a dúvida aberta, não dá para pedir outra vez');
    await h.goto(B + '/pcp'); await foto(h, 'duvida'); await h.locator(t('baixa-' + num(5))).locator(t('baixa-olhar')).click(); await aviso(h);
    ok(await ate(() => estado(5), 'baixa:confirmada') === 'baixa:confirmada' && await cliques() === c + 1, '"Conferir de novo" só olha, e confirma', motivo(5));

    // ── alguém lançou à mão antes ──
    c = await cliques(); await sim('/__teste/os-campos', { id: id(6), lancado: true }); x = await entregar(6);
    ok(await ate(() => estado(6), 'baixa:divergente') === 'baixa:divergente' && await cliques() === c, 'já estava lançada no Bling: não clica e chama uma pessoa', motivo(6));
    await h.goto(B + '/pcp'); const d = h.locator(t('baixa-' + num(6))); await d.locator('summary').click(); await d.locator('input').fill('Lancei eu mesmo às 10h'); await d.locator('button:has-text("A baixa aconteceu")').click(); await aviso(h);
    ok(estado(6) === 'baixa:confirmada' && /Henrique conferiu/.test(motivo(6)), 'a pessoa confere e fica com o nome dela', motivo(6));

    // ── o saldo acaba entre o pedido e o clique; dois pedidos ao mesmo tempo ──
    await desligar(); psql("update public.robo_estoque set visto_em = now(), estado = 'pronto'"); await sim('/__teste/estoque', { saldos: { [ESCOVA]: 1 } });
    x = await entregar(7); ok(estado(7) === 'baixa:pendente', 'pedido na fila', x);
    const dup = await Promise.all([1, 2, 3].map(() => admin.rpc('baixa_pedir', { p_bling: id(7), p_tipo: 'baixa', p_itens: [{ produto: ESCOVA, qtd: 1 }], p_deposito: 1, p_deposito_nome: '', p_por: null, p_autor: 'x' })));
    ok(dup.every((y) => y.error?.message === 'BAIXA_ABERTA') && psql(`select count(*) from public.oficina_baixas where bling_id = ${id(7)}`) === '1', 'três pedidos ao mesmo tempo: o banco recusa todos');
    c = await cliques(); await sim('/__teste/estoque', { saldos: { [ESCOVA]: 0 } }); await ligar();
    ok(await ate(() => estado(7), 'baixa:recusada') === 'baixa:recusada' && await cliques() === c && /saldo no Bling é 0/.test(motivo(7)) && await blingSit(7) === 'Aprovada', 'vendeu a última no meio: não clica e a OS continua Aprovada', motivo(7));

    // ── Bling sem login ──
    await desligar(); await sim('/__teste/tela', { modo: 'login' }); psql("update public.robo_estoque set estado = 'nunca'"); 
    ok(await ligar('sem_login') === 'sem_login', 'sem login o robô avisa e espera'); await sim('/__teste/estoque', { saldos: { [ESCOVA]: 3 } }); x = await entregar(7); ok(/entre no Bling/.test(x), 'e o PCP fica sabendo por quê', x);
    ok(erros.length === 0, 'nenhum erro nas telas', erros);
  } catch (e) { console.log('FALHA parou:', e.message.split('\n').slice(0, 4).join(' | ')); falhas++; }
  finally {
    await desligar(); await sim('/__teste/tela', { modo: '' }).catch(() => {}); limpar();
    psql(antes ? `update public.parametros_loja set valor = '${antes.replaceAll("'", "''")}' where chave = 'oficina'` : "delete from public.parametros_loja where chave = 'oficina'");
    await browser.close(); fs.rmSync(pasta, { recursive: true, force: true });
  }
  console.log(falhas ? `\n${falhas} falha(s)` : '\nTudo certo'); process.exit(falhas ? 1 : 0);
})();
