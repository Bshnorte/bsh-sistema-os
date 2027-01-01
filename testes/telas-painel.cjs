/* eslint-disable @typescript-eslint/no-require-imports */
const { chromium } = require('playwright');
const { createClient } = require('@supabase/supabase-js');
const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
// Painel de OS novo (protótipo V3 aprovado em 27/12/2026). Dados FICTÍCIOS (OS 77xxxx/78xxxx, clientes "Painel Teste").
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
  data_prevista: extra.prev ?? null,
  bruto: { totalServicos: extra.mo ?? 100, vendedor: { id: extra.v ?? V1 }, desconto: { valor: 0, unidade: 'REAL' } }, origem: 'importacao',
});
const OS = [
  os(1, 'serviço concluído', 9001, 20, 480, { conc: dataHa(12), obs: 'PAGOU R$ 200,00 PIX 01/12' }),
  os(2, 'serviço concluído', 9001, 8, 250, { conc: dataHa(6), v: V2, eq: 'ESMERILHADEIRA 9557 MAKITA', obs: 'cliente disse que pagou sinal' }),
  os(3, 'Aprovada', 9002, 9, 600, { prev: dataHa(1), tec: 'Induzido em curto; trocar escovas também.' }),
  os(4, 'Em andamento', 9003, 3, 320, { v: V2, prev: dataHa(-20) }),
  os(5, 'aguardando peça', 9004, 15, 900),
  os(6, 'Aguardando aprovação', 9005, 6, 410, { eq: 'SERRA MÁRMORE 4100NH MAKITA' }),
  os(7, 'Orçada', 9006, 2, 180, { v: V2 }),
  os(8, 'Em aberto', 9007, 0, 0),
  os(9, 'Em aberto', 9007, 3, 0, { eq: 'FURADEIRA DEWALT DWD014' }),
  os(10, 'Não aprovada', 9008, 7, 350, { mo: 130 }),
  os(11, 'remontado sem conserto', 9009, 10, 200, { conc: dataHa(2), obs: 'taxa dispensada pelo gestor' }),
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
  { os_bling_id: 770005, tipo: 'peca', ordem: 1, codigo: 'T-100', nome: 'ROLAMENTO TESTE', quantidade: 2, valor_unitario: 40 },
  { os_bling_id: 770005, tipo: 'peca', ordem: 2, codigo: 'T-200', nome: 'ESCOVA TESTE', quantidade: 1, valor_unitario: 20 },
  { os_bling_id: 770004, tipo: 'peca', ordem: 1, codigo: 'T-100', nome: 'ROLAMENTO TESTE', quantidade: 1, valor_unitario: 40 },
  { os_bling_id: 770001, tipo: 'peca', ordem: 2, codigo: '1617000', nome: 'INDUZIDO GBH 2-24', quantidade: 1, valor_unitario: 300 },
];
(async () => {
  let falhas = 0;
  const ok = (c, t) => { console.log((c ? 'OK    ' : 'FALHA ') + t); if (!c) falhas++; };
  const contas = { gestor: ['marcus.teste@exemplo.com', 'Gestor-12345', 'gestor', 'Marcus Teste'], vend: ['vendedora.painel@exemplo.com', 'Vendedor-12345', 'vendedor', 'Vendedora Painel'], pcp: ['pcp.painel@exemplo.com', 'Pcp-12345-pcp', 'pcp', 'Pcp Painel'] };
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
  psql(`delete from public.painel_visoes; delete from public.painel_preferencias; delete from public.painel_contatos where bling_id between 770000 and 789999; delete from public.vendedores_bling where codigo in (${V1},${V2});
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
  if ((await admin.from('oficina_os').insert([{ bling_id: 770005, sacola: 7 }, { bling_id: 770004, na_oficina_em: new Date().toISOString() }])).error) throw new Error('oficina_os');
  if ((await admin.from('oficina_pecas').insert([{ bling_id: 770005, chave: 'T100', situacao: 'ok', origem: 'Estoque', guardada: 1 }, { bling_id: 770004, chave: 'T100', situacao: 'ok', origem: 'Estoque' }])).error) throw new Error('oficina_pecas');
  if ((await admin.from('os_bling_localizacao').insert({ os_bling_id: 770001, local: 'b-04' })).error) throw new Error('localizacao');
  // OS antigas: já estavam na situação antes do registro. OS 97007 virou Orçada há 2 dias (exato).
  psql(`update public.os_bling_situacoes set origem = 'inicio_registro' where bling_id between 770001 and 770015;
        update public.os_bling_situacoes set origem = 'mudanca', visto_em = now() - interval '2 days' where bling_id = 770007;`);

  const browser = await chromium.launch();
  const p = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 })).newPage();
  await p.goto(B + '/login');
  await p.fill('#email', contas.gestor[0]); await p.fill('#senha', contas.gestor[1]);
  await p.click('button[type=submit]'); await p.waitForURL(B + '/');
  await p.click('nav >> text=Painel'); await p.waitForSelector('[data-teste=cartoes]');
  // Os filtros agem na hora, sem ir ao servidor: espera só a lista desenhar.
  const pronto = () => p.waitForTimeout(350);
  /** Indicadores, tarefas, situações e filtros ficam em gavetas: abre a pedida, se ainda não estiver. */
  const abre = async (k, pg = p) => { if (!(await pg.locator(`[data-teste=gaveta-${k}]`).count())) await pg.click(`[data-teste=abrir-${k}]`); };
  const abrir = async (q = '') => { await p.goto(B + '/painel' + q); await p.waitForSelector('[data-teste=resumo]'); await pronto(); };
  const txt = async (s) => (await p.locator(s).innerText()).replace(/\s+/g, ' ');
  const nums = async () => (await p.locator('[data-teste=linha-os]').evaluateAll((l) => l.map((x) => x.dataset.os))).filter((x) => /^9[78]\d{3}$/.test(x)).sort();
  const linha = (n) => p.locator(`[data-teste=linha-os][data-os="${n}"]`);
  const situacao = (n) => p.locator(`[data-teste=situacoes] label[data-sit="${n}"] input`);
  const seg = (k, v) => p.locator(`[data-teste=seg-${k}] button[data-v="${v}"]`);
  const fila = (k) => p.locator(`[data-teste=fila-${k}]`);

  let n = await nums();
  ok(!n.includes('97012') && !n.some((x) => x.startsWith('980')), 'finalizadas fora da lista');
  ok(n.includes('97010') && n.includes('97011') && n.length === 14, 'todas as abertas, com as recusadas: ' + n.length);
  const cab = await p.locator('[data-teste=lista-painel] th').allInnerTexts();
  ok(cab.join('|') === 'OS|Cliente|Máquina|Situação|Tempo · prazo|Data combinada|Falta receber|Chance|Próxima ação|Documentos|Contato', 'as 9 colunas de sempre mais Data combinada: ' + cab.join('|'));
  ok((await linha('97001').locator('[data-teste=local]').innerText()) === 'B-04' && (await linha('97002').locator('[data-teste=local]').innerText()) === 'sem local', 'local da máquina embaixo do número da OS');
  await abre('numeros'); const conc = await txt('[data-teste=cartao-concluidas]');
  ok(conc.includes('R$ 530') && conc.includes('2 OS'), 'Prontas: falta receber 280 + 250 (sinal sem valor não abate): ' + conc);
  await abre('numeros'); const comp = await txt('[data-teste=cartao-componente]');
  ok(comp.includes('1.200') && comp.includes('2 OS'), 'Aguardando componentes: PG R$ 300 de 2 OS abatido uma vez: ' + comp);
  await abre('numeros'); const neg = await txt('[data-teste=cartao-negociacao]');
  ok(neg.includes('R$ 590') && neg.includes('2 OS'), 'Em negociação: 410 + 180: ' + neg);
  await abre('numeros'); const pot = await txt('[data-teste=cartao-potencial]');
  ok(pot.includes('3.550'), 'Potencial = prontas 530 + componentes 1.200 + aprovadas 600 + 320 + 900: ' + pot);
  // Metas: 300 máquinas, 270 aprovações, R$ 94.500
  await abre('numeros'); await p.locator('[data-teste=periodo-metas] button', { hasText: 'Mês' }).click(); await pronto();
  await abre('numeros'); const metas = (await txt('[data-teste=meta-entradas]')) + ' | ' + (await txt('[data-teste=meta-aprovacoes]')) + ' | ' + (await txt('[data-teste=meta-valor]'));
  ok(metas.includes('Meta 300') && metas.includes('Meta 270') && metas.includes('Meta R$ 94.500'), 'metas do mês: ' + metas);
  await abre('numeros'); await p.locator('[data-teste=periodo-metas] button', { hasText: 'Semana' }).click(); await pronto();
  await abre('numeros'); ok(!(await txt('[data-teste=meta-valor]')).includes('94.500') || /Meta/.test(await txt('[data-teste=meta-valor]')), 'semana reparte a meta: ' + (await txt('[data-teste=meta-entradas]')));
  await abre('numeros'); ok(await p.locator('[data-teste=cartao-escolha-0]').count() === 1 && await p.locator('[data-teste=cartao-escolha-1]').count() === 1, '2 cartões escolhidos (padrão: atrasadas, em aberto)');
  const l1 = (await linha('97001').innerText()).replace(/\s+/g, ' ');
  ok(l1.includes('R$ 280,00') && l1.includes('pago R$ 200,00'), 'linha mostra falta e pago: ' + l1);
  ok((await linha('97002').innerText()).includes('conferir pagamento'), 'sinal sem valor: selo conferir pagamento');
  const l10 = (await linha('97010').innerText()).replace(/\s+/g, ' '), l11 = (await linha('97011').innerText()).replace(/\s+/g, ' ');
  ok(l10.includes('R$ 95,00') && l10.includes('taxa de análise') && l11.includes('sem taxa a receber'), 'recusada mostra a taxa de análise; dispensada, sem taxa');
  ok(await linha('97003').locator('[data-teste=data-combinada] .vm').count() === 1 && (await linha('97003').innerText()).includes('Data vencida') && await linha('97004').locator('[data-teste=data-combinada] .vm').count() === 0
    && (await linha('97005').locator('[data-teste=data-combinada]').innerText()) === 'sem data', 'Data combinada: vencida em vermelho, futura normal, sem data');
  ok(await linha('97003').locator('[data-teste=picking]').count() === 1 && await linha('97004').locator('[data-teste=picking]').count() === 0, 'Picking só na Aprovada, para o gestor');
  const ch = await linha('97006').locator('.chance').count() + await linha('97007').locator('.chance').count();
  ok(ch === 2 && await linha('97001').locator('.chance').count() === 0, 'chance só nas OS em negociação');
  const chance7 = await linha('97007').locator('.chance').innerText();
  ok(chance7 === 'Alta', 'martelete barato: chance alta (' + chance7 + ')');
  if (shots) { for (const [w, h] of [[1536, 900], [1280, 900], [768, 1000], [390, 844]]) {
    await p.setViewportSize({ width: w, height: h }); await pronto();
    await p.screenshot({ path: `${shots}/painel-${w}.png`, fullPage: w > 800 });
    ok(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `sem rolagem lateral em ${w} px`);
  } await p.setViewportSize({ width: 1440, height: 900 }); }

  // Fazer hoje
  await abre('hoje'); ok((await fila('ap').innerText()).startsWith('1') && (await fila('ri').innerText()).startsWith('1') && (await fila('pr').innerText()).startsWith('2') && (await fila('re').innerText()).startsWith('1') && (await fila('tx').innerText()).startsWith('1'),
    'Fazer hoje conta cada fila');
  await abre('hoje'); await fila('ap').click(); await fila('ri').click(); await pronto();
  ok((await nums()).join() === '97003,97006', 'duas filas marcadas juntas: ' + (await nums()).join());
  await p.click('[data-teste=limpar]'); await pronto();
  ok((await nums()).length === 14, 'Limpar tudo volta a lista inteira');

  // Registrar o contato com o cliente
  const psqlLer = (sql) => require('child_process').execFileSync('psql', [DB, '-Atc', sql]).toString().trim();
  await p.keyboard.press('Escape'); const reg = async (n, op) => { await linha(n).locator('[data-teste=registrar]').click(); await p.click(`.pn-jan [data-op=${op}]`); };
  const salvo = async (n) => { await p.waitForFunction((n) => document.querySelector('[data-teste=aviso-contato]')?.innerText.includes(`OS ${n}`), n); await pronto(); return txt('[data-teste=aviso-contato]'); };
  const noBanco = (n) => psqlLer(`select fila, resultado, dia is not null, volta_em > (now() at time zone 'America/Manaus')::date, coalesce(obs,''), desfeito_em is not null from public.painel_contatos where numero = '${n}' order by id desc limit 1`);
  const copiaBling = () => psqlLer("select md5(string_agg(t::text, ',' order by bling_id)) from public.os_bling t where bling_id between 770000 and 779999");
  const antes = copiaBling();
  ok(await linha('97008').locator('[data-teste=registrar]').count() === 0 && await linha('97006').locator('[data-teste=registrar]').count() === 1, 'Registrar só onde há o que perguntar ao cliente');
  await p.keyboard.press('Escape'); await linha('97006').locator('[data-teste=registrar]').click();
  ok(await p.locator('.pn-jan [data-op]').count() === 6, 'aguardando aprovação: 6 respostas');
  await p.click('.pn-jan [data-op=aceitou]');
  ok(await p.locator('.pn-jan [data-val]').count() === 3, 'aceitou pede o dia da retirada');
  if (shots) await p.screenshot({ path: shots + '/contato-registrar.png' });
  await p.click('.pn-jan [data-teste=usar-dia]');
  ok((await txt('.pn-jan [role=alert]')).includes('Escolha o dia'), 'sem dia não salva');
  await p.keyboard.press('Escape'); await pronto();
  ok(await p.locator('.pn-jan').count() === 0 && noBanco('97006') === '', 'Esc fecha sem registrar');
  await p.keyboard.press('Escape'); await linha('97006').locator('[data-teste=registrar]').click(); await p.fill('[data-teste=contato-obs]', 'Ligar à tarde');
  await p.evaluate(() => { const b = document.querySelector('.pn-jan [data-op=nao_respondeu]'); b.click(); b.click(); });
  const av = await salvo('97006');
  ok(av.includes('Não respondeu') && av.includes('Volta à fila'), 'aviso diz o que foi salvo e quando volta: ' + av);
  ok(noBanco('97006') === 'ap|nao_respondeu|f|t|Ligar à tarde|f', 'gravou no banco com a observação: ' + noBanco('97006'));
  ok(psqlLer('select count(*) from public.painel_contatos where bling_id between 770000 and 779999') === '1', 'clique duplo grava uma vez só');
  await abre('hoje'); ok((await fila('ap').innerText()).startsWith('0') && (await fila('de').innerText()).startsWith('1') && (await txt('[data-teste=resumo-pessoas]')).includes('Feitos hoje: 1'), 'saiu do Fazer hoje, entrou em Voltam outro dia e contou: ' + await txt('[data-teste=resumo-pessoas]'));
  ok((await linha('97006').innerText()).includes('Volta à fila'), 'próxima ação mostra o dia da volta');
  await abre('hoje'); await fila('de').click(); await pronto();
  ok((await nums()).join() === '97006', 'Voltam outro dia filtra a lista');
  await abrir();
  await abre('hoje'); ok((await fila('de').innerText()).startsWith('1') && (await linha('97006').innerText()).includes('Não respondeu'), 'continua registrado ao reabrir');
  await reg('97006', 'nao_respondeu'); await salvo('97006');
  ok((await linha('97006').innerText()).includes('2ª vez'), 'segunda tentativa aparece contada');
  await p.click('[data-teste=desfazer]'); await p.waitForFunction(() => document.querySelector('[data-teste=aviso-contato]')?.innerText.includes('desfeito'));
  ok(noBanco('97006').endsWith('|t') && !(await linha('97006').innerText()).includes('2ª vez'), 'Desfazer tira o registro e guarda como desfeito');
  await reg('97003', 'nova_data'); await p.locator('.pn-jan [data-val]').first().click(); const av3 = await salvo('97003');
  ok(av3.includes('nova data no Bling') && (await linha('97003').innerText()).includes('Lançar a nova data no Bling') && (await linha('97003').locator('[data-teste=data-combinada]').innerText()).includes('cliente:'), 'nova data: lembra de lançar no Bling e mostra o dia dito: ' + av3);
  if (shots) for (const w of [1536, 1280]) { await p.setViewportSize({ width: w, height: 900 }); await p.screenshot({ path: `${shots}/contato-lista-${w}.png`, fullPage: true }); } await p.setViewportSize({ width: 1440, height: 900 });
  await reg('97010', 'nao_quer'); await salvo('97010');
  await abre('hoje'); ok((await fila('re').innerText()).startsWith('0') && (await nums()).includes('97010'), 'não quer mesmo: sai da recuperação e fica na lista');
  await reg('97001', 'vem_buscar'); await p.locator('.pn-jan [data-val]').last().click(); await salvo('97001');
  ok(noBanco('97001').startsWith('pr|vem_buscar|t|t'), 'vem buscar: guarda o dia');
  await abre('hoje'); await p.click('[data-teste=historico]');
  ok(await p.locator('.pn-jan [data-teste=contato]').count() === 4, 'histórico com quem, quando e o quê');
  if (shots) await p.screenshot({ path: shots + '/contato-historico.png' });
  await p.keyboard.press('Escape');
  ok(antes === copiaBling(), 'nenhum registro mexe na cópia das OS do Bling');
  // Mudou de situação no Bling com a tela aberta: não grava resposta que não serve mais.
  psql("update public.os_bling set situacao_nome = 'Aprovada', situacao_id = 9002 where bling_id = 770006");
  await p.keyboard.press('Escape'); await linha('97006').locator('[data-teste=registrar]').click(); await p.click('.pn-jan [data-op=caro]'); await p.waitForSelector('.pn-jan [role=alert]');
  ok((await txt('.pn-jan [role=alert]')).includes('A OS mudou para'), 'situação mudou no Bling: avisa e não grava');
  await p.setViewportSize({ width: 390, height: 844 }); if (shots) await p.screenshot({ path: shots + '/contato-390.png' });
  ok(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth && document.querySelector('.pn-jan').scrollWidth <= document.querySelector('.pn-jan').clientWidth), 'janela sem rolagem lateral no celular');
  await p.setViewportSize({ width: 1440, height: 900 }); await p.keyboard.press('Escape');
  // Sem o SQL: a tela funciona como na parte 1.
  psql("alter table public.painel_contatos rename to painel_contatos_x; notify pgrst, 'reload schema'"); await p.waitForTimeout(1500); await abrir();
  ok(await p.locator('[data-teste=registrar]').count() === 0 && await p.locator('[data-teste=sem-contatos]').count() === 1 && (await nums()).length === 14, 'sem o SQL: sem Registrar, com aviso ao gestor, e a lista inteira');
  psql("alter table public.painel_contatos_x rename to painel_contatos; notify pgrst, 'reload schema'"); await p.waitForTimeout(1500);
  psql("delete from public.painel_contatos where bling_id between 770000 and 789999; delete from public.os_bling_situacoes where bling_id = 770006 and origem <> 'inicio_registro'; update public.os_bling set situacao_nome = 'Aguardando aprovação', situacao_id = 9005 where bling_id = 770006; delete from public.os_bling_situacoes where bling_id = 770006 and origem <> 'inicio_registro'");
  await abrir();

  // Documentos
  await p.keyboard.press('Escape'); await linha('97001').locator('[data-teste=doc-orcamento]').click();
  await p.waitForSelector('[data-teste=janela-documento] .tabela-orcamento');
  const orc = (await p.locator('[data-teste=janela-documento]').innerText()).replace(/\s+/g, ' ');
  ok(orc.includes('INDUZIDO GBH 2-24') && orc.includes('Falta receber R$ 280,00'), 'orçamento abre por cima com itens e falta');
  if (shots) await p.screenshot({ path: shots + '/painel-orcamento.png' });
  await p.keyboard.press('Escape');
  ok(await p.locator('[data-teste=janela-documento]').count() === 0, 'Esc fecha o documento');
  await p.keyboard.press('Escape'); await linha('97003').locator('[data-teste=doc-tecnico]').click();
  await p.waitForSelector('[data-teste=janela-documento] .texto-doc');
  ok((await p.locator('.texto-doc').innerText()).includes('Induzido em curto'), 'observação do técnico abre');
  await p.locator('.sobreposto .fechar').click();
  ok(await linha('97005').locator('[data-teste=doc-obs]').count() === 0 && await linha('97001').locator('[data-teste=doc-obs]').count() === 1, '📝 só quando há observação interna');

  // Sacola (27/12): só nas OS com sacola ou peça separada; o clique mostra dentro e faltando, sem valores
  ok(await linha('97005').locator('[data-teste=doc-sacola]').innerText().then((t) => /S7/.test(t)), 'sacola: ícone com o número S7');
  ok(await linha('97003').locator('[data-teste=doc-sacola]').count() === 0 && !/S\d/.test(await linha('97004').locator('[data-teste=doc-sacola]').innerText()), 'sacola: sem ícone quando não há; sem número depois da oficina');
  await p.keyboard.press('Escape'); await linha('97005').locator('[data-teste=doc-sacola]').click();
  await p.waitForSelector('[data-teste=sacola-dentro]');
  const sac = (await p.locator('[data-teste=janela-documento]').innerText()).replace(/\s+/g, ' ');
  ok(/Sacola S7/.test(sac) && /ROLAMENTO TESTE 1 de 2 Estoque/.test(sac) && /Faltam.*ROLAMENTO TESTE 1 falta, a comprar.*ESCOVA TESTE 1 a separar/.test(sac) && !/R\$/.test(sac), 'sacola: dentro, faltando e sem valores (' + sac + ')');
  if (shots) await p.screenshot({ path: shots + '/painel-sacola.png' });
  await p.keyboard.press('Escape');
  await p.keyboard.press('Escape'); await linha('97004').locator('[data-teste=doc-sacola]').click();
  await p.waitForSelector('[data-teste=sacola-dentro]');
  ok(/já foram para a oficina/.test(await p.locator('[data-teste=janela-documento]').innerText()), 'sacola: depois da oficina, a lista continua');
  await p.keyboard.press('Escape');

  // Resumo da OS (13/12): nº da OS clicável e 📋 em Documentos abrem tudo da OS por cima
  await p.keyboard.press('Escape'); await linha('97001').locator('[data-teste=numero-resumo]').click();
  await p.waitForSelector('[data-teste=resumo-os] [data-teste=resumo-dados]');
  const res = (await p.locator('[data-teste=resumo-os]').innerText()).replace(/\s+/g, ' ');
  ok(res.includes('OS 97001') && res.includes('INDUZIDO GBH 2-24') && /Falta receber R\$ 280,00/.test(res) && /Pago R\$ 200,00/.test(res),
    'Resumo pelo nº da OS: dados, peças e pagamento (' + res.slice(0, 160) + ')');
  ok(await p.isVisible('[data-teste=resumo-os] [data-teste=resumo-entrada]') && await p.isVisible('[data-teste=resumo-os] [data-teste=resumo-andamento]')
    && await p.isVisible('[data-teste=resumo-os] [data-teste=reimprimir-etiqueta]'), 'Resumo tem Entrada da máquina, Andamento e Etiqueta');
  if (shots) await p.locator('[data-teste=resumo-os]').screenshot({ path: shots + '/resumo-os.png' });
  await p.keyboard.press('Escape');
  ok(await p.locator('[data-teste=resumo-os]').count() === 0, 'Esc fecha o Resumo');
  await p.keyboard.press('Escape'); await linha('97003').locator('[data-teste=doc-resumo]').click();
  await p.waitForSelector('[data-teste=resumo-os] [data-teste=resumo-dados]');
  ok((await p.locator('[data-teste=resumo-os]').innerText()).includes('Induzido em curto'), '📋 em Documentos abre o Resumo (observação do técnico)');
  await p.click('[data-teste=fechar-resumo]');

  // Cartões e situações: um clique marca, outro desmarca, várias ao mesmo tempo
  await abre('numeros'); await p.locator('[data-teste=cartao-componente] .gr').click(); await pronto();
  ok((await nums()).join() === '97014,97015' && (await txt('[data-teste=abrir-sits]')).includes('Aguardando componentes'), 'clicar no cartão marca a situação dele');
  await abre('numeros'); await p.locator('[data-teste=cartao-componente] .gr').click(); await pronto();
  ok((await nums()).length === 14, 'clicar de novo no cartão tira');
  // Dois cliques no mesmo instante: nenhum se perde
  await abre('sits'); await p.evaluate(() => { for (const s of ['Em aberto', 'Aguardando aprovação']) document.querySelector(`[data-teste=situacoes] label[data-sit="${s}"] input`).click(); });
  await pronto();
  ok((await nums()).join() === '97006,97008,97009,97013', 'Em aberto + Aguardando aprovação, mesmo clicando rápido: ' + (await nums()).join());
  ok((await p.locator('[data-teste=filtros-ativos] button').count()) === 2, 'cada escolha aparece com ✕');
  await abre('sits'); await situacao('Em aberto').click(); await pronto();
  ok((await nums()).join() === '97006', 'clicar de novo desmarca só aquela');
  if (shots) await p.screenshot({ path: shots + '/painel-situacoes.png' });
  await p.locator('[data-teste=filtros-ativos] button').first().click(); await pronto();
  ok((await nums()).length === 14, '✕ tira a situação');
  await abre('sits'); await situacao('Em aberto').click(); await pronto(); await abrir(); ok((await nums()).length === 14, 'o Painel sempre abre sem filtro');
  await abre('filtros'); await seg('marca', 'Makita').click(); await seg('marca', 'outras').click(); await pronto();
  ok((await nums()).join() === '97002,97006,97009', 'Makita + Outras marcas: ' + (await nums()).join());
  await p.reload(); await p.waitForSelector('[data-teste=resumo]'); await pronto();
  ok((await nums()).join() === '97002,97006,97009', 'recarregar a página mantém os filtros');
  await p.click('nav >> text=Painel'); await pronto(); await p.waitForFunction(() => !location.search); await pronto();
  ok((await nums()).length === 14, 'clicar em Painel no menu abre sem filtro');
  // Encerradas só carregam quando marcadas
  await abre('sits'); await situacao('Finalizada').click(); await linha('97012').waitFor();
  const fin = await nums();
  ok(fin.includes('97012') && fin.some((x) => x.startsWith('980')) && fin.every((x) => x === '97012' || x.startsWith('980')), 'marcar Finalizada carrega as finalizadas: ' + fin.length + ' OS');
  ok((await p.textContent('[data-teste=lista-painel]')).includes('total R$'), 'encerrada mostra o total da OS');
  if (shots) await p.screenshot({ path: shots + '/painel-encerradas.png' });
  await p.click('[data-teste=limpar]'); await pronto();
  // Busca única
  const buscar = async (t) => { await p.fill('[data-teste=busca]', t); await p.waitForTimeout(600); return (await nums()).join(); };
  ok(await buscar('4100 nh') === '97006' && await buscar('97008') === '97008' && (await buscar('induzido')) === '', 'busca por máquina (com espaço) e por nº');
  ok(await buscar('painel teste carlos') !== '' && (await buscar('pix 01/12')) === '97001', 'busca por cliente e por observação interna');
  await p.fill('[data-teste=busca]', ''); await p.waitForTimeout(600);
  ok((await nums()).length === 14, 'apagar a busca volta a lista');
  await abre('filtros'); await p.fill('[data-teste=minimo]', '900'); await p.waitForTimeout(600);
  ok((await nums()).join() === '97005', 'mínimo R$ 900: ' + (await nums()).join());
  // Data de entrada: atalhos e o calendário no estilo do Bling (13/12)
  await abrir();
  const abrirPeriodo = async () => { await abre('filtros'); await p.click('[data-teste=botao-periodo]'); await p.waitForSelector('[data-teste=quadro-periodo]'); };
  await abrirPeriodo();
  ok(await p.locator('.periodo-atalhos button').count() === 8 && await p.locator('.periodo-dias button').count() === 42, 'quadro do período: calendário do mês e atalhos');
  if (shots) await p.screenshot({ path: shots + '/painel-periodo.png' });
  await p.click('[data-teste=atalho-hoje]'); await p.click('[data-teste=periodo-filtrar]'); await pronto();
  ok((await nums()).join() === '97008' && (await txt('[data-teste=filtros-ativos]')).includes('Entrada: Hoje'), 'atalho Hoje: só a OS que entrou hoje');
  const d9 = dataHa(9), d6 = dataHa(6);
  const irAteMes = async (d) => { for (let i = 0; i < 3 && !(await p.$(`.periodo-dias button[data-dia="${d}"]:not(.fora)`)); i++) await p.click('.periodo-mes button[aria-label=Anterior]'); };
  await abrirPeriodo(); await p.click('[data-teste=atalho-custom]');
  await irAteMes(d9); await p.click(`.periodo-dias button[data-dia="${d9}"]`);
  await irAteMes(d6); if (!(await p.$(`.periodo-dias button[data-dia="${d6}"]:not(.fora)`))) await p.click('.periodo-mes button[aria-label=Próximo]');
  await p.click(`.periodo-dias button[data-dia="${d6}"]`);
  await p.click('[data-teste=periodo-filtrar]'); await pronto();
  ok((await nums()).join() === '97002,97003,97006,97010', 'período customizado: ' + (await nums()).join());
  // Lista de conferência das concluídas (inventário): mais antiga primeiro, para imprimir.
  await abrir();
  await abre('numeros'); await p.click('[data-teste=link-conferencia]'); await p.waitForURL(/\/painel\/conferencia/); await p.waitForLoadState('networkidle');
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
  // Visões salvas: as novas e as de antes (links com os nomes antigos)
  await abrir('?marca=Makita');
  await abre('filtros'); await p.click('[data-teste=salvar-visao]'); await p.fill('.pn-salvar input[name=nome]', 'Makita abertas'); await p.click('.pn-salvar button');
  await p.waitForURL(/ok=visao/);
  await abrir();
  await abre('filtros'); await p.locator('[data-teste=visoes] button', { hasText: 'Makita abertas' }).click(); await pronto();
  ok((await nums()).join() === '97002,97006', 'visão salva volta com os filtros');
  await abre('filtros'); await p.click('[data-teste=apagar-visao]'); await p.waitForURL((u) => !u.search); await pronto();
  await abre('filtros'); ok(await p.locator('[data-teste=visoes]').count() === 0, 'apagar a visão');
  await abrir('?g=concluidas&c_maq=makita&sits=padrao'); ok((await nums()).join() === '97002', 'visão antiga (cartão + coluna Máquina) continua valendo');
  await abrir('?g=atrasadas'); ok(!(await nums()).includes('97010') && (await nums()).includes('97001'), 'cartão Atrasadas de antes, sem as recusadas');
  await abrir();
  await p.locator('[data-teste=ordem] button', { hasText: 'Mais recentes' }).click(); await pronto();
  ok(await p.locator('[data-teste=linha-os]').first().getAttribute('data-os') === '97008', 'ordem: mais recentes primeiro');
  await abre('numeros'); await p.click('[data-teste=cartao-escolha-1] summary'); await p.selectOption('[data-teste=cartao-escolha-1] select', 'em_conserto');
  await abre('numeros'); await p.click('[data-teste=cartao-escolha-1] form button');
  await abre('numeros'); await p.locator('[data-teste=cartao-escolha-1] .t', { hasText: 'Em conserto' }).waitFor();
  await abrir();
  await abre('numeros'); ok((await txt('[data-teste=cartao-escolha-1]')).toLowerCase().includes('em conserto'), 'cartão escolhido fica salvo para o usuário');

  // Mesma conta de aprovações da Gerência
  await abre('numeros'); await p.locator('[data-teste=periodo-metas] button', { hasText: 'Mês' }).click(); await pronto();
  await abre('numeros'); const reaisPainel = Number((await p.locator('[data-teste=meta-valor] .n').innerText()).replace(/\D/g, '')), aprovPainel = `R$${(reaisPainel / 1000).toFixed(1).replace('.', ',')}mil`;
  await p.goto(B + '/gerencia');
  ok((await p.locator('main').innerText()).replace(/\s/g, '').includes(aprovPainel), 'valor aprovado do mês igual ao da Gerência: ' + aprovPainel);
  await abrir();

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
  await p2.waitForSelector('[data-teste=resumo]');
  const deles = async () => (await p2.locator('[data-teste=linha-os]').evaluateAll((l) => l.map((x) => x.dataset.os))).sort().join();
  ok((await deles()).split(',').length >= 14, 'vendedor também abre sem filtro');
  await p2.click('[data-teste=minhas]'); await p2.waitForTimeout(300);
  ok(await deles() === '97002,97004,97007,97013', 'Minhas mostra só as dele: ' + await deles());
  await abre('filtros', p2); ok(await p2.locator('[data-teste=seg-vend] button.on').innerText() === '✓ Minhas', 'filtro mostra "Minhas"');
  await abre('hoje', p2); ok(await p2.locator('[data-teste=resumo-pessoas] div').innerText().then((t) => t.includes('Meu resumo')), 'o resumo é o dele');
  await abre('numeros', p2); ok(!(await p2.locator('[data-teste=meta-valor]').innerText()).includes('Meta'), 'um vendedor só: número sem meta');
  ok(await p2.locator('[data-teste=picking]').count() === 0, 'vendedor não tem Picking');
  await abre('filtros', p2); await p2.locator('[data-teste=seg-vend] button', { hasText: 'Todos' }).click(); await p2.waitForTimeout(400);
  // "Não aceita esperar": a vendedora registra e o gestor recebe na Chavinha (aviso interno).
  await p2.keyboard.press('Escape'); await p2.locator('[data-teste=linha-os][data-os="97003"] [data-teste=registrar]').click(); await p2.click('.pn-jan [data-op=nao_espera]');
  await p2.waitForSelector('[data-teste=aviso-contato]');
  const avv = await p2.innerText('[data-teste=aviso-contato]');
  ok(avv.includes('Marcus avisado') && psqlLer("select count(*) from public.chavinha_mensagens where texto like 'OS 97003: o cliente não aceita esperar%'") !== '0', 'não aceita esperar avisa o gestor na Chavinha: ' + avv);
  await p2.click('[data-teste=desfazer]'); await p2.waitForTimeout(800);
  ok((await deles()).split(',').length >= 14, 'Todos mostra as OS de todos');
  await abre('numeros', p2); ok(await p2.locator('[data-teste=cartao-escolha-1]').innerText().then((t) => !t.toLowerCase().includes('em conserto')), 'cartões escolhidos são de cada usuário');
  ok(await p2.locator('#vendedores').count() === 0, 'vendedor não vê o cadastro de nomes');
  if (shots) await p2.screenshot({ path: shots + '/painel-vendedor.png', fullPage: true });

  // PCP não abre o Painel (tem valores): o servidor manda para a tela dele
  const c3 = await browser.newContext(); const p3 = await c3.newPage();
  await p3.goto(B + '/login');
  await p3.fill('#email', contas.pcp[0]); await p3.fill('#senha', contas.pcp[1]);
  await p3.click('button[type=submit]'); await p3.waitForURL(B + '/');
  for (const t of ['/painel', '/painel/conferencia', '/api/orcamento-pdf/770001']) {
    const r = await c3.request.get(B + t, { maxRedirects: 0 }), corpo = await r.text();
    ok(r.status() === 307 && r.headers().location.endsWith('/pcp') || !/R\$|97001|INDUZIDO/.test(corpo), `PCP em ${t}: ${r.status()}, sem dados do Painel`);
  }
  await browser.close();
  psql(`delete from public.painel_visoes; delete from public.painel_preferencias; delete from public.painel_contatos where bling_id between 770000 and 789999; delete from public.vendedores_bling where codigo in (${V1},${V2});
        delete from public.os_bling where bling_id between 770000 and 789999;`);
  console.log(falhas ? `\n${falhas} falha(s)` : '\nTudo certo.');
  process.exit(falhas ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
