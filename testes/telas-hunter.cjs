/* eslint-disable @typescript-eslint/no-require-imports */
const { chromium } = require('playwright');
const { createClient } = require('@supabase/supabase-js');
const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
// Hunter: busca de máquinas em 4 jeitos (nº da OS, modelo, função ou código da peça; 21 e 22/12/2026) e plano de montagem (spec v0.8), gestor e vendedor liberado (29/12/2026).
// Lista sugestiva: "Usei esta peça" grava só no nosso banco (sem baixa, nada no Bling).
// Pré-requisito: gestor marcus.teste. Dados fictícios (modelo ZZT 9-99).
// Uso: node --env-file=.env.local testes/telas-hunter.cjs /pasta/para/prints
const B = process.env.BASE_URL || 'http://127.0.0.1:3000';
const shots = process.argv[2];
const hoje = new Date();
const dataHa = (d) => new Date(hoje.getTime() - d * 86400000).toISOString().slice(0, 10);
const OS = [
  { bling_id: 881001, numero: '91001', situacao_nome: 'Montar equipamento', equipamento: 'MARTELETE ZZT 9-99 220V', total: 300, data: dataHa(60) },
  { bling_id: 881002, numero: '91002', situacao_nome: 'Orçada', equipamento: 'MARTELETE ZZT 9-99 220V', total: 150, data: dataHa(20) },
  { bling_id: 881003, numero: '91003', situacao_nome: 'Não aprovada', equipamento: 'MARTELETE ZZT 9-99 220V', total: 400, data: dataHa(90) },
  { bling_id: 881004, numero: '91004', situacao_nome: 'Sucata', equipamento: 'MARTELETE ZZT 9-99', total: 0, data: dataHa(400) },
  { bling_id: 881005, numero: '91005', situacao_nome: 'Finalizada', equipamento: 'MARTELETE ZZT 9-99 220V', total: 200, data: dataHa(10) },
  { bling_id: 881006, numero: '91006', situacao_nome: 'Orçada', equipamento: 'MARTELETE ZZT 9-99 127V', total: 500, data: dataHa(5) },
  { bling_id: 881007, numero: '91007', situacao_nome: 'Finalizada', equipamento: 'martelete zzt999 220v', total: 250, data: dataHa(700) },
  { bling_id: 881009, numero: '91009', situacao_nome: 'Montar equipamento', equipamento: 'MARTELETE ZZT 9-99 110V', total: 80, data: dataHa(15) },
  { bling_id: 881010, numero: '91010', situacao_nome: 'TESTE', equipamento: 'MARTELETE ZZW 5-55 220V BOSCH', total: 10, data: dataHa(12) },
  { bling_id: 881020, numero: '91020', situacao_nome: 'Aprovada', equipamento: 'MARTELETE ZZT 9-99 220V', total: 600, data: dataHa(3) },
  { bling_id: 881008, numero: '91008', situacao_nome: 'Orçada', equipamento: 'MARTELETE ZZQ 1-11 220V', total: 100, data: dataHa(30) },
];
const P = { A: ['ZZ-IND', 'INDUZIDO ZZT', 120], B: ['ZZ-EST', 'ESTATOR ZZT', 90], C: ['ZZ-ESC', 'ESCOVA ZZT', 15], Q: ['ZQ-X', 'INDUZIDO ZZQ', 200], VELHA: ['ZZ-OLD1', 'TAMPA ZZT', 30], NOVA: ['ZZ-NEW1', 'TAMPA ZZT', 40], SEM: ['', 'PUNHO SEM CODIGO', 5] };
const itens = [
  [881001, 'A'], [881001, 'B'],
  [881002, 'A'], [881002, 'B'], [881002, 'C'],
  [881003, 'C'],
  [881007, 'A'],
  [881008, 'Q'],
  [881003, 'NOVA'],
  [881020, 'A'], [881020, 'B'], [881020, 'C'], [881020, 'VELHA'], [881020, 'SEM'],
].map(([os, k], i) => ({ os_bling_id: os, tipo: 'peca', ordem: i + 1, codigo: P[k][0], nome: P[k][1], quantidade: 1, valor_unitario: P[k][2] }));
const padroes = [881001, 881002, 881003, 881004, 881005, 881006, 881008, 881009].map((id) => ({
  os_bling_id: id, funcao: 'Martelete', modelo: id === 881008 ? 'ZZQ 1-11' : 'ZZT 9-99', marca: 'Bosch',
  tensao: id === 881004 ? null : id === 881006 || id === 881009 ? '127V' : '220V',
}));
(async () => {
  let falhas = 0;
  const ok = (c, t) => { console.log((c ? 'OK    ' : 'FALHA ') + t); if (!c) falhas++; };
  const ids = OS.map((o) => o.bling_id);
  await admin.from('hunter_pecas_usadas').delete().in('os_bling_id', ids);
  await admin.from('os_bling_padrao').delete().in('os_bling_id', ids);
  await admin.from('os_bling_itens').delete().in('os_bling_id', ids);
  await admin.from('os_bling').delete().in('bling_id', ids);
  await admin.from('pecas_de_para').delete().eq('antigo', 'ZZOLD1');
  const dp = await admin.from('pecas_de_para').insert({ fonte: 'telecontrol', tipo: 'substituido', antigo: 'ZZOLD1', novo: 'ZZNEW1', antigo_texto: 'ZZ-OLD1', novo_texto: 'ZZ-NEW1' });
  if (dp.error) throw dp.error;
  const { data: g } = await admin.from('usuarios').select('id').eq('email', 'marcus.teste@exemplo.com').single();
  for (const [t, linhas] of [['os_bling', OS], ['os_bling_itens', itens], ['os_bling_padrao', padroes.map((x) => ({ ...x, aplicado_por: g.id }))]]) {
    const r = await admin.from(t).insert(linhas);
    if (r.error) throw r.error;
  }
  const loc = await admin.from('os_bling_localizacao').insert([{ os_bling_id: 881003, local: 'a-05' }, { os_bling_id: 881004, local: 'b-04' }]);
  if (loc.error) throw loc.error;

  // Vista explodida: a tampa ZZ-VIS1 existe só na versão 220V; na 127V a vista não traz.
  await admin.from('biblioteca_versoes').delete().in('codigo_produto', ['ZZT999D0', 'ZZT999E0']);
  const vs = await admin.from('biblioteca_versoes').insert([
    { fabricante: 'Bosch', modelo: 'ZZT 9-99', codigo_produto: 'ZZT999D0', tensao: '127V', apelidos: ['ZZT999'] },
    { fabricante: 'Bosch', modelo: 'ZZT 9-99', codigo_produto: 'ZZT999E0', tensao: '230V', apelidos: ['ZZT999'] },
  ]).select('id, codigo_produto');
  if (vs.error) throw vs.error;
  const vista = await admin.from('biblioteca_pecas').insert([
    { versao_id: vs.data.find((v) => v.codigo_produto === 'ZZT999D0').id, pagina: 1, ordem: 1, codigo: 'ZZIND', codigo_formatado: 'ZZ-IND', nome: 'Induzido ZZT' },
    { versao_id: vs.data.find((v) => v.codigo_produto === 'ZZT999E0').id, pagina: 1, ordem: 1, codigo: 'ZZVIS1', codigo_formatado: 'ZZ-VIS1', nome: 'Tampa ZZT' },
  ]);
  if (vista.error) throw vista.error;

  const browser = await chromium.launch();
  const p = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 })).newPage();
  p.on('pageerror', (e) => ok(false, 'erro na página: ' + e.message));
  // Com a escrita no Bling desligada, a tela pede para anotar na OS doadora: aqui a pessoa sempre anota.
  await p.addInitScript(() => setInterval(() => [...document.querySelectorAll('.botao-usei button')].find((b) => b.textContent === 'Já anotei')?.click(), 150));
  await p.goto(B + '/login');
  await p.fill('#email', 'marcus.teste@exemplo.com'); await p.fill('#senha', 'Gestor-12345');
  await p.click('button[type=submit]'); await p.waitForURL(B + '/');
  await p.goto(B + '/hunter'); await p.waitForSelector('[data-teste=modo-modelo]');
  const lista = () => p.locator('[data-teste=hunter-lista] .hlinha').evaluateAll((l) => l.map((t) => t.dataset.os).join(','));
  const tensao = (t) => p.click(`[data-teste=hunter-tensao] [data-opcao="${t}"]`);
  ok(await p.locator('.escolha-hunter button').count() === 4, 'quatro botões: nº da OS, modelo, função e código da peça');
  ok(await p.locator('[data-teste=modo-os][aria-pressed=true]').count() === 1, 'começa em Nº da OS');
  await p.click('[data-teste=modo-modelo]');

  // 1. Modelo + tensão
  await p.fill('#hunter-modelo', 'zzt999');
  ok(await lista() === '91009,91001,91002,91006,91003,91004', 'modelo em qualquer grafia; situação primeiro, depois a mais barata: ' + await lista());
  await tensao('127V');
  ok(await lista() === '91009,91006', '110V / 127V traz a cadastrada com 110V e a com 127V: ' + await lista());
  await tensao('220V');
  ok(await lista() === '91001,91002,91003', '220V só as 220V: ' + await lista());
  ok((await p.innerText('[data-teste=hunter-lista]')).includes('Mais 1 sem tensão') , 'avisa quantas estão sem tensão cadastrada');
  await p.click('.hlinha[data-os="91003"]');
  await p.waitForSelector('[data-teste=hunter-detalhe] >> text=ESCOVA ZZT');
  const det = await p.innerText('[data-teste=hunter-detalhe]');
  ok(det.indexOf('ESCOVA ZZT') < det.indexOf('Boas prováveis') && det.indexOf('INDUZIDO ZZT') > det.indexOf('Boas prováveis'), 'detalhe separa as pedidas das boas prováveis');
  if (shots) await p.screenshot({ path: shots + '/hunter-modelo.png', fullPage: true });

  // Montar: o plano abre embaixo, na mesma tela.
  await p.click('.hlinha[data-os="91002"]'); await p.click('[data-teste=montar]');
  await p.waitForSelector('[data-teste=hunter-plano]');
  ok(await lista() === '91001,91002,91003', 'a busca continua na tela com o plano aberto');
  ok(await p.locator('[data-teste=qtd-doadoras]').innerText() === '1' && await p.locator('.doacao[data-os="91004"]').count() === 1, 'menor nº de doadoras (a sucata cobre as 3 peças sozinha)');
  ok(await p.locator('.doacao[data-os="91004"] [data-teste=local]').innerText() === 'b-04', 'plano de montagem mostra a prateleira da doadora');
  ok((await p.locator('[data-teste=economia]').innerText()).includes('225'), 'economia estimada = 120 + 90 + 15');
  if (shots) await p.screenshot({ path: shots + '/hunter-plano.png', fullPage: true });
  await p.click('.doacao[data-os="91004"] li[data-codigo="ZZ-IND"] [data-teste=usei-peca]');
  await p.waitForSelector('.doacao.ja-usadas li[data-codigo="ZZ-IND"]');
  const { data: u2 } = await admin.from('hunter_pecas_usadas').select('destino_os_bling_id').eq('os_bling_id', 881004).eq('codigo', 'ZZ-IND').single();
  ok(u2?.destino_os_bling_id === 881002, 'peça tirada fica ligada à máquina que está sendo montada');
  await p.click('.doacao.ja-usadas li[data-codigo="ZZ-IND"] [data-teste=desfazer-usei]');
  await p.waitForSelector('.doacao[data-os="91004"] li[data-codigo="ZZ-IND"]');
  await p.reload(); await p.waitForSelector('[data-teste=hunter-plano]');
  ok(await p.inputValue('#hunter-modelo') === 'ZZT 9-99' && await lista() === '91001,91002,91003', 'recarregar a página mantém a busca');
  await p.click('[data-teste=hunter-plano] >> text=Fechar'); await p.waitForSelector('[data-teste=hunter-plano]', { state: 'detached' });

  // Situação: todas, uma ou várias; as quantidades acompanham a tensão.
  const sit = (s) => p.click(`[data-teste=hunter-situacao] [data-opcao="${s}"]`);
  await tensao('todas'); await sit('montar equipamento');
  ok(await lista() === '91009,91001', 'só Montar equipamento: ' + await lista());
  await sit('sucata');
  ok(await lista() === '91009,91001,91004', 'duas situações juntas: ' + await lista());
  ok(await p.locator('[data-teste=hunter-situacao] [data-opcao=teste]:disabled').count() === 1, 'Teste separado de Sucata, apagado quando não tem nesta busca');
  if (shots) await p.screenshot({ path: shots + '/hunter-situacao.png', fullPage: true });
  await p.click('[data-teste=montar]'); await p.waitForSelector('[data-teste=hunter-plano]');
  await p.reload(); await p.waitForSelector('[data-teste=hunter-plano]');
  ok(await lista() === '91009,91001,91004', 'a situação escolhida continua com o plano aberto');
  await p.click('[data-teste=hunter-plano] >> text=Fechar'); await p.waitForSelector('[data-teste=hunter-plano]', { state: 'detached' });
  await p.fill('#hunter-modelo', 'zzw 5-55');
  ok((await p.innerText('[data-teste=hunter-lista]')).includes('Nenhuma máquina nesta situação'), 'sem máquina na situação escolhida: avisa em vez de esconder o filtro');
  await sit('todas');
  ok(await lista() === '91010' && (await p.innerText('.hlinha')).includes('nome a conferir'), 'máquina sem nome padrão aplicado também aparece, marcada: ' + await lista());
  await p.waitForSelector('[data-teste=hunter-detalhe] >> text=Pedidas para troca');

  // 2. Função + tensão
  await p.click('[data-teste=modo-funcao]'); await p.click('[data-opcao=martelete]'); await tensao('220V');
  ok((await lista()).startsWith('91001,91008,91002,91003') && (await lista()).endsWith('91010'), 'função mistura os modelos; a mais barata em Teste não passa na frente: ' + await lista());
  await tensao('127V');
  ok(await lista() === '91009,91006', 'função em 110V / 127V: ' + await lista());
  if (shots) await p.screenshot({ path: shots + '/hunter-funcao.png', fullPage: true });

  // 3. Código da peça
  const peca = async (c) => { await p.fill('#hunter-peca', c); await p.waitForSelector('[data-teste=hunter-filtros] >> text=Procurando'); await p.waitForSelector('[data-teste=hunter-filtros] >> text=Procurando', { state: 'detached' }); };
  await p.click('[data-teste=modo-peca]'); await peca('zz-ind');
  await tensao('todas');
  ok(await lista() === '91009,91006,91003,91004', 'onde o induzido NÃO foi pedido, na ordem das doadoras: ' + await lista());
  await tensao('220V');
  ok(await lista() === '91003', '220V tira as 127V: ' + await lista());
  await p.click('[data-teste=ver-pedidas]');
  ok((await lista()).split(',').length === 3 && await p.locator('.hlinha >> text=já pedida').count() === 2, 'botão mostra também as 2 já pedidas');
  if (shots) await p.screenshot({ path: shots + '/hunter-peca.png', fullPage: true });
  await p.click('.hlinha[data-os="91003"]');
  await p.click('[data-teste=hunter-detalhe] [data-teste=usei-peca]');
  await p.waitForSelector('.linha-usada[data-os="91003"]');
  ok(!(await lista()).includes('91003'), '"Usei esta peça" tira a OS da lista');
  await p.click('.linha-usada[data-os="91003"] [data-teste=desfazer-usei]');
  await p.waitForSelector('.hlinha[data-os="91003"]');
  ok(true, 'desfazer volta a sugerir');
  await peca('ZZ-VIS1'); await tensao('todas');
  ok(await lista() === '91001,91002,91003,91004', 'peça nunca orçada: vem da vista explodida, só 220V e sem tensão: ' + await lista());
  await p.goto(B + '/hunter/localizacoes'); await p.fill('#copia', 'a-5=91003\nc02=91002,99999999'); await p.click('button:has-text("Gravar localizações")');
  await p.waitForSelector('[data-teste=resultado-locais]');
  ok((await p.innerText('[data-teste=resultado-locais]')).startsWith('2 OS gravadas; 1 '), 'grava a cópia das localizações: ' + await p.innerText('[data-teste=resultado-locais]'));
  const { data: gl } = await admin.from('os_bling_localizacao').select('os_bling_id, local').in('os_bling_id', [881002, 881003]).order('os_bling_id');
  ok(JSON.stringify(gl.map((x) => x.local)) === '["c-02","a-05"]', 'grava com a escrita padrão da prateleira');
  await p.goto(B + '/hunter?modo=peca');
  await peca('ZZ-IN'); await p.click('[data-teste=hunter-sugestoes] >> text=INDUZIDO ZZT'); await p.waitForSelector('.hlinha');
  ok(await p.inputValue('#hunter-peca') === 'ZZ-IND', 'código incompleto sugere o inteiro em 1 toque');
  await peca('NAOEXISTE9');
  ok(await p.locator('text=Não achei este código').count() === 1, 'código desconhecido avisa');
  await p.goto(B + '/hunter?modo=peca&peca=ZZ-IND'); await p.waitForSelector('.hlinha');
  ok(await lista() === '91009,91006,91003,91004', 'endereço com o código já abre com o resultado');

  // 4. Nº da OS que precisa de peças
  await admin.from('os_bling').insert({ bling_id: 881021, numero: '91021', situacao_nome: 'Montar equipamento', equipamento: 'MARTELETE ZZT 9-99 220V MAKITA', total: 50, data: dataHa(5) });
  ids.push(881021);
  await admin.from('os_bling_itens').insert(['A', 'C'].map((k, i) => ({ os_bling_id: 881021, tipo: 'peca', ordem: i + 1, codigo: P[k][0], nome: P[k][1], quantidade: 1, valor_unitario: 1 })));
  const gravado = await admin.from('os_bling_padrao').insert({ os_bling_id: 881021, funcao: 'Martelete', modelo: 'ZZQ 1-11', marca: 'Bosch', tensao: '220V', origem: 'serviço do Bling lançado na OS', aplicado_por: g.id });
  if (gravado.error) throw gravado.error;
  await p.goto(B + '/hunter');
  await p.fill('#hunter-os', '91020'); await p.waitForSelector('[data-teste=melhor-combinacao]');
  const tira = (s) => p.innerText(s).then((t) => t.replace(/\s+/g, ' '));
  ok((await tira('[data-teste=os-maquina]')).includes('ZZT 9-99 220V') && (await tira('[data-teste=os-maquina]')).includes('Aprovada'), 'OS em qualquer situação: ' + await tira('[data-teste=os-maquina]'));
  ok(/ZZ-IND.*ZZ-EST.*ZZ-ESC.*ZZ-OLD1 novo: ZZ-NEW1/.test(await tira('[data-teste=os-pecas]')), 'peças da OS com o código, e o código novo do de/para: ' + await tira('[data-teste=os-pecas]'));
  ok((await tira('[data-teste=hunter-filtros]')).includes('Sem código no orçamento, não dá para procurar: PUNHO SEM CODIGO'), 'peça sem código avisa');
  ok(await lista() === '91004,91001,91021,91003,91002', 'todas as doadoras, a que tem mais peças primeiro: ' + await lista());
  ok((await lista()).includes('91021'), 'máquina gravada com o modelo errado (marca escrita é outra) aparece no modelo certo');
  ok((await tira('.hlinha[data-os="91003"]')).includes('2 de 4') && await p.locator('.hlinha[data-os="91003"] .nao[data-codigo="ZZ-OLD1"]').count() === 1, 'doadora que pediu o código novo não serve para o antigo');
  const melhor = () => p.locator('[data-teste=melhor-combinacao] li').evaluateAll((l) => l.map((t) => t.dataset.os).join(','));
  ok(await melhor() === '91004' && (await tira('[data-teste=melhor-combinacao]')).includes('ZZ-IND INDUZIDO ZZT'), 'melhor combinação com códigos: ' + await melhor());
  if (shots) await p.screenshot({ path: shots + '/hunter-os.png', fullPage: true });
  await sit('montar equipamento');
  ok(await lista() === '91001,91021' && (await tira('[data-teste=comprar]')).includes('ZZ-IND'), 'só Montar equipamento: refaz a combinação e diz o que comprar: ' + await tira('[data-teste=comprar]'));
  await sit('todas'); await p.click('[data-teste=os-pecas] [data-codigo="ZZ-IND"]');
  ok((await tira('.hlinha[data-os="91021"]')).includes('2 de 3'), 'tirar uma peça da busca refaz as contas');
  await p.click('[data-teste=os-pecas] [data-codigo="ZZ-IND"]');
  await tensao('qualquer');
  ok((await lista()).split(',').length === 7 && await p.locator('.hlinha[data-os="91006"] .nao[data-codigo="ZZ-IND"]').count() === 1, 'qualquer tensão: traz as 127V, sem oferecer o induzido delas: ' + await lista());
  await tensao('mesma');
  await p.click('.hlinha[data-os="91004"]');
  ok((await p.getAttribute('[data-teste=ver-local]', 'href')).endsWith('#edit/881004'), 'localização abre a OS da doadora no Bling');
  ok(await p.locator('[data-teste=hunter-detalhe] [data-teste=local]').innerText() === 'b-04', 'detalhe mostra a prateleira da doadora');
  ok(await p.locator('.hlinha').count() === await p.locator('.hlinha [data-teste=local]').count(), 'toda doadora da lista mostra a localização (ou "sem local")');
  ok(await p.locator('.hlinha[data-os="91003"] [data-teste=local]').innerText() === 'a-05', 'prateleira certa na linha da OS 91003');
  ok(await p.locator('.hlinha [data-teste=local] >> text=sem local').count() > 0, 'máquina sem localização aparece como "sem local"');
  await p.click('[data-teste=hunter-detalhe] .hserve[data-codigo="ZZ-OLD1"] [data-teste=usei-peca]');
  await p.waitForSelector('[data-teste=ja-tiradas] [data-codigo="ZZ-OLD1"]');
  const { data: u4 } = await admin.from('hunter_pecas_usadas').select('destino_os_bling_id').eq('os_bling_id', 881004).eq('codigo', 'ZZ-OLD1').single();
  ok(u4?.destino_os_bling_id === 881020 && await p.locator('[data-teste=os-pecas] [data-codigo="ZZ-OLD1"]').count() === 0, '"Usei esta peça" liga à OS e tira da lista do que falta');
  await p.reload(); await p.waitForSelector('[data-teste=ja-tiradas]');
  ok(await p.inputValue('#hunter-os') === '91020', 'recarregar a página mantém a OS');
  await p.click('[data-teste=ja-tiradas] [data-teste=desfazer-usei]'); await p.waitForSelector('[data-teste=ja-tiradas]', { state: 'detached' });
  ok(await p.locator('[data-teste=os-pecas] [data-codigo="ZZ-OLD1"]').count() === 1, 'desfazer devolve a peça');
  await p.fill('#hunter-os', '99999999'); await p.waitForSelector('text=Não achei a OS 99999999');
  ok(true, 'OS que não existe avisa');
  await p.goto(B + '/hunter?modo=os&os=91020'); await p.waitForSelector('[data-teste=melhor-combinacao]');
  await p.setViewportSize({ width: 375, height: 800 });
  ok(await p.evaluate(() => document.querySelector('.tela-hunter').scrollWidth <= document.querySelector('.tela-hunter').clientWidth), 'no celular nada passa da largura');
  if (shots) await p.screenshot({ path: shots + '/hunter-celular.png', fullPage: true });
  const { data: osDepois } = await admin.from('os_bling').select('situacao_nome').eq('bling_id', 881004).single();
  ok(osDepois.situacao_nome === 'Sucata', 'nada muda na OS (sem baixa, nada no Bling)');

  // Vendedor só usa depois que o gestor libera.
  const email = `vend.hunter.${Date.now()}@exemplo.com`;
  await admin.auth.admin.createUser({ email, password: 'Vend-12345', email_confirm: true, user_metadata: { nome: 'Vendedor Hunter' } });
  const p2 = await (await browser.newContext()).newPage();
  await p2.goto(B + '/login'); await p2.fill('#email', email); await p2.fill('#senha', 'Vend-12345');
  await p2.click('button[type=submit]'); await p2.waitForURL(B + '/');
  ok(await p2.locator('nav >> text=Hunter').count() === 0, 'vendedor não vê "Hunter" no menu');
  await p2.goto(B + '/hunter?modo=peca&peca=ZZ-IND');
  ok(await p2.locator('.escolha-hunter, .hlinha').count() === 0, 'vendedor que digita o endereço não abre a tela');
  await p2.goto(B + '/hunter/localizacoes');
  ok(await p2.locator('#copia').count() === 0, 'vendedor não abre a entrada das localizações');
  const v = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: false } });
  await v.auth.signInWithPassword({ email, password: 'Vend-12345' });
  const r1 = await v.rpc('marcar_peca_usada', { p_os: 881003, p_codigo: 'ZZ-IND', p_usada: true });
  const r2 = await v.rpc('hunter_pecas_do_modelo', { p_modelo: 'ZZT 9-99' });
  ok(Boolean(r1.error) && Boolean(r2.error), 'vendedor não marca peça nem lê a lista pelo banco');

  // Liberado pelo gestor em Usuários (29/12/2026): usa o Hunter, sem Nome padrão nem Localizações.
  await p.setViewportSize({ width: 1280, height: 900 });
  const linha = p.locator('tr', { hasText: email });
  await p.goto(B + '/usuarios'); await linha.locator('[data-teste=alternar-hunter]').click();
  await p.waitForSelector('text=Hunter liberado'); 
  ok(await linha.locator('text=Usa o Hunter').count() === 1, 'gestor libera e a etiqueta aparece');
  if (shots) await linha.screenshot({ path: shots + '/usuarios-hunter.png' });
  await p2.goto(B + '/hunter?modo=os&os=91020'); await p2.waitForSelector('[data-teste=melhor-combinacao]');
  ok(await p2.locator('a[href="/hunter"]').count() > 0, 'liberado vê "Hunter" no menu e acha as doadoras');
  ok(await p2.locator('a[href^="/hunter/padronizar"], a[href="/gerencia"], a[href="/usuarios"], a[href="/pcp"]').count() === 0, 'liberado não ganha Nome padrão nem telas do gestor');
  ok(!/custo|margem/i.test(await p2.innerText('.tela-hunter')), 'sem custo nem margem na tela');
  if (shots) await p2.screenshot({ path: shots + '/hunter-vendedor.png', fullPage: true });
  await p2.goto(B + '/hunter/padronizar'); ok(!p2.url().includes('padronizar'), 'liberado não abre Nome padrão');
  await p2.goto(B + '/hunter/localizacoes'); ok(await p2.locator('#copia').count() === 0, 'liberado não abre Localizações');
  const usa = async () => (await v.rpc('marcar_peca_usada', { p_os: 881003, p_codigo: 'ZZ-IND', p_usada: true })).error;
  const le = await v.rpc('hunter_pecas_do_modelo', { p_modelo: 'ZZT 9-99' });
  ok(!(await usa()) && !le.error && le.data.length > 0, 'liberado marca a peça e lê a lista do modelo pelo banco');
  const { data: vend } = await admin.from('usuarios').select('id').eq('email', email).single();
  await admin.from('usuarios').update({ perfil: 'pcp' }).eq('id', vend.id);
  ok(Boolean(await usa()), 'virou PCP: perde o Hunter mesmo estando na lista');
  await admin.from('usuarios').update({ perfil: 'vendedor' }).eq('id', vend.id);
  await p.goto(B + '/usuarios'); await linha.locator('[data-teste=alternar-hunter]').click(); await p.waitForSelector('text=Hunter fechado');
  await p2.goto(B + '/hunter'); ok(!p2.url().includes('/hunter') && Boolean(await usa()), 'gestor fecha e o acesso acaba na tela e no banco');

  await admin.from('hunter_pecas_usadas').delete().in('os_bling_id', ids);
  await admin.from('os_bling_padrao').delete().in('os_bling_id', ids);
  await admin.from('os_bling').delete().in('bling_id', ids);
  await admin.from('biblioteca_versoes').delete().in('codigo_produto', ['ZZT999D0', 'ZZT999E0']);
  await admin.from('pecas_de_para').delete().eq('antigo', 'ZZOLD1');
  await browser.close();
  console.log(falhas ? `\n${falhas} FALHA(S)` : '\nTudo certo.');
  process.exit(falhas ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
