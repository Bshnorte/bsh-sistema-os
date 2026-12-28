/* eslint-disable @typescript-eslint/no-require-imports */
// Lista de compra das peças (gestor, 26/12/2026, protótipo aprovado). Dados FICTÍCIOS (OS 7940xx), só banco local e
// Bling simulado. Rode depois de testes/telas-bling.cjs (usa a conexão). Cria as contas se faltarem.
// Servidor: RELOGIO=2026-12-28T08:30:00-04:00 NODE_OPTIONS="--require ./testes/relogio.cjs" npx next start (mais as variáveis do Bling simulado)
// Uso: RELOGIO=2026-12-28T08:30:00-04:00 node --env-file=.env.local testes/telas-compras.cjs [pasta-prints]
const { chromium } = require('playwright');
const { createClient } = require('@supabase/supabase-js');
const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
if (!/^https?:\/\/(127\.0\.0\.1|localhost)/.test(process.env.NEXT_PUBLIC_SUPABASE_URL)) { console.error('Recusado: só no banco local.'); process.exit(2); }
const B = process.env.BASE_URL || 'http://127.0.0.1:3000', prints = process.argv[2], T = 794000;
const t = (x) => `[data-teste="${x}"]`;
let falhas = 0;
const ok = (c, m, x) => { console.log((c ? 'OK    ' : 'FALHA ') + m + (c || x === undefined ? '' : ` → ${JSON.stringify(x)}`)); if (!c) falhas++; };
const certo = (r) => { if (r.error) throw new Error(JSON.stringify(r.error)); return r.data; };
// O servidor do teste roda numa segunda de manhã (testes/relogio.cjs), para o resultado não depender do dia.
const AGORA = process.env.RELOGIO ? Date.parse(process.env.RELOGIO) : Date.now();
// n dias úteis à frente (0 = hoje).
const dia = (n) => { const d = new Date(AGORA - 4 * 3600e3); for (let i = 0; i < n;) { d.setUTCDate(d.getUTCDate() + 1); if (d.getUTCDay() % 6) i++; } return d.toISOString().slice(0, 10); };
const os = (n, saida) => ({ bling_id: T + n, numero: String(79400 + n), situacao_nome: 'Aprovada', situacao_id: 9002, data: dia(0), data_prevista: saida, total: 500, equipamento: 'ESMERILHADEIRA 9557HN 220V MAKITA', problema: 'Não liga', bruto: {}, origem: 'importacao' });
const peca = (n, ordem, codigo, nome, quantidade = 1, valor_unitario = 80, tipo = 'peca') => ({ os_bling_id: T + n, tipo, ordem, codigo, nome, quantidade, valor_unitario });
const ROTOR = ['ZT-0009-9', 'ZT00099', 'INDUZIDO TESTE'], ESCOVA = ['ZT-0002-2', 'ZT00022', 'ESCOVA TESTE'];
(async () => {
  const contas = { gestor: ['marcus.teste@exemplo.com', 'Gestor-12345', 'gestor', 'Marcus Teste'], pcp: ['henrique.pcp@exemplo.com', 'Pcp-12345', 'pcp', 'Henrique Teste'] };
  for (const [email, password, perfil, nome] of Object.values(contas)) {
    if (certo(await admin.from('usuarios').select('id').eq('email', email).maybeSingle())) continue;
    const u = certo(await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { nome }, app_metadata: { perfil } }));
    await new Promise((r) => setTimeout(r, 500));
    certo(await admin.from('usuarios').update({ perfil, nome }).eq('id', u.user.id));
  }
  const limpar = async () => {
    const l = [...new Set(certo(await admin.from('compras_itens').select('lote_id').gte('bling_id', T).lte('bling_id', T + 99)).map((x) => x.lote_id))];
    certo(await admin.from('compras_itens').delete().gte('bling_id', T).lte('bling_id', T + 99));
    if (l.length) certo(await admin.from('compras_lotes').delete().in('id', l));
    certo(await admin.from('os_bling').delete().gte('bling_id', T).lte('bling_id', T + 99));
  };
  // Aqui a Makita é respondida à mão: sem planilha de estoque ativa. O preenchimento sozinho está em telas-compra-makita.cjs.
  const planilha = certo(await admin.from('makita_lotes').select('id').eq('tipo', 'estoque').eq('situacao', 'ativo').maybeSingle());
  const usarPlanilha = async (sim) => { if (planilha) certo(await admin.from('makita_lotes').update({ situacao: sim ? 'ativo' : 'substituido' }).eq('id', planilha.id)); };
  await usarPlanilha(false);
  await limpar(); certo(await admin.from('fornecedores').update({ condicao: null, prazo_dias: null }).neq('nome', ''));
  certo(await admin.from('os_bling').insert([{ ...os(1, dia(2)), observacoes_internas: 'PG R$ 120,00 no Pix' }, os(2, dia(6))].map((o) => ({ observacoes_internas: null, ...o }))));
  // OS 1: 5 rotores, 2 já na sacola. Peças 5 x 80; mão de obra 100: o total de 500 não tem desconto.
  certo(await admin.from('os_bling_itens').insert([peca(1, 1, ROTOR[0], ROTOR[2], 5), peca(1, 1, null, 'MAO DE OBRA TESTE', 1, 100, 'servico'), peca(2, 1, ESCOVA[0], ESCOVA[2], 2)]));
  certo(await admin.from('oficina_os').insert([{ bling_id: T + 1, sacola: 4, prazo_decidido_em: new Date(Math.max(AGORA, Date.now()) + 864e5).toISOString() }]));
  certo(await admin.from('oficina_pecas').insert([{ bling_id: T + 1, chave: ROTOR[1], situacao: 'ok', origem: 'Estoque', guardada: 2 }, { bling_id: T + 2, chave: ESCOVA[1], situacao: 'falta' }]));

  const nav = await chromium.launch(), erros = [];
  const entrar = async ([email, senha], width = 1126) => {
    const p = await (await nav.newContext({ viewport: { width, height: 900 } })).newPage();
    p.setDefaultTimeout(12000); p.on('pageerror', (e) => erros.push(e.message));
    await p.goto(`${B}/login`); await p.fill('#email', email); await p.fill('#senha', senha); await p.click('button[type=submit]'); await p.waitForURL((u) => !u.pathname.startsWith('/login'));
    return p;
  };
  const foto = async (p, n) => { if (prints) await p.screenshot({ path: `${prints}/compras-${n}.png`, fullPage: true }); };
  const aviso = async (p) => { const a = p.locator(t('of-aviso')); await a.waitFor(); const x = await a.innerText(); await a.click(); return x; };
  const item = async (n) => certo(await admin.from('compras_itens').select('*').eq('bling_id', T + n).neq('situacao', 'tirada').order('id'));
  try {
    const [h, m] = await Promise.all([entrar(contas.pcp), entrar(contas.gestor)]);

    // ── parte 1: correções ──
    await m.goto(`${B}/pcp`);   await m.locator(`${t('ia-sugere')} .of-fl`, { hasText: '79401' }).locator('button', { hasText: 'Comprar' }).click(); await m.waitForURL(/compra\?lote=/);
    const lote = Number(new URL(m.url()).searchParams.get('lote')), [i] = await item(1);
    ok(Number(i.qtd) === 3 && i.lote_id === lote, 'lote urgente pede só as 3 que faltam, não as 5', i.qtd);
    await h.goto(`${B}/pcp/compra?lote=${lote}`);
    const responder = async (f, texto) => { await h.locator(t(`retorno-${f}`)).first().click(); await h.fill(t('colar'), texto); await h.click(t('ler-resposta')); await aviso(h); await h.click(t('salvar-retorno')); return aviso(h); };
    await h.locator(t('ver-sacola-79401')).first().click(); await h.waitForSelector(t('sacola-dentro')); const sac = await h.locator(t('of-janela')).innerText();
    ok(/Sacola S4, OS 79401/.test(sac) && /2 de 5/.test(sac) && /Faltam/.test(sac) && !/R\$/.test(sac), 'na matriz, a sacola abre as peças dela', sac); await foto(h, 'sacola-na-matriz'); await h.keyboard.press('Escape');
    await h.click(t('enviar-peca-ZT-0009-9')); ok(/ZT-0009-9\t3/.test(await h.locator('.of-pre').first().innerText()), 'enviar esta peça: o texto sai com código e quantidade'); await foto(h, 'enviar-peca'); await h.keyboard.press('Escape');
    await h.click(t('enviar-para-todos')); await h.waitForSelector('.of-pre'); await h.keyboard.press('Escape');
    await responder('Makita', 'ZT-0009-9 R$ 60,00 24 horas');
    await h.click(t('corrigir-ZT-0009-9')); await h.fill(t('preco-ZT-0009-9-Makita'), '50,00'); await h.selectOption(t('prazo-ZT-0009-9-Makita'), '2 horas'); await h.click(t('salvar-correcao')); await aviso(h);
    ok(/dá para montar/.test(await h.locator(t('bloco-79401')).innerText()) && await h.locator(`${t('bloco-79401')}.v`).count() === 1, 'a OS fica verde quando dá para montar');
    ok(/qua 30\/12/.test(await h.locator(t('bloco-79401')).innerText()), 'mostra a previsão de saída com a data');
    ok(/antes R\$\s60,00/.test(await h.locator(t('lista-completa')).innerText()), 'mostra o preço que o fornecedor tinha dado antes');
    ok(certo(await admin.from('compras_respostas').select('id').eq('lote_id', lote)).length === 2, 'as duas respostas ficam guardadas');
    await foto(h, 'cotando');
    await h.click(t('liberar-lote')); await aviso(h);
    // Parte 3: a Chavinha só avisa; quem decide é a tela da Gerência.
    const recado = async (l) => certo(await admin.from('chavinha_mensagens').select('texto, tela, resolvido_em').eq('tela', `/gerencia/compras?lote=${l}`));
    let av = await recado(lote); ok(av.length > 0 && av.every((x) => !/R\$|margem/i.test(x.texto)), 'a Chavinha avisa sem valores e aponta para a Gerência', av);
    await m.goto(`${B}/gerencia`); await m.locator(t('aba-compras')).click(); await m.waitForURL(/gerencia\/compras/); await m.waitForSelector(t('aprovacao'));
    ok(/Compras para aprovar \(\d+\)/.test(await m.locator(t('aba-compras')).innerText()), 'a aba mostra quantas esperam');
    await m.goto(`${B}/gerencia/compras?lote=${lote}`); await m.waitForSelector(t('avaliar-79401'));
    const linha = await m.locator(t('avaliar-79401')).innerText(), alto = await m.locator('.av-nums').innerText(), det = await m.locator(`.av-lado ${t('detalhe-os')}`).innerText();
    ok(/43%/.test(linha) && /1 de 1/.test(linha) && /fica completa no prazo/.test(linha), 'margem só das peças: 2 a R$ 40 e 3 a R$ 50, venda R$ 80', linha);
    ok(/R\$\s162,00/.test(alto) && /R\$\s150,00 em peças, R\$\s12,00 em buscas/.test(alto) && /falta a condição de R\$\s150,00/.test(alto) && /38%/.test(await m.locator('.av-visao').innerText()), 'compra com a busca, caixa e margem no alto', alto);
    ok(/Valor da OS R\$\s500,00[\s\S]*Já recebido R\$\s120,00[\s\S]*Falta receber R\$\s380,00/.test(linha), 'saldo da OS na linha', linha);
    // Condição de pagamento: só o gestor preenche; separa hoje de depois.
    await m.locator(`${t('condicoes')} summary`).click(); await m.fill(t('condicao-Makita'), 'Boleto'); await m.fill(t('dias-Makita'), '30'); await m.click(t('salvar-condicao-Makita')); await m.waitForFunction(() => /Vence depois\s*R\$\s150,00/.test(document.querySelector('.av-nums').innerText));
    ok(/Sai do caixa hoje\s*R\$\s12,00/.test(await m.locator('.av-nums').innerText()), 'boleto vence depois; hoje só a busca'); await m.click(t('visao-fornecedor')); const mk = await m.locator(t('fornecedor-Makita')).innerText();
    ok(/3 × INDUZIDO TESTE/.test(mk) && /R\$\s162,00/.test(mk) && /Boleto, vence 27\/01/.test(mk), 'visão por fornecedor', mk); await foto(m, 'por-fornecedor'); await m.click(t('visao-os'));
    ok(/Makita, /.test(det) && /já na sacola/.test(det) && /lucro bruto de R\$\s170,00/.test(det), 'análise peça por peça', det);
    await foto(m, 'aprovar'); await m.setViewportSize({ width: 390, height: 800 }); await foto(m, 'aprovar-celular');
    ok(await m.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'cabe no celular'); await m.setViewportSize({ width: 1126, height: 900 });
    await h.goto(`${B}/gerencia/compras?lote=${lote}`); ok(!await h.locator(t('aprovacao')).count(), 'o PCP não abre a tela da Gerência'); await h.goto(`${B}/pcp/compra?lote=${lote}`);
    // Devolver com motivo, e o Henrique manda de novo.
    await m.locator(t('devolver')).click(); await m.fill('#av-motivo', 'pedir desconto'); await m.click(t('confirmar-devolver')); await m.waitForSelector(t('aprovacao'), { state: 'detached' });
    await h.reload(); ok(/pedir desconto/.test(await h.locator(t('motivo-devolucao')).innerText()), 'devolvida com o motivo para o PCP');
    av = await recado(lote); ok(av.every((x) => x.resolvido_em), 'o aviso se encerra sozinho', av);
    await h.click(t('liberar-lote')); await aviso(h); await m.goto(`${B}/gerencia/compras?lote=${lote}`); await m.waitForSelector(t('aprovacao'));
    ok(!/margem/i.test(await h.locator('main').innerText()), 'o PCP não vê margem');

    // ── parte 2: compra parcial, pedido feito e receber parte ──
    await m.locator(t('aprovar')).click(); await m.waitForSelector(t(`acompanhar-${lote}`)); ok(/falta o Henrique fazer o pedido/.test(await m.locator(t(`acompanhar-${lote}`)).innerText()), 'aprovada: o gestor acompanha na mesma tela');
    await h.goto(`${B}/pcp/compra?lote=${lote}`); await foto(h, 'pedidos'); await h.click(t('pedir-peca-ZT-0009-9-79401')); ok(/Pode separar para a BSH Norte|ZT-0009-9\t3/.test(await h.locator(t('pedir-Makita')).innerText()), 'depois de aprovado, mostra o pedido a fazer');
    await h.click(t('pedido-feito-Makita')); await aviso(h); await h.waitForSelector(t('feito-Makita')); ok(Boolean((await item(1))[0].pedido_em), 'pedido feito fica marcado, com hora');
    const veio = (n) => h.fill(t('veio-ZT-0009-9-79401'), String(n)); await veio(1);
    ok(await h.locator(t('chegou-Makita-com-nota')).isDisabled(), 'faltou: antes de receber, diz o que fazer com o resto'); await foto(h, 'faltou');
    await h.click(t('depois-Makita')); await h.click(t('chegou-Makita-sem-nota')); ok(/continua a caminho/.test(await aviso(h)), 'chegou 1 de 3, o fornecedor manda o resto depois');
    const sit = async () => (await item(1)).map((x) => `${x.situacao}:${Number(x.qtd)}`).join();
    ok(await sit() === 'chegou:1,comprada:2', '1 recebida e 2 continuam compradas', await sit());
    const naSacola = async () => { const x = certo(await admin.from('oficina_pecas').select('guardada, recebida').eq('bling_id', T + 1).single()); return `${Number(x.guardada)}+${x.recebida == null ? 'tudo' : Number(x.recebida)}`; };
    ok(await naSacola() === '2+1', 'a sacola tem 3 de 5', await naSacola());
    const avisos = certo(await admin.from('chavinha_mensagens').select('texto').ilike('texto', `Faltou peça na entrega da Makita, lote ${lote}:%`)); ok(avisos.length > 0, 'a Chavinha avisa o Marcus do que faltou', avisos);
    await h.waitForSelector(t('ja-chegou')); await veio(1);
    // Veio diferente (gestor, 28/12/2026): preço cobrado e peça com defeito.
    await h.fill(t('cobrou-ZT-0009-9-79401'), '55,00'); ok(/o aprovado era R\$\s50,00/.test(await h.locator(t('chegada-Makita')).innerText()), 'mostra a diferença do preço aprovado'); await h.click(t('motivo-defeito-ZT-0009-9-79401')); await foto(h, 'veio-diferente');
    await h.click(t('outro-Makita')); await h.click(t('chegou-Makita-sem-nota')); const lx = Number((await aviso(h)).match(/lote (\d+)/)?.[1]);
    ok(await sit() === 'chegou:1,chegou:1,cotando:1' && lx > lote, 'mais 1 chegou e a última vai para outro fornecedor', await sit());
    const dv = certo(await admin.from('compras_divergencias').select('tipo, qtd, preco_combinado, preco_cobrado').eq('lote_id', lote).order('id')); ok(dv.map((x) => `${x.tipo}:${Number(x.qtd)}`).join() === 'preco:1,defeito:1' && Number(dv[0].preco_cobrado) === 55 && Number((await item(1))[1].preco) === 55, 'guarda o preço cobrado e o defeito', dv);
    ok(certo(await admin.from('chavinha_mensagens').select('id').ilike('texto', `Entrega da Makita, lote ${lote}, diferente do aprovado:%com defeito%`)).length > 0, 'e avisa o Marcus');
    await h.goto(`${B}/pcp/compra?lote=${lote}`); await h.waitForSelector(t('diferente')); await foto(h, 'diferente'); await h.click(t('devolvida-ZT-0009-9')); await aviso(h); await h.locator(t('diferente'), { hasText: 'devolvida' }).waitFor(); ok(await h.locator(t('devolvida-ZT-0009-9')).count() === 0, 'a peça com defeito fica na lista até ser devolvida');
    await h.goto(`${B}/pcp/compra?lote=${lx}`); await h.waitForSelector(t('peca-ZT-0009-9-79401')); 
    ok(await h.locator(t('retorno-Makita')).count() === 0, 'a Makita não é consultada de novo');
    // Dois fornecedores para a mesma peça: OS 2 pede 2 escovas, a Gama tem 1.
    const j = (await item(1)).at(-1); certo(await admin.from('compras_itens').update({ qtd: 3 }).eq('id', j.id)); certo(await admin.from('os_bling_itens').update({ quantidade: 7 }).eq('os_bling_id', T + 1).eq('tipo', 'peca')); await h.reload();
    for (const f of ['Gama', 'ATD']) { if (await h.locator(t(`retorno-${f}`)).count()) continue; if (await h.locator(t(`mais-${f}`)).count()) await h.click(t(`mais-${f}`)); await h.locator(`${t('peca-ZT-0009-9-79401')} ${t(`perguntar-ZT-0009-9-${f}`)}`).click(); await h.waitForSelector(t(`retorno-${f}`)); }
    await responder('Gama', 'ZT-0009-9 tenho 1, R$ 40,00 2 horas'); await responder('ATD', 'ZT-0009-9 tenho 1, R$ 45,00 2 horas');
    for (const f of ['Gama', 'ATD']) await h.locator(t(`oferta-ZT-0009-9-${f}`), { hasText: '1 de 3 daqui' }).waitFor(); const tl = await h.locator(t('peca-ZT-0009-9-79401')).innerText(); if (!/falta 1|esperando|perguntar|ninguém tem/.test(tl)) ok(false, 'diz o que falta', tl); ok(true, 'mostra 1 na Gama, 1 na ATD e 1 que falta'); await foto(h, 'dividida');
    // Frete real por fornecedor: muda o total e fica guardado no lote.
    ok(/R\$\s52,00/.test(await h.locator(t('total-Gama')).innerText()), 'total da Gama: R$ 40 mais a busca de R$ 12', await h.locator(t('total-Gama')).innerText());
    await h.fill(t('busca-Gama'), '20,5'); await h.locator(t('busca-Gama')).press('Enter'); await aviso(h); await h.locator(t('total-Gama'), { hasText: '60,50' }).waitFor();
    ok(/R\$\s117,50/.test(await h.locator('.of-total').innerText()), 'o total soma peças e as duas buscas', await h.locator('.of-total').innerText());
    ok(certo(await admin.from('compras_lotes').select('fretes').eq('id', lx).single()).fretes.Gama === 20.5, 'o valor real da busca fica no lote');
    await h.click(t('liberar-lote')); await aviso(h);
    const lz = (await item(1)).filter((x) => ['marcus', 'cotando'].includes(x.situacao)).map((x) => `${x.situacao}:${x.fornecedor}:${Number(x.qtd)}:${x.preco}`).sort().join();
    ok(lz === 'cotando:null:1:null,marcus:ATD:1:45,marcus:Gama:1:40', 'cada parte com o seu fornecedor, quantidade e preço; a que sobra vai para o próximo lote', lz);
    const prox = (await item(1)).find((x) => x.situacao === 'cotando').lote_id, qs = certo(await admin.from('compras_cotacoes').select('fornecedor, nao_tem').eq('lote_id', prox));
    ok(qs.filter((x) => ['Gama', 'ATD'].includes(x.fornecedor)).every((x) => x.nao_tem), 'quem já vendeu tudo o que tinha não conta de novo', qs);
    // Aprovar só uma parte: a outra guarda o preço e só volta quando a OS puder ficar completa.
    const lp = Number(new URL(h.url()).searchParams.get('lote')); await m.goto(`${B}/gerencia/compras?lote=${lp}`); await m.waitForSelector(t('avaliar-79401'));
    ok(/vai faltar|fica pendente/.test(await m.locator(t('avaliar-79401')).innerText()) && await m.locator(t('aprovar')).isDisabled(), 'OS que não completa vem desmarcada');
    await foto(m, 'incompleta'); await m.locator(`.av-lado ${t('peca-ZT-0009-9-Gama')}`).check(); await m.click(t('aprovar')); await m.waitForSelector(t(`acompanhar-${lp}`));
    const rec = (await item(1)).filter((x) => x.recusada_em); ok(rec.length === 1 && rec[0].situacao === 'cotando' && Number(rec[0].qtd) === 1, 'a não aprovada volta para a lista, marcada', rec);
    const guardou = certo(await admin.from('compras_cotacoes').select('preco').eq('lote_id', rec[0].lote_id).eq('fornecedor', 'ATD')); ok(Number(guardou[0]?.preco) === 45, 'e guarda o preço', guardou);
    await h.goto(`${B}/pcp/compra?lote=${rec[0].lote_id}`); await h.click(t('liberar-lote')); const nega = await aviso(h); ok(/ainda não fica completa/.test(nega), 'não volta para o gestor enquanto a OS não completa', nega);
    // Custo da busca: só o gestor muda, na Gerência.
    await m.locator(`${t('frete')} summary`).click(); await m.fill('#av-frete', '18,50'); await m.click(t('salvar-frete')); await m.waitForSelector('text=18,50'); ok(Number(certo(await admin.from('parametros_loja').select('valor').eq('chave', 'compras').single()).valor.frete) === 18.5, 'o gestor muda o custo da busca');
    certo(await admin.from('parametros_loja').update({ valor: { frete: 12 } }).eq('chave', 'compras'));
    await h.setViewportSize({ width: 390, height: 800 }); await foto(h, 'celular'); ok(await h.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'a tabela cabe no celular');
    ok(!erros.length, 'sem erro de tela', erros);
  } catch (e) { ok(false, `parou: ${e.message}`); }
  await nav.close(); await usarPlanilha(true); await limpar(); await admin.from('fornecedores').update({ condicao: null, prazo_dias: null }).neq('nome', '');
  console.log(falhas ? `\n${falhas} falha(s)` : '\nTudo certo'); process.exit(falhas ? 1 : 0);
})();
