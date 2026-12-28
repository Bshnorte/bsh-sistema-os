/* eslint-disable @typescript-eslint/no-require-imports */
// Contas a pagar das compras (gestor, 28/12/2026, entrega 7). Dados FICTÍCIOS (OS 7940xx), só banco local e Bling
// simulado. Rode depois de testes/telas-entradas.cjs (usa a conta da Patricia e a conexão).
// Uso: node --env-file=.env.local testes/telas-compras-contas.cjs [pasta-prints]
const { chromium } = require('playwright');
const { createClient } = require('@supabase/supabase-js');
const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
const B = process.env.BASE_URL || 'http://127.0.0.1:3000', SIM = 'http://127.0.0.1:3999', prints = process.argv[2], T = 794000;
const t = (x) => `[data-teste="${x}"]`;
let falhas = 0;
const ok = (c, m) => { console.log((c ? 'OK    ' : 'FALHA ') + m); if (!c) falhas++; };
const certo = (r) => { if (r.error) throw new Error(JSON.stringify(r.error)); return r.data; };
const sim = (corpo) => fetch(SIM + '/__teste/contas', { method: 'POST', body: JSON.stringify(corpo) });
const AGORA = new Date(process.env.RELOGIO || Date.now()), HOJE = new Date(AGORA - 4 * 3600e3).toISOString().slice(0, 10);
(async () => {
  const contas = { gestor: ['marcus.teste@exemplo.com', 'Gestor-12345'], pcp: ['henrique.pcp@exemplo.com', 'Pcp-12345'], patricia: ['patricia.teste@exemplo.com', 'Vendedor-12345'] };
  const pat = certo(await admin.from('usuarios').select('id').eq('email', contas.patricia[0]).single()).id;
  const antes = certo(await admin.from('parametros_loja').select('*').eq('chave', 'financeiro_usuarios').maybeSingle());
  const liberar = async (ids) => certo(await admin.from('parametros_loja').upsert({ chave: 'financeiro_usuarios', valor: { ids }, descricao: 'teste' }));
  const lotes = [];
  const limpar = async () => {
    certo(await admin.from('compras_itens').delete().gte('bling_id', T).lte('bling_id', T + 9));
    certo(await admin.from('os_bling').delete().gte('bling_id', T).lte('bling_id', T + 9));
    if (lotes.length) certo(await admin.from('compras_lotes').delete().in('id', lotes));
  };
  await limpar();
  certo(await admin.from('os_bling').insert([1, 2, 3].map((n) => ({ bling_id: T + n, numero: String(79400 + n), situacao_nome: 'Aprovada', situacao_id: 9002, data: HOJE, total: 500, equipamento: 'SERRA TESTE', problema: '' }))));
  for (let i = 0; i < 2; i++) lotes.push(certo(await admin.from('compras_lotes').insert({ situacao: 'comprado', decidido_em: AGORA.toISOString() }).select('id').single()).id);
  const item = (lote, n, chave, qtd, fornecedor, preco, situacao = 'comprada', mais = {}) => ({ lote_id: lotes[lote], bling_id: T + n, chave, codigo: chave, nome: 'PECA ' + chave, qtd, situacao, fornecedor, preco, ...mais });
  certo(await admin.from('compras_itens').insert([
    item(0, 1, 'ZC1', 2, 'TV Lar', 50), item(0, 1, 'ZC2', 1, 'Gama', 80, 'chegou'), item(0, 2, 'ZC3', 1, 'Gama', 40), item(0, 2, 'ZC4', 1, 'Xavier', 33),
    item(0, 3, 'ZC5', 1, 'ABA', 70, 'chegou'), item(1, 3, 'ZC6', 1, 'TV Lar', 999.99, 'comprada', { hunter_os: T + 1 }), item(1, 3, 'ZC7', 1, 'Makita', 210),
  ]));
  const conta = (id, contato, valor, situacao, numeroDocumento) => ({ id, contato: { id: contato }, valor, situacao, vencimento: HOJE, dataEmissao: HOJE, numeroDocumento, saldo: valor });
  await sim({ falha: 0, contatos: [
    { id: 9601, nome: 'TVLAR TESTE', numeroDocumento: '11.111.111/0001-11' }, { id: 9602, nome: 'GAMA TESTE LTDA', numeroDocumento: '22222222000122' },
    { id: 9603, nome: 'ABA TESTE LTDA', numeroDocumento: '33333333000133' }, { id: 9604, nome: 'MAKITA TESTE LTDA', numeroDocumento: '44444444000144' }, { id: 9605, nome: 'XAVIER PESSOA TESTE', numeroDocumento: '52998224725', tipo: 'F' },
  ], contas: [conta(1, 9601, 100, 1, '000111/01'), conta(2, 9602, 80, 2, '000222/01'), conta(3, 9602, 40, 1, '000223/01'), conta(4, 9603, 70, 2, '000333/01'), conta(5, 9604, 215, 1, '000444/01'), conta(6, 9605, 33, 1, 'X')] });

  const nav = await chromium.launch(), erros = [];
  const entrar = async ([email, senha]) => {
    const p = await (await nav.newContext({ viewport: { width: 1366, height: 900 }, deviceScaleFactor: 2 })).newPage();
    p.setDefaultTimeout(15000); p.on('pageerror', (e) => erros.push(e.message));
    await p.goto(`${B}/login`); await p.fill('#email', email); await p.fill('#senha', senha); await p.click('button[type=submit]'); await p.waitForURL((u) => !u.pathname.startsWith('/login'));
    return p;
  };
  const foto = async (p, n) => { if (prints) await p.screenshot({ path: `${prints}/contas-${n}.png` }); };
  const aba = async (p) => { if (!(await p.locator(t('chavinha-painel')).count())) await p.locator(t('chavinha-botao')).first().click(); await p.click(t('chavinha-aba-entradas')); };
  const pronto = (p) => p.locator(t('contas-reler')).waitFor();
  const cx = (p, f) => p.locator(t('conta-' + f)), txt = async (p, f) => (await cx(p, f).innerText()).replace(/\s+/g, ' '), est = (p, f) => cx(p, f).getAttribute('data-estado');
  const escritas = async () => (await (await fetch(SIM + '/__escritas')).json()).escritas.length;
  try {
    const n0 = await escritas();
    await liberar([]);
    const [p, h, g] = [await entrar(contas.patricia), await entrar(contas.pcp), await entrar(contas.gestor)];
    await aba(p); await p.waitForTimeout(2500);
    ok(await p.locator(t('contas-compras')).count() === 0, 'Patricia sem o financeiro liberado: não vê as contas');
    ok((await h.request.get(`${B}/api/compras-contas`)).status() === 403, 'PCP: a rota recusa');
    await liberar([pat]); await p.reload(); await aba(p); await pronto(p);
    ok(await est(p, 'TV Lar') === 'aberta' && /TV Lar, R\$ 100,00 Falta pagar.*OS 79401.*nota 000111\/01.*Encontrada/.test(await txt(p, 'TV Lar')), 'valor exato: achada sozinha, com a nota, e o Hunter fora');
    ok(await est(p, 'Gama') === 'paga' && /R\$ 40,00 a menos/.test(await p.locator(t('contas-pagas')).textContent().then((x) => x.replace(/\s+/g, ' '))), 'nota só do que chegou: liga e diz o que falta');
    ok(await est(p, 'ABA') === 'paga', 'quitada no Bling: vai para Pagas');
    ok(await est(p, 'Xavier') === 'sem', 'pessoa física fica fora: sem conta');
    ok(await est(p, 'Makita') === 'duvida', 'valor diferente: pergunta');
    ok(/Falta pagar R\$\s100,00/.test(await p.locator(t('contas-total')).innerText()), 'total do que falta pagar');
    ok(/ainda sem conta R\$\s33,00/.test(await p.locator(t('contas-sem-total')).innerText()), 'total aprovado que ainda não tem conta');
    await cx(p, 'Makita').scrollIntoViewIfNeeded(); await foto(p, 'patricia');
    await cx(p, 'Makita').locator(t('conta-sim')).click(); await p.locator(`${t('conta-Makita')}[data-estado=aberta]`).waitFor(); await pronto(p);
    ok(/R\$ 5,00 a mais que o aprovado/.test(await txt(p, 'Makita')), '"É esta": liga e mostra a diferença');
    await cx(p, 'Makita').locator(t('conta-nao')).click(); await p.locator(`${t('conta-Makita')}[data-estado=duvida]`).waitFor(); await pronto(p);
    ok(!certo(await admin.from('compras_contas').select('*').in('lote_id', lotes)).length, '"Não é esta" desfaz');
    await p.locator(`${t('contas-pagas')} > summary`).click(); await cx(p, 'Gama').locator('summary').click(); await cx(p, 'Gama').locator(t('conta-sim')).click();
    await p.locator(`${t('conta-Gama')}[data-estado=aberta]`).waitFor(); await pronto(p);
    ok(certo(await admin.from('compras_contas').select('conta_id').in('lote_id', lotes)).map((x) => Number(x.conta_id)).sort().join() === '2,3', 'segunda nota: guarda as duas');
    await sim({ falha: 500 }); await p.click(t('contas-reler')); await p.locator(`${t('conta-TV Lar')}[data-estado=falhou]`).waitFor();
    ok(/Não consegui ler as contas deste fornecedor/.test(await txt(p, 'TV Lar')), 'Bling fora do ar: diz que não leu, não diz "sem conta"');
    await sim({ falha: 0 });
    await aba(g); await pronto(g); ok(await est(g, 'TV Lar') === 'aberta', 'gestor também vê');
    ok(await escritas() === n0, 'nada foi escrito no Bling');
    await p.setViewportSize({ width: 390, height: 844 }); await p.reload(); await aba(p); await pronto(p); await foto(p, 'celular');
    ok(await p.evaluate(() => [...document.querySelectorAll('[data-teste=contas-compras], [data-teste=contas-compras] *')].every((e) => e.getBoundingClientRect().right <= 391)), 'celular: sem rolagem para o lado');
    ok(!erros.length, `sem erro de página ${erros.join(' | ').slice(0, 300)}`);
  } catch (e) { falhas++; console.log('FALHA', e.message.slice(0, 700)); if (prints) for (const [i, c] of nav.contexts().entries()) await c.pages()[0]?.screenshot({ path: `${prints}/contas-erro-${i}.png` }).catch(() => {}); }
  await nav.close(); await limpar(); await sim({ contas: [], falha: 0 });
  if (antes) certo(await admin.from('parametros_loja').upsert(antes)); else await liberar([]);
  console.log(falhas ? `\n${falhas} falha(s).` : '\nTudo certo.');
  process.exit(falhas ? 1 : 0);
})();
