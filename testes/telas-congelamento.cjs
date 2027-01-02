/* eslint-disable @typescript-eslint/no-require-imports */
const { chromium } = require('playwright');
const { createClient } = require('@supabase/supabase-js');
const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
// Chave "Congelada" no PCP (gestor, 01/01/2027). Dados FICTÍCIOS (OS 7950xx), só banco local. A parte da rotina precisa do
// testes/bling-simulado.mjs e do Bling simulado conectado (testes/telas-bling.cjs).
// Uso: node --env-file=.env.local testes/telas-congelamento.cjs [pasta-prints]
const B = process.env.BASE_URL || 'http://127.0.0.1:3000', DB = process.env.DB_URL || 'postgresql://postgres:postgres@127.0.0.1:54322/postgres', S = process.env.BLING_API_SIMULADO_LOCAL || 'http://127.0.0.1:3999', shots = process.argv[2];
if (!/127\.0\.0\.1/.test(process.env.NEXT_PUBLIC_SUPABASE_URL)) throw new Error('só no banco local');
const psql = (sql) => require('child_process').execFileSync('psql', [DB, '-v', 'ON_ERROR_STOP=1', '-Atqc', sql], { stdio: ['ignore', 'pipe', 'pipe'] }).toString().trim();
const recusa = (sql) => { try { psql(sql); return ''; } catch (e) { return String(e.stderr); } };
const t = (s) => `[data-teste="${s}"]`, dorme = (ms) => new Promise((r) => setTimeout(r, ms));
const dia = (n) => new Date(Date.now() - 4 * 3600e3 + n * 864e5).toISOString().slice(0, 10);
(async () => {
  let falhas = 0;
  const ok = (c, x, d) => { console.log((c ? 'OK    ' : 'FALHA ') + x + (c || d === undefined ? '' : ` → ${JSON.stringify(d)}`)); if (!c) falhas++; };
  const contas = { pcp: ['henrique.pcp@exemplo.com', 'Pcp-12345', 'pcp', 'Henrique Teste'], gestor: ['marcus.teste@exemplo.com', 'Gestor-12345', 'gestor', 'Marcus Teste'] };
  for (const [email, password, perfil, nome] of Object.values(contas)) {
    if ((await admin.from('usuarios').select('id').eq('email', email).maybeSingle()).data) continue;
    const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { nome }, app_metadata: { perfil } }); if (error) throw error;
    await dorme(500); await admin.from('usuarios').update({ perfil, nome }).eq('id', data.user.id);
  }
  const limpar = () => psql("delete from public.compras_itens where bling_id between 795000 and 795999; delete from public.oficina_sugestoes; update public.leitura_rapida set em_execucao_desde = null; delete from public.os_bling where bling_id between 795000 and 795999;");
  const x = async (p) => { const r = await p; if (r.error) throw r.error; return r.data; }, id = (n) => 795000 + n, num = (n) => String(79500 + n);
  limpar();
  const os = (n, sit, sitId, saida, eq) => ({ bling_id: id(n), numero: num(n), situacao_nome: sit, situacao_id: sitId, data: dia(-3), data_prevista: saida, total: 500, equipamento: eq, bruto: {}, origem: 'importacao' });
  const L = [os(1, 'Aprovada', 9002, dia(30), 'ESMERILHADEIRA 9557HN 220V MAKITA'), os(2, 'Consertar equipamento', 9003, dia(30), 'FURADEIRA GSB 13 RE 220V BOSCH'), os(3, 'Aprovada', 9002, dia(3), 'MARTELO GSH 11 E 220V BOSCH'), os(4, 'Em aberto', 9007, null, 'FURADEIRA GSB 13 RE 220V BOSCH')];
  await x(admin.from('os_bling').insert(L));
  for (const o of L) await fetch(S + '/__teste/os', { method: 'POST', body: JSON.stringify({ id: o.bling_id, numero: Number(o.numero), data: o.data, dataPrevista: o.data_prevista, situacao: { id: o.situacao_id, nome: o.situacao_nome }, contato: { id: 1, nome: 'x' } }) }).catch(() => {});
  await x(admin.from('os_bling_itens').insert([[1, 1, 'ZT-0001-1'], [1, 2, 'ZT-9990-9'], [2, 1, 'ZT-7770-7'], [3, 1, 'ZT-0001-1']].map(([n, ordem, codigo]) => ({ os_bling_id: id(n), tipo: 'peca', ordem, codigo, nome: 'PECA ' + codigo, quantidade: 1, valor_unitario: 80 }))));
  await x(admin.from('oficina_os').upsert([{ bling_id: id(1), sacola: 88 }], { onConflict: 'bling_id' }));
  await x(admin.from('oficina_pecas').upsert([{ bling_id: id(1), chave: 'ZT00011', situacao: 'ok', origem: 'Estoque' }, { bling_id: id(1), chave: 'ZT99909', situacao: 'falta' }], { onConflict: 'bling_id,chave' }));
  const [lote] = await x(admin.from('compras_lotes').insert([{ situacao: 'cotando' }]).select('id'));
  await x(admin.from('compras_itens').insert([{ lote_id: lote.id, bling_id: id(1), chave: 'ZT99909', codigo: 'ZT-9990-9', nome: 'INTERRUPTOR TESTE', marca: 'Bosch', qtd: 1 }]));
  const browser = await chromium.launch(), erros = [];
  const entrar = async (c) => {
    const p = await (await browser.newContext({ viewport: { width: 1366, height: 900 }, deviceScaleFactor: 2 })).newPage(); p.setDefaultTimeout(12000);
    p.on('pageerror', (e) => erros.push(e.message)); p.on('console', (m) => { if (m.type() === 'error' && !/realtime/.test(m.text())) erros.push(m.text()); });
    await p.goto(B + '/login'); await p.fill('#email', c[0]); await p.fill('#senha', c[1]); await p.click('button[type=submit]'); await p.waitForURL(B + '/'); return p;
  };
  const foto = async (p, nome) => { if (shots) await p.screenshot({ path: `${shots}/${nome}.png` }); };
  const aviso = async (p) => { const a = p.locator(t('of-aviso')); await a.waitFor(); const s = await a.innerText(); await a.click(); return s; };
  const gelo = (n) => psql(`select coalesce(ate::text, 'manual') || '|' || motivo || '|' || coalesce(liberada_como, 'ativa') from public.oficina_congelamentos where bling_id = ${id(n)} order by id desc limit 1`);
  const rodou = async (c, t2) => { for (let i = 0; i < 20; i++) { if (c()) return ok(true, t2); await dorme(400); } ok(false, t2, c()); };
  try {
    const h = await entrar(contas.pcp); await h.goto(B + '/pcp'); await h.waitForSelector(t(`os-${num(1)}`));
    // ── até uma data, com sacola e peça no lote ──
    await h.click(t(`gelo-${num(1)}`)); await h.waitForSelector(t('janela-gelo'));
    ok(await h.locator(t('gelo-confirmar')).isDisabled(), 'sem dia e sem motivo não congela');
    await h.fill(t('gelo-dia'), dia(5)); await h.click('button:has-text("Cliente pediu para esperar")'); await foto(h, '1-janela');
    await h.click(t('gelo-confirmar')); const r1 = await aviso(h);
    ok(/79501 congelada, volta/.test(r1) && /Saiu da compra: INTERRUPTOR/.test(r1), 'congelou até o dia e tirou da compra o que não foi comprado', r1);
    ok(gelo(1) === `${dia(5)}|Cliente pediu para esperar|ativa`, 'gravou dia e motivo', gelo(1));
    ok(psql(`select sacola from public.oficina_os where bling_id = ${id(1)}`) === '88' && psql(`select situacao from public.oficina_pecas where bling_id = ${id(1)} and chave = 'ZT00011'`) === 'ok' && psql(`select situacao_nome from public.os_bling where bling_id = ${id(1)}`) === 'Aprovada', 'sacola, peça e situação do Bling iguais');
    ok(!(await h.locator(t(`os-${num(1)}`)).count()), 'saiu de Todas');
    await h.click(t('filtro-congeladas')); const c1 = await h.locator(t(`os-${num(1)}`)).innerText();
    ok(/Volta/.test(c1) && /Cliente pediu para esperar/.test(c1) && /Henrique/.test(c1), 'lista: previsão, motivo e quem congelou', c1);
    await foto(h, '2-congeladas');
    // ── mudar para manual ──
    await h.click(t(`gelo-mudar-${num(1)}`)); await h.click(t('gelo-manual')); await h.click(t('gelo-confirmar')); await aviso(h); ok(gelo(1).startsWith('manual|') && psql(`select count(*) from public.oficina_congelamentos where bling_id = ${id(1)}`) === '1', 'mudou o prazo no mesmo congelamento', gelo(1));
    // ── risco avisado antes ──
    await h.click(t('filtro-todas')); await h.click(t(`gelo-${num(3)}`)); await h.fill(t('gelo-dia'), dia(3)); await h.fill(t('gelo-motivo'), 'Aguardando retorno'); await h.click(t('gelo-confirmar'));
    await h.waitForSelector(t('gelo-risco')); ok(!gelo(3), 'com risco, mostra antes e ainda não gravou'); await foto(h, '3-risco');
    await h.click(t('gelo-confirmar')); ok(/79503 congelada/.test(await aviso(h)) && gelo(3).endsWith('ativa'), 'congelou mesmo assim');
    // ── trabalho em andamento ──
    psql(`insert into public.oficina_trabalhos(bling_id, tipo, pessoa) values (${id(2)}, 'm', 'adayan')`);
    await h.goto(B + '/pcp'); await h.click(t(`gelo-${num(2)}`)); await h.fill(t('gelo-dia'), dia(2)); await h.fill(t('gelo-motivo'), 'Teste'); await h.click(t('gelo-confirmar')); const r2 = await aviso(h);
    ok(/Adayan está trabalhando/.test(r2) && !gelo(2), 'com alguém na máquina não congela', r2);
    ok(/em_curso/.test(psql(`select public.oficina_congelar(${id(2)}, null, 'teste', null)`)), 'o banco também recusa');
    ok(/OS congelada/.test(recusa(`insert into public.oficina_trabalhos(bling_id, tipo, pessoa) values (${id(1)}, 'l', 'gabriel')`)), 'ninguém começa a congelada');
    // ── Programação, busca e orçamento ──
    await h.goto(B + '/pcp/programacao'); await h.waitForSelector(t('quadro')); ok(!(await h.locator(`${t('quadro')} >> text=${num(1)}`).count()), 'fora do cronograma');
    await h.click(t('filtro-congeladas')); ok(await h.locator(t(`linha-os-${num(1)}`)).count() === 1 && await h.locator(t(`linha-os-${num(3)}`)).count() === 1, 'lista Congeladas na Programação'); await h.locator(t('lista')).scrollIntoViewIfNeeded(); await foto(h, '4-programacao');
    await h.fill(t('busca-campo'), num(1)); await h.waitForSelector(t('ficha')); ok(/Congelada/.test(await h.locator(t('ficha')).innerText()), 'a busca acha a congelada'); await foto(h, '5-busca');
    await h.locator(`${t('ficha')} ${t(`gelo-${num(1)}`)}`).click(); ok(/descongelada/.test(await aviso(h)) && gelo(1).endsWith('|manual'), 'a chave na ficha descongela', gelo(1));
    await h.fill(t('busca-campo'), num(4)); await h.locator(`${t('ficha')} ${t(`gelo-${num(4)}`)}`).click(); await h.click(t('gelo-manual')); await h.fill(t('gelo-motivo'), 'Orçamento suspenso'); await h.click(t('gelo-confirmar')); ok(/79504 congelada/.test(await aviso(h)), 'congela também o orçamento');
    // ── ordem dos orçamentos ──
    await x(admin.from('os_bling').insert([5, 6].map((n) => ({ ...os(n, 'Em aberto', 9007, null, 'FURADEIRA GSB 13 RE 220V BOSCH'), data: dia(0), contato_bling_id: n === 6 ? 9950 : 9951 })).concat([7, 8].map((n) => ({ ...os(n, 'Finalizada', 9009, null, 'SERRA'), contato_bling_id: 9950 })))));
    await h.goto(B + '/pcp/programacao'); await h.click(t('filtro-orcar')); const ordem = () => h.locator(`${t('lista')} tbody tr`).evaluateAll((l) => l.map((r) => r.dataset.teste));
    const o1 = await ordem(); ok(o1.indexOf(`linha-os-${num(6)}`) < o1.indexOf(`linha-os-${num(5)}`) && /recorrente/.test(await h.locator(t(`porque-${num(6)}`)).innerText()), 'cliente recorrente na frente, com o porquê', o1);
    await h.locator(`${t(`linha-os-${num(5)}`)} .of-num`).click(); await h.click(t('na-loja')); ok(/próxima a orçar/.test(await aviso(h)), 'marcou cliente esperando na loja');
    await h.waitForFunction((n) => document.querySelector(`[data-teste="lista"] tbody tr`).dataset.teste === n, `linha-os-${num(5)}`); ok(/esperando na loja/.test(await h.locator(t(`porque-${num(5)}`)).innerText()), 'virou o primeiro da fila'); await h.locator(t('lista')).scrollIntoViewIfNeeded(); await foto(h, '9-ordem');
    await h.goto(B + '/pcp'); await h.waitForSelector(t(`os-${num(1)}`)); ok(true, 'a descongelada voltou ao Painel');
    // ── a busca no topo das outras abas ──
    for (const aba of ['/pcp', '/pcp/compra', '/pcp/sacolas', '/pcp/parados', '/pcp/compativeis', '/pcp/otimizacao', '/pcp/programacao']) { await h.goto(B + aba); await h.waitForSelector(t('busca-campo')); ok(await h.locator(t('busca-campo')).count() === 1, `${aba}: uma busca no topo`); }
    await h.goto(B + '/pcp/sacolas'); await h.fill(t('busca-campo'), num(3)); await h.waitForSelector(t('ficha')); ok(/Congelada/.test(await h.locator(t('ficha')).innerText()), 'outra aba acha a congelada');
    await h.fill(t('busca-campo'), 'bosch'); await h.waitForSelector(t('lado-a-lado')); const ll = await h.locator(t('lado-a-lado')).innerText(); ok(/79502/.test(ll) && /Agora/.test(ll) && /79504/.test(ll), 'lado a lado, com o que está em andamento', ll); await foto(h, '7-lado-a-lado');
    await h.fill(t('busca-campo'), num(3)); await h.locator(`${t('ficha')} .of-num`).click(); await h.waitForSelector(t('of-janela')); ok(true, 'abre a OS sem sair da aba'); await h.keyboard.press('Escape');
    await h.goto(B + '/pcp'); await h.waitForSelector(t(`os-${num(1)}`));
    // ── celular ──
    await h.setViewportSize({ width: 390, height: 844 }); await h.click(t('filtro-congeladas')); ok(await h.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'celular sem rolagem lateral'); await h.locator(t(`os-${num(3)}`)).scrollIntoViewIfNeeded(); await foto(h, '6-celular'); await h.fill(t('busca-campo'), 'bosch'); await h.waitForSelector(t('lado-a-lado')); await h.evaluate(() => scrollTo(0, 0)); ok(await h.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'busca no celular sem rolagem lateral'); await foto(h, '8-busca-celular');
    // ── a rotina descongela no dia, e encerra a que saiu ──
    psql(`update public.oficina_congelamentos set ate = '${dia(0)}' where bling_id = ${id(3)} and liberada_em is null; update public.os_bling set situacao_nome = 'Orçada', situacao_id = 9001 where bling_id = ${id(4)}`);
    await fetch(S + '/__teste/os-situacao', { method: 'POST', body: JSON.stringify({ id: id(4), situacao: { id: 9001, valor: 0, nome: 'Orçada' } }) });
    const r = await fetch(B + '/api/importacao/programacao', { method: 'POST', headers: { 'x-atualizacao-segredo': psql('select segredo from public.atualizacao_os_bling where id = 1') } });
    ok(r.status === 200, 'a rotina rodou', [r.status, await r.text()]);
    await rodou(() => gelo(3).endsWith('|data'), 'chegou o dia: descongelou sozinha'); await rodou(() => gelo(4).endsWith('|saiu'), 'saiu da oficina no Bling: congelamento encerrado');
    // ── data combinada em risco: avisa uma vez, e só se durar ──
    const r9 = os(9, 'Consertar equipamento', 9003, psql("select to_char(now() at time zone 'America/Manaus', 'YYYY-MM-DD')"), 'MARTELO GSH 11 E 220V BOSCH'), chama = async () => { psql('update public.leitura_rapida set em_execucao_desde = null'); await fetch(B + '/api/importacao/programacao', { method: 'POST', headers: { 'x-atualizacao-segredo': psql('select segredo from public.atualizacao_os_bling where id = 1') } }); await dorme(3000); };
    await x(admin.from('os_bling').insert([r9])); await fetch(S + '/__teste/os', { method: 'POST', body: JSON.stringify({ id: id(9), numero: Number(num(9)), data: r9.data, dataPrevista: r9.data_prevista, situacao: { id: 9003, nome: 'Consertar equipamento' }, contato: { id: 1, nome: 'x' } }) });
    const linha = () => psql(`select count(*) filter (where avisada_em is null) || '/' || count(*) filter (where avisada_em is not null) from public.oficina_sugestoes where chave like 'risco:${id(9)}:%'`), recados = () => Number(psql(`select count(*) from public.chavinha_mensagens where texto like 'Data combinada em risco%${num(9)}%'`)), antes = recados();
    await chama(); ok(linha() === '1/0' && recados() === antes, 'primeira vez: só anota', linha());
    psql(`update public.oficina_sugestoes set vista_em = now() - interval '20 minutes' where chave like 'risco:${id(9)}:%'`); await chama(); const d1 = recados(); ok(linha() === '0/1' && d1 > antes, 'durou: avisa', [linha(), d1 - antes]);
    await chama(); ok(recados() === d1, 'não repete');
    ok(Number(psql(`select count(*) from public.oficina_eventos where bling_id between 795001 and 795004 and (texto ilike '%congel%')`)) >= 6, 'tudo no histórico da OS');
    ok(!erros.length, 'sem erro no navegador', erros);
  } catch (e) { ok(false, 'parou: ' + e.message.split('\n')[0]); } finally { limpar(); psql(`delete from public.compras_lotes where id = ${lote.id}`); await browser.close(); }
  console.log(falhas ? `\n${falhas} FALHA(S)` : '\nTudo certo.'); process.exit(falhas ? 1 : 0);
})();
