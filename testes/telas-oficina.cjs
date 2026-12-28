/* eslint-disable @typescript-eslint/no-require-imports */
const { chromium } = require('playwright');
const { createClient } = require('@supabase/supabase-js');
const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
// Oficina e PCP (gestor, 25/12/2026, protótipo V7): do Painel de OS à máquina pronta. Dados FICTÍCIOS
// (OS 7910xx, clientes "Painel Teste"), só banco local. Precisa do testes/bling-simulado.mjs no ar.
// Uso: node --env-file=.env.local testes/telas-oficina.cjs /pasta/para/prints
const B = process.env.BASE_URL || 'http://127.0.0.1:3000';
const DB = process.env.DB_URL || 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
const shots = process.argv[2];
const psql = (sql) => require('child_process').execFileSync('psql', [DB, '-v', 'ON_ERROR_STOP=1', '-Atqc', sql]).toString().trim();
// Dias úteis à frente (sem feriado no teste): 1 = próximo dia em que a loja abre.
const util = (n) => { const d = new Date(Date.now() - 4 * 3600e3); for (let i = 0; i < n;) { d.setUTCDate(d.getUTCDate() + 1); if (d.getUTCDay() % 6) i++; } return d.toISOString().slice(0, 10); };
const os = (n, sit, sitId, saida, eq) => ({
  bling_id: 791000 + n, numero: String(79000 + n), situacao_nome: sit, situacao_id: sitId, data: util(0), data_prevista: saida, total: 500, equipamento: eq,
  observacoes_servico: 'Escovas gastas e rolamento da frente com folga.', problema: 'Não liga', bruto: {}, origem: 'importacao',
});
const ESM = 'ESMERILHADEIRA 9557HN 220V MAKITA', FUR = 'FURADEIRA GSB 13 RE 220V BOSCH', MAR = 'MARTELO ROMPEDOR GSH 11 E 220V BOSCH';
const OS = [
  os(1, 'Aprovada', 9002, util(2), ESM), os(2, 'Aprovada', 9002, util(2), FUR), os(3, 'Aprovada', 9002, util(3), MAR),
  os(4, 'Consertar equipamento', 9003, util(2), ESM), os(5, 'Em aberto', 9007, null, FUR), os(6, 'Em aberto', 9007, null, MAR),
  os(7, 'Montar equipamento', 9011, util(4), FUR), os(8, 'Aprovada', 9002, null, FUR),
];
const pc = (n, ordem, codigo, nome, q = 1) => ({ os_bling_id: 791000 + n, tipo: 'peca', ordem, codigo, nome, quantidade: q, valor_unitario: 80 });
const PECAS = [
  pc(1, 1, 'ZT-0001-1', 'ROTOR TESTE'), pc(1, 2, 'ZT00022', 'ESCOVA TESTE', 2), pc(2, 1, 'ZT00022', 'ESCOVA TESTE', 1), pc(2, 2, 'ZT-9990-9', 'INTERRUPTOR TESTE'),
  pc(3, 1, 'ZT-9990-9', 'INTERRUPTOR TESTE'), pc(4, 1, 'ZT00022', 'ESCOVA TESTE'), pc(8, 1, 'ZT-0001-1', 'ROTOR TESTE'),
];
(async () => {
  let falhas = 0;
  const ok = (c, t) => { console.log((c ? 'OK    ' : 'FALHA ') + t); if (!c) falhas++; };
  const contas = { gestor: ['marcus.teste@exemplo.com', 'Gestor-12345', 'gestor', 'Marcus Teste'], pcp: ['henrique.pcp@exemplo.com', 'Pcp-12345', 'pcp', 'Henrique Teste'], vend: ['vendedora.painel@exemplo.com', 'Vendedor-12345', 'vendedor', 'Vendedora Painel'] };
  for (const [email, password, perfil, nome] of Object.values(contas)) {
    if ((await admin.from('usuarios').select('id').eq('email', email).maybeSingle()).data) continue;
    const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { nome }, app_metadata: { perfil } });
    if (error) throw error;
    await new Promise((r) => setTimeout(r, 500));
    await admin.from('usuarios').update({ perfil, nome }).eq('id', data.user.id);
  }
  const feriados = psql("select valor from public.parametros_loja where chave = 'feriados'");
  const limpar = () => psql(`delete from public.compras_cotacoes; delete from public.compras_itens; delete from public.compras_lotes; delete from public.oficina_sugestoes; delete from public.oficina_ausencias; delete from public.oficina_travas; delete from public.programacao_pedidos;
    delete from public.oficina_anotacoes; delete from public.pecas_compativeis; update public.oficina_plano set ordem = null, minimos = '{}'; delete from public.os_bling where bling_id between 791000 and 791999;`);
  limpar();
  // Sábado entra na conta de "próximos dias" só para o auxiliar; feriado de verdade atrapalharia o teste.
  psql("update public.parametros_loja set valor = '[]' where chave = 'feriados'");
  psql(`insert into public.clientes(nome, celular, tipo_pessoa) select 'Painel Teste Carlos', '92999990002', 'fisica' where not exists (select 1 from public.clientes where nome = 'Painel Teste Carlos');`);
  const cli = psql("select id from public.clientes where nome = 'Painel Teste Carlos' limit 1");
  let r = await admin.from('os_bling').insert(OS.map((o) => ({ ...o, cliente_id: cli }))); if (r.error) throw r.error;
  r = await admin.from('os_bling_itens').insert(PECAS); if (r.error) throw r.error;

  // Desenho da esmerilhadeira: a escova é a posição 41.
  await admin.from('biblioteca_versoes').delete().eq('codigo_produto', 'ZT9557');
  const vs = await admin.from('biblioteca_versoes').insert({ fabricante: 'Makita', modelo: '9557HN', codigo_produto: 'ZT9557', tensao: '220V', apelidos: ['9557HN'] }).select('id').single(); if (vs.error) throw vs.error;
  r = await admin.from('biblioteca_pecas').insert({ versao_id: vs.data.id, pagina: 1, ordem: 1, posicao: '41', codigo: 'ZT00022', codigo_formatado: 'ZT-0002-2', nome: 'Escova' }); if (r.error) throw r.error;

  const browser = await chromium.launch(), erros = [];
  const entrar = async (c, width = 1366) => {
    const p = await (await browser.newContext({ viewport: { width, height: 900 }, deviceScaleFactor: 1 })).newPage();
    p.setDefaultTimeout(12000);
    p.on('pageerror', (e) => erros.push(`${p.url()} ${e.message}`)); p.on('console', (m) => { if (m.type() === 'error') erros.push(m.text()); });
    await p.goto(B + '/login'); await p.fill('#email', c[0]); await p.fill('#senha', c[1]); await p.click('button[type=submit]'); await p.waitForURL(B + '/');
    return p;
  };
  const foto = async (p, nome) => { if (shots) await p.screenshot({ path: `${shots}/${nome}.png`, fullPage: true }); };
  const t = (s) => `[data-teste="${s}"]`;
  const aviso = async (p) => { const a = p.locator(t('of-aviso')); await a.waitFor({ timeout: 15000 }); const x = await a.innerText(); await a.click(); return x; };
  const lateral = (p) => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);
  try {
    // ── vendedor não entra ──
    const v = await entrar(contas.vend);
    await v.goto(B + '/pcp'); ok(!(await v.locator(t('tela-pcp')).count()), 'vendedor não abre o PCP');
    await v.goto(B + '/oficina'); ok(!(await v.locator(t('tela-oficina')).count()), 'vendedor não abre a Oficina');
    ok(!(await v.locator('nav >> text=PCP').count()), 'vendedor não vê PCP no menu');

    // ── PCP: painel ──
    const h = await entrar(contas.pcp);
    await h.click('nav >> text=PCP'); await h.waitForSelector(t('os-79001'));
    ok(await h.locator(t('os-79005')).count() === 0, 'OS a orçar não aparece no Painel de OS');
    ok(!/R\$/.test(await h.locator('main').innerText()), 'Painel sem valores');
    ok(await h.locator(`${t('faca-agora')}, ${t('manha')}`).count() === 1, 'o PCP vê o Faça agora'); if (await h.locator(t('comecar-dia')).count()) await h.click(t('comecar-dia'));
    await foto(h, 'painel');
    await h.click(`${t('os-79001')} .of-hh button`); await h.waitForSelector(`${t('of-janela')} >> text=Relatório do orçamento`);
    await h.fill('#of-hora', '10:30'); await h.click('.of-hora button'); ok(/salva/.test(await aviso(h)), 'hora de saída salva'); await foto(h, 'janela-os'); await h.keyboard.press('Escape');
    await h.click('[aria-label^="Observações do PCP na OS 79001"]'); await h.fill(t('obs-texto'), 'Cliente quer a caixa'); await h.click(`${t('of-janela')} button:has-text("Salvar")`); await aviso(h); await h.keyboard.press('Escape');
    await h.waitForSelector('.of-ob.on'); ok(true, 'ícone da observação acende');

    // ── separar em lote, com impressão ──
    await h.evaluate(() => { window.__imp = 0; window.print = () => { window.__imp++; }; });
    for (const n of [79001, 79002, 79003]) await h.check(`${t('os-' + n)} input`);
    await h.click(t('separar-lote')); await h.waitForSelector(t('separar-79001'));
    ok(/Supermercado do lote \d+/.test(await h.locator(`${t('of-janela')} h2`).first().innerText()), 'supermercado com número do lote');
    ok(/GAVETA 7/.test(await h.locator(t('separar-79001')).innerText()), 'local da peça veio do Bling');
    await h.click(t('imprimir-outra')); await h.waitForFunction(() => window.__imp === 1);
    ok(await h.locator('.of-papel .of-pick').count() === 3, 'imprime um picking por sacola');
    if (shots) { await h.emulateMedia({ media: 'print' }); await foto(h, 'impressao'); await h.emulateMedia({ media: null }); }
    await h.evaluate(() => window.dispatchEvent(new Event('afterprint')));
    const marcar = async (n, i, q) => { await h.locator(`${t('separar-' + n)} .of-sep-p`).nth(i).locator(q === 'tem' ? `${t('tem')}, ${t('separar-qtd')}` : t(q)).click(); return aviso(h); };
    await marcar(79001, 0, 'tem'); await marcar(79001, 1, 'tem'); await marcar(79002, 0, 'tem');
    ok(/lote de compra \d+/.test(await marcar(79002, 1, 'nao-tem')), 'peça que falta vai para o lote de compra');
    await marcar(79003, 0, 'nao-tem'); await foto(h, 'separar'); await h.click(t('fechar-sacola')); await h.waitForSelector(`${t('confirmar-divergencia')}, ${t('of-aviso')}`); if (await h.locator(t('confirmar-divergencia')).count()) await h.click(t('confirmar-divergencia')); await h.waitForSelector(t('of-janela'), { state: 'detached' }); ok(/3 sacolas fechadas/.test(await aviso(h)), 'fechou as três sacolas');
    await h.waitForFunction(() => /2 de 2/.test(document.querySelector('[data-teste="os-79001"]').innerText));
    ok(true, 'sacola da 79001 mostra 2 de 2');

    // ── mandar para a oficina sem lavar ──
    await h.fill(t('mandar-numero'), '79002'); await h.click(t('mandar'));
    await h.waitForSelector(t('liberar')); ok(true, 'faltando peça, não manda sem liberar'); await foto(h, 'mandar-falta'); await h.keyboard.press('Escape');
    await h.fill(t('mandar-numero'), '79001'); await h.click(t('mandar')); ok(/Só falta lavar/.test(await aviso(h)), '79001 mandada, só falta lavar');

    // ── Gabriel ──
    await h.goto(B + '/oficina/gabriel'); await h.waitForSelector('.of-seq.pisca'); ok(/79001/.test(await h.locator('.of-seq').first().innerText()), 'a que só falta lavar é a primeira e pisca'); await foto(h, 'gabriel');
    await admin.from('os_bling_localizacao').upsert([{ os_bling_id: 791001, local: 'b-04' }, { os_bling_id: 791004, local: 'c-02' }]); await h.reload(); await h.waitForSelector('.of-seq.pisca');
    ok(/B-04/.test(await h.locator(`${t('seq-79001')} ${t('local')}`).innerText()), 'mostra a prateleira da máquina'); ok(/sem local/.test(await h.locator(`${t('seq-79002')} ${t('local')}`).innerText()), 'sem prateleira no Bling: diz sem local');
    // Busca por OS (gestor, 26/12/2026): acha na sequência, limpa o campo ao terminar e diz onde está a que saiu dela.
    await h.fill(t('busca-os'), '79001'); await h.waitForFunction(() => document.querySelectorAll('.of-seq').length === 1); ok(await h.locator(t('seq-79001')).isVisible(), 'busca mostra só a OS digitada'); await foto(h, 'gabriel-busca');
    await h.click(t('limpa-79001')); ok(/entrou na montagem/.test(await aviso(h)), 'lavou, entrou na montagem');
    ok(await h.inputValue(t('busca-os')) === '', 'depois de "Está limpa" o campo fica pronto para a próxima');
    await h.waitForFunction(() => !document.querySelector('[data-teste="seq-79001"]')); await h.fill(t('busca-os'), '79001'); ok(/já está limpa/.test(await h.locator(t('fora-79001')).innerText()) && !await h.locator(t('limpa-79001')).count(), 'fora da sequência: diz que já está limpa, sem botão'); await foto(h, 'gabriel-busca-fora');
    await h.fill(t('busca-os'), '99999'); ok(/Não achei a OS 99999/.test(await h.locator(t('busca-nada')).innerText()), 'número que não existe: avisa');
    ok(!/R\$/.test(await h.locator('.of').first().innerText()), 'a tela do Gabriel não mostra valores');

    // ── programação ──
    await h.goto(B + '/pcp/programacao'); await h.waitForSelector(t('quadro')); await h.click('.of-mudou button:has-text("Entendi")'); await h.waitForSelector('.of-mudou', { state: 'detached' }); await foto(h, 'programacao');
    // O arraste e o efeito têm teste próprio (telas-programacao). Aqui: trocar de técnico pela OS e marcar falta.
    ok(/Falta lavar|Separar|Liberar/.test(await h.locator(t('linha-os-79003')).innerText()) && !await h.locator('[data-k=m791003]').count(), 'sem lavar não entra na montagem');
    const abrirOs = async (n) => { await h.fill(t('busca-campo'), String(n)); await h.click(`${t('ficha')} button:has-text("Abrir a OS")`); await h.waitForSelector(t('horario')); }, valeu = async () => { await h.waitForSelector(`${t('efeito')}, ${t('of-aviso')}`); if (await h.locator(t('efeito')).count()) await h.click(t('confirmar')); return aviso(h); };
    await abrirOs(79001); const para = /Adayan/.test(await h.locator(`${t('horario')} p`).first().innerText()) ? 'janderson' : 'adayan';
    await h.click(`${t('horario')} button:has-text("${para === 'adayan' ? 'Adayan' : 'Janderson'}")`); ok(/79001/.test(await valeu()), 'trocar de técnico pela OS');
    ok(psql("select pessoa from public.oficina_travas where chave = 'm791001'") === para, 'ficou com o outro técnico, com cadeado');
    await h.click(t('faltas')); await h.click(`${t('of-janela')} button:has-text("Gabriel")`); await h.waitForSelector(t('efeito-numeros')); await h.click(`${t('of-janela')} [aria-label=Dia] button >> nth=1`); await h.waitForSelector(t('efeito-numeros')); await h.click(t('marcar-falta')); ok(/redistribuído/.test(await aviso(h)), 'falta marcada');
    await h.click(t('desfazer')); await valeu(); ok(psql('select count(*) from public.oficina_ausencias') === '0', 'desfazer tira a falta');

    // ── compra ──
    await h.goto(B + '/pcp/compra'); await h.waitForSelector(t('tabela-compra')); await h.waitForTimeout(1500); await foto(h, 'compra');
    ok(/79002 e 79003/.test(await h.locator(t('lista-por-fornecedor')).textContent()) && await h.locator('[data-teste^="peca-ZT-9990-9-"]').count() === 2, 'a mesma peça de duas OS: uma cotação só, e uma linha em cada OS');
    const forn = [...new Set(await h.locator(`${t('tabela-compra')} [data-teste^="retorno-"]`).evaluateAll((l) => l.map((e) => e.dataset.teste.replace('retorno-', ''))))];
    ok(forn.length >= 2, `fornecedores marcados sozinhos: ${forn.join(', ')}`);
    await h.click(t('enviar-para-todos')); await h.waitForSelector('.of-pre'); await foto(h, 'pedido'); await h.click(t('ja-mandei-' + forn[0])); await aviso(h); await h.keyboard.press('Escape');
    await h.locator(t('retorno-' + forn[0])).first().click(); await h.fill(t('colar'), 'ZT-9990-9 tenho 2, R$ 45,50 cada, entrega hoje'); await h.click(t('ler-resposta')); ok(/Li 1 de/.test(await aviso(h)), 'leu a resposta colada');
    ok(await h.inputValue(t('preco-ZT-9990-9')) === '45,50', 'preço lido'); await foto(h, 'retorno'); await h.click(t('salvar-retorno')); await aviso(h);
    await h.waitForSelector('.mz-of.esc'); await foto(h, 'lista-completa');
    await h.click(t('liberar-lote')); await aviso(h); await h.waitForSelector('text=enviado para o Marcus'); ok(true, 'lote enviado para o Marcus');

    // ── a Chavinha avisa e o Marcus aprova na Gerência ──
    const m = await entrar(contas.gestor); await m.waitForTimeout(1500);
    if (!(await m.locator(t('chavinha-painel')).count())) await m.locator('[data-teste^="chavinha"]').first().click();
    await m.locator(t('chavinha-abrir-compra')).first().click(); await m.waitForURL(/gerencia\/compras/); await m.waitForSelector(t('aprovar')); ok(!await m.locator(`${t('chavinha-painel')} ${t('aprovar')}`).count(), 'a Chavinha só leva para a Gerência');
    await m.goto(B + '/gerencia/compras?lote=' + psql("select lote_id from public.compras_itens where bling_id = 791002 and situacao = 'marcus'")); await m.locator(t('aprovar-os-79003')).uncheck(); await m.locator(t('aprovar-os-79002')).check(); if (shots) await m.screenshot({ path: `${shots}/gerencia-compras.png` });
    await m.locator(t('aprovar')).click(); await m.waitForSelector('[data-teste^="acompanhar-"]', { timeout: 15000 }); ok(true, 'aprovou por OS na Gerência');
    ok(psql("select count(*) from public.compras_itens where bling_id = 791002 and situacao = 'comprada'") === '1', 'a peça da 79002 ficou comprada');
    ok(psql("select count(*) from public.compras_itens where bling_id = 791003 and situacao = 'cotando'") === '1', 'a da 79003 passou para o próximo lote');
    await h.reload(); await h.goto(B + '/pcp/compra?lote=' + psql("select lote_id from public.compras_itens where bling_id = 791002 and situacao = 'comprada'"));
    await h.waitForSelector(t('chegou-' + forn[0] + '-com-nota')); await foto(h, 'comprado');
    ok(psql("select count(*) from public.compras_entradas e join public.compras_itens i on i.id = e.item_id where i.bling_id = 791002 and e.situacao = 'a_caminho' and e.saldo_base is not null") === '1', 'compra liberada: guardou o saldo do Bling');
    await h.click(t('chegou-' + forn[0] + '-sem-nota')); await aviso(h);
    ok(psql("select situacao from public.oficina_pecas where bling_id = 791002 and chave ilike '%9990%'") === 'ok', 'chegou: peça na sacola da 79002');

    // ── técnico ──
    psql("insert into public.oficina_anotacoes (modelo, posicao, texto, autor) values ('X', '1', 'x', 'x')");
    await h.goto(B + `/oficina/${para}`); await h.waitForSelector(t('sequencia')); await foto(h, 'tecnico');
    ok(/B-04/.test(await h.locator(`${t('seq-79001')} ${t('local')}`).innerText()), 'na montagem também mostra a prateleira da máquina');
    psql('delete from public.oficina_travas'); await h.goto(B + `/oficina/${para}`);
    const comecou = await admin.from('oficina_trabalhos').insert({ bling_id: 791004, tipo: 'm', pessoa: para }); if (comecou.error) throw comecou.error;
    await h.reload(); await h.waitForSelector(t('maquina-atual')); await h.waitForSelector(t('nota-pos')); ok(/C-02/.test(await h.locator(`${t('maquina-atual')} ${t('local')}`).innerText()), 'a máquina em andamento mostra a prateleira'); ok(!/R\$/.test(await h.locator('main').innerText()), 'técnico não vê valores'); ok(await h.locator('.of-pos >> text=Posição 41').count() === 1, 'peça pela posição no desenho');
    await h.fill(t('nota-pos'), '41'); await h.fill(t('nota-texto'), 'Encaixar a mola antes da tampa'); await h.click('.of-form button'); await aviso(h); await h.waitForSelector('.of-nota >> text=Peça 41'); ok(true, 'anotação na peça'); await foto(h, 'servico');
    await h.click(t('parar')); await h.click('text=Peça errada'); await h.click(`${t('of-janela')} label:has-text("ESCOVA")`); await h.fill(t('parar-texto'), 'Veio menor'); await foto(h, 'parar'); await h.click(t('confirmar-parar')); ok(/parado/.test(await aviso(h)), 'conserto parado');
    await h.goto(B + '/pcp/parados'); await h.waitForSelector(t('parada-79004')); await foto(h, 'parados'); await h.click(`${t('parada-79004')} button:has-text("oltar para a montagem")`); await aviso(h);
    psql(`insert into public.oficina_trabalhos (bling_id, tipo, pessoa) values (791004, 'm', '${para}')`);
    await h.goto(B + `/oficina/${para}`); await h.click(t('terminei')); await h.check(t('testou')); await foto(h, 'terminar'); await h.click(t('confirmar-fim')); ok(/pronta/.test(await aviso(h)), 'terminou com teste');
    await h.goto(B + '/pcp'); ok(/79004 para Serviço concluído/.test(await h.locator(t('mudar-bling')).innerText()), 'lembra o que mudar no Bling');

    // ── setor, compatíveis e larguras ──
    await h.goto(B + '/oficina'); await h.waitForSelector(t('indicadores')); ok(!/R\$/.test(await h.locator('main').innerText()), 'visão do setor sem valores'); await foto(h, 'setor');
    await h.goto(B + '/pcp/compativeis'); await h.waitForSelector(t('tela-pcp')); await foto(h, 'compativeis');
    for (const [w, nome] of [[1024, 'tablet'], [390, 'celular']]) {
      await h.setViewportSize({ width: w, height: 800 });
      for (const tela of ['/pcp', '/pcp/programacao', '/pcp/compra', '/pcp/parados', '/oficina', '/oficina/gabriel', `/oficina/${para}`]) { await h.goto(B + tela); await h.waitForSelector('.of'); ok(await lateral(h), `${nome}: ${tela} cabe na largura`); await foto(h, `${nome}${tela.replace(/\//g, '-')}`); }
    }
    psql('alter table public.oficina_equipe rename to oficina_equipe_x'); psql("notify pgrst, 'reload schema'"); await h.waitForTimeout(1500);
    try { await h.goto(B + '/pcp'); ok(await h.locator(t('falta-sql')).count() === 1, 'sem o SQL, a tela avisa e não quebra'); }
    finally { psql('alter table public.oficina_equipe_x rename to oficina_equipe'); psql("notify pgrst, 'reload schema'"); }
    const bons = erros.filter((e) => !/favicon|Failed to load resource|WebSocket/.test(e)); ok(!bons.length, `sem erro no navegador ${bons.slice(0, 3).join(' | ')}`);
  } catch (e) {
    ok(false, `parou: ${e.message.split('\n').slice(0, 4).join(' ')}`);
    for (const c of browser.contexts()) for (const p of c.pages()) await foto(p, `erro-${browser.contexts().indexOf(c)}`).catch(() => {});
  } finally {
    psql(`update public.parametros_loja set valor = '${feriados}' where chave = 'feriados'`);
    if (!process.env.MANTER) limpar();
    await browser.close();
  }
  console.log(falhas ? `\n${falhas} falha(s)` : '\nTudo certo');
  process.exit(falhas ? 1 : 0);
})();
