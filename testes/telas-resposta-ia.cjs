/* eslint-disable @typescript-eslint/no-require-imports */
// A IA lê a resposta do fornecedor (gestor, 28/12/2026). Dados FICTÍCIOS (OS 7941xx), banco local, IA e Kommo simulados aqui dentro:
// nada sai da máquina e nada custa. Sobe o próprio servidor (precisa do build pronto e do Bling simulado).
// Uso: node --env-file=.env.local testes/telas-resposta-ia.cjs [pasta-prints]
const { chromium } = require('playwright'), http = require('http'), { spawn } = require('child_process'), { createClient } = require('@supabase/supabase-js');
const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
if (!/^https?:\/\/(127\.0\.0\.1|localhost)/.test(process.env.NEXT_PUBLIC_SUPABASE_URL)) { console.error('Recusado: só no banco local.'); process.exit(2); }
const PORTA = 3107, B = `http://127.0.0.1:${PORTA}`, prints = process.argv[2], T = 794100, RELOGIO = '2026-12-28T08:30:00-04:00', AGORA = Date.parse(RELOGIO);
const t = (x) => `[data-teste="${x}"]`, dorme = (ms) => new Promise((r) => setTimeout(r, ms));
let falhas = 0;
const ok = (c, m, x) => { console.log((c ? 'OK    ' : 'FALHA ') + m + (c || x === undefined ? '' : ` → ${JSON.stringify(x)}`)); if (!c) falhas++; };
const certo = (r) => { if (r.error) throw new Error(JSON.stringify(r.error)); return r.data; };
(async () => {
  const limpar = async () => {
    const l = [...new Set(certo(await admin.from('compras_itens').select('lote_id').gte('bling_id', T).lte('bling_id', T + 9)).map((x) => x.lote_id))];
    certo(await admin.from('compras_itens').delete().gte('bling_id', T).lte('bling_id', T + 9)); if (l.length) certo(await admin.from('compras_lotes').delete().in('id', l));
    certo(await admin.from('os_bling').delete().gte('bling_id', T).lte('bling_id', T + 9)); certo(await admin.from('ia_chamadas').delete().eq('tokens_entrada', 7001)); certo(await admin.from('ia_chamadas').delete().eq('modelo', 'gpt-transcribe'));
  };
  await limpar();
  const pecas = [['ZT-0101-1', 'ZT01011', 'ROTOR TESTE'], ['ZT-0102-2', 'ZT01022', 'ESCOVA TESTE'], ['ZT-0103-3', 'ZT01033', 'CABO TESTE']];
  certo(await admin.from('os_bling').insert({ bling_id: T + 1, numero: '79411', situacao_nome: 'Aprovada', situacao_id: 9002, data: '2026-12-28', data_prevista: '2026-12-30', total: 987, equipamento: 'ESMERILHADEIRA 9557HN 220V MAKITA', problema: 'Não liga', bruto: {}, origem: 'importacao' }));
  certo(await admin.from('os_bling_itens').insert(pecas.map((p, i) => ({ os_bling_id: T + 1, tipo: 'peca', ordem: i + 1, codigo: p[0], nome: p[2], quantidade: 1, valor_unitario: 80 }))));
  certo(await admin.from('oficina_pecas').upsert(pecas.map((p) => ({ bling_id: T + 1, chave: p[1], situacao: 'falta' })), { onConflict: 'bling_id,chave' }));
  const lote = certo(await admin.from('compras_lotes').insert({ urgente: false }).select('id').single()).id;
  certo(await admin.from('compras_itens').insert(pecas.map((p) => ({ lote_id: lote, bling_id: T + 1, chave: p[1], codigo: p[0], nome: p[2], marca: 'Makita', qtd: 1, situacao: 'cotando' }))));
  // O pedido foi feito às 8h05: a mensagem das 7h50 é de outro assunto.
  certo(await admin.from('compras_cotacoes').upsert(pecas.map((p) => ({ lote_id: lote, grupo: p[1], fornecedor: 'Gama', marcado: true, enviado_em: new Date(AGORA - 25 * 60e3).toISOString() })), { onConflict: 'lote_id,grupo,fornecedor' }));

  const pediram = [], mandou = []; let cai = false, comAudio = false; const ouvidas = [], baixou = [];
  const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  const json = (res, s, j) => { res.writeHead(s, { 'content-type': 'application/json' }); res.end(JSON.stringify(j)); };
  const ia = http.createServer((req, res) => { let c = ''; req.on('data', (d) => { c += d; }); req.on('end', async () => {
    const j = JSON.parse(c); pediram.push(JSON.stringify(j.messages)); await dorme(500); if (cai) return json(res, 500, {});
    const r = { pecas: [{ n: 1, tem: true, preco: 52.9, qtd: null, prazo: '2 horas', duvida: null }, { n: 2, tem: true, preco: 18, qtd: null, prazo: '24 horas', duvida: 'ofereceu a escova paralela' }, { n: 3, tem: false }] };
    if (/"type":"image"/.test(c)) r.pecas = [{ n: 1, tem: true, preco: 61.4, prazo: null, origem: 'Foto 1', duvida: null }, { n: 2, tem: true, preco: 22, prazo: null, origem: 'Áudio 1', duvida: 'só por encomenda' }, { n: 3, tem: false, origem: 'Foto 2' }];
    json(res, 200, { id: 'x', type: 'message', role: 'assistant', model: j.model, stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(r) }], usage: { input_tokens: 7001, output_tokens: 90 } });
  }); }).listen(3108, '127.0.0.1');
  const voz = http.createServer((req, res) => { const b = []; req.on('data', (d) => b.push(d)); req.on('end', () => { ouvidas.push(Buffer.concat(b).toString('latin1')); json(res, 200, { text: 'a escova sai vinte e dois, mas só por encomenda', usage: { type: 'duration', seconds: 6 } }); }); }).listen(3110, '127.0.0.1');
  const fala = (id, type, texto, min, x = {}) => ({ id, type, message_type: 'text', text: texto, created_at: Math.floor(AGORA / 1000) - min * 60, ...x });
  const kommo = http.createServer((req, res) => {
    if (req.method !== 'GET') mandou.push(req.url);
    if (/^\/anexo\//.test(req.url)) { baixou.push(req.url); res.writeHead(200); return res.end(/foto/.test(req.url) ? PNG : Buffer.from('OggS-audio-de-teste')); }
    if (/\/talks\/81\/messages/.test(req.url)) return json(res, 200, { _embedded: { messages: [...(comAudio ? [fala('k6', 'incoming', '', 4, { message_type: 'voice', attachment: { link: 'https://drive-g.kommo.com/download/voz.ogg', file_name: 'voz.ogg' } }), fala('k5', 'incoming', '*Fulana:*\n', 5, { message_type: 'picture', attachment: { link: 'https://drive-g.kommo.com/download/foto.png', file_name: 'foto.png' } })] : []), fala('k4', 'incoming', '', 6, { message_type: 'video' }), fala('k3', 'incoming', 'o rotor tenho sim, 52,90 chega hj\na escova só a paralela por 18 amanhã cedo, cabo acabou', 10), fala('k2', 'outgoing', 'Preciso das peças abaixo', 25), fala('k1', 'incoming', 'boleto de novembro 999,00', 40)] } });
    if (/\/talks\?/.test(req.url)) return json(res, 200, { _embedded: { talks: [{ talk_id: 81, contact_id: 12943396, entity_type: 'lead', entity_id: 1, updated_at: 1 }, { talk_id: 82, contact_id: 503, updated_at: 2 }] } });
    json(res, 404, {});
  }).listen(3109, '127.0.0.1');
  const srv = spawn('node', ['node_modules/next/dist/bin/next', 'start', '-p', String(PORTA)], { env: { ...process.env, RELOGIO, ANTHROPIC_API_KEY: 'chave-de-teste', ANTHROPIC_BASE_URL: 'http://127.0.0.1:3108', OPENAI_API_KEY: 'chave-de-teste', OPENAI_BASE_URL: 'http://127.0.0.1:3110/v1', KOMMO_TOKEN: 'token-teste', KOMMO_API_SIMULADO_LOCAL: 'http://127.0.0.1:3109', NODE_OPTIONS: '--require ./testes/relogio.cjs' }, stdio: ['ignore', 'ignore', 'inherit'] });
  for (let i = 0; i < 40 && !(await fetch(B + '/login').then((r) => r.ok, () => false)); i++) await dorme(500);
  const nav = await chromium.launch(), erros = [];
  try {
    const p = await (await nav.newContext({ viewport: { width: 1126, height: 900 }, deviceScaleFactor: 2 })).newPage(); p.setDefaultTimeout(12000); p.on('pageerror', (e) => erros.push(e.message));
    await p.goto(B + '/login'); await p.fill('#email', 'henrique.pcp@exemplo.com'); await p.fill('#senha', 'Pcp-12345'); await p.click('button[type=submit]'); await p.waitForURL(B + '/');
    const abrir = async () => { await p.goto(`${B}/pcp/compra?lote=${lote}`); await p.locator(t('retorno-Gama')).first().click(); await p.waitForSelector(t('colar')); };
    const aviso = async () => { const a = p.locator(t('of-aviso')); await a.waitFor(); const x = await a.innerText(); await a.click(); return x; };

    // Colar de verdade, com Ctrl+V (gestor, 28/12/2026: "não está permitindo colar").
    await p.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: B }); const caixa = () => p.inputValue(t('colar'));
    const copiar = (txt) => p.evaluate((x) => navigator.clipboard.writeText(x), txt), foto = () => p.evaluate(async () => { const c = document.createElement('canvas'); c.width = 60; c.height = 20; await navigator.clipboard.write([new ClipboardItem({ 'image/png': await new Promise((r) => c.toBlob(r)) })]); });
    await abrir(); await p.waitForFunction(() => /52,90/.test(document.querySelector('[data-teste=colar]').value));
    await p.fill(t('colar'), ''); await copiar('ZT-0101-1 R$ 50,00'); await p.click(t('colar')); await p.keyboard.press('Control+V'); ok(await caixa() === 'ZT-0101-1 R$ 50,00', 'cola com o cursor no campo', await caixa());
    await p.fill(t('colar'), ''); await p.locator('.of-janela h2').click(); await p.keyboard.press('Control+V'); ok(await caixa() === 'ZT-0101-1 R$ 50,00', 'cola em qualquer lugar da janela, sem clicar no campo', await caixa());
    await foto(); await p.keyboard.press('Control+V'); await p.waitForSelector(t('anexo-Foto 1')); ok(await caixa() === 'ZT-0101-1 R$ 50,00', 'colar uma foto põe a foto na janela e não mexe no texto');
    await p.locator(`${t('anexo-Foto 1')} button`).first().click(); ok(!await p.locator(t('anexo-Foto 1')).count(), 'dá para tirar a foto');
    ok(await p.inputValue(t('prazo-ZT-0101-1')) === '2 horas', 'fornecedor de Manaus já vem com 2 horas');
    await abrir(); await p.waitForFunction(() => /52,90/.test(document.querySelector('[data-teste=colar]').value));
    const veio = await p.inputValue(t('colar')); ok(!/boleto/.test(veio) && !/Preciso/.test(veio), 'traz do Kommo só o que o fornecedor escreveu depois do pedido', veio);
    ok(/Há mais 1 mensagem que eu não leio/.test(await p.locator(t('nota-kommo')).innerText()), 'avisa do vídeo que não é lido');
    await p.click(t('ler-resposta')); await p.waitForSelector('text=A IA está lendo'); ok(/Li 3 de 3 peças, 1 com dúvida/.test(await aviso()), 'a IA lê o texto sem código');
    ok(await p.inputValue(t('preco-ZT-0101-1')) === '52,90' && await p.isChecked(t('nao-ZT-0103-3')), 'preenche preço e não tem');
    ok(/paralela/.test(await p.locator(t('duvida-ZT-0102-2')).innerText()) && await p.locator(t('salvar-retorno')).isDisabled(), 'com dúvida, não salva antes de conferir');
    if (prints) await p.screenshot({ path: `${prints}/resposta-ia.png` });
    await p.locator(`${t('duvida-ZT-0102-2')} button`).click(); await p.click(t('salvar-retorno')); await aviso();
    const c = certo(await admin.from('compras_cotacoes').select('grupo, preco, nao_tem, prazo').eq('lote_id', lote).eq('fornecedor', 'Gama').order('grupo')); ok(c.map((x) => (x.nao_tem ? 'nao' : Number(x.preco))).join() === '52.9,18,nao', 'conferido, fica salvo', c);
    ok(pediram.length === 1 && /ZT-0101-1/.test(pediram[0]) && !/79411|987|ESMERILHADEIRA|cliente/i.test(pediram[0]), 'para a IA não vão OS, máquina, cliente nem valor da OS', pediram[0]);

    certo(await admin.from('compras_cotacoes').update({ respondido_em: null, preco: null, nao_tem: false, prazo: null, qtd_tem: null, escolhido: false }).eq('lote_id', lote).eq('fornecedor', 'Gama'));
    await abrir(); await p.fill(t('colar'), 'ZT-0101-1 R$ 50,00 2 horas\nZT-0102-2 R$ 17,00 2 horas\nZT-0103-3 R$ 9,00 2 horas'); await p.click(t('ler-resposta')); ok(/Li 3 de 3/.test(await aviso()) && pediram.length === 1, 'texto com código e preço não gasta IA');
    // Fotos e áudios (gestor, 28/12/2026: "preciso que ele aceite fotos e transforme em texto").
    comAudio = true; await p.route('https://drive-g.kommo.com/**', (x) => x.fulfill({ status: 200, contentType: 'image/png', body: PNG }));
    await abrir(); await p.waitForSelector(t('anexo-Áudio 1')); ok(await p.locator(t('anexo-Foto 1')).count() === 1, 'a foto com assinatura e o áudio do Kommo já vêm na janela');
    await p.locator('.of-janela h2').click(); await foto(); await p.keyboard.press('Control+V'); await p.waitForSelector(t('anexo-Foto 2')); const n = pediram.length;
    await p.fill(t('colar'), ''); await p.click(t('ler-resposta')); const a1 = await aviso(); ok(/Li 3 de 3 peças, 1 com dúvida/.test(a1), 'lê foto e áudio, sem nenhum texto', a1);
    const env = JSON.parse(pediram[n])[0].content; ok(env.filter((x) => x.type === 'image').length === 2 && env[0].text === 'Foto 1:' && env[2].text === 'Foto 2:' && /\[Áudio 1\]\na escova sai vinte e dois/.test(env.at(-1).text), 'vão as duas fotos, com nome, e o áudio já em texto', env.map((x) => x.text));
    ok(baixou.join() === '/anexo/download/foto.png,/anexo/download/voz.ogg' || baixou.length === 2, 'baixa cada arquivo uma vez', baixou); ok(!/79411|987|ESMERILHADEIRA/.test(pediram[n] + ouvidas.join()) && /gpt-transcribe/.test(ouvidas[0]), 'nem no áudio vão OS, máquina ou valor da OS');
    ok(/vinte e dois/.test(await p.locator(t('ouvido-Áudio 1')).innerText()), 'mostra o que ouviu');
    ok(await p.inputValue(t('preco-ZT-0101-1')) === '61,40' && await p.inputValue(t('prazo-ZT-0101-1')) === '2 horas' && await p.inputValue(t('prazo-ZT-0102-2')) === '', 'preço da foto com o prazo padrão; encomenda fica sem prazo');
    await p.locator('text=Ver a foto').first().click(); await p.waitForSelector(t('foto-grande')); if (prints) await p.screenshot({ path: `${prints}/resposta-foto.png` });
    await p.locator(`${t('duvida-ZT-0102-2')} button`).click(); ok(await p.locator(t('salvar-retorno')).isDisabled(), 'lido de foto, não salva antes de marcar que conferiu');
    await p.selectOption(t('prazo-ZT-0102-2'), '3 dias'); await p.check(t('conferi')); ok(await p.locator(t('salvar-retorno')).isEnabled(), 'conferido, libera o salvar');
    await p.click(t('ler-resposta')); await aviso(); ok(ouvidas.length === 1 && !await p.isChecked(t('conferi')), 'ler de novo não ouve o áudio outra vez e pede nova conferência');
    ok(certo(await admin.from('ia_chamadas').select('custo_usd').eq('modelo', 'gpt-transcribe')).length === 1, 'o áudio entra no gasto da IA');
    await p.setViewportSize({ width: 390, height: 800 }); ok(await p.evaluate(() => document.querySelector('.of-janela').scrollWidth <= document.querySelector('.of-janela').clientWidth + 1), 'no celular a janela não estoura'); await p.setViewportSize({ width: 1126, height: 900 });
    comAudio = false; await abrir();
    cai = true; await p.fill(t('colar'), 'ZT-0101-1 R$ 51,00 2 horas\no resto vejo depois'); await p.click(t('ler-resposta')); ok(/A IA não respondeu agora\. Li 1 de 3/.test(await aviso()) && await p.inputValue(t('preco-ZT-0101-1')) === '51,00', 'sem a IA, vale a leitura fixa');
    ok(!mandou.length, 'nada foi mandado pelo Kommo', mandou); ok(!erros.length, 'sem erro de tela', erros);
  } catch (e) { ok(false, `parou: ${e.message}`); } finally { await nav.close(); srv.kill(); ia.close(); kommo.close(); voz.close(); await limpar(); }
  console.log(falhas ? `\n${falhas} falha(s)` : '\nTudo certo'); process.exit(falhas ? 1 : 0);
})();
