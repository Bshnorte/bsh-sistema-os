/* eslint-disable @typescript-eslint/no-require-imports */
// Importação de OS do Bling (teste com medição), contra o Bling simulado.
// Pré-requisitos: Bling simulado conectado (telas-bling.cjs) e migração 20261208020000.
// Uso: node --env-file=.env.local testes/telas-importacao.cjs /pasta/para/prints
const { chromium } = require('playwright');
const { createClient } = require('@supabase/supabase-js');
const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
const B = process.env.BASE_URL || 'http://127.0.0.1:3000';
const shots = process.argv[2];
(async () => {
  const browser = await chromium.launch();
  let falhas = 0;
  const ok = (c, t) => { console.log((c ? 'OK    ' : 'FALHA ') + t); if (!c) falhas++; };
  const p = await (await browser.newContext({ viewport: { width: 1300, height: 900 }, deviceScaleFactor: 1 })).newPage();
  await p.goto(B + '/login');
  await p.fill('#email', 'marcus.teste@exemplo.com'); await p.fill('#senha', 'Gestor-12345');
  await p.click('button[type=submit]'); await p.waitForURL(B + '/');
  await admin.from('os_bling').delete().neq('bling_id', 0);
  await admin.from('clientes').insert({ nome: 'Cliente Importacao Teste', celular: '92990009001', bling_contato_id: 9001 });
  await p.goto(B + '/diagnostico#importacao');
  await p.click('[data-teste=importar-teste]');
  await p.waitForURL(/importacao=/, { timeout: 90000 });
  const med = p.locator('[data-teste=medicao-importacao]');
  const texto = (await med.innerText()).replace(/\s+/g, ' ');
  const { data: linhas } = await admin.from('os_bling').select('bling_id, origem, contato_bling_id, data, situacao_nome, servicos, bruto');
  ok(linhas.length === 3 && linhas.every((l) => l.origem === 'importacao' && l.bruto && l.contato_bling_id), 'importa as OS do Bling com origem "importação", contato e resposta completa (' + linhas.length + ')');
  ok(/OS importadas 3 de 10/.test(texto), 'mostra quantas OS foram importadas');
  const { data: itens } = await admin.from('os_bling_itens').select('os_bling_id, tipo, codigo, quantidade, valor_unitario');
  ok(itens.length > 0 && itens.some((i) => i.tipo === 'peca' && i.codigo) && itens.some((i) => i.tipo === 'servico'),
    'peças e serviços ficam em linhas próprias, com o código da peça (' + itens.length + ' itens)');
  const { data: ligadas } = await admin.from('os_bling').select('bling_id, cliente_id').eq('contato_bling_id', 9001);
  ok(ligadas.length > 0 && ligadas.every((l) => l.cliente_id) && /\(\d+ ligadas a cliente/.test(texto) && !/\(0 ligadas/.test(texto),
    'OS do contato que já é cliente da base nova fica ligada pelo ID interno');
  ok(/Total de OS no Bling 3\b/.test(texto), 'conta o total de OS do Bling');
  ok(/Pedidos ao Bling \d+/.test(texto) && /KB em média/.test(texto) && /Projeção da carga completa/.test(texto), 'mostra pedidos, espaço por OS e projeção');
  if (shots) await p.screenshot({ path: shots + '/importacao-medicao.png', fullPage: true });
  await p.click('[data-teste=importar-teste]');
  await p.waitForURL(/importacao=/, { timeout: 90000 });
  const { count } = await admin.from('os_bling').select('bling_id', { count: 'exact', head: true });
  ok(count === 3, 'rodar de novo não duplica');
  const { count: nItens } = await admin.from('os_bling_itens').select('os_bling_id', { count: 'exact', head: true });
  ok(nItens === itens.length, 'rodar de novo não duplica as peças');
  const { data: rodadas, error: eR } = await admin.from('importacoes_bling').select('id'); if (eR) console.log(eR.message);
  ok(rodadas.length >= 2, 'cada rodada fica registrada');
  await browser.close();
  console.log(falhas ? `\n${falhas} falha(s).` : '\nTudo certo.');
  process.exit(falhas ? 1 : 0);
})();
