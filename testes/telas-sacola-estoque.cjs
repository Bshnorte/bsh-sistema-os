/* eslint-disable @typescript-eslint/no-require-imports */
// Estoque livre e sacola em toda busca (gestor, 26/12/2026). Dados FICTÍCIOS (OS 7920xx), só banco local.
// Rode depois de testes/telas-makita.mts (usa as tabelas, o gestor e a conexão com o Bling simulado que ele deixa).
// Uso: node --env-file=.env.local testes/telas-sacola-estoque.cjs [pasta-prints]
const { chromium } = require('playwright');
const { createClient } = require('@supabase/supabase-js');
const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
const B = process.env.BASE_URL || 'http://127.0.0.1:3000', prints = process.argv[2];
const os = (n, sit, sitId) => ({ bling_id: 792000 + n, numero: String(79200 + n), situacao_nome: sit, situacao_id: sitId, data: '2026-12-20', data_prevista: '2026-12-28', total: 500, equipamento: 'SERRA MARMORE 4100 220V TESTE', problema: 'Não liga', bruto: {}, origem: 'importacao' });
const peca = (n, codigo, nome, quantidade = 1) => ({ os_bling_id: 792000 + n, tipo: 'peca', ordem: 1, codigo, nome, quantidade, valor_unitario: 80 });
let falhas = 0;
const ok = (c, t) => { console.log((c ? 'OK    ' : 'FALHA ') + t); if (!c) falhas++; };
const certo = (r) => { if (r.error) throw r.error; return r; };
(async () => {
  const limpar = () => admin.from('os_bling').delete().gte('bling_id', 792001).lte('bling_id', 792009);
  certo(await limpar());
  // 1: rotor na sacola 4. 2: duas escovas, já na oficina, sem baixa. 3: orçada, pede as duas peças. 4: já em conserto, baixada.
  certo(await admin.from('os_bling').insert([os(1, 'Aprovada', 9002), os(2, 'Aprovada', 9002), os(3, 'Em aberto', 632), os(4, 'Consertar equipamento', 9003)]));
  certo(await admin.from('os_bling_itens').insert([peca(1, 'ZT-0001-1', 'ROTOR TESTE'), peca(2, 'ZT-0002-2', 'ESCOVA TESTE', 2), peca(3, 'ZT-0001-1', 'ROTOR TESTE'), { ...peca(3, 'ZT-0002-2', 'ESCOVA TESTE', 3), ordem: 2 }, peca(4, 'ZT-0002-2', 'ESCOVA TESTE')]));
  certo(await admin.from('oficina_os').insert([{ bling_id: 792001, sacola: 4 }, { bling_id: 792002, na_oficina_em: new Date().toISOString() }, { bling_id: 792004, na_oficina_em: new Date().toISOString() }]));
  certo(await admin.from('oficina_pecas').insert([{ bling_id: 792001, chave: 'ZT00011', situacao: 'ok', origem: 'Estoque' }, { bling_id: 792002, chave: 'ZT00022', situacao: 'ok', origem: 'Estoque' }, { bling_id: 792004, chave: 'ZT00022', situacao: 'ok', origem: 'Estoque' }]));
  certo(await admin.from('estoque_pecas').upsert([{ produto_id: 6002, codigo: 'ZT-0001-1', nome: 'ROTOR MÁRMORE TESTE', saldo: 9, local: 'G1 PT48' }, { produto_id: 6003, codigo: 'ZT00022', nome: 'ESCOVA TESTE', saldo: 5, local: '' }]));
  const nav = await chromium.launch(), erros = [];
  try {
    const p = await (await nav.newContext({ viewport: { width: 1366, height: 900 } })).newPage();
    p.setDefaultTimeout(15000);
    p.on('pageerror', (e) => erros.push(e.message));
    const foto = async (n) => { if (prints) await p.screenshot({ path: `${prints}/sacola-${n}.png` }); };
    await p.goto(`${B}/login`); await p.fill('#email', 'marcus.teste@exemplo.com'); await p.fill('#senha', 'Gestor-12345'); await p.click('button[type=submit]'); await p.waitForURL((u) => !u.pathname.startsWith('/login'));

    await p.goto(`${B}/makita`);
    await p.fill('[data-teste=busca-makita]', 'ZT200');
    const linha = (c) => p.locator(`[data-teste="linha-makita"][data-codigo="${c}"]`);
    await linha('ZT-0001-1').locator('.est-sacola').waitFor();
    ok(/1nenhuma livreS4\/1/.test((await linha('ZT-0001-1').locator('.est-livre').innerText()).replace(/\s*\n\s*/g, '')), 'Makita: rotor 1, nenhuma livre, S4/1');
    ok(/53 livresoficina\/2/.test((await linha('ZT-0002-2').locator('.est-livre').innerText()).replace(/\s*\n\s*/g, '')), 'Makita: escova 5, 3 livres, 2 na oficina; a OS já baixada não conta');
    await linha('ZT-0001-1').locator('.est-sacola').click();
    ok(/Sacola 4, OS 79201[\s\S]*Sai 28\/12/.test(await p.locator('.est-detalhe').first().innerText()), 'tocar na sacola mostra a OS e a saída');
    await foto('makita');

    await p.goto(`${B}/cotacao`);
    await p.fill('#cot-codigos', 'ZT-0001-1');
    await p.click('text=Pôr na cotação');
    const item = p.locator('[data-teste="item-cotacao"]').first();
    await item.waitFor();
    await item.locator('.est-sacola').waitFor();
    ok(/loja 1[\s\S]*nenhuma livre[\s\S]*S4\/1/.test(await item.innerText()), 'Cotação: loja 1, nenhuma livre, S4/1');
    await p.click('text=Lançar pedido de venda');
    ok(/nenhuma livre\. Separada para OS 79201 \(S4\/1\)/.test(await p.locator('[data-teste="aviso-sacola"]').innerText()), 'Cotação: a prévia do pedido diz de qual OS é a peça');
    await foto('cotacao');
    await p.setViewportSize({ width: 390, height: 844 });
    ok(await p.evaluate(() => document.documentElement.scrollWidth <= 390), 'celular: sem rolagem para o lado');
    await foto('cotacao-celular');
    await p.setViewportSize({ width: 1366, height: 900 });
    // Mesmo cálculo da Revisão IA: a peça na sacola da OS 79201 não serve para a 79203, e vale para a própria 79201.
    await p.goto(`${B}/assistente?c=pecas&os=79203`);
    const t3 = await p.innerText('main');
    ok(/0 \(estoque 1, S4\/1\)/.test(t3) && /3 \(estoque 5, oficina\/2\)/.test(t3) && /Faltam 1 peça de 2/.test(t3), 'peças da OS 79203: rotor falta, escova tem 3 livres');
    await foto('pecas-da-os');
    await p.goto(`${B}/assistente?c=pecas&os=79201`);
    ok(/têm estoque na loja/.test(await p.innerText('main')), 'para a própria OS da sacola, a peça está garantida');

    await p.goto(`${B}/hunter?modo=peca&peca=ZT-0001-1`);
    const loja = p.locator('[data-teste="hunter-na-loja"]');
    await loja.locator('.est-sacola').waitFor();
    ok(/Na loja: 1[\s\S]*nenhuma livre[\s\S]*S4\/1/.test(await loja.innerText()), 'Hunter: a peça está na sacola 4');
    await foto('hunter');
    await p.click('[data-teste="chavinha-botao"]');
    const campo = p.locator('[data-teste="chavinha-texto"]');
    await campo.fill('tem rotor marmore no estoque?'); await campo.press('Enter');
    const r = p.locator('[data-teste="chavinha-estoque"]');
    await r.locator('.est-sacola').waitFor();
    ok(/ROTOR MÁRMORE TESTE[\s\S]*G1 PT48[\s\S]*Estoque 1[\s\S]*nenhuma livre[\s\S]*S4\/1/.test(await r.innerText()), 'Chavinha: saldo de agora no Bling, livre, sacola e local');
    await foto('chavinha');
    // Mais de uma sacola: a de entrega mais distante primeiro, mesmo com número maior; na oficina por último.
    certo(await admin.from('os_bling').insert([{ ...os(5, 'Aprovada', 9002), data_prevista: '2026-12-29' }, { ...os(6, 'Aprovada', 9002), data_prevista: '2027-01-04' }]));
    certo(await admin.from('oficina_os').insert([{ bling_id: 792005, sacola: 3 }, { bling_id: 792006, sacola: 8 }]));
    certo(await admin.from('oficina_pecas').insert([5, 6].map((n) => ({ bling_id: 792000 + n, chave: 'ZT00022', situacao: 'ok', origem: 'Estoque' }))));
    await p.goto(`${B}/makita`);
    await p.fill('[data-teste=busca-makita]', 'ZT200');
    await linha('ZT-0002-2').locator('.est-sacola').nth(2).waitFor();
    ok((await linha('ZT-0002-2').locator('.est-sacola').allInnerTexts()).join(' ') === 'S8/1 S3/1 oficina/2', 'várias sacolas: a de entrega mais distante primeiro');
    await foto('ordem');
    ok(!erros.length, `sem erro de página ${erros.join(' | ').slice(0, 200)}`);
  } catch (e) { falhas++; console.log('FALHA', e.message.slice(0, 600)); }
  await nav.close();
  await limpar();
  await admin.from('estoque_pecas').delete().in('produto_id', [6002, 6003]);
  console.log(falhas ? `\n${falhas} falha(s).` : '\nTudo certo.');
  process.exit(falhas ? 1 : 0);
})();
