/* eslint-disable @typescript-eslint/no-require-imports */
// Estoque, livres e sacolas na separação (gestor, 28/12/2026): janela, picking e supermercado, na tela e no que vai
// para a térmica. Dados FICTÍCIOS (OS 7940xx), só banco local. Precisa do gestor de testes/telas-makita.mts, de
// testes/bling-simulado.mjs e de testes/printnode-simulado.mjs no ar, e do next start com
// PRINTNODE_API_KEY=chave-de-teste PRINTNODE_URL=http://127.0.0.1:4011
// Uso: node --env-file=.env.local testes/telas-separacao.cjs [pasta-prints]
const { chromium } = require('playwright');
const { createClient } = require('@supabase/supabase-js');
const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
const B = process.env.BASE_URL || 'http://127.0.0.1:3000', BLING = 'http://127.0.0.1:3999', PRINT = 'http://127.0.0.1:4011', prints = process.argv[2];
const DB = process.env.DB_URL || 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
const psql = (sql) => require('child_process').execFileSync('psql', [DB, '-v', 'ON_ERROR_STOP=1', '-Atqc', sql]);
const T = 794000, dia = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const os = (n, saida) => ({ bling_id: T + n, numero: String(79400 + n), situacao_nome: 'Aprovada', situacao_id: 9002, data: dia(-3), data_prevista: dia(saida), total: 500, equipamento: 'SERRA MARMORE 4100 220V TESTE', problema: 'Não liga', bruto: {}, origem: 'importacao' });
const peca = (n, ordem, codigo, nome, quantidade = 1) => ({ os_bling_id: T + n, tipo: 'peca', ordem, codigo, nome, quantidade, valor_unitario: 80 });
const t = (s) => `[data-teste="${s}"]`;
let falhas = 0;
const ok = (c, m, visto) => { console.log((c ? 'OK    ' : 'FALHA ') + m + (c || visto == null ? '' : `\n      vi: ${visto}`)); if (!c) falhas++; };
const certo = (r) => { if (r.error) throw r.error; return r.data; };
const texto = async (l) => (await l.innerText()).replace(/\s+/g, ' ');
(async () => {
  let lote;
  const quebrar = (sim) => { psql(`alter table public.compras_entradas rename column ${sim ? 'situacao to situacao_teste' : 'situacao_teste to situacao'}; notify pgrst, 'reload schema';`); return new Promise((r) => setTimeout(r, 1500)); };
  const limpar = async () => {
    await admin.from('compras_itens').delete().gte('bling_id', T).lte('bling_id', T + 9);
    if (lote) await admin.from('compras_lotes').delete().eq('id', lote);
    certo(await admin.from('os_bling').delete().gte('bling_id', T).lte('bling_id', T + 9));
  };
  await limpar();
  await fetch(`${BLING}/__teste/estoque`, { method: 'POST', body: JSON.stringify({ saldos: { 6002: 1, 6003: 5 } }) });
  // 1 e 2: a separar. 3: escova na sacola 21, do estoque. 4: escova do Hunter na 22. 5: rotor comprado, sem entrada, na 23.
  certo(await admin.from('os_bling').insert([os(1, 2), os(2, 3), os(3, 20), os(4, 15), os(5, 10)]));
  certo(await admin.from('os_bling_itens').insert([
    peca(1, 1, 'ZT-0001-1', 'ROTOR TESTE'), peca(1, 2, 'ZT00022', 'ESCOVA TESTE', 2), peca(2, 1, 'ZT00022', 'ESCOVA TESTE'), peca(2, 2, 'ZT-9990-9', 'INTERRUPTOR TESTE'),
    peca(3, 1, 'ZT00022', 'ESCOVA TESTE'), peca(4, 1, 'ZT00022', 'ESCOVA TESTE'), peca(5, 1, 'ZT-0001-1', 'ROTOR TESTE')]));
  certo(await admin.from('oficina_os').insert([[3, 21], [4, 22], [5, 23]].map(([n, sacola]) => ({ bling_id: T + n, sacola }))));
  certo(await admin.from('oficina_pecas').insert([[3, 'ZT00022', 'Estoque'], [4, 'ZT00022', 'Hunter OS 90000'], [5, 'ZT00011', 'Compra Loja Teste']].map(([n, chave, origem]) => ({ bling_id: T + n, chave, situacao: 'ok', origem }))));
  lote = certo(await admin.from('compras_lotes').insert({ situacao: 'comprado', decidido_em: new Date().toISOString() }).select('id').single()).id;
  const item = certo(await admin.from('compras_itens').insert({ lote_id: lote, bling_id: T + 5, chave: 'ZT00011', codigo: 'ZT-0001-1', nome: 'ROTOR TESTE', qtd: 1, situacao: 'chegou', fornecedor: 'Loja Teste', preco: 50 }).select('id').single()).id;
  certo(await admin.from('compras_entradas').insert({ item_id: item, situacao: 'falta' }));
  const nav = await chromium.launch(), erros = [];
  let quebrado = false;
  try {
    const p = await (await nav.newContext({ viewport: { width: 1366, height: 900 } })).newPage();
    p.setDefaultTimeout(15000); p.on('pageerror', (e) => erros.push(e.message));
    const foto = async (n) => { if (prints) await p.locator(t('of-janela')).screenshot({ path: `${prints}/separacao-${n}.png` }); };
    await p.goto(`${B}/login`); await p.fill('#email', 'marcus.teste@exemplo.com'); await p.fill('#senha', 'Gestor-12345'); await p.click('button[type=submit]'); await p.waitForURL((u) => !u.pathname.startsWith('/login'));
    const abrir = async () => { await p.goto(`${B}/pcp`); for (const n of [79401, 79402]) await p.check(`${t(`os-${n}`)} input`); await p.click(t('separar-lote')); await p.waitForSelector(t('separar-79401')); };
    const linha = (n, i) => p.locator(`${t(`separar-${n}`)} .of-sep-p`).filter({ hasText: i });
    const papel = async (tipo) => { const x = p.locator('details .of-a4, details .of-picks'); if (!await x.first().isVisible()) await p.click('summary:has-text("Ver o papel")'); return texto(p.locator(tipo === 'coleta' ? 'details .of-a4' : 'details .of-picks')); };
    const termica = async (botao) => {
      const antes = (await (await fetch(`${PRINT}/_trabalhos`)).json()).length;
      await p.click(botao); await p.waitForSelector(`${t('estado-termica')}[data-estado="impressa"]`);
      return (await (await fetch(`${PRINT}/_trabalhos`)).json())[antes].texto.replace(/\x1d![\s\S]|\x1bE[\s\S]/g, '').replace(/\n/g, ' ');
    };

    await abrir();
    const sac = Number((await texto(p.locator(`${t('separar-79401')} p b`).first())).match(/S(\d+)/)[1]);
    const ESCOVA = 'estoque 5, livres 4, sacolas S21/1, S22/1 Hunter', ROTOR = 'estoque 1, livres 1, sacolas S23/1 sem entrada', NADA = 'estoque 0, livres 0, sem sacola';
    for (const [n, i, esperado] of [[79401, 'ESCOVA', ESCOVA], [79402, 'ESCOVA', ESCOVA], [79401, 'ROTOR', ROTOR], [79402, 'INTERRUPTOR', NADA]]) { const x = await texto(linha(n, i)); ok(x.includes(esperado), `janela, OS ${n}, ${i}: ${esperado}`, x); }
    const pick = await papel('pickings'); ok([ESCOVA, ROTOR, NADA].every((x) => pick.includes(x)), 'picking na tela: os três números em toda peça', pick);
    const col = await papel('coleta'); ok(/5 livres 4 sacolas S21\/1, S22\/1 Hunter/.test(col) && /1 livres 1 sacolas S23\/1 sem entrada/.test(col) && /0 livres 0 sem sacola/.test(col) && /SUPERMERCADO/.test(col), 'supermercado na tela: os três números em toda peça', col);
    await foto('lote');
    const tc = await termica(t('imprimir-coleta')); ok(/SUPERMERCADO/.test(tc) && [ESCOVA, ROTOR, NADA].every((x) => tc.includes(x)), 'supermercado na térmica: os três números', tc);
    const tp = await termica('button:has-text("Só os pickings")'); ok(!/SUPERMERCADO/.test(tp) && [ESCOVA, ROTOR, NADA].every((x) => tp.includes(x)), 'picking na térmica: os três números', tp);

    // Marcou: a conta muda na hora, em todas as OS e no papel; desfez, volta.
    const marcar = async (n, i, q) => { await linha(n, i).locator(q).click(); await p.locator(t('of-aviso')).click(); };
    await marcar(79401, 'ESCOVA', t('separar-qtd'));
    const DEPOIS = `estoque 5, livres 2, sacolas S21/1, S22/1 Hunter, S${sac}/2`;
    ok((await texto(linha(79401, 'ESCOVA'))).includes(DEPOIS) && (await texto(linha(79402, 'ESCOVA'))).includes(DEPOIS), `separou 2: ${DEPOIS}, nas duas OS`, await texto(linha(79402, 'ESCOVA')));
    ok(/5 livres 2 sacolas/.test(await papel('coleta')) && (await papel('pickings')).includes(DEPOIS), 'os dois papéis acompanham');
    await p.keyboard.press('Escape'); await p.waitForSelector(t('of-janela'), { state: 'detached' }); await abrir();
    ok((await texto(linha(79401, 'ESCOVA'))).includes(DEPOIS), 'abrindo de novo, o servidor dá a mesma conta', await texto(linha(79401, 'ESCOVA')));
    await marcar(79401, 'ESCOVA', 'button:has-text("Desfazer")'); ok((await texto(linha(79401, 'ESCOVA'))).includes(ESCOVA), 'desfez: volta como estava', await texto(linha(79401, 'ESCOVA')));
    // Usar a da outra sacola: muda de sacola, o livre não muda.
    await marcar(79402, 'ESCOVA', '.of-outra'); const U = await texto(linha(79402, 'ESCOVA')); ok(/estoque 5, livres (4|5), sacolas/.test(U) && U.includes(`S${sac + 1}/1`), 'usou a da outra sacola: a peça muda de sacola', U);
    await p.setViewportSize({ width: 390, height: 844 }); ok(await p.evaluate(() => document.documentElement.scrollWidth <= 390), 'celular: sem rolagem para o lado'); await foto('celular'); await p.setViewportSize({ width: 1366, height: 900 });
    await p.keyboard.press('Escape'); await p.waitForSelector(t('of-janela'), { state: 'detached' });

    // A leitura das sacolas falha: a tela e os papéis avisam, sem inventar o livre.
    await p.goto(`${B}/pcp`); for (const n of [79401, 79402]) await p.check(`${t(`os-${n}`)} input`);
    quebrado = true; await quebrar(true);
    await p.click(t('separar-lote')); await p.waitForSelector(t('separar-79401'));
    ok(/Não consegui ler as sacolas/.test(await texto(p.locator(t('sem-sacolas')))) && (await texto(linha(79401, 'ROTOR'))).includes('estoque 1, sacolas não lidas'), 'falhou: a janela avisa', await texto(linha(79401, 'ROTOR')));
    for (const x of ['coleta', 'pickings']) { const y = await papel(x); ok(/ATENÇÃO: não consegui ler as sacolas/.test(y) && !/livres/.test(y), `falhou: ${x === 'coleta' ? 'supermercado' : 'picking'} na tela avisa`, y); }
    await foto('falhou');
    const tf = await termica(t('imprimir-tudo')); ok((tf.match(/ATENCAO: nao consegui ler as sacolas/g) ?? []).length === 3 && !/livres/.test(tf), 'falhou: a térmica avisa no supermercado e em cada picking', tf);
    ok(!erros.length, `sem erro de página ${erros.join(' | ').slice(0, 200)}`);
  } catch (e) { falhas++; console.log('FALHA', e.message.slice(0, 600)); }
  await nav.close();
  if (quebrado) await quebrar(false);
  await limpar();
  console.log(falhas ? `\n${falhas} falha(s).` : '\nTudo certo.');
  process.exit(falhas ? 1 : 0);
})();
