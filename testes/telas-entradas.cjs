/* eslint-disable @typescript-eslint/no-require-imports */
// Peça comprada que chega com e sem nota (gestor, 26/12/2026). Dados FICTÍCIOS (OS 7930xx), só banco local e
// Bling simulado. Rode depois de testes/telas-makita.mts e testes/telas-oficina.cjs (usa a conexão e as contas).
// Uso: node --env-file=.env.local testes/telas-entradas.cjs [pasta-prints]
const { chromium } = require('playwright');
const { createClient } = require('@supabase/supabase-js');
const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
const B = process.env.BASE_URL || 'http://127.0.0.1:3000', SIM = 'http://127.0.0.1:3999', prints = process.argv[2], T = 793000;
const t = (x) => `[data-teste="${x}"]`;
let falhas = 0;
const ok = (c, m) => { console.log((c ? 'OK    ' : 'FALHA ') + m); if (!c) falhas++; };
const certo = (r) => { if (r.error) throw new Error(JSON.stringify(r.error)); return r.data; };
const saldo = (saldos) => fetch(SIM + '/__teste/estoque', { method: 'POST', body: JSON.stringify({ saldos }) });
const os = (n, sit, sitId) => ({ bling_id: T + n, numero: String(79300 + n), situacao_nome: sit, situacao_id: sitId, data: '2026-12-20', data_prevista: '2026-12-29', total: 500, equipamento: 'SERRA MARMORE 4100 220V TESTE', problema: 'Não liga', bruto: {}, origem: 'importacao' });
const peca = (n, codigo, nome, quantidade = 1) => ({ os_bling_id: T + n, tipo: 'peca', ordem: 1, codigo, nome, quantidade, valor_unitario: 80 });
const ROTOR = ['ZT-0001-1', 'ZT00011', 'ROTOR TESTE'], ESCOVA = ['ZT-0002-2', 'ZT00022', 'ESCOVA TESTE'];
(async () => {
  const contas = { gestor: ['marcus.teste@exemplo.com', 'Gestor-12345'], pcp: ['henrique.pcp@exemplo.com', 'Pcp-12345'], neto: ['vendedora.painel@exemplo.com', 'Vendedor-12345'], patricia: ['patricia.teste@exemplo.com', 'Vendedor-12345'] };
  if (!certo(await admin.from('usuarios').select('id').eq('email', contas.patricia[0]).maybeSingle())) {
    const u = certo(await admin.auth.admin.createUser({ email: contas.patricia[0], password: contas.patricia[1], email_confirm: true, user_metadata: { nome: 'Patricia Teste' }, app_metadata: { perfil: 'vendedor' } }));
    await new Promise((r) => setTimeout(r, 500));
    certo(await admin.from('usuarios').update({ perfil: 'vendedor', nome: 'Patricia Teste' }).eq('id', u.user.id));
  }
  const pat = certo(await admin.from('usuarios').select('id').eq('email', contas.patricia[0]).single()).id;
  const limpar = async () => {
    certo(await admin.from('compras_itens').delete().gte('bling_id', T).lte('bling_id', T + 9));
    certo(await admin.from('os_bling').delete().gte('bling_id', T).lte('bling_id', T + 9));
    const m = certo(await admin.from('chavinha_mensagens').select('id').eq('tela', '/entradas')).map((x) => x.id);
    certo(await admin.from('chavinha_lidas').delete().in('mensagem_id', m));
    certo(await admin.from('chavinha_mensagens').delete().in('id', m));
  };
  await limpar(); await saldo({ 6002: 1, 6003: 5 });
  certo(await admin.from('os_bling').insert([os(1, 'Aprovada', 9002), os(2, 'Aprovada', 9002), os(3, 'Consertar equipamento', 9003)]));
  certo(await admin.from('os_bling_itens').insert([peca(1, ROTOR[0], ROTOR[2]), peca(2, ESCOVA[0], ESCOVA[2], 2), peca(3, ESCOVA[0], ESCOVA[2])]));
  certo(await admin.from('oficina_os').insert([{ bling_id: T + 1, sacola: 4 }, { bling_id: T + 2, sacola: 7 }, { bling_id: T + 3, na_oficina_em: new Date().toISOString() }]));
  const lote = certo(await admin.from('compras_lotes').insert({ situacao: 'comprado', decidido_em: new Date().toISOString() }).select('id').single()).id;
  const item = (n, p, qtd, fornecedor, preco) => ({ lote_id: lote, bling_id: T + n, chave: p[1], codigo: p[0], nome: p[2], qtd, situacao: 'comprada', fornecedor, preco });
  const itens = certo(await admin.from('compras_itens').insert([item(1, ROTOR, 1, 'TV Lar', 100), item(2, ESCOVA, 2, 'Xavier', 20), item(3, ESCOVA, 1, 'Gama', 25)]).select('id, fornecedor'));
  const id = (f) => itens.find((i) => i.fornecedor === f).id;
  certo(await admin.from('oficina_pecas').insert([{ bling_id: T + 1, chave: ROTOR[1], situacao: 'falta' }, { bling_id: T + 2, chave: ESCOVA[1], situacao: 'falta' }]));
  // Saldo guardado na aprovação da compra (telas-oficina.cjs confere que ela grava).
  certo(await admin.from('compras_entradas').insert(itens.map((i) => ({ item_id: i.id, saldo_base: i.fornecedor === 'TV Lar' ? 1 : 5, saldo_visto: i.fornecedor === 'TV Lar' ? 1 : 5 }))));
  const reg = async (f) => certo(await admin.from('compras_entradas').select('*').eq('item_id', id(f)).single());
  const avisos = async (abertos = true) => { const q = admin.from('chavinha_mensagens').select('id, texto, resolvido_em').eq('tela', '/entradas').eq('para_usuario_id', pat); return certo(await (abertos ? q.is('resolvido_em', null) : q)); };

  const nav = await chromium.launch(), erros = [];
  const entrar = async ([email, senha]) => {
    const p = await (await nav.newContext({ viewport: { width: 1366, height: 900 } })).newPage();
    p.setDefaultTimeout(12000); p.on('pageerror', (e) => erros.push(e.message));
    await p.goto(`${B}/login`); await p.fill('#email', email); await p.fill('#senha', senha); await p.click('button[type=submit]'); await p.waitForURL((u) => !u.pathname.startsWith('/login'));
    return p;
  };
  const foto = async (p, n) => { if (prints) await p.screenshot({ path: `${prints}/entradas-${n}.png` }); };
  const abrir = async (p) => { if (!(await p.locator(t('chavinha-painel')).count())) await p.locator(t('chavinha-botao')).first().click(); await p.waitForSelector(t('chavinha-painel')); };
  const aba = async (p) => { await abrir(p); await p.click(t('chavinha-aba-entradas')); };
  const esperar = async (f, m) => { for (let i = 0; i < 60; i++) { if (await f()) return ok(true, m); await new Promise((r) => setTimeout(r, 250)); } ok(false, m); };
  try {
    const [h, p, neto] = await Promise.all([entrar(contas.pcp), entrar(contas.patricia), entrar(contas.neto)]);
    const receber = async (f, com) => { await h.goto(`${B}/pcp/compra?lote=${lote}`); await h.click(t(`chegou-${f}-${com ? 'com' : 'sem'}-nota`)); await h.locator(t(`chegada-${f}`)).waitFor({ state: 'detached' }); };
    await h.goto(`${B}/pcp/compra?lote=${lote}`); await h.waitForSelector(t('chegou-Xavier-sem-nota')); await foto(h, 'recebimento');

    // Sem nota: ninguém avisa a Patricia; o PCP vê o que cobrar, sem valor.
    await receber('Xavier', false);
    ok((await reg('Xavier')).situacao === 'sem_nota' && !(await avisos()).length, 'sem nota: fica esperando e a Patricia não é avisada');
    const cobrar = h.locator(t('notas-a-cobrar')); await cobrar.waitFor();
    ok(/ESCOVA TESTE, 2 un\.[\s\S]*OS 79302[\s\S]*sacola S7/.test(await cobrar.innerText()) && !/R\$/.test(await cobrar.innerText()), 'PCP: lista o que cobrar, com a OS e a sacola, sem valor');
    ok(await cobrar.locator(t('entrada-entrada')).count() === 0, 'PCP não marca a entrada');
    await foto(h, 'pcp-cobrar');
    await aba(p); const dela = p.locator(t('entradas')); await dela.waitFor();
    ok(/Xavier[\s\S]*Esperando a nota desde hoje\. O PCP cobra\.[\s\S]*R\$\s20,00 cada/.test(await dela.innerText()), 'Patricia: vê que espera a nota e que o PCP cobra');
    await foto(p, 'patricia-espera');
    // A peça sem entrada aparece na sacola e não desconta do livre.
    await neto.goto(`${B}/makita`); await neto.fill(t('busca-makita'), 'ZT200');
    const linha = neto.locator('[data-teste="linha-makita"][data-codigo="ZT-0002-2"] .est-livre');
    await linha.locator('.est-sacola').first().waitFor(); const livre = (await linha.innerText()).replace(/\s+/g, ' ');
    ok(/S7\/2 sem nota/.test(livre) && /^5/.test(livre) && !/\blivres?\b/.test(livre), `estoque: a peça sem nota aparece e não desconta do livre (${livre})`);

    // Nota chegou: um aviso só, com botões; a entrada no Bling encerra sozinha.
    await cobrar.locator(t('entrada-nota')).click(); await cobrar.waitFor({ state: 'detached' });
    let a = await avisos();
    ok(a.length === 1 && /compra em Xavier[\s\S]*ZT-0002-2 ESCOVA TESTE, 2 un\., OS 79302[\s\S]*Total R\$\s40,00/.test(a[0].texto), 'nota chegou: a Patricia recebe um aviso, com código, OS e total');
    await p.reload(); await abrir(p); await p.click(t('chavinha-aba-abertas'));
    await p.locator(t('entradas-entrada')).waitFor(); ok(true, 'o aviso traz a peça e o botão da entrada'); await foto(p, 'patricia-aviso');
    await saldo({ 6003: 7 }); await p.click(t('chavinha-aba-entradas')); await dela.locator(t('entradas-feita')).waitFor(); await foto(p, 'patricia-feita');
    ok((await reg('Xavier')).entrada_por === null && !(await avisos()).length, 'saldo subiu 2: entrada vista e aviso encerrado sozinho');

    // Desfazer: "Ainda não entrou" volta com aviso; "Já dei entrada" fecha à mão.
    await dela.locator(t('entrada-voltar')).click(); await dela.locator(t('entradas-entrada')).waitFor();
    ok((await avisos()).length === 1, '"Ainda não entrou" traz a peça e o aviso de volta');
    await dela.locator(t('entrada-entrada')).click(); await dela.locator(t('entradas-feita')).waitFor();
    ok((await reg('Xavier')).entrada_por === pat && !(await avisos()).length, '"Já dei entrada" fecha e guarda quem marcou');

    // Com nota e a entrada já feita: nada para a Patricia.
    await saldo({ 6002: 2 }); await receber('TV Lar', true);
    ok((await reg('TV Lar')).situacao === 'feita' && !(await avisos()).length, 'com nota e entrada já feita: nenhum aviso');

    // Com nota, máquina já em conserto: primeiro a entrada, depois a saída.
    await receber('Gama', true); a = await avisos();
    ok(a.length === 1 && /compra em Gama/.test(a[0].texto), 'com nota sem entrada: avisa na hora');
    await saldo({ 6003: 8 }); await p.reload(); await aba(p); await dela.locator(t('entradas-saida')).waitFor(); await foto(p, 'patricia-saida');
    a = await avisos(); ok((await reg('Gama')).saida === 'falta' && a.length === 1 && /Confira a saída[\s\S]*OS 79303/.test(a[0].texto), 'já em conserto: a entrada fecha e pede a saída');
    await saldo({ 6003: 7 }); await p.click(t('chavinha-aba-entradas'));
    await esperar(async () => (await reg('Gama')).saida === 'feita' && !(await avisos()).length, 'saldo caiu: a saída fecha sozinha');

    // Quem não é da lista não vê a aba.
    await abrir(neto); await neto.waitForTimeout(1500);
    ok(await neto.locator(t('chavinha-aba-entradas')).count() === 0, 'outro vendedor não tem a aba');
    await abrir(h); ok(await h.locator(t('chavinha-aba-entradas')).count() === 0, 'o PCP não tem a aba (vê na Lista de compra)');

    // Lembrete ao PCP depois de 2 dias, pela rotina.
    certo(await admin.from('compras_entradas').update({ situacao: 'sem_nota', entrada_em: null, nota_em: null, saida: null, saldo_base: null, saldo_visto: null, chegou_em: new Date(Date.now() - 2.1 * 86400e3).toISOString() }).eq('item_id', id('Gama')));
    const cfg = certo(await admin.from('atualizacao_os_bling').select('*').eq('id', 1).single());
    if (cfg.segredo) {
      certo(await admin.from('atualizacao_os_bling').update({ em_execucao_desde: null }).eq('id', 1));
      const roda = () => fetch(`${B}/api/importacao/situacoes`, { method: 'POST', headers: { 'x-atualizacao-segredo': cfg.segredo }, body: '{}' }).then((r) => r.status);
      const st = await roda();
      // Um lembrete por pessoa do PCP: outros testes deixam mais de uma no banco local.
      const { count: pcps } = await admin.from('usuarios').select('id', { count: 'exact', head: true }).eq('perfil', 'pcp').eq('ativo', true);
      const doPcp = async () => certo(await admin.from('chavinha_mensagens').select('texto').eq('tela', '/entradas').like('texto', 'Cobre a nota%'));
      await esperar(async () => (await doPcp()).length === pcps, `2 dias sem nota: lembra o PCP (rotina ${st})`);
      await roda(); await new Promise((r) => setTimeout(r, 4000)); ok((await doPcp()).length === pcps, 'não repete no mesmo dia');
    } else console.log('SEM segredo da rotina: lembrete não testado aqui');
    await p.setViewportSize({ width: 390, height: 844 }); await p.reload(); await aba(p); await dela.waitFor(); await foto(p, 'patricia-celular');
    ok(await p.evaluate(() => [...document.querySelectorAll('[data-teste=chavinha-painel], [data-teste=chavinha-painel] *')].every((e) => e.getBoundingClientRect().right <= 391)), 'celular: sem rolagem para o lado');
    ok(!erros.length, `sem erro de página ${erros.join(' | ').slice(0, 300)}`);
  } catch (e) { falhas++; console.log('FALHA', e.message.slice(0, 700)); if (prints) for (const [i, c] of nav.contexts().entries()) await c.pages()[0]?.screenshot({ path: `${prints}/entradas-erro-${i}.png` }).catch(() => {}); }
  await nav.close(); await limpar(); await admin.from('compras_lotes').delete().eq('id', lote); await saldo({ 6002: 1, 6003: 5 });
  console.log(falhas ? `\n${falhas} falha(s).` : '\nTudo certo.');
  process.exit(falhas ? 1 : 0);
})();
