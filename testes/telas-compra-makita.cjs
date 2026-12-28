/* eslint-disable @typescript-eslint/no-require-imports */
// Coluna da Makita preenchida sozinha pela planilha (gestor, 28/12/2026). Dados FICTÍCIOS (OS 79431, códigos ZT-03), só no banco local.
// Precisa do sistema rodando (URL_LOCAL ou porta 3000) e das planilhas Makita ativas no banco local.
// Uso: node --env-file=.env.local testes/telas-compra-makita.cjs [pasta-prints]
const { chromium } = require('playwright'), { createClient } = require('@supabase/supabase-js');
if (!/^https?:\/\/(127\.0\.0\.1|localhost)/.test(process.env.NEXT_PUBLIC_SUPABASE_URL)) { console.error('Recusado: só no banco local.'); process.exit(2); }
const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
const B = process.env.URL_LOCAL || 'http://127.0.0.1:3000', prints = process.argv[2], T = 794301, t = (x) => `[data-teste="${x}"]`;
let falhas = 0;
const ok = (c, m, x) => { console.log((c ? 'OK    ' : 'FALHA ') + m + (c || x === undefined ? '' : ` → ${JSON.stringify(x)}`)); if (!c) falhas++; };
const certo = (r) => { if (r.error) throw new Error(JSON.stringify(r.error)); return r.data; };
// Tem; não tem (saldo zero); tem sem preço na tabela; código que não existe nas planilhas.
const P = [['ZT-0301-1', 'ROTOR TESTE', 25, 58.3], ['ZT-0302-2', 'ESCOVA TESTE', 0, 12], ['ZT-0303-3', 'CABO TESTE', 4, null], ['ZT-0304-4', 'MOLA TESTE', null, null]], K = P.map((p) => p[0].replace(/-/g, ''));
(async () => {
  const ativo = async (tipo) => certo(await admin.from('makita_lotes').select('id').eq('tipo', tipo).eq('situacao', 'ativo').single()).id, estoque = await ativo('estoque'), pecas = await ativo('pecas');
  const limpar = async () => {
    const l = [...new Set(certo(await admin.from('compras_itens').select('lote_id').eq('bling_id', T)).map((x) => x.lote_id))];
    certo(await admin.from('compras_itens').delete().eq('bling_id', T)); if (l.length) certo(await admin.from('compras_lotes').delete().in('id', l));
    certo(await admin.from('os_bling').delete().eq('bling_id', T));
    for (const x of ['makita_estoque', 'makita_itens']) certo(await admin.from(x).delete().in('chave', K));
  };
  await limpar();
  certo(await admin.from('os_bling').insert({ bling_id: T, numero: '79431', situacao_nome: 'Aprovada', situacao_id: 9002, data: '2026-12-28', data_prevista: '2026-12-30', total: 400, equipamento: 'ESMERILHADEIRA 9557HN 220V MAKITA', problema: 'Não liga', bruto: {}, origem: 'importacao' }));
  certo(await admin.from('os_bling_itens').insert(P.map((p, i) => ({ os_bling_id: T, tipo: 'peca', ordem: i + 1, codigo: p[0], nome: p[1], quantidade: 1, valor_unitario: 100 }))));
  certo(await admin.from('makita_estoque').insert(P.flatMap((p, i) => (p[2] == null ? [] : [{ lote_id: estoque, codigo: p[0], chave: K[i], saldo: p[2] }]))));
  certo(await admin.from('makita_itens').insert(P.flatMap((p, i) => (p[3] == null ? [] : [{ lote_id: pecas, codigo: p[0], chave: K[i], preco: p[3] }]))));
  const lote = certo(await admin.from('compras_lotes').insert({ urgente: false, situacao: 'cotando' }).select('id').single()).id;
  certo(await admin.from('compras_itens').insert(P.map((p, i) => ({ lote_id: lote, bling_id: T, chave: K[i], codigo: p[0], nome: p[1], marca: 'Makita', qtd: 1, situacao: 'cotando' }))));
  certo(await admin.from('compras_cotacoes').insert(K.flatMap((g) => ['Makita', 'Gama'].map((fornecedor) => ({ lote_id: lote, grupo: g, fornecedor, marcado: true })))));
  const mk = async () => certo(await admin.from('compras_cotacoes').select('grupo, nao_tem, preco, qtd_tem, prazo, respondido_em').eq('lote_id', lote).eq('fornecedor', 'Makita').order('grupo'));
  const guardadas = async () => certo(await admin.from('compras_respostas').select('grupo, por').eq('lote_id', lote));

  const nav = await chromium.launch(), erros = [];
  try {
    const h = await (await nav.newContext({ viewport: { width: 1126, height: 900 }, deviceScaleFactor: 2 })).newPage(); h.setDefaultTimeout(15000); h.on('pageerror', (e) => erros.push(e.message));
    await h.goto(`${B}/login`); await h.fill('#email', 'henrique.pcp@exemplo.com'); await h.fill('#senha', 'Pcp-12345'); await h.click('button[type=submit]'); await h.waitForURL((u) => !u.pathname.startsWith('/login'));
    const aviso = async () => { const a = h.locator(t('of-aviso')); await a.waitFor(); const x = await a.innerText(); await a.click(); return x; };
    await h.goto(`${B}/pcp/compra?lote=${lote}`); const a1 = await aviso();
    ok(/Makita, pela planilha: 1 com preço, 2 não têm/.test(a1), 'preenche sozinha ao abrir e diz o que fez', a1);
    let r = await mk();
    ok(Number(r[0].preco) === 58.3 && Number(r[0].qtd_tem) === 25 && r[0].prazo === '24 horas' && !r[0].nao_tem, 'tem: preço da tabela, quantidade e 24 horas', r[0]);
    ok(r[1].nao_tem && r[3].nao_tem && r[1].preco === null, 'saldo zero ou fora da planilha: não tem', r);
    ok(!r[2].respondido_em, 'tem no estoque, mas sem preço na tabela: continua a perguntar', r[2]);
    ok(/58,30/.test(await h.locator(t('oferta-ZT-0301-1-Makita')).innerText()) && /pela planilha/.test(await h.locator(t('oferta-ZT-0301-1-Makita')).innerText()), 'a tela mostra o preço e de onde veio');
    await h.waitForSelector(t('fora-ZT-0304-4')); ok(await h.locator(t('fora-ZT-0302-2')).count() === 0, 'avisa só o código que não existe na planilha'); if (prints) await h.screenshot({ path: `${prints}/makita-planilha.png`, fullPage: true });
    // Uma pessoa corrige: a planilha não passa por cima.
    await h.click(t('corrigir-ZT-0302-2')); await h.locator(t('nao-ZT-0302-2-Makita')).uncheck(); await h.fill(t('preco-ZT-0302-2-Makita'), '15,00'); await h.click(t('salvar-correcao')); await aviso();
    // Planilha nova: o rotor acabou.
    certo(await admin.from('makita_estoque').update({ saldo: 0 }).eq('lote_id', estoque).eq('chave', K[0]));
    await h.goto(`${B}/pcp/compra?lote=${lote}`); const a2 = await aviso(); r = await mk();
    ok(/1 não tem/.test(a2) && r[0].nao_tem, 'planilha nova: refaz o que ela tinha preenchido', [a2, r[0]]);
    ok(!r[1].nao_tem && Number(r[1].preco) === 15, 'o que uma pessoa corrigiu fica', r[1]);
    const n = (await guardadas()).length; await h.reload(); await h.waitForSelector(t('fora-ZT-0304-4')); await h.waitForTimeout(1500); const g = await guardadas();
    ok(g.length === n && g.filter((x) => x.por).length === 1, 'abrir de novo não grava de novo', g);
    ok(!erros.length, 'sem erro de tela', erros);
  } catch (e) { ok(false, `parou: ${e.message}`); } finally { await nav.close(); await limpar(); }
  console.log(falhas ? `\n${falhas} falha(s)` : '\nTudo certo'); process.exit(falhas ? 1 : 0);
})();
