/* eslint-disable @typescript-eslint/no-require-imports */
const { chromium } = require('playwright');
const { createClient } = require('@supabase/supabase-js');
const { execFileSync } = require('child_process');
const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
// Aprovação comercial na Central de Fechamento: Serviço aprovado, Em negociação e Serviço não aprovado. Dados FICTÍCIOS,
// só banco local, com o simulador do Bling recém-iniciado. Depois de telas-fechamento.cjs, que cria os usuários.
// Uso: node --env-file=.env.local testes/telas-decisao.cjs /pasta/para/prints
const B = process.env.BASE_URL || 'http://127.0.0.1:3000', BLING = 'http://127.0.0.1:3999';
const DB = process.env.DB_URL || 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
if (!/127\.0\.0\.1|localhost/.test(process.env.NEXT_PUBLIC_SUPABASE_URL + DB)) throw new Error('Só no banco local.');
const shots = process.argv[2], t = (s) => `[data-teste=${s}]`;
const psql = (sql) => execFileSync('psql', [DB, '-v', 'ON_ERROR_STOP=1', '-qAtc', sql]).toString().trim();
const posta = (c, b) => fetch(BLING + c, { method: 'POST', body: JSON.stringify(b) });
const noBling = async (n) => (await fetch(`${BLING}/__teste/os/${764000 + n}`)).json();
const limpar = () => psql("delete from public.os_fila where bling_id between 764000 and 764999; delete from public.fechamento_aprovacoes where bling_id between 764000 and 764999; delete from public.fechamento_recusas where bling_id between 764000 and 764999; delete from public.painel_contatos where bling_id between 764000 and 764999; delete from public.os_bling where bling_id between 764000 and 764999; update public.parametros_loja set valor = '{\"modo\": \"desligado\", \"so_os\": []}' where chave = 'aprovacao_comercial';");
(async () => {
  let falhas = 0;
  const ok = (c, x, d) => { console.log((c ? 'OK    ' : 'FALHA ') + x + (c || d === undefined ? '' : ` → ${typeof d === 'string' ? d : JSON.stringify(d)}`)); if (!c) falhas++; };
  limpar();
  const hoje = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Manaus' });
  const os = async (n, x = {}) => {
    const id = 764000 + n, peca = x.peca ?? 274, total = 150 + peca;
    await posta('/__teste/os', { id, numero: String(96400 + n), data: hoje, dataPrevista: '0000-00-00', dataConclusao: '0000-00-00', situacao: { id: 449531, nome: 'Liberado p/ Negociação' }, equipamento: 'MARTELETE GBH 2-24 D 220V BOSCH', contato: { id: 9007, nome: 'TESTE BSH' }, vendedor: { id: 14125501495 }, pecas: [{ produto: { id: 6003, codigo: 'ZT00022', nome: 'ESCOVA TESTE' }, quantidade: 1, valorUnitario: peca }], servicos: [{ produto: { id: 7001, nome: 'MAO DE OBRA' }, horas: 1, valorUnitario: 150, valorTotal: 150 }], desconto: { valor: 0, unidade: 'REAL' }, total, totalServicos: 150, totalPecas: peca, observacoesInternas: 'Anotação da loja' });
    const r = await admin.from('os_bling').upsert({ bling_id: id, numero: String(96400 + n), situacao_nome: 'Liberado p/ Negociação', situacao_id: 449531, data: hoje, total, equipamento: 'MARTELETE GBH 2-24 D 220V BOSCH', problema: 'Não liga', contato_bling_id: 9007, observacoes_internas: 'Anotação da loja', bruto: { totalServicos: 150, vendedor: { id: 14125501495 } }, origem: 'importacao' }); if (r.error) throw r.error;
  };
  for (const n of [1, 2, 3, 4]) await os(n); await os(5, { peca: 0 });
  const browser = await chromium.launch(), erros = [];
  const entrar = async (email, senha) => {
    const c = await browser.newContext({ viewport: { width: 1366, height: 768 }, permissions: ['clipboard-read', 'clipboard-write'] }), p = await c.newPage(); p.setDefaultTimeout(30000);
    p.on('pageerror', (e) => erros.push(e.message));
    await p.goto(B + '/login'); await p.fill('#email', email); await p.fill('#senha', senha); await p.click('button[type=submit]'); await p.waitForURL((u) => !u.pathname.startsWith('/login')); return p;
  };
  const g = await entrar('marcus.teste@exemplo.com', 'Gestor-12345');
  const ida = await g.request.get(B + '/api/bling/conectar', { maxRedirects: 0 });
  await g.goto(`${B}/api/bling/retorno?code=codigo-ok&state=${new URL(ida.headers().location).searchParams.get('state')}`);
  const p = await entrar('vendedora.painel@exemplo.com', 'Vendedor-12345');
  const abrir = async (n, x = p) => { await x.goto(`${B}/fechamento?os=${764000 + n}`); await x.waitForSelector(t('miolo-orcamento')); };
  const txt = async (s, x = p) => (await x.locator(s).first().innerText()).replace(/\s+/g, ' ');
  const foto = async (nome, x = p) => { if (shots) await x.screenshot({ path: `${shots}/${nome}.png` }); };
  const rodape = async () => (await p.locator('.fc-os footer button').allInnerTexts()).join('|');

  await abrir(1); ok(await rodape() === 'Não aprovado em definitivo|Combinar retorno|Cliente aprovou' && !await p.locator(t('chave-decisao')).count(), 'desligado: a tela é a de sempre, e o vendedor não vê a chave', await rodape());
  // O gestor liga só para as de teste
  await abrir(1, g); await g.click(`${t('chave-decisao')} summary`); await g.click(`${t('chave-decisao')} [data-val=escolhidas]`); await g.click(t('salvar-decisao')); await g.waitForSelector(`${t('chave-decisao')} [role=alert]`);
  ok(/número da OS/.test(await txt(`${t('chave-decisao')} [role=alert]`, g)), 'sem número não liga');
  await g.fill(t('so-os'), '96401, 96402 96403 96405'); await g.click(t('salvar-decisao')); await g.waitForSelector('text=só em teste (OS 96401, 96402, 96403, 96405)'); await foto('decisao-chave', g);
  ok(await g.evaluate(() => document.documentElement.scrollHeight <= innerHeight + 1), 'gestor: cabe sem rolar a página');
  await abrir(4); ok(/Cliente aprovou/.test(await rodape()), 'OS fora da lista segue como antes');

  // Serviço aprovado
  await abrir(1); ok(await rodape() === 'Serviço não aprovado|Em negociação|Serviço aprovado', 'três ações', await rodape()); await foto('decisao-mesa');
  // Data recomendada já ao abrir a OS, sem outra tela
  await p.waitForSelector(t('recomendada')); const rec = await txt(t('recomendada')); ok(/Entrega recomendada: /.test(rec) && /prazo da loja|Antes disso/.test(await txt(t('porque'))), 'data recomendada ao abrir, com o porquê', rec);
  const primeira = await txt(t('primeira')); await p.click('[data-teste=entrega] [data-val=pressa]'); ok((await txt(t('recomendada'))).endsWith(primeira), 'com pressa: a primeira possível', primeira); await p.click('[data-teste=entrega] [data-val=adiantado]'); ok(/Pagando adiantado/.test(await txt(t('porque'))), 'adiantado: dia mais livre'); await foto('decisao-entrega');
  await p.click(t('aprovar')); await p.waitForSelector('.pn-jan [aria-label="Valor final"]'); await foto('decisao-aprovar');
  ok(/R\$ 424,00.*R\$ 402,80.*Pago agora no Pix/.test(await txt('.pn-jan [aria-label="Valor final"]')) && await p.locator('.pn-jan [aria-label="Dia da retirada"] button').count() >= 8, 'valores do Bling e dias da oficina');
  ok(!await p.locator(t('faltam')).count() && /recomendado/.test(await txt('.pn-jan [aria-label="Dia da retirada"] .on')), 'peça com saldo: dia sugerido já marcado');
  await p.click(t('confirmar-aprovacao')); ok(/como o cliente paga/.test(await txt('.pn-jan [role=alert]')), 'sem condição não registra');
  await p.click('.pn-jan [data-val="Parte agora, parte na retirada"]'); await p.click(t('confirmar-aprovacao')); ok(/já entrou/.test(await txt('.pn-jan [role=alert]')), 'pergunta se o dinheiro entrou');
  await p.click('.pn-jan [data-val=parte]'); await p.fill(t('parte'), '1.100,50'); if (!await p.locator('.pn-jan [aria-label="Dia da retirada"] .on').count()) await p.locator('.pn-jan [aria-label="Dia da retirada"] button').nth(5).click();
  await p.click(t('confirmar-aprovacao')); ok(/passa do que falta/.test(await txt('.pn-jan [role=alert]')), 'recebido maior que o valor não passa');
  await p.fill(t('parte'), '100,50'); ok(/Falta receber R\$ 323,50/.test(await txt(t('a-receber'))), 'mostra o que falta receber'); await foto('decisao-aprovar-parte');
  await p.evaluate(() => { const b = document.querySelector('[data-teste=confirmar-aprovacao]'); b.click(); b.click(); });
  await p.waitForSelector('[data-envio=feito]'); await foto('decisao-gravada');
  ok(/aprovou por R\$ 424,00.*Recebido: R\$ 100,50\. A receber: R\$ 323,50.*Gravado e conferido/.test(await txt(t('aprovada'))) && !/Serviço aprovado/.test(await rodape()), 'aprovada, gravada e sem os botões', await txt(t('aprovada')));
  let b = await noBling(1); ok(b.situacao.id === 9002 && b.total === 424 && /^Anotação da loja\n/.test(b.observacoesInternas) && /PG R\$ 100,50/.test(b.observacoesInternas), 'Bling: Aprovada, com o recebido anotado', b);
  ok(psql('select count(*), min(a_receber), min(envio) from public.fechamento_aprovacoes where bling_id = 764001') === '1|323.50|feito', 'dois cliques, uma aprovação');
  await abrir(1); await p.waitForSelector(t('aprovada')); await p.click(t('desfazer-aprovacao')); await p.waitForSelector(t('aviso')); ok(/Volte a OS/.test(await txt(t('aviso'))), 'gravada: não desfaz sem voltar no Bling', await txt(t('aviso')));

  // Bling fora do ar e divergência
  await abrir(2); await p.click(t('aprovar')); await p.waitForSelector('.pn-jan [aria-label="Como paga"]'); await p.click('.pn-jan [data-val="Na retirada"]'); if (!await p.locator('.pn-jan [aria-label="Dia da retirada"] .on').count()) await p.locator('.pn-jan [aria-label="Dia da retirada"] button').nth(5).click();
  await posta('/__teste/queda', { modo: 'antes', vezes: 9 }); await p.click(t('confirmar-aprovacao')); await p.waitForSelector('text=Ainda não entrou no Bling'); await foto('decisao-espera');
  ok((await noBling(2)).situacao.id === 449531 && !/Gravado/.test(await txt(t('aprovada'))), 'Bling fora: guarda, e não diz que gravou');
  await posta('/__teste/queda', { modo: '' }); await posta('/__teste/os-campos', { id: 764002, total: 500, servicos: [{ produto: { id: 7001 }, horas: 1, valorUnitario: 226, valorTotal: 226 }] }); psql("update public.os_fila set proxima_em = now() - interval '1 minute' where bling_id = 764002");
  await abrir(2); await p.waitForSelector('[data-envio=divergente]'); await foto('decisao-divergente'); ok(/Não foi confirmado no Bling.*mudou no Bling/.test(await txt(t('aprovada'))), 'mudou no Bling: diz o que houve', await txt(t('aprovada')));
  await p.click(t('desfazer-aprovacao')); await p.waitForSelector(t('aprovar')); ok(psql('select envio, desfeito_em is not null from public.fechamento_aprovacoes where bling_id = 764002') === 'cancelado|t', 'desfaz e volta para a negociação');

  // Em negociação
  await p.click(t('registrar')); const ops = await p.locator('.pn-jan .pn-ops button').evaluateAll((l) => l.map((x) => x.dataset.op).join());
  ok(ops === 'retorno,nao_respondeu,caro,autorizacao,gestor', 'negociação: sem aprovar nem recusar por aqui', ops);
  await p.click('.pn-jan [data-val="Quer parcelar"]'); await p.click('.pn-jan [data-val="Achou caro"]'); await p.click(t('sugerir')); await p.waitForSelector('.pn-jan [role=alert], .pn-jan [data-teste=sugestoes]'); ok(/A IA não respondeu/.test(await txt('.pn-jan [role=alert]')), 'IA sem chave: avisa e não trava');
  const prox = psql("select min(d)::date from generate_series(current_date + 20, current_date + 40, interval '1 day') d where extract(dow from d) = 3"); await p.fill(t('proximo'), prox); await foto('decisao-negociacao'); await p.click('.pn-jan [data-op=caro]'); await p.waitForSelector(t('aviso'));
  ok(psql('select resultado, volta_em, objecoes from public.painel_contatos where bling_id = 764002 and desfeito_em is null') === `caro|${prox}|{"Achou caro","Quer parcelar"}`, 'objeções e próximo contato guardados', psql('select resultado, volta_em, objecoes from public.painel_contatos where bling_id = 764002'));
  ok(await p.locator(`${t('fila-voltam')} [data-os="96402"]`).count() === 1, 'vai para o dia marcado, na fila do vendedor');

  // Serviço não aprovado
  await abrir(3); await p.click(t('recusar')); await p.click('.pn-jan [data-val="Preço"]'); await p.click('.pn-jan [data-val=busca]'); await p.locator('.pn-jan [aria-label=Dia] button:not([disabled])').nth(2).click(); await p.click('.pn-jan [data-val=depois]'); await p.click(t('confirmar-recusa'));
  await p.waitForSelector(`${t('recusa')} [data-envio=feito]`); await foto('decisao-recusada'); b = await noBling(3);
  ok(b.situacao.id === 41403 && /RECUSA DEFINITIVA/.test(b.observacoesInternas) && b.dataPrevista > hoje && !await p.locator(t('falta-bling')).count(), 'recusa: Montar equipamento e a data, sem passo à mão', b);

  // Pendência, Painel e servidor
  await abrir(5); await p.click(t('aprovar')); await p.waitForSelector(t('pendencias')); await foto('decisao-pendencia'); ok(/sem preço: ESCOVA TESTE/.test(await txt(t('pendencias'))) && !await p.locator(t('confirmar-aprovacao')).count(), 'peça sem preço: diz qual e não deixa aprovar');
  await p.goto(`${B}/painel?q=96405`); await p.locator(t('registrar')).first().click(); ok(!await p.locator('.pn-jan [data-op=aceitou], .pn-jan [data-op=nao_vai]').count() && /Central de Fechamento/.test(await txt('.pn-jan')), 'Painel: só consulta, aprovação fica na Central');
  await g.goto(B + '/gerencia'); const caixa = (await g.locator(t('previsao-caixa')).textContent()).replace(/\s+/g, ' '); await g.locator(t('previsao-caixa')).scrollIntoViewIfNeeded(); await foto('decisao-caixa', g); ok(/OS 96401[^:]*: R\$ 323,50/.test(caixa) && /OS 96403[^:]*: R\$ 105,00[^O]*taxa da recusa/.test(caixa), 'Gerência: dinheiro a entrar da aprovação e da recusa', caixa);

  await p.setViewportSize({ width: 390, height: 844 }); await abrir(5); await foto('decisao-celular'); ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'celular sem rolagem lateral');
  // Sem o SQL
  psql("alter table public.fechamento_aprovacoes rename to fechamento_aprovacoes_x; notify pgrst, 'reload schema'"); await p.waitForTimeout(1500);
  await abrir(4); ok(/Cliente aprovou/.test(await rodape()), 'sem o SQL: a tela segue como antes'); psql("alter table public.fechamento_aprovacoes_x rename to fechamento_aprovacoes; notify pgrst, 'reload schema'");
  ok(!erros.length, 'nenhum erro na página ' + erros.join(' | '));
  await browser.close(); limpar();
  console.log(falhas ? `\n${falhas} falha(s)` : '\nTudo certo.'); process.exit(falhas ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
