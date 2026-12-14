/* eslint-disable @typescript-eslint/no-require-imports */
const { chromium } = require('playwright');
const { createClient } = require('@supabase/supabase-js');
const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
// Painel de OS, visão operacional (resumo aprovado 11/12/2026). Dados FICTÍCIOS (OS 77xxxx/78xxxx, clientes "Painel Teste").
// Cria (se faltar) o gestor marcus.teste e a vendedora vendedora.painel. Só banco local.
// Uso: node --env-file=.env.local testes/telas-painel.cjs /pasta/para/prints
const B = process.env.BASE_URL || 'http://127.0.0.1:3000';
const DB = process.env.DB_URL || 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
const shots = process.argv[2];
const hoje = new Date();
const dataHa = (d) => new Date(hoje.getTime() - d * 86400000).toLocaleDateString('en-CA', { timeZone: 'America/Manaus' });
const V1 = 14125501495, V2 = 14131686065;
const os = (n, sit, sitId, dias, total, extra = {}) => ({
  bling_id: 770000 + n, numero: String(97000 + n), situacao_nome: sit, situacao_id: sitId, data: dataHa(dias), total,
  equipamento: extra.eq ?? 'MARTELETE GBH 2-24 D 220V BOSCH', data_conclusao: extra.conc ?? null,
  observacoes_internas: extra.obs ?? null, observacoes_servico: extra.tec ?? null, problema: 'Não liga',
  bruto: { vendedor: { id: extra.v ?? V1 }, desconto: { valor: 0, unidade: 'REAL' } }, origem: 'importacao',
});
const OS = [
  os(1, 'serviço concluído', 9001, 20, 480, { conc: dataHa(12), obs: 'PAGOU R$ 200,00 PIX 01/12' }),
  os(2, 'serviço concluído', 9001, 8, 250, { conc: dataHa(6), v: V2, eq: 'ESMERILHADEIRA 9557 MAKITA', obs: 'cliente disse que pagou sinal' }),
  os(3, 'Aprovada', 9002, 9, 600, { tec: 'Induzido em curto; trocar escovas também.' }),
  os(4, 'Em andamento', 9003, 3, 320, { v: V2 }),
  os(5, 'aguardando peça', 9004, 15, 900),
  os(6, 'Aguardando aprovação', 9005, 6, 410, { eq: 'SERRA MÁRMORE 4100NH MAKITA' }),
  os(7, 'Orçada', 9006, 2, 180, { v: V2 }),
  os(8, 'Em aberto', 9007, 0, 0),
  os(9, 'Em aberto', 9007, 3, 0, { eq: 'FURADEIRA DEWALT DWD014' }),
  os(10, 'Não aprovada', 9008, 7, 350),
  os(11, 'remontado sem conserto', 9009, 10, 200, { conc: dataHa(2) }),
  os(12, 'Finalizada', 641, 4, 999),
  os(13, 'Em aberto', 9007, 1, 100000, { v: V2 }),
  os(14, 'Aguardando componentes', 9010, 12, 1000, { obs: 'PG R$ 300 dinheiro OS97014/OS97015' }),
  os(15, 'Aguardando componentes', 9010, 12, 500, { obs: 'PG R$ 300 dinheiro OS97014/OS97015' }),
];
// Histórico para a chance de fechar: marteletes baratos quase sempre aprovam.
const HIST = Array.from({ length: 40 }, (_, i) => ({
  bling_id: 780000 + i, numero: String(98000 + i), situacao_nome: i < 34 ? 'Finalizada' : 'Finalizada sem conserto', situacao_id: i < 34 ? 641 : 656,
  data: dataHa(40 + i * 3), total: 170, equipamento: 'MARTELETE GBH 2-24 D 220V BOSCH', origem: 'importacao', bruto: {},
}));
const itens = [
  { os_bling_id: 770001, tipo: 'servico', ordem: 1, codigo: 'S1', nome: 'SERVIÇO DE MANUTENÇÃO MARTELETE GBH 2-24', quantidade: 1, valor_unitario: 180 },
  { os_bling_id: 770001, tipo: 'peca', ordem: 2, codigo: '1617000', nome: 'INDUZIDO GBH 2-24', quantidade: 1, valor_unitario: 300 },
];
(async () => {
  let falhas = 0;
  const ok = (c, t) => { console.log((c ? 'OK    ' : 'FALHA ') + t); if (!c) falhas++; };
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
  const psql = (sql) => require('child_process').execFileSync('psql', [DB, '-qc', sql]);
  psql(`delete from public.painel_visoes; delete from public.painel_preferencias; delete from public.vendedores_bling where codigo in (${V1},${V2});
        delete from public.os_bling where bling_id between 770000 and 789999;`);
  // Clientes fictícios ficam no banco local (eventos imutáveis impedem apagar); criados só uma vez.
  const cliSql = (nome, cel, tipo) => `insert into public.clientes(nome, celular, tipo_pessoa) select '${nome}', '${cel}', '${tipo}'
      where not exists (select 1 from public.clientes where nome = '${nome}');`;
  psql(cliSql('Painel Teste Construtora', '92999990001', 'juridica') + cliSql('Painel Teste Carlos', '92999990002', 'fisica'));
  const idsCli = require('child_process').execFileSync('psql', [DB, '-Atc', "select id from public.clientes where nome in ('Painel Teste Construtora','Painel Teste Carlos') order by nome desc"]).toString().trim().split('\n');
  const cli = idsCli.length === 2 ? idsCli.map((id) => ({ id })) : null;
  const r = await admin.from('os_bling').insert([...OS.map((o, i) => ({ ...o, cliente_id: cli && i < 6 ? cli[i % 2].id : null })), ...HIST]);
  if (r.error) throw r.error;
  if ((await admin.from('os_bling_itens').insert(itens)).error) throw new Error('itens');
  // OS antigas: já estavam na situação antes do registro. OS 97007 virou Orçada há 2 dias (exato).
  psql(`update public.os_bling_situacoes set origem = 'inicio_registro' where bling_id between 770001 and 770015;
        update public.os_bling_situacoes set origem = 'mudanca', visto_em = now() - interval '2 days' where bling_id = 770007;`);

  const browser = await chromium.launch();
  const p = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 })).newPage();
  await p.goto(B + '/login');
  await p.fill('#email', contas.gestor[0]); await p.fill('#senha', contas.gestor[1]);
  await p.click('button[type=submit]'); await p.waitForURL(B + '/');
  await p.click('nav >> text=Painel'); await p.waitForSelector('[data-teste=cartoes]');
  // O filtro troca a lista sem recarregar a página: espera o aviso "Atualizando" sumir.
  const pronto = async () => { await p.waitForLoadState('networkidle'); await p.locator('[data-teste=atualizando]').waitFor({ state: 'detached' }); };
  const txt = async (s) => (await p.locator(s).innerText()).replace(/\s+/g, ' ');
  const nums = async () => p.locator('[data-teste=linha-os] td:first-child').allInnerTexts();
  const linha = (n) => p.locator('[data-teste=linha-os]').filter({ has: p.locator('td:first-child', { hasText: new RegExp(`^${n}$`) }) });

  let n = await nums();
  ok(!n.includes('97012') && !n.some((x) => x.startsWith('980')), 'finalizadas fora da lista');
  ok(!n.includes('97010') && !n.includes('97011'), 'recusadas fora da lista padrão');
  ok(await p.locator('th', { hasText: /^Vendedor$/ }).count() === 0, 'coluna Vendedor saiu da lista');
  const conc = await txt('[data-teste=cartao-concluidas]');
  ok(conc.includes('530,00') && conc.includes('2 OS'), 'OS concluídas: falta receber 280 + 250 (sinal sem valor não abate): ' + conc);
  const comp = await txt('[data-teste=cartao-componente]');
  ok(comp.includes('1.200,00') && comp.includes('2 OS'), 'Aguardando componente: PG R$ 300 de 2 OS abatido uma vez: ' + comp);
  const neg = await txt('[data-teste=cartao-negociacao]');
  ok(neg.includes('590,00') && neg.includes('2 OS'), 'Em negociação: 410 + 180: ' + neg);
  const pot = await txt('[data-teste=cartao-potencial]');
  ok(pot.includes('3.550,00'), 'Potencial = concluídas 530 + componente 1.200 + aprovadas 600 + 320 + 900: ' + pot);
  ok((await txt('[data-teste=cartao-mes]')).includes('OS NOVAS DO MÊS') || (await txt('[data-teste=cartao-mes]')).toLowerCase().includes('os novas do mês'), 'cartão OS novas do mês');
  ok(await p.locator('[data-teste=cartao-escolha-0]').count() === 1 && await p.locator('[data-teste=cartao-escolha-1]').count() === 1, '2 cartões escolhidos (padrão: atrasadas, em aberto)');
  const l1 = (await linha('97001').innerText()).replace(/\s+/g, ' ');
  ok(l1.includes('R$ 280,00') && l1.includes('pago R$ 200,00'), 'linha mostra falta e pago: ' + l1);
  ok((await linha('97002').innerText()).includes('conferir pagamento'), 'sinal sem valor: selo conferir pagamento');
  const ch = await linha('97006').locator('.chance').count() + await linha('97007').locator('.chance').count();
  ok(ch === 2 && await linha('97001').locator('.chance').count() === 0, 'chance só nas OS em negociação');
  const chance7 = await linha('97007').locator('.chance').innerText();
  ok(chance7 === 'Alta', 'martelete barato: chance alta (' + chance7 + ')');
  if (shots) await p.screenshot({ path: shots + '/painel-novo.png', fullPage: true });

  // Documentos
  await linha('97001').locator('[data-teste=doc-orcamento]').click();
  await p.waitForSelector('[data-teste=janela-documento] .tabela-orcamento');
  const orc = (await p.locator('[data-teste=janela-documento]').innerText()).replace(/\s+/g, ' ');
  ok(orc.includes('INDUZIDO GBH 2-24') && orc.includes('Falta receber R$ 280,00'), 'orçamento abre por cima com itens e falta');
  if (shots) await p.screenshot({ path: shots + '/painel-orcamento.png' });
  await p.keyboard.press('Escape');
  ok(await p.locator('[data-teste=janela-documento]').count() === 0, 'Esc fecha o documento');
  await linha('97003').locator('[data-teste=doc-tecnico]').click();
  await p.waitForSelector('[data-teste=janela-documento] .texto-doc');
  ok((await p.locator('.texto-doc').innerText()).includes('Induzido em curto'), 'observação do técnico abre');
  await p.locator('.sobreposto .fechar').click();
  ok(await linha('97005').locator('[data-teste=doc-obs]').count() === 0 && await linha('97001').locator('[data-teste=doc-obs]').count() === 1, '📝 só quando há observação interna');

  // Resumo da OS (13/12): nº da OS clicável e 📋 em Documentos abrem tudo da OS por cima
  await linha('97001').locator('[data-teste=numero-resumo]').click();
  await p.waitForSelector('[data-teste=resumo-os] [data-teste=resumo-dados]');
  const res = (await p.locator('[data-teste=resumo-os]').innerText()).replace(/\s+/g, ' ');
  ok(res.includes('OS 97001') && res.includes('INDUZIDO GBH 2-24') && /Falta receber R\$ 280,00/.test(res) && /Pago R\$ 200,00/.test(res),
    'Resumo pelo nº da OS: dados, peças e pagamento (' + res.slice(0, 160) + ')');
  ok(await p.isVisible('[data-teste=resumo-os] [data-teste=resumo-entrada]') && await p.isVisible('[data-teste=resumo-os] [data-teste=resumo-andamento]')
    && await p.isVisible('[data-teste=resumo-os] [data-teste=reimprimir-etiqueta]'), 'Resumo tem Entrada da máquina, Andamento e Etiqueta');
  if (shots) await p.locator('[data-teste=resumo-os]').screenshot({ path: shots + '/resumo-os.png' });
  await p.keyboard.press('Escape');
  ok(await p.locator('[data-teste=resumo-os]').count() === 0, 'Esc fecha o Resumo');
  await linha('97003').locator('[data-teste=doc-resumo]').click();
  await p.waitForSelector('[data-teste=resumo-os] [data-teste=resumo-dados]');
  ok((await p.locator('[data-teste=resumo-os]').innerText()).includes('Induzido em curto'), '📋 em Documentos abre o Resumo (observação do técnico)');
  await p.click('[data-teste=fechar-resumo]');

  // Cartões, filtros e ordem
  await p.click('[data-teste=cartao-componente] a'); await p.waitForURL(/g=componente/); await pronto();
  ok((await nums()).sort().join() === '97014,97015', 'clicar no cartão filtra a lista');
  await p.goto(B + '/painel');
  // Situações que carregam (13/12): marcar uma ou várias; fica guardado para a próxima abertura
  ok(await p.locator('[data-teste=lista-painel] thead [data-teste=botao-situacoes]').isVisible(), 'escolha de situações fica no cabeçalho da coluna Situação');
  await p.click('[data-teste=botao-situacoes]'); await p.waitForSelector('[data-teste=quadro-situacoes]');
  ok(await p.locator('[data-teste=quadro-situacoes] input[data-sit]').first().isVisible(), 'quadro de situações aparece inteiro por cima da lista');
  if (shots) await p.screenshot({ path: shots + '/painel-situacoes.png' });
  await p.click('[data-teste=sit-nenhuma]');
  ok(await p.isDisabled('[data-teste=sit-filtrar]'), 'sem nenhuma situação marcada não filtra');
  await p.check('input[data-sit="Não aprovada"]'); await p.click('[data-teste=sit-filtrar]'); await p.waitForURL(/sits=/); await pronto();
  ok((await nums()).join() === '97010', 'só a situação marcada (recusada) carrega: ' + (await nums()).join());
  await p.goto(B + '/painel'); await pronto();
  ok((await nums()).join() === '97010' && (await p.textContent('[data-teste=botao-situacoes]')).includes('Não aprovada'), 'a escolha vale na próxima abertura do Painel');
  await p.click('[data-teste=botao-situacoes]'); await p.check('input[data-sit="Aprovada"]'); await p.click('[data-teste=sit-filtrar]'); await p.waitForURL(/Aprovada/); await pronto();
  ok((await nums()).sort().join() === '97003,97010' && (await p.textContent('[data-teste=cartao-negociacao]')).includes('0 OS'), 'várias situações: lista e cartões só com as marcadas');
  ok((await p.textContent('[data-teste=resumo]')).includes('2 situações marcadas'), 'o resumo da lista diz quais situações estão carregadas');
  // Encerradas aparecem para marcar e só carregam quando marcadas
  await p.click('[data-teste=botao-situacoes]');
  ok(await p.locator('input[data-sit="Finalizada sem conserto"]').isVisible() && !(await p.isChecked('input[data-sit="Finalizada"]')), 'encerradas aparecem na lista de situações, desmarcadas');
  if (shots) { await p.locator('input[data-sit="Finalizada"]').scrollIntoViewIfNeeded(); await p.screenshot({ path: shots + '/painel-situacoes-encerradas.png' }); }
  await p.click('[data-teste=sit-nenhuma]'); await p.check('input[data-sit="Finalizada"]'); await p.click('[data-teste=sit-filtrar]'); await p.waitForURL(/Finalizada/); await pronto();
  const fin = await nums();
  ok(fin.includes('97012') && fin.some((x) => x.startsWith('980')) && fin.every((x) => x === '97012' || x.startsWith('980')), 'marcar Finalizada carrega as finalizadas: ' + fin.length + ' OS');
  ok((await p.textContent('[data-teste=lista-painel]')).includes('total R$'), 'encerrada mostra o total da OS');
  await p.click('[data-teste=chip-situacoes]'); await p.waitForURL(/sits=padrao/); await pronto();
  ok(!(await nums()).includes('97010') && (await nums()).length > 3, '✕ volta ao padrão (todas menos as recusadas)');
  await p.goto(B + '/painel');
  await p.fill('input[name=c_maq]', 'makita'); await p.press('input[name=c_maq]', 'Enter'); await p.waitForURL(/c_maq=makita/); await pronto();
  ok((await nums()).sort().join() === '97002,97006', 'filtro na coluna Máquina: ' + (await nums()).sort().join());
  ok((await p.textContent('[data-teste=filtros-ativos]')).includes('Máquina: makita'), 'faixa "Filtrando por" mostra o filtro da coluna');
  const total = async () => (await p.textContent('[data-teste=resumo]')).match(/(\d+) OS/)[1];
  await p.fill('input[name=c_maq]', ''); await p.waitForURL((u) => !/c_maq=\w/.test(u.search)); await pronto();
  ok((await nums()).length > 2 && !(await p.$('[data-teste=filtros-ativos]')), 'apagar o texto do filtro já volta a lista sem filtro (' + (await total()) + ' OS)');
  await p.click('[data-teste=cartao-componente] a'); await p.waitForURL(/g=componente/); await pronto();
  await p.selectOption('select[name=marca]', 'Makita'); await p.waitForURL(/marca=Makita/); await pronto();
  await p.selectOption('select[name=marca]', ''); await p.waitForURL((u) => !/marca=\w/.test(u.search)); await pronto();
  ok((await p.textContent('[data-teste=filtros-ativos]')).includes('Cartão: Aguardando componente'), 'cartão escolhido aparece em "Filtrando por"');
  await p.click('[data-teste=filtros-ativos] a'); await p.waitForURL((u) => !/[?&]g=\w/.test(u.search)); await pronto();
  ok((await nums()).length > 2, 'tirar o cartão no ✕ volta a lista completa');
  // Filtro pela data de entrada (13/12): botão 📅 no estilo do Bling (calendário + atalhos)
  await p.goto(B + '/painel');
  const abrirPeriodo = async () => { await p.click('[data-teste=botao-periodo]'); await p.waitForSelector('[data-teste=quadro-periodo]'); };
  await abrirPeriodo();
  ok(await p.locator('.periodo-atalhos button').count() === 8 && await p.locator('.periodo-dias button').count() === 42, 'quadro do período: calendário do mês e atalhos');
  if (shots) await p.screenshot({ path: shots + '/painel-periodo.png' });
  await p.click('[data-teste=atalho-hoje]'); await p.click('[data-teste=periodo-filtrar]'); await p.waitForURL(/per=hoje/); await pronto();
  ok((await nums()).join() === '97008', 'atalho Hoje: só a OS que entrou hoje (' + (await nums()).join() + ')');
  ok((await p.textContent('[data-teste=botao-periodo]')).includes('Entrada: Hoje') && (await p.textContent('[data-teste=chip-periodo]')).includes('Hoje'), 'botão e "Filtrando por" mostram Entrada: Hoje');
  // Um dia: clicar no dia do calendário
  const d3 = dataHa(3), d9 = dataHa(9), d6 = dataHa(6);
  const irAteMes = async (d) => { for (let i = 0; i < 3 && !(await p.$(`.periodo-dias button[data-dia="${d}"]:not(.fora)`)); i++) await p.click('.periodo-mes button[aria-label=Anterior]'); };
  await abrirPeriodo(); await irAteMes(d3); await p.click(`.periodo-dias button[data-dia="${d3}"]`);
  await p.click('[data-teste=periodo-filtrar]'); await p.waitForURL((u) => u.search.includes('de=' + d3) && !/per=\w/.test(u.search)); await pronto();
  ok((await nums()).sort().join() === '97004,97009', 'clicar num dia filtra só aquele dia: ' + (await nums()).sort().join());
  // Período customizado: início e fim no calendário
  await abrirPeriodo(); await p.click('[data-teste=atalho-custom]');
  await irAteMes(d9); await p.click(`.periodo-dias button[data-dia="${d9}"]`);
  await irAteMes(d6); if (!(await p.$(`.periodo-dias button[data-dia="${d6}"]:not(.fora)`))) await p.click('.periodo-mes button[aria-label=Próximo]');
  await p.click(`.periodo-dias button[data-dia="${d6}"]`);
  const brD = (d) => d.split('-').reverse().join('/');
  ok((await p.textContent('[data-teste=campo-de]')).includes(brD(d9)) && (await p.textContent('[data-teste=campo-ate]')).includes(brD(d6)),
    'período customizado mostra De e Até escolhidos');
  // Errou? ✕ no Até apaga só ele; Limpar apaga os dois
  await p.click('[data-teste=limpar-ate]');
  ok(!(await p.textContent('[data-teste=campo-ate]')).includes('/') && (await p.textContent('[data-teste=campo-de]')).includes(brD(d9)), '✕ no Até apaga só o Até');
  await p.click('[data-teste=limpar-periodo]');
  ok(!(await p.textContent('[data-teste=periodo-de-ate]')).includes('/'), 'Limpar apaga De e Até');
  await irAteMes(d9); await p.click(`.periodo-dias button[data-dia="${d9}"]`);
  await irAteMes(d6); if (!(await p.$(`.periodo-dias button[data-dia="${d6}"]:not(.fora)`))) await p.click('.periodo-mes button[aria-label=Próximo]');
  await p.click(`.periodo-dias button[data-dia="${d6}"]`);
  if (shots) await p.screenshot({ path: shots + '/painel-periodo-custom.png' });
  await p.click('[data-teste=periodo-filtrar]'); await p.waitForURL(/ate=\d/); await pronto();
  ok((await nums()).sort().join() === '97002,97003,97006', 'período customizado: ' + (await nums()).sort().join());
  await p.click('[data-teste=chip-periodo]'); await p.waitForURL((u) => !/(de|ate|per)=\w/.test(u.search)); await pronto();
  ok((await nums()).length > 3, 'tirar o período no ✕ volta a lista completa');
  // Lista de conferência das concluídas (inventário): mais antiga primeiro, para imprimir.
  await p.goto(B + '/painel');
  await p.click('[data-teste=link-conferencia]'); await p.waitForURL(/\/painel\/conferencia/); await p.waitForLoadState('networkidle');
  const conf = await p.$$eval('[data-teste=lista-conferencia] tbody tr', (trs) => trs.map((t) => [...t.querySelectorAll('td')].map((td) => td.textContent.trim())));
  const diasConf = conf.map((r) => Number(r[6]));
  ok(conf.length >= 1 && conf.some((r) => r[1] === '97001') && diasConf.every((d, i) => i === 0 || d <= diasConf[i - 1]),
    'lista de conferência: só concluídas, da mais parada para a mais nova (' + conf.map((r) => r[1] + ':' + r[6]).join(', ') + ')');
  await p.locator('[data-teste=lista-conferencia] [data-teste=numero-resumo]').first().click();
  await p.waitForSelector('[data-teste=resumo-os] [data-teste=resumo-dados]');
  ok(await p.isVisible('[data-teste=resumo-os]'), 'nº da OS na lista de conferência abre o Resumo');
  await p.keyboard.press('Escape');
  ok(/até 30 dias/.test(await p.textContent('[data-teste=faixas-idade]')) && await p.$('[data-teste=imprimir]'), 'conferência mostra faixas de idade e botão Imprimir');
  if (shots) { await p.emulateMedia({ media: 'print' }); await p.screenshot({ path: shots + '/conferencia-impressao.png', fullPage: true }); await p.emulateMedia({ media: 'screen' }); }
  await p.goto(B + '/painel?marca=Makita');
  await p.click('[data-teste=salvar-visao]'); await p.fill('.salvar-visao input[name=nome]', 'Makita abertas'); await p.click('.salvar-visao button');
  await p.waitForURL(/ok=visao/);
  await p.goto(B + '/painel');
  await p.selectOption('[data-teste=visoes]', { label: 'Makita abertas' }); await p.waitForURL(/marca=Makita/); await pronto();
  ok((await nums()).sort().join() === '97002,97006', 'visão salva volta com os filtros');
  await p.goto(B + '/painel');
  await p.click('[data-teste=ordem]'); await p.waitForURL(/ordem=recentes/); await pronto();
  n = await nums();
  ok(n[0] === '97008', 'ordem: mais recentes primeiro (' + n.slice(0, 3).join(', ') + ')');
  await p.goto(B + '/painel');
  await p.click('[data-teste=cartao-escolha-1] summary'); await p.selectOption('[data-teste=cartao-escolha-1] select', 'em_conserto');
  await p.click('[data-teste=cartao-escolha-1] form button'); await p.waitForLoadState('networkidle');
  await p.goto(B + '/painel');
  ok((await txt('[data-teste=cartao-escolha-1]')).toLowerCase().includes('em conserto'), 'cartão escolhido fica salvo para o usuário');

  // Vendedor: nome + usuário → abre com "Minhas"
  await p.click('#vendedores summary');
  const f = p.locator(`[data-teste=form-vendedor]:has(input[name=codigo][value="${V2}"])`);
  await f.locator('input[name=nome]').fill('Vendedora Painel');
  await f.locator('select[name=usuario_id]').selectOption(ids.vend);
  await f.locator('button').click(); await p.waitForURL(/ok=vendedor/);
  const p2 = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  await p2.goto(B + '/login');
  await p2.fill('#email', contas.vend[0]); await p2.fill('#senha', contas.vend[1]);
  await p2.click('button[type=submit]'); await p2.waitForURL(B + '/');
  await p2.goto(B + '/painel');
  const minhas = (await p2.locator('[data-teste=linha-os] td:first-child').allInnerTexts()).sort().join();
  ok(minhas === '97002,97004,97007,97013', 'vendedor abre com as dele: ' + minhas);
  ok((await p2.locator('[data-teste=filtro-vendedor] option:checked').innerText()).startsWith('Minhas'), 'filtro mostra "Minhas"');
  ok(await p2.locator('[data-teste=cartao-escolha-1]').innerText().then((t) => !t.toLowerCase().includes('em conserto')), 'cartões escolhidos são de cada usuário');
  ok(await p2.locator('#vendedores').count() === 0, 'vendedor não vê o cadastro de nomes');
  if (shots) await p2.screenshot({ path: shots + '/painel-vendedor.png', fullPage: true });

  await browser.close();
  psql(`delete from public.painel_visoes; delete from public.painel_preferencias; delete from public.vendedores_bling where codigo in (${V1},${V2});
        delete from public.os_bling where bling_id between 770000 and 789999;`);
  console.log(falhas ? `\n${falhas} falha(s)` : '\nTudo certo.');
  process.exit(falhas ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
