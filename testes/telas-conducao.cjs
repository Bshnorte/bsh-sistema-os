/* eslint-disable @typescript-eslint/no-require-imports */
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const { createClient } = require('@supabase/supabase-js');
const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
// Lista da manhã, "Faça agora" e posição (gestor, 26/12/2026). Dados FICTÍCIOS (OS 7930xx), só banco local, com o
// testes/bling-simulado.mjs no ar e o build feito. Sobe três servidores, cada um numa hora do dia 28/12/2026 (segunda).
// Uso: node --env-file=.env.local testes/telas-conducao.cjs /pasta/para/prints
const DB = process.env.DB_URL || 'postgresql://postgres:postgres@127.0.0.1:54322/postgres', shots = process.argv[2];
const psql = (sql) => require('child_process').execFileSync('psql', [DB, '-v', 'ON_ERROR_STOP=1', '-Atqc', sql]).toString().trim();
const t = (s) => `[data-teste="${s}"]`, dorme = (ms) => new Promise((r) => setTimeout(r, ms));
const servidores = [];
const subir = async (porta, hora) => {
  servidores.push(spawn('node', ['node_modules/next/dist/bin/next', 'start', '-p', String(porta)], { env: { ...process.env, RELOGIO: `2026-12-28T${hora}:00-04:00`, NODE_OPTIONS: '--require ./testes/relogio.cjs' }, stdio: 'ignore' }));
  const B = `http://127.0.0.1:${porta}`;
  for (let i = 0; i < 40; i++) { if (await fetch(B + '/login').then((r) => r.ok, () => false)) return B; await dorme(500); }
  throw new Error('servidor não subiu');
};
(async () => {
  let falhas = 0;
  const ok = (c, x, d) => { console.log((c ? 'OK    ' : 'FALHA ') + x + (c || d === undefined ? '' : ` → ${d}`)); if (!c) falhas++; };
  const contas = { gestor: ['marcus.teste@exemplo.com', 'Gestor-12345', 'gestor', 'Marcus Teste'], pcp: ['henrique.pcp@exemplo.com', 'Pcp-12345', 'pcp', 'Henrique Teste'] };
  for (const [email, password, perfil, nome] of Object.values(contas)) {
    if ((await admin.from('usuarios').select('id').eq('email', email).maybeSingle()).data) continue;
    const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { nome }, app_metadata: { perfil } }); if (error) throw error;
    await dorme(500); await admin.from('usuarios').update({ perfil, nome }).eq('id', data.user.id);
  }
  const limpar = () => psql("delete from public.pcp_passos; delete from public.compras_cotacoes; delete from public.compras_itens; delete from public.compras_lotes; delete from public.oficina_sugestoes; update public.leitura_rapida set em_execucao_desde = null; update public.oficina_plano set ordem = null, minimos = '{}'; delete from public.os_bling where bling_id between 790000 and 793999;");
  limpar();
  const os = (n, saida, eq, sit = 'Aprovada') => ({ bling_id: 793000 + n, numero: String(79300 + n), situacao_nome: sit, situacao_id: sit === 'Aprovada' ? 9002 : 9003, data: '2026-12-21', data_prevista: saida, total: 500, equipamento: eq, bruto: {}, origem: 'importacao' });
  const pc = (n, ordem, codigo, nome) => ({ os_bling_id: 793000 + n, tipo: 'peca', ordem, codigo, nome, quantidade: 1, valor_unitario: 80 });
  const x = async (p) => { const r = await p; if (r.error) throw r.error; return r.data; };
  await x(admin.from('os_bling').insert([os(1, '2026-12-30', 'ESMERILHADEIRA 9557HN 220V MAKITA'), os(2, '2026-12-30', 'FURADEIRA GSB 13 RE 220V BOSCH'), os(3, '2026-12-31', 'MARTELO GSH 11 E 220V BOSCH'), os(4, '2026-12-31', 'SERRA MARMORE 4100NH 220V MAKITA'), os(5, '2026-12-10', 'LIXADEIRA GWS 7 220V BOSCH')]));
  // Fora da janela de decisão do passo 1: já estavam aprovadas.
  psql('delete from public.os_bling_situacoes where bling_id between 793000 and 793999');
  await x(admin.from('os_bling_itens').insert([pc(1, 1, 'ZT-0001-1', 'ROTOR TESTE'), pc(1, 2, 'ZT00022', 'ESCOVA TESTE'), pc(2, 1, 'ZT-9990-9', 'INTERRUPTOR TESTE'), pc(3, 1, 'ZT-7770-7', 'CORREIA TESTE'), pc(4, 1, 'ZT-0001-1', 'ROTOR TESTE'), pc(5, 1, 'ZT00022', 'ESCOVA TESTE')]));
  const chaves = Object.fromEntries((await Promise.all(['ZT-0001-1', 'ZT-9990-9', 'ZT-7770-7'].map(async (c) => [c, c.replace(/[^A-Z0-9]/g, '')]))));
  await x(admin.from('oficina_os').upsert([{ bling_id: 793001, sacola: 71 }], { onConflict: 'bling_id' }));
  await x(admin.from('oficina_pecas').upsert([{ bling_id: 793001, chave: chaves['ZT-0001-1'], situacao: 'ok', origem: 'Estoque' }, { bling_id: 793002, chave: chaves['ZT-9990-9'], situacao: 'falta' }, { bling_id: 793003, chave: chaves['ZT-7770-7'], situacao: 'falta' }], { onConflict: 'bling_id,chave' }));
  const [l1, l2] = await x(admin.from('compras_lotes').insert([{ situacao: 'cotando' }, { situacao: 'comprado' }]).select('id'));
  const item = (lote, n, codigo, nome, m = {}) => ({ lote_id: lote, bling_id: 793000 + n, chave: chaves[codigo], codigo, nome, marca: 'Bosch', qtd: 1, situacao: 'cotando', fornecedor: null, prazo: null, decidido_em: null, ...m });
  await x(admin.from('compras_itens').insert([item(l1.id, 2, 'ZT-9990-9', 'INTERRUPTOR TESTE'), item(l2.id, 3, 'ZT-7770-7', 'CORREIA TESTE', { situacao: 'comprada', fornecedor: 'Xavier', prazo: '24 horas', decidido_em: '2026-12-24T15:00:00Z' })]));
  await x(admin.from('compras_cotacoes').insert([{ lote_id: l1.id, grupo: chaves['ZT-9990-9'], fornecedor: 'Gama', marcado: true, enviado_em: '2026-12-28T12:30:00Z' }]));

  const browser = await chromium.launch(), erros = [];
  const entrar = async (B, c, width = 1366) => {
    const p = await (await browser.newContext({ viewport: { width, height: 900 }, deviceScaleFactor: 2 })).newPage(); p.setDefaultTimeout(12000);
    p.on('pageerror', (e) => erros.push(e.message)); p.on('console', (m) => { if (m.type() === 'error') erros.push(m.text()); });
    await p.goto(B + '/login'); await p.fill('#email', c[0]); await p.fill('#senha', c[1]); await p.click('button[type=submit]'); await p.waitForURL(B + '/'); return p;
  };
  const foto = async (p, nome) => { if (shots) await p.screenshot({ path: `${shots}/${nome}.png`, fullPage: true }); };
  const aviso = async (p) => { const a = p.locator(t('of-aviso')); await a.waitFor(); const s = await a.innerText(); await a.click(); return s; };
  const segredo = psql('select segredo from public.atualizacao_os_bling where id = 1');
  const rotina = async (B) => { const r = await fetch(B + '/api/importacao/programacao', { method: 'POST', headers: { 'x-atualizacao-segredo': segredo } }); await dorme(4000); return r.status; };
  const recados = () => psql("select string_agg(chave, ' ' order by chave) from public.oficina_sugestoes where chave like 'manha:%' or chave like 'posicao%'");
  try {
    // As OS do teste não existem no Bling simulado: a leitura não pode tirar elas da programação.
    const sim = process.env.BLING_API_SIMULADO_LOCAL;
    for (const [n, d] of [[1, '2026-12-30'], [2, '2026-12-30'], [3, '2026-12-31'], [4, '2026-12-31'], [5, '2026-12-10']]) await fetch(sim + '/__teste/os', { method: 'POST', body: JSON.stringify({ id: 793000 + n, numero: 79300 + n, data: '2026-12-21', dataPrevista: d, situacao: { id: 9002, nome: 'Aprovada' }, contato: { id: 1, nome: 'x' } }) });

    // ── 7h40 ──
    const A = await subir(3101, '07:40');
    ok(await rotina(A) === 200 && recados() === 'manha:2026-12-28', 'a lista da manhã saiu uma vez', recados());
    await rotina(A); ok(recados() === 'manha:2026-12-28', 'não repete');
    const m = await entrar(A, contas.pcp); await m.goto(A + '/pcp'); await m.waitForSelector(t('manha'));
    const lista = await m.locator(t('manha')).innerText(); console.log(lista);
    ok(!/79305/.test(lista) && /79304/.test(lista), 'vencida há mais de 5 dias não entra na frente'); await foto(m, 'manha');
    await m.click(t('comecar-dia')); await m.waitForSelector(t('faca-agora')); ok(!(await m.locator(t('manha')).count()), 'começar leva ao Faça agora');
    const antes = await m.locator('.of-tt').innerText(); await m.click(t('depois')); await aviso(m); await m.waitForFunction((a) => document.querySelector('.of-tt').innerText !== a, antes); ok(true, '"Agora não" passa para a próxima');
    ok(!(await m.locator(t('posicao')).count()), 'antes das 10h30 não há posição');

    // ── 10h40 ──
    const C = await subir(3102, '10:40');
    await rotina(C); ok(/posicao:2026-12-28:630/.test(recados()), 'pediu a posição das 10h30', recados());
    const h = await entrar(C, contas.pcp); await h.goto(C + '/pcp'); await h.waitForSelector(t('posicao'));
    console.log(await h.locator('.of-conduz').innerText()); await foto(h, 'faca-agora');
    ok(await h.locator(t('pergunta')).count() === 3, 'três perguntas: separação, preço e entrega');
    ok(!/R\$/.test(await h.locator('main').innerText()), 'sem valores');
    ok(!/Conferir se chegou/.test(await h.locator('.of-conduz').innerText()), 'entrega que está na posição não vira tarefa repetida');
    await h.click(`${t('pergunta')} >> text=Ainda esperando`); ok(/Anotado/.test(await aviso(h)), 'resposta com um toque'); await h.waitForFunction(() => document.querySelectorAll('[data-teste=pergunta]').length === 2);
    await h.click(`${t('pergunta')} >> text=Outro dia`); await h.fill(`${t('pergunta')} input[type=date]`, '2027-01-04'); await h.click(`${t('pergunta')} >> text=Salvar`);
    const av = await aviso(h); ok(/79303 vai esperar/.test(av), 'atraso do fornecedor: diz quem vai esperar e avisa Marcus', av);
    await h.click(`${t('pergunta')} >> text=Abrir e terminar`); await h.waitForSelector(t('separar-79301')); ok(true, 'abre a separação que ficou no meio'); await h.keyboard.press('Escape');
    await h.setViewportSize({ width: 390, height: 800 }); ok(await h.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'cabe no celular'); await foto(h, 'faca-agora-celular');

    // ── 11h40 ──
    const D = await subir(3103, '11:40');
    await rotina(D); ok(/posicao-cobra:2026-12-28:630/.test(recados()), '1 hora sem resposta: avisou Marcus', recados());
    const g = await entrar(D, contas.gestor); await g.goto(D + '/pcp'); await g.waitForSelector(t('posicao-gestor')); console.log(await g.locator(t('posicao-gestor')).innerText()); await foto(g, 'posicao-marcus');
    ok(/1 resposta faltando/.test(await g.locator(t('posicao-gestor')).innerText()) && !(await g.locator(t('faca-agora')).count()), 'Marcus só acompanha');
    psql('alter table public.pcp_passos rename to pcp_passos_x'); psql("notify pgrst, 'reload schema'"); await dorme(1500);
    try { await h.goto(C + '/pcp'); ok(await h.locator('.of-kp').count() === 1 && !(await h.locator('.of-conduz').count()), 'sem o SQL, a tela segue como era'); }
    finally { psql('alter table public.pcp_passos_x rename to pcp_passos'); psql("notify pgrst, 'reload schema'"); }
    const bons = erros.filter((e) => !/favicon|Failed to load resource|WebSocket/.test(e)); ok(!bons.length, 'sem erro no navegador', bons.slice(0, 3).join(' | '));
  } catch (e) { ok(false, `parou: ${e.message.split('\n').slice(0, 4).join(' ')}`); for (const c of browser.contexts()) for (const p of c.pages()) await foto(p, `erro-${browser.contexts().indexOf(c)}`).catch(() => {}); }
  finally { if (!process.env.MANTER) limpar(); await browser.close(); servidores.forEach((s) => s.kill()); }
  console.log(falhas ? `\n${falhas} falha(s)` : '\nTudo certo'); process.exit(falhas ? 1 : 0);
})();
