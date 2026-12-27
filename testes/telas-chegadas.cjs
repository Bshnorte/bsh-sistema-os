/* eslint-disable @typescript-eslint/no-require-imports */
const { chromium } = require('playwright');
const { createClient } = require('@supabase/supabase-js');
const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
// Leitura rápida e "O que mudou" (gestor, 26/12/2026). Dados FICTÍCIOS (OS 7920xx), só banco local, com o
// testes/bling-simulado.mjs no ar. Uso: node --env-file=.env.local testes/telas-chegadas.cjs /pasta/para/prints
const B = process.env.BASE_URL || 'http://127.0.0.1:3000', S = process.env.BLING_API_SIMULADO_LOCAL;
const DB = process.env.DB_URL || 'postgresql://postgres:postgres@127.0.0.1:54322/postgres', shots = process.argv[2];
const psql = (sql) => require('child_process').execFileSync('psql', [DB, '-v', 'ON_ERROR_STOP=1', '-Atqc', sql]).toString().trim();
const util = (n) => { const d = new Date(Date.now() - 4 * 3600e3); for (let i = 0; i < n;) { d.setUTCDate(d.getUTCDate() + 1); if (d.getUTCDay() % 6) i++; } return d.toISOString().slice(0, 10); };
const AP = { id: 9002, valor: 0, nome: 'Aprovada' }, AG = { id: 9099, valor: 0, nome: 'Aguardando aprovação' };
const os = (n, situacao, dataPrevista, descricao, m = {}) => ({ id: 792000 + n, numero: 79200 + n, data: util(0), dataPrevista, situacao, contato: { id: 1, nome: 'Fulano Teste' }, total: 0, descricao, equipamento: descricao, pecas: [], servicos: [], ...m });
const posta = (caminho, corpo, h = {}) => fetch(caminho, { method: 'POST', headers: { 'content-type': 'application/json', ...h }, body: JSON.stringify(corpo) });
(async () => {
  let falhas = 0;
  const ok = (c, t, x) => { console.log((c ? 'OK    ' : 'FALHA ') + t + (c || x === undefined ? '' : ` → ${x}`)); if (!c) falhas++; };
  const contas = { gestor: ['marcus.teste@exemplo.com', 'Gestor-12345', 'gestor', 'Marcus Teste'], pcp: ['henrique.pcp@exemplo.com', 'Pcp-12345', 'pcp', 'Henrique Teste'] };
  for (const [email, password, perfil, nome] of Object.values(contas)) {
    if ((await admin.from('usuarios').select('id').eq('email', email).maybeSingle()).data) continue;
    const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { nome }, app_metadata: { perfil } }); if (error) throw error;
    await new Promise((r) => setTimeout(r, 500)); await admin.from('usuarios').update({ perfil, nome }).eq('id', data.user.id);
  }
  const limpar = () => psql("delete from public.oficina_sugestoes; delete from public.programacao_visto; update public.leitura_rapida set em_execucao_desde = null; update public.oficina_plano set ordem = null, minimos = '{}'; delete from public.os_bling where bling_id between 792000 and 792999;");
  limpar();
  const browser = await chromium.launch(), erros = [], t = (s) => `[data-teste="${s}"]`;
  const entrar = async (c) => {
    const p = await (await browser.newContext({ viewport: { width: 1366, height: 900 }, deviceScaleFactor: 2 })).newPage(); p.setDefaultTimeout(12000);
    p.on('pageerror', (e) => erros.push(e.message)); p.on('console', (m) => { if (m.type() === 'error') erros.push(m.text()); });
    await p.goto(B + '/login'); await p.fill('#email', c[0]); await p.fill('#senha', c[1]); await p.click('button[type=submit]'); await p.waitForURL(B + '/'); return p;
  };
  const foto = async (p, nome) => { if (shots) await p.screenshot({ path: `${shots}/${nome}.png`, fullPage: true }); };
  const aviso = async (p) => { const a = p.locator(t('of-aviso')); await a.waitFor(); const x = await a.innerText(); await a.click(); return x; };
  const segredo = psql('select segredo from public.atualizacao_os_bling where id = 1');
  const rodar = async () => {
    // No minuto múltiplo de 5 a rodada só lê a lista: espera passar.
    while (new Date().getUTCMinutes() % 5 === 0) await new Promise((r) => setTimeout(r, 2000));
    const r = await posta(B + '/api/importacao/programacao', {}, { 'x-atualizacao-segredo': segredo }), j = await r.json();
    await new Promise((x) => setTimeout(x, 1500)); return `${r.status} ${j.msg}`;
  };
  try {
    const g = await entrar(contas.gestor);
    const c = await g.request.get(B + '/api/bling/conectar', { maxRedirects: 0 });
    await g.goto(B + `/api/bling/retorno?code=codigo-ok&state=${new URL(c.headers()['location']).searchParams.get('state')}`);
    ok((await posta(B + '/api/importacao/programacao', {}, { 'x-atualizacao-segredo': 'errado' })).status === 403, 'sem o segredo, não roda');
    for (const o of [os(1, AP, util(6), 'ESMERILHADEIRA 9557HN 220V MAKITA', { pecas: [{ id: 1, produto: { codigo: 'ZT1', nome: 'ROTOR' }, quantidade: 1, valor: 50 }] }), os(2, AP, util(7), 'FURADEIRA GSB 13 RE 220V BOSCH'), os(3, AG, util(1), 'MARTELO GSH 11 E 220V BOSCH'), os(4, AG, util(8), 'SERRA MARMORE 4100NH 220V MAKITA')]) { await posta(S + '/__teste/os', o); await posta(S + '/__teste/os-campos', o); } // roda de novo no mesmo simulador
    console.log(await rodar());
    // 3 e 4 ainda não aprovadas: a cópia já existe, como na vida real.
    for (const n of [3, 4]) psql(`insert into public.os_bling (bling_id, numero, situacao_nome, situacao_id, data, data_prevista, total, equipamento, bruto, origem) values (${792000 + n}, '${79200 + n}', 'Aguardando aprovação', 9099, '${util(0)}', '${n === 3 ? util(1) : util(8)}', 0, '${n === 3 ? 'MARTELO GSH 11 E 220V BOSCH' : 'SERRA MARMORE 4100NH 220V MAKITA'}', '{}', 'importacao')`);
    ok(psql('select count(*) from public.os_bling where bling_id in (792001, 792002)') === '2', 'leu as OS da programação');
    const repetida = await rodar(); ok(/mudaram 0/.test(repetida) && /regravadas 0/.test(repetida), 'nada mudou: nada regravado', repetida);

    // Duas vendas aprovadas, uma data e uma peça mudadas no Bling.
    psql("delete from public.programacao_visto");
    for (const id of [792003, 792004]) await posta(S + '/__teste/os-situacao', { id, situacao: AP });
    await posta(S + '/__teste/os-campos', { id: 792002, dataPrevista: util(9) });
    await posta(S + '/__teste/os-campos', { id: 792001, pecas: [{ id: 1, produto: { codigo: 'ZT1', nome: 'ROTOR' }, quantidade: 1, valor: 50 }, { id: 2, produto: { codigo: 'ZT2', nome: 'ESCOVA' }, quantidade: 2, valor: 8 }] });
    psql("update public.os_bling set lido_em = now() - interval '10 minutes' where bling_id = 792001");
    const r = await rodar(); ok(/mudaram 3/.test(r) && /regravadas 1/.test(r), 'leu só o que mudou', r);
    ok(psql("select count(*) from public.oficina_sugestoes where chave like 'chegada:792003:%'") === '1' && psql("select count(*) from public.oficina_sugestoes where chave like 'chegada:792004:%'") === '0', 'avisou Marcus só da que não cabe');

    const h = await entrar(contas.pcp);
    await h.goto(B + '/pcp'); await h.waitForSelector(t('o-que-mudou'));
    const txt = await h.locator(t('o-que-mudou')).innerText(); console.log(txt);
    ok(/79203/.test(txt) && /79204/.test(txt) && /79202/.test(txt) && /Entrou ZT2 \(2\)/.test(txt), 'as quatro mudanças aparecem');
    ok(!/R\$/.test(await h.locator('main').innerText()), 'sem valores');
    ok(/Esperando o Marcus/.test(await h.locator('.of-prazo').innerText()) && !(await h.locator('.of-prazo button').count()), 'PCP vê que espera o Marcus, sem botão'); await foto(h, 'pcp-henrique');
    await h.goto(B + '/pcp/programacao'); await h.waitForSelector(t('o-que-mudou')); await foto(h, 'programacao');
    await h.click(`${t('o-que-mudou')} button:has-text("Entendi")`); await h.locator(t('o-que-mudou')).waitFor({ state: 'detached' }); ok(/Bling lido às/.test(await h.locator('.of-lida').innerText()), '"Entendi" limpa a lista');
    await g.goto(B + '/pcp'); await g.waitForSelector('.of-prazo'); ok(await g.locator(t('o-que-mudou')).count() === 1, 'o "Entendi" do Henrique não apaga a lista do Marcus'); await foto(g, 'pcp-marcus');
    await g.setViewportSize({ width: 390, height: 800 }); ok(await g.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'cabe no celular'); await foto(g, 'celular'); await g.setViewportSize({ width: 1366, height: 900 });
    await g.click('.of-prazo button:has-text("Pedir ao cliente")'); console.log(await aviso(g));
    await g.goto(B + '/pcp'); ok(await g.locator('.of-prazo').count() === 0, 'decidida, sai da tela');
    ok(psql("select data_prevista from public.os_bling where bling_id = 792003") === util(1), 'a data do Bling não foi mexida');
    const o3 = await (await fetch(S + '/__teste/os/792003')).json(); ok(o3.dataPrevista === util(1), 'nada gravado no Bling');
    const bons = erros.filter((e) => !/favicon|Failed to load resource|WebSocket/.test(e)); ok(!bons.length, 'sem erro no navegador', bons.slice(0, 3).join(' | '));
  } catch (e) { ok(false, `parou: ${e.message.split('\n').slice(0, 4).join(' ')}`); for (const x of browser.contexts()) for (const p of x.pages()) await foto(p, `erro-${browser.contexts().indexOf(x)}`).catch(() => {}); }
  finally { if (!process.env.MANTER) limpar(); await browser.close(); }
  console.log(falhas ? `\n${falhas} falha(s)` : '\nTudo certo'); process.exit(falhas ? 1 : 0);
})();
