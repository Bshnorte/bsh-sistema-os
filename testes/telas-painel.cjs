/* eslint-disable @typescript-eslint/no-require-imports */
const { chromium } = require('playwright');
const { createClient } = require('@supabase/supabase-js');
const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
// Painel de OS, visão operacional (pedaço 2; spec v0.3). Dados FICTÍCIOS (OS 77xxxx, clientes "Painel Teste").
// Cria (se faltar) o gestor marcus.teste e a vendedora vendedora.painel. Só banco local.
// Uso: node --env-file=.env.local testes/telas-painel.cjs /pasta/para/prints
const B = process.env.BASE_URL || 'http://127.0.0.1:3000';
const shots = process.argv[2];
const hoje = new Date();
const dataHa = (d) => new Date(hoje.getTime() - d * 86400000).toLocaleDateString('en-CA', { timeZone: 'America/Manaus' });
const V1 = 14125501495, V2 = 14131686065;
const os = (n, sit, sitId, dias, total, extra = {}) => ({
  bling_id: 770000 + n, numero: String(97000 + n), situacao_nome: sit, situacao_id: sitId, data: dataHa(dias), total,
  equipamento: extra.eq ?? 'MARTELETE GBH 2-24 D 220V BOSCH', data_conclusao: extra.conc ?? null,
  bruto: { vendedor: { id: extra.v ?? V1 } }, origem: 'importacao',
});
const OS = [
  os(1, 'serviço concluído', 9001, 20, 480, { conc: dataHa(12) }),          // pronta há 12 dias: estadia R$ 10
  os(2, 'serviço concluído', 9001, 8, 250, { conc: dataHa(6), v: V2, eq: 'ESMERILHADEIRA 9557 MAKITA' }),
  os(3, 'Aprovada', 9002, 9, 600),
  os(4, 'Em andamento', 9003, 3, 320, { v: V2 }),
  os(5, 'aguardando peça', 9004, 15, 900),
  os(6, 'Aguardando aprovação', 9005, 6, 410, { eq: 'SERRA MÁRMORE 4100NH MAKITA' }),
  os(7, 'Orçada', 9006, 2, 180, { v: V2 }),
  os(8, 'Em aberto', 9007, 0, 0),
  os(9, 'Em aberto', 9007, 3, 0, { eq: 'FURADEIRA DEWALT DWD014' }),
  os(10, 'Não aprovada', 9008, 7, 350),
  os(11, 'remontado sem conserto', 9009, 10, 200, { conc: dataHa(2) }),
  os(12, 'Finalizada', 641, 4, 999),                                       // final: fora do painel
  os(13, 'Em aberto', 9007, 1, 100000, { v: V2 }),                           // marcador: fora da soma
];
(async () => {
  let falhas = 0;
  const ok = (c, t) => { console.log((c ? 'OK    ' : 'FALHA ') + t); if (!c) falhas++; };
  // Contas de teste
  const contas = { gestor: ['marcus.teste@exemplo.com', 'Gestor-12345', 'gestor', 'Marcus Teste'], vend: ['vendedora.painel@exemplo.com', 'Vendedor-12345', 'vendedor', 'Vendedora Painel'] };
  const ids = {};
  for (const [k, [email, senha, perfil, nome]] of Object.entries(contas)) {
    let { data: u } = await admin.from('usuarios').select('id').eq('email', email).maybeSingle();
    if (!u) {
      const { data, error } = await admin.auth.admin.createUser({ email, password: senha, email_confirm: true, user_metadata: { nome }, app_metadata: { perfil } });
      if (error) throw error;
      await new Promise((r) => setTimeout(r, 500));
      await admin.from('usuarios').update({ perfil, nome }).eq('id', data.user.id);
      u = { id: data.user.id };
    }
    ids[k] = u.id;
  }
  // Dados fictícios
  const bids = OS.map((o) => o.bling_id);
  await admin.from('vendedores_bling').delete().in('codigo', [V1, V2]);
  await admin.from('os_bling').delete().in('bling_id', bids);
  await admin.from('clientes').delete().like('nome', 'Painel Teste%');
  const { data: cli, error: eCli } = await admin.from('clientes').insert([{ nome: 'Painel Teste Construtora', celular: '92999990001' }, { nome: 'Painel Teste Carlos', celular: '92999990002' }]).select('id');
  if (eCli) console.log('(clientes não criados pelo servidor: ' + eCli.message + ')');
  const linhas = OS.map((o, i) => ({ ...o, cliente_id: cli && i < 6 ? cli[i % 2].id : null }));
  const r = await admin.from('os_bling').insert(linhas);
  if (r.error) throw r.error;
  // O gatilho do pedaço 1 anota 'nova' agora para cada OS inserida. Para simular OS que já estavam
  // abertas antes do registro, vira 'inicio_registro' (direto no banco local; o servidor não grava ali).
  // Exceção: OS 97007 foi vista virando Orçada há 2 dias (data exata).
  const sql = `update public.os_bling_situacoes set origem = 'inicio_registro' where bling_id between 770001 and 770013;
    update public.os_bling_situacoes set origem = 'mudanca', visto_em = now() - interval '2 days' where bling_id = 770007;`;
  require('child_process').execFileSync('psql', [process.env.DB_URL || 'postgresql://postgres:postgres@127.0.0.1:54322/postgres', '-qc', sql]);

  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  const p = await ctx.newPage();
  await p.goto(B + '/login');
  await p.fill('#email', contas.gestor[0]); await p.fill('#senha', contas.gestor[1]);
  await p.click('button[type=submit]'); await p.waitForURL(B + '/');
  await p.click('nav >> text=Painel'); await p.waitForSelector('[data-teste=cartoes]');
  const numeros = await p.locator('[data-teste=linha-os] td:first-child').allInnerTexts();
  ok(!numeros.includes('97012'), 'OS finalizada não aparece');
  ok(!numeros.includes('97010') && !numeros.includes('97011'), 'recusadas fora da lista padrão');
  ok(/recusadas/i.test(await p.locator('[data-teste=faixa]').innerText()), 'recusadas separadas na faixa');
  const receber = await p.locator('[data-teste=cartao-receber]').innerText();
  ok(receber.includes('730') && receber.includes('2 OS'), 'Para receber agora = 480 + 250: ' + receber.replace(/\s+/g, ' '));
  const orcar = await p.locator('[data-teste=cartao-orcar]').innerText();
  ok(orcar.includes('0,00') && orcar.includes('3 OS'), 'A orçar: marcador de R$ 100 mil fora da soma: ' + orcar.replace(/\s+/g, ' '));
  ok(numeros[0] && ['97001', '97005', '97003', '97006', '97009'].includes(numeros[0]), 'atrasada vem primeiro: ' + numeros.slice(0, 4).join(', '));
  const l1 = await p.locator('[data-teste=linha-os]').filter({ has: p.locator('td:first-child', { hasText: /^97001$/ }) }).innerText();
  ok(/estadia R\$\s?10,00/.test(l1), 'pronta há 12 dias: cobrar estadia de R$ 10: ' + l1.replace(/\s+/g, ' '));
  ok(l1.includes('12 dias') && !l1.includes('≥'), 'pronta conta da conclusão (exato)');
  const l3 = await p.locator('[data-teste=linha-os]').filter({ has: p.locator('td:first-child', { hasText: /^97003$/ }) }).innerText();
  ok(l3.includes('≥') && l3.includes('dias úteis'), 'aprovada sem registro da aprovação: estimado e em dias úteis');
  const l7 = await p.locator('[data-teste=linha-os]').filter({ has: p.locator('td:first-child', { hasText: /^97007$/ }) }).innerText();
  ok(l7.includes('2 dias') && !l7.includes('≥') && l7.includes('Enviar o orçamento'), 'mudança vista há 2 dias: tempo exato');
  ok(l1.includes('Vendedor ' + V1), 'sem nome, mostra o código do vendedor');
  if (shots) await p.screenshot({ path: shots + '/painel-operacional.png', fullPage: true });

  // Filtros
  await p.click('[data-teste=cartao-atrasadas]'); await p.waitForURL(/prazo=atrasadas/);
  const atrasadas = await p.locator('[data-teste=linha-os]').count();
  ok(atrasadas > 0 && (await p.locator('[data-teste=linha-os].linha-vermelho').count()) === atrasadas, 'cartão Atrasadas filtra só as vermelhas');
  await p.goto(B + '/painel?sit=nao_aprovada');
  ok((await p.locator('[data-teste=linha-os] td:first-child').allInnerTexts()).join() === '97010', 'clicar na recusada da faixa mostra só ela');
  await p.goto(B + '/painel?marca=Makita');
  ok((await p.locator('[data-teste=linha-os] td:first-child').allInnerTexts()).sort().join() === '97002,97006', 'filtro de marca');

  // Nome do vendedor + usuário
  await p.goto(B + '/painel');
  await p.click('#vendedores summary');
  const f = p.locator(`[data-teste=form-vendedor]:has(input[name=codigo][value="${V2}"])`);
  await f.locator('input[name=nome]').fill('Vendedora Painel');
  await f.locator('select[name=usuario_id]').selectOption(ids.vend);
  await f.locator('button').click(); await p.waitForURL(/ok=vendedor/);
  ok((await p.locator('[data-teste=lista-painel]').innerText()).includes('Vendedora Painel'), 'nome do vendedor aparece na lista');
  if (shots) await p.screenshot({ path: shots + '/painel-vendedores.png', fullPage: true });

  // Cliente abre no Atendimento
  const link = p.locator('[data-teste=linha-os] a[href^="/?cliente="]').first();
  const href = await link.getAttribute('href');
  ok(Boolean(href), 'linha com cliente tem link para o Atendimento');

  // Vendedor: abre com "Minhas" marcado
  const p2 = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  await p2.goto(B + '/login');
  await p2.fill('#email', contas.vend[0]); await p2.fill('#senha', contas.vend[1]);
  await p2.click('button[type=submit]'); await p2.waitForURL(B + '/');
  await p2.goto(B + '/painel');
  ok(await p2.locator('[data-teste=chip-minhas].ativo').count() === 1, 'vendedor abre com "Minhas" marcado');
  const minhas = (await p2.locator('[data-teste=linha-os] td:first-child').allInnerTexts()).sort().join();
  ok(minhas === '97002,97004,97007,97013', 'só as OS do vendedor: ' + minhas);
  ok(await p2.locator('#vendedores').count() === 0, 'vendedor não vê o cadastro de nomes');
  if (shots) await p2.screenshot({ path: shots + '/painel-vendedor.png', fullPage: true });

  await browser.close();
  await admin.from('vendedores_bling').delete().in('codigo', [V1, V2]);
  await admin.from('os_bling').delete().in('bling_id', bids);
  await admin.from('clientes').delete().like('nome', 'Painel Teste%');
  console.log(falhas ? `\n${falhas} falha(s)` : '\nTudo certo.');
  process.exit(falhas ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
