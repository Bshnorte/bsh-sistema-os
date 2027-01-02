/* eslint-disable @typescript-eslint/no-require-imports */
const { chromium } = require('playwright');
const { createClient } = require('@supabase/supabase-js');
const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
// Congelar pela Chavinha e entregar à oficina fora da vez (gestor, 01/01/2027). Dados FICTÍCIOS (OS 793xx), só banco local.
// Uso: node --env-file=.env.local testes/telas-chavinha-gelo.cjs [pasta-prints]
const B = process.env.BASE_URL || 'http://127.0.0.1:3000', DB = process.env.DB_URL || 'postgresql://postgres:postgres@127.0.0.1:54322/postgres', S = process.env.BLING_API_SIMULADO_LOCAL || 'http://127.0.0.1:3999', shots = process.argv[2];
if (!/127\.0\.0\.1/.test(process.env.NEXT_PUBLIC_SUPABASE_URL)) throw new Error('só no banco local');
const psql = (sql) => require('child_process').execFileSync('psql', [DB, '-v', 'ON_ERROR_STOP=1', '-Atqc', sql], { stdio: ['ignore', 'pipe', 'pipe'] }).toString().trim();
const t = (s) => `[data-teste="${s}"]`, dorme = (ms) => new Promise((r) => setTimeout(r, ms));
const dia = (n) => new Date(Date.now() - 4 * 3600e3 + n * 864e5).toISOString().slice(0, 10);
(async () => {
  let falhas = 0;
  const ok = (c, x, d) => { console.log((c ? 'OK    ' : 'FALHA ') + x + (c || d === undefined ? '' : ` → ${JSON.stringify(d)}`)); if (!c) falhas++; };
  const contas = { pcp: ['henrique.pcp@exemplo.com', 'Pcp-12345', 'pcp', 'Henrique Teste'], consultor: ['consultor.teste@exemplo.com', 'Consultor-12345', 'vendedor', 'Consultor Teste'] };
  for (const [email, password, perfil, nome] of Object.values(contas)) {
    if ((await admin.from('usuarios').select('id').eq('email', email).maybeSingle()).data) continue;
    const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { nome }, app_metadata: { perfil } }); if (error) throw error;
    await dorme(500); await admin.from('usuarios').update({ perfil, nome }).eq('id', data.user.id);
  }
  const limpar = () => psql("delete from public.compras_itens where bling_id between 793000 and 793999; delete from public.oficina_sugestoes; update public.leitura_rapida set em_execucao_desde = null; delete from public.os_bling where bling_id between 793000 and 793999;");
  const x = async (p) => { const r = await p; if (r.error) throw r.error; return r.data; }, id = (n) => 793000 + n, num = (n) => String(79300 + n);
  limpar();
  const os = (n, sit, sitId, saida, eq) => ({ bling_id: id(n), numero: num(n), situacao_nome: sit, situacao_id: sitId, data: dia(-3), data_prevista: saida, total: 500, equipamento: eq, bruto: {}, origem: 'importacao' });
  const L = [os(1, 'Aprovada', 9002, dia(30), 'ESMERILHADEIRA 9557HN 220V MAKITA'), os(2, 'Consertar equipamento', 9003, dia(30), 'FURADEIRA GSB 13 RE 220V BOSCH'), os(3, 'Aprovada', 9002, dia(3), 'MARTELO GSH 11 E 220V BOSCH'), os(4, 'Em aberto', 9007, null, 'FURADEIRA GSB 13 RE 220V BOSCH')];
  await x(admin.from('os_bling').insert(L));
  await x(admin.from('oficina_os').upsert([{ bling_id: id(1), sacola: 88 }], { onConflict: 'bling_id' }));
  const browser = await chromium.launch(), erros = [];
  const entrar = async (c) => {
    const p = await (await browser.newContext({ viewport: { width: 1366, height: 900 }, deviceScaleFactor: 2 })).newPage(); p.setDefaultTimeout(12000);
    p.on('pageerror', (e) => erros.push(e.message)); p.on('console', (m) => { if (m.type() === 'error' && !/realtime/.test(m.text())) erros.push(m.text()); });
    await p.goto(B + '/login'); await p.fill('#email', c[0]); await p.fill('#senha', c[1]); await p.click('button[type=submit]'); await p.waitForURL(B + '/'); return p;
  };
  const foto = async (p, nome) => { if (shots) await p.screenshot({ path: `${shots}/${nome}.png` }); };
  const gelo = (n) => psql(`select coalesce(ate::text, 'manual') || '|' || motivo || '|' || coalesce(liberada_como, 'ativa') from public.oficina_congelamentos where bling_id = ${id(n)} order by id desc limit 1`);
  try {
    const h = await entrar(contas.pcp); await h.goto(B + '/pcp'); await h.click(t('chavinha-botao')); await h.waitForSelector(t('chavinha-texto'));
    const diz = async (p, x2) => { const n = await p.locator(t('chavinha-fala-dela')).count(); await p.fill(t('chavinha-texto'), x2); await p.click(t('chavinha-enviar')); await p.waitForFunction(([s, k]) => document.querySelectorAll(s).length > k, [t('chavinha-fala-dela'), n]); await p.waitForSelector(t('chavinha-pensando'), { state: 'detached' }); return p.locator(t('chavinha-fala-dela')).last().innerText(); };
    const ultima = (p) => p.locator(t('chavinha-fala-dela')).last().innerText(), some = (n) => h.waitForSelector(t(`chavinha-gelo-${num(n)}`), { state: 'detached' });
    const br = (d) => `${d.slice(8)}/${d.slice(5, 7)}`;
    await diz(h, `congele a OS ${num(1)} até ${br(dia(10))} porque o cliente viajou`); await h.waitForSelector(t(`chavinha-gelo-${num(1)}`));
    ok(await h.inputValue(t('chavinha-gelo-dia')) === dia(10) && await h.inputValue(t('chavinha-gelo-motivo')) === 'O cliente viajou', 'mostra OS, dia e motivo para conferir'); ok(gelo(1) === '', 'nada gravado antes de confirmar', gelo(1)); await foto(h, 'c1-confere');
    await h.click(t('chavinha-gelo-confirmar')); await some(1); ok(gelo(1) === `${dia(10)}|O cliente viajou|ativa`, 'confirmou: congelou', gelo(1)); ok(/congelada/.test(await ultima(h)), 'diz o que fez');
    ok(psql(`select texto from public.oficina_eventos where bling_id = ${id(1)} order by id desc limit 1`).startsWith('Congelada, volta'), 'mesmo registro do PCP');
    await h.waitForSelector(`${t(`os-${num(1)}`)}`, { state: 'detached' }); ok(true, 'a tela do PCP atrás já mudou');
    await diz(h, `prorrogue a ${num(1)} por mais 3 dias`); ok(await h.inputValue(t('chavinha-gelo-dia')) === dia(13), 'prorrogar conta do dia marcado'); await h.click(t('chavinha-gelo-confirmar')); await some(1); ok(gelo(1).startsWith(dia(13)), 'prorrogou', gelo(1));
    await diz(h, `congele a ${num(2)}`); ok(await h.locator(t('chavinha-gelo-confirmar')).isDisabled(), 'sem dia nem motivo não confirma'); await h.click(t('chavinha-gelo-nao')); await some(2); ok(gelo(2) === '', 'Não: nada mudou');
    await diz(h, `congele a ${num(3)} até ${br(dia(10))}, cliente pediu para esperar`); await h.click(t('chavinha-gelo-confirmar')); await h.waitForSelector(t('chavinha-gelo-risco')); ok(gelo(3) === '', 'data em risco: avisa antes'); await foto(h, 'c2-risco'); await h.click(t('chavinha-gelo-confirmar')); await some(3); ok(gelo(3).endsWith('ativa'), 'congelou mesmo assim');
    const l = await diz(h, 'quais as próximas liberações?'); ok(l.indexOf(num(3)) > 0 && l.indexOf(num(3)) < l.indexOf(num(1)), 'próximas liberações pela data', l); await foto(h, 'c3-lista');
    ok(new RegExp(`${num(1)} está congelada`).test(await diz(h, `a ${num(1)} está congelada?`)), 'responde sobre uma OS'); ok(/Não achei/.test(await diz(h, 'congele a OS 7999999 até amanhã')), 'OS que não existe');
    await diz(h, `descongele a ${num(1)}`); await h.click(t('chavinha-gelo-confirmar')); await some(1); ok(gelo(1).endsWith('|manual'), 'descongelou', gelo(1));
    await h.setViewportSize({ width: 390, height: 844 }); await diz(h, `congele a ${num(2)}`); await foto(h, 'c4-celular'); ok(await h.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'celular sem rolagem lateral');
    await h.reload(); await h.click(t('chavinha-botao')); await h.waitForSelector(t('chavinha-fala-dela')); ok(await h.locator(t(`chavinha-gelo-${num(2)}`)).count() === 0, 'pedido sem resposta não volta ao recarregar');
    // ── entregar à oficina fora da vez ──
    const P = [...Array.from({ length: 70 }, (_, i) => os(20 + i, 'Aprovada', 9002, dia(5), 'FURADEIRA GSB 13 RE 220V BOSCH')), os(95, 'Aprovada', 9002, dia(40), 'SERRA CIRCULAR 5007 220V MAKITA')];
    await x(admin.from('os_bling').insert(P)); await x(admin.from('oficina_os').upsert(P.map((o) => ({ bling_id: o.bling_id, lavada_em: new Date().toISOString() })), { onConflict: 'bling_id' }));
    await h.setViewportSize({ width: 1366, height: 900 }); await h.goto(B + '/pcp'); await h.fill(t('mandar-numero'), num(95)); await h.click(t('mandar')); await h.waitForSelector(t('fora-da-vez')); const fv = await h.locator(t('fora-da-vez')).innerText();
    const naOficina = () => psql(`select na_oficina_em is not null from public.oficina_os where bling_id = ${id(95)}`); ok(/já estão prontas/.test(fv) && naOficina() === 'f', 'não é a vez dela: pergunta antes, sem entregar', fv); await foto(h, 'c5-fora-da-vez');
    await h.click(t('entregar-fora')); await h.waitForSelector(t('of-aviso')); ok(naOficina() === 't', 'entregou porque a pessoa quis', await h.locator(t('of-aviso')).innerText());
    const c = await entrar(contas.consultor); await c.click(t('chavinha-botao')); await c.waitForSelector(t('chavinha-texto'));
    ok(/é com o PCP ou o gestor/.test(await diz(c, `congele a ${num(2)} até amanhã, aguardando pagamento`)) && await c.locator(t('chavinha-gelo-confirmar')).count() === 0, 'consultor não congela'); ok(/1 OS congelada/.test(await diz(c, 'quais OS estão congeladas?')), 'consultor consulta');
    ok(!erros.length, 'sem erro no navegador', erros);
  } catch (e) { ok(false, 'parou: ' + e.message.split('\n').slice(0, 4).join(' ')); } finally { limpar(); await browser.close(); }
  console.log(falhas ? `\n${falhas} FALHA(S)` : '\nTudo certo.'); process.exit(falhas ? 1 : 0);
})();
