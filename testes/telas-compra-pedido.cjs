/* eslint-disable @typescript-eslint/no-require-imports */
// Pedido da compra aprovada pelo Kommo e preço que muda na hora de pedir (gestor, 28/12/2026). Dados FICTÍCIOS (OS 7942xx), banco
// local e Kommo simulado aqui dentro: nada sai da máquina. Sobe o próprio servidor (precisa do build pronto e do Bling simulado).
// Uso: node --env-file=.env.local testes/telas-compra-pedido.cjs [pasta-prints]
// O envio ao fornecedor está LIGADO: o Kommo daqui é sempre o simulado. ENVIO_LIGADO=0 confere um build local com PEDIDO_EM_TESTE = true.
const { chromium } = require('playwright'), http = require('http'), { spawn } = require('child_process'), { createClient } = require('@supabase/supabase-js');
const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
if (!/^https?:\/\/(127\.0\.0\.1|localhost)/.test(process.env.NEXT_PUBLIC_SUPABASE_URL)) { console.error('Recusado: só no banco local.'); process.exit(2); }
const PORTA = 3117, B = `http://127.0.0.1:${PORTA}`, prints = process.argv[2], T = 794200, RELOGIO = '2026-12-28T08:30:00-04:00', LIGADO = process.env.ENVIO_LIGADO !== '0', GAMA = 12943396;
const t = (x) => `[data-teste="${x}"]`, dorme = (ms) => new Promise((r) => setTimeout(r, ms));
let falhas = 0;
const ok = (c, m, x) => { console.log((c ? 'OK    ' : 'FALHA ') + m + (c || x === undefined ? '' : ` → ${JSON.stringify(x)}`)); if (!c) falhas++; };
const certo = (r) => { if (r.error) throw new Error(JSON.stringify(r.error)); return r.data; };
(async () => {
  const limpar = async () => {
    const l = [...new Set(certo(await admin.from('compras_itens').select('lote_id').gte('bling_id', T).lte('bling_id', T + 9)).map((x) => x.lote_id))];
    certo(await admin.from('compras_itens').delete().gte('bling_id', T).lte('bling_id', T + 9)); if (l.length) certo(await admin.from('compras_lotes').delete().in('id', l));
    certo(await admin.from('os_bling').delete().gte('bling_id', T).lte('bling_id', T + 9));
  };
  await limpar();
  const pecas = [['ZT-0201-1', 'ZT02011', 'ROTOR TESTE', 50], ['ZT-0202-2', 'ZT02022', 'ESCOVA TESTE', 20]];
  certo(await admin.from('os_bling').insert({ bling_id: T + 1, numero: '79421', situacao_nome: 'Aprovada', situacao_id: 9002, data: '2026-12-28', data_prevista: '2026-12-30', total: 400, equipamento: 'ESMERILHADEIRA 9557HN 220V MAKITA', problema: 'Não liga', bruto: {}, origem: 'importacao' }));
  certo(await admin.from('os_bling_itens').insert(pecas.map((p, i) => ({ os_bling_id: T + 1, tipo: 'peca', ordem: i + 1, codigo: p[0], nome: p[2], quantidade: 1, valor_unitario: 100 }))));
  const lote = certo(await admin.from('compras_lotes').insert({ urgente: false, situacao: 'comprado' }).select('id').single()).id, agora = new Date(Date.parse(RELOGIO)).toISOString();
  certo(await admin.from('compras_itens').insert(pecas.map((p) => ({ lote_id: lote, bling_id: T + 1, chave: p[1], codigo: p[0], nome: p[2], marca: 'Makita', qtd: 1, situacao: 'comprada', fornecedor: 'Gama', preco: p[3], prazo: '2 horas', decidido_em: agora }))));
  certo(await admin.from('compras_cotacoes').upsert(pecas.flatMap((p) => [['Gama', p[3]], ['ATD', p[3] + 5]].map(([f, preco]) => ({ lote_id: lote, grupo: p[1], fornecedor: f, marcado: true, enviado_em: agora, respondido_em: agora, preco, prazo: '2 horas' }))), { onConflict: 'lote_id,grupo,fornecedor' }));
  const itens = async () => certo(await admin.from('compras_itens').select('codigo, lote_id, situacao, preco, pedido_em').eq('bling_id', T + 1).order('codigo'));

  const saiu = [], contatos = []; let campos = [], recusa = false, falas = [], entrega = 'delivered';
  const json = (res, s, j) => { res.writeHead(s, { 'content-type': 'application/json' }); res.end(JSON.stringify(j)); };
  const kommo = http.createServer((req, res) => { let c = ''; req.on('data', (d) => { c += d; }); req.on('end', () => {
    const u = decodeURIComponent(req.url);
    // Conversa 81: a que o fornecedor responde. 82: mais recente, número errado.
    if (/\/talks\/81\/send_message/.test(u)) { if (recusa) return json(res, 422, {}); const { text } = JSON.parse(c), id = `s${saiu.length}`; if (entrega !== 'error') saiu.push(text); falas = [...falas, { id, type: 'outgoing', message_type: 'text', text, created_at: Math.floor(Date.parse(RELOGIO) / 1000), delivery_status: entrega }]; return json(res, 200, { id }); }
    if (/\/talks\/82\//.test(u)) { if (req.method === 'POST') saiu.push('NUMERO ERRADO'); return json(res, 200, { _embedded: { messages: [] } }); }
    if (/\/talks\/81\/messages/.test(u)) return json(res, 200, { _embedded: { messages: [{ id: 'dele', type: 'incoming', message_type: 'text', text: 'oi', created_at: 1000 }, ...falas] } });
    if (/\/talks\?/.test(u)) { contatos.push(Number(/contact_id\]\[\]=(\d+)/.exec(u)?.[1])); return json(res, 200, { _embedded: { talks: [{ talk_id: 81, contact_id: contatos.at(-1), entity_type: 'lead', entity_id: 9, updated_at: 1, status: 'in_work' }, { talk_id: 82, contact_id: contatos.at(-1), entity_type: 'lead', entity_id: 9, updated_at: 2, status: 'in_work' }] } }); }
    if (/salesbot\/run/.test(u)) { saiu.push('PELO ROBO'); return json(res, 202, {}); }
    if (req.method === 'PATCH') { campos = JSON.parse(c).custom_fields_values; return json(res, 200, {}); }
    json(res, 200, { id: 9, custom_fields_values: campos });
  }); }).listen(3119, '127.0.0.1');
  const srv = spawn('node', ['node_modules/next/dist/bin/next', 'start', '-p', String(PORTA)], { env: { ...process.env, RELOGIO, KOMMO_TOKEN: 'token-teste', KOMMO_API_SIMULADO_LOCAL: 'http://127.0.0.1:3119', NODE_OPTIONS: '--require ./testes/relogio.cjs' }, stdio: ['ignore', 'ignore', 'inherit'] });
  for (let i = 0; i < 40 && !(await fetch(B + '/login').then((r) => r.ok, () => false)); i++) await dorme(500);
  const nav = await chromium.launch(), erros = [];
  try {
    const entrar = async (email, senha) => { const p = await (await nav.newContext({ viewport: { width: 1126, height: 900 }, deviceScaleFactor: 2 })).newPage(); p.setDefaultTimeout(12000); p.on('pageerror', (e) => erros.push(e.message)); await p.goto(B + '/login'); await p.fill('#email', email); await p.fill('#senha', senha); await p.click('button[type=submit]'); await p.waitForURL(B + '/'); return p; };
    const aviso = async (p) => { const a = p.locator(t('of-aviso')); await a.waitFor(); const x = await a.innerText(); await a.click(); return x; };
    const h = await entrar('henrique.pcp@exemplo.com', 'Pcp-12345'), m = await entrar('marcus.teste@exemplo.com', 'Gestor-12345');
    const abrir = async (p, l = lote) => { await p.goto(`${B}/pcp/compra?lote=${l}`); await p.click(t('pedir-todos')); await p.waitForSelector(t('pedir-Gama')); };
    await abrir(h);
    if (!LIGADO) {
      ok(!await h.locator(t('compra-kommo-Gama')).count(), 'desligado: o PCP não tem o botão do Kommo');
      await abrir(m); await m.click(t('compra-kommo-Gama')); ok(/O fornecedor não recebeu nada/.test(await aviso(m)) && contatos.length === 1 && contatos[0] !== GAMA, 'em teste, vai só para o celular do gestor', contatos);
      ok(/separar para a BSH Norte/.test(saiu[0]) && (await itens()).every((i) => !i.pedido_em), 'e não marca o pedido', saiu);
    }
    // Um sobe, o outro desce.
    await h.click(`${t('mudou-Gama')} summary`); await h.fill(t('novo-preco-ZT-0202-2'), '18,00'); ok(/Gravar o preço novo/.test(await h.locator(t('preco-mudou-Gama')).innerText()), 'mais barato: só grava');
    await h.fill(t('novo-preco-ZT-0201-1'), '58,00'); ok(/Mandar para o Marcus aprovar/.test(await h.locator(t('preco-mudou-Gama')).innerText()), 'mais caro: vai para o Marcus'); if (prints) await h.screenshot({ path: `${prints}/preco-mudou.png` });
    await h.click(t('preco-mudou-Gama')); const lx = Number((await aviso(h)).match(/lote (\d+)/)?.[1]), i1 = await itens();
    ok(lx > lote && i1.map((i) => `${i.lote_id === lx ? 'novo' : 'mesmo'}:${i.situacao}:${Number(i.preco)}`).join() === 'novo:marcus:58,mesmo:comprada:18', 'a que subiu volta para aprovar; a que desceu continua', i1);
    ok(Number(certo(await admin.from('compras_lotes').select('fretes').eq('id', lx).single()).fretes.Gama) === 0, 'a busca na Gama não conta duas vezes');
    const av = certo(await admin.from('chavinha_mensagens').select('texto').eq('tela', `/gerencia/compras?lote=${lx}`)); ok(av.length > 0 && av.every((x) => !/R\$/.test(x.texto)), 'a Chavinha avisa o gestor, sem valores', av);
    await m.goto(`${B}/gerencia/compras?lote=${lx}`); const pq = await m.locator(t('porque-voltou')).innerText(); ok(/ROTOR TESTE, de R\$\s50,00 para R\$\s58,00/.test(pq), 'a Gerência diz por que voltou', pq); if (prints) await m.screenshot({ path: `${prints}/voltou-para-aprovar.png` });
    await m.click(t('aprovar')); await m.waitForSelector(t(`acompanhar-${lx}`)); await abrir(h, lx); ok(/58,00/.test(await h.locator('.of-pre').innerText()), 'aprovado de novo, o pedido sai com o preço novo');
    if (LIGADO) {
      recusa = true; await h.click(t('compra-kommo-Gama')); ok(/não saiu/.test(await aviso(h)) && !(await itens())[0].pedido_em, 'o Kommo recusou: não marca');
      recusa = false; await h.click(t('compra-kommo-Gama')); ok(/mandado para a Gama/.test(await aviso(h)) && Boolean((await itens())[0].pedido_em) && saiu.length === 1 && contatos.at(-1) === GAMA, 'mandou uma vez, para a Gama, e marcou', { saiu, contatos });
    } else ok(saiu.length === 1, 'nada mais foi mandado', saiu);
    if (LIGADO) {
      // Pedido de preço: o texto aprovado sai igual ao da tela, uma vez, só com o toque.
      const l2 = certo(await admin.from('compras_lotes').insert({ urgente: false, situacao: 'cotando' }).select('id').single()).id, antes = saiu.length;
      certo(await admin.from('compras_itens').insert({ lote_id: l2, bling_id: T + 1, chave: 'ZT02033', codigo: 'ZT-0203-3', nome: 'CABO TESTE', marca: 'Makita', qtd: 2, situacao: 'cotando' }));
      certo(await admin.from('os_bling_itens').insert({ os_bling_id: T + 1, tipo: 'peca', ordem: 3, codigo: 'ZT-0203-3', nome: 'CABO TESTE', quantidade: 2, valor_unitario: 30 }));
      certo(await admin.from('compras_cotacoes').upsert({ lote_id: l2, grupo: 'ZT02033', fornecedor: 'Gama', marcado: true }, { onConflict: 'lote_id,grupo,fornecedor' }));
      const cot = async () => certo(await admin.from('compras_cotacoes').select('enviado_em, qtd_pedida').eq('lote_id', l2).eq('fornecedor', 'Gama').single());
      await h.goto(`${B}/pcp/compra?lote=${l2}`);
      const xavier = async () => (await admin.from('compras_cotacoes').select('marcado').eq('lote_id', l2).eq('fornecedor', 'Xavier').maybeSingle()).data?.marcado;
      await h.click(t('mais-Xavier')); await h.click(t('marcar-tudo-Xavier')); await h.waitForSelector(t('desmarcar-tudo-Xavier')); ok(await xavier() === true && !await h.locator(t('marcar-tudo-Xavier')).count(), 'marcar tudo num fornecedor'); if (prints) await h.screenshot({ path: `${prints}/marcar-tudo.png` });
      await h.click(t('desmarcar-tudo-Xavier')); await h.waitForSelector(t('pedir-preco-Xavier'), { state: 'detached' }); ok(await xavier() === false, 'desmarcar tudo');
      await h.click(`${t('pedir-preco-Gama')} button`); const visto = await h.locator('.of-pre').innerText(); if (prints) await h.screenshot({ path: `${prints}/preco-kommo.png` });
      ok(/^(Bom dia! )?Bia, preciso das peças abaixo:\nZT-0203-3, 2 un\.$/.test(visto), 'pedido de preço: o texto aprovado', visto);
      ok(saiu.length === antes, 'abrir a prévia não manda nada');
      // Já pediram por fora, pelo WhatsApp da loja: avisa e não repete sem querer.
      falas = [{ id: 'f1', type: 'outgoing', message_type: 'text', text: 'Bia, tem ZT-0203-3?', created_at: Math.floor(Date.parse(RELOGIO) / 1000) - 3600 }];
      await h.click(t('kommo-Gama')); ok(/Não mandei: ZT-0203-3 já foi pedida/.test(await aviso(h)) && saiu.length === antes && !(await cot()).enviado_em, 'já pedida por fora: não manda de novo sozinho');
      await h.reload(); await h.click(`${t('pedir-preco-Gama')} button`); await h.waitForSelector(t('ja-pedido-Gama')); ok(/Mandar de novo/.test(await h.locator(t('kommo-Gama')).innerText()), 'ao abrir, avisa e o botão diz "Mandar de novo"', await h.locator(t('ja-pedido-Gama')).innerText()); if (prints) await h.screenshot({ path: `${prints}/ja-pedido.png` });
      falas = []; await h.reload(); await h.click(`${t('pedir-preco-Gama')} button`); await h.waitForSelector('.of-pre');
      recusa = true; await h.click(t('kommo-Gama')); ok(/não saiu/.test(await aviso(h)) && !(await cot()).enviado_em, 'preço: o Kommo recusou, não marca');
      recusa = false; entrega = 'error'; await h.click(t('kommo-Gama')); ok(/não chegou ao WhatsApp/.test(await aviso(h)) && !(await cot()).enviado_em && saiu.length === antes, 'preço: não foi entregue, avisa e não marca');
      // Marcado como enviado antes desta correção: o retorno mostra que não chegou e libera.
      certo(await admin.from('compras_cotacoes').update({ enviado_em: agora }).eq('lote_id', l2).eq('fornecedor', 'Gama'));
      await h.reload(); await h.locator(t('retorno-Gama')).first().click(); ok(/não chegou à Gama[\s\S]*ZT-0203-3/.test(await h.locator(t('nao-chegou')).innerText()), 'retorno: diz que o pedido não chegou'); if (prints) await h.screenshot({ path: `${prints}/nao-chegou.png` });
      await h.click(t('liberar-nao-chegou')); ok(/mandar de novo/.test(await aviso(h)) && !(await cot()).enviado_em && saiu.length === antes, 'libera para mandar de novo, sem mandar nada');
      entrega = 'delivered'; await h.click(`${t('pedir-preco-Gama')} button`); await h.waitForSelector('.of-pre'); ok(!await h.locator(t('ja-pedido-Gama')).count(), 'o que não chegou não conta como já pedido');
      await h.click(t('kommo-Gama')); ok(/mandado para a Gama/.test(await aviso(h)) && Boolean((await cot()).enviado_em) && Number((await cot()).qtd_pedida) === 2, 'preço: mandou e marcou');
      ok(saiu.length === antes + 1 && saiu.at(-1) === visto && contatos.at(-1) === GAMA, 'preço: saiu uma vez, para a Gama, igual ao que a tela mostrou', saiu);
      await h.reload(); ok(await h.locator(t('kommo-Gama')).count() === 0, 'já enviado: o botão some');
    }
    ok(!erros.length, 'sem erro de tela', erros);
  } catch (e) { ok(false, `parou: ${e.message}`); } finally { await nav.close(); srv.kill(); kommo.close(); await limpar(); }
  console.log(falhas ? `\n${falhas} falha(s)` : '\nTudo certo'); process.exit(falhas ? 1 : 0);
})();
