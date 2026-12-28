/* eslint-disable @typescript-eslint/no-require-imports */
const { chromium } = require('playwright');
const { createClient } = require('@supabase/supabase-js');
const { execFileSync } = require('child_process');
const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
// Central de Fechamento, etapa 3: conversa do Kommo na tela. Dados FICTÍCIOS, só banco local, com o testes/kommo-simulado.mjs
// recém-iniciado e o next start com KOMMO_API_SIMULADO_LOCAL=http://127.0.0.1:3998 e KOMMO_TOKEN=token-teste.
// Uso: node --env-file=.env.local testes/telas-conversa.cjs /pasta/para/prints
const B = process.env.BASE_URL || 'http://127.0.0.1:3000', SIM = 'http://127.0.0.1:3998/_sim';
const DB = process.env.DB_URL || 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
if (!/127\.0\.0\.1|localhost/.test(process.env.NEXT_PUBLIC_SUPABASE_URL + DB)) throw new Error('Só no banco local.');
const shots = process.argv[2], t = (s) => `[data-teste=${s}]`;
const psql = (sql) => execFileSync('psql', [DB, '-v', 'ON_ERROR_STOP=1', '-qAtc', sql]).toString().trim();
const sim = async (j) => (await fetch(SIM, j ? { method: 'POST', body: JSON.stringify(j) } : {})).json();
const FOTOS = [];
// Em produção a chave do servidor não lê estas tabelas: aqui também não, para a falha aparecer no teste.
const comoProducao = (sim) => psql(`${sim ? 'revoke all on' : 'grant all on'} public.clientes, public.contatos_cliente, public.maquinas, public.eventos ${sim ? 'from' : 'to'} service_role`);
const limpar = () => psql(`delete from public.parametros_loja where chave = 'fechamento_envio'; delete from public.fechamento_mensagens; delete from public.fechamento_vendas where cliente_nome like 'Conversa Teste%'; delete from public.exemplos_problemas where titulo like 'Teste conversa%'; delete from public.biblioteca_versoes where codigo_produto = 'ZTF225'; delete from public.os_bling where bling_id between 762000 and 762999;`);
(async () => {
  let falhas = 0;
  const ok = (c, x, d) => { console.log((c ? 'OK    ' : 'FALHA ') + x + (c || d === undefined ? '' : ` → ${d}`)); if (!c) falhas++; };
  const contas = { gestor: ['marcus.teste@exemplo.com', 'Gestor-12345', 'gestor', 'Marcus Teste'], vend: ['vendedora.painel@exemplo.com', 'Vendedor-12345', 'vendedor', 'Vendedora Painel'], pcp: ['pcp.painel@exemplo.com', 'Pcp-12345-pcp', 'pcp', 'Pcp Painel'] };
  for (const [email, senha, perfil, nome] of Object.values(contas)) {
    if ((await admin.from('usuarios').select('id').eq('email', email).maybeSingle()).data) continue;
    const { data, error } = await admin.auth.admin.createUser({ email, password: senha, email_confirm: true, user_metadata: { nome }, app_metadata: { perfil } });
    if (error) throw error;
    await new Promise((r) => setTimeout(r, 500));
    await admin.from('usuarios').update({ perfil, nome }).eq('id', data.user.id);
  }
  limpar();
  // contato = o do Bling: é por ele que a tela acha o cliente.
  const cliente = (nome, cel, contato) => { psql(`insert into public.clientes(nome, celular, tipo_pessoa) select '${nome}', '${cel}', 'juridica' where not exists (select 1 from public.clientes where nome = '${nome}'); update public.clientes set bling_contato_id = ${contato} where nome = '${nome}'; insert into public.contatos_bling (bling_id, nome, celular) values (${contato}, '${nome}', '${cel}') on conflict (bling_id) do update set celular = excluded.celular`); return psql(`select id from public.clientes where nome = '${nome}'`); };
  const loja = cliente('Conversa Teste Loja', '92982733819', 760710), real = cliente('Conversa Teste Real', '92999980002', 760711), novo = cliente('Conversa Teste Novo', '92988887777', 760712);
  const hoje = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Manaus' });
  const os = (n, c, x = {}) => ({ bling_id: 762000 + n, numero: String(96200 + n), situacao_nome: 'Liberado para negociação', situacao_id: 449531, data: hoje, total: 424, equipamento: 'MARTELETE GBH 2-24 D 220V BOSCH', cliente_id: c, contato_bling_id: null, observacoes_internas: null, bruto: { vendedor: { id: 14125501495 } }, origem: 'importacao', ...x });
  const r = await admin.from('os_bling').insert([os(1, loja, { contato_bling_id: 760710 }), os(2, real, { contato_bling_id: 760711 }), os(3, novo, { contato_bling_id: 760712 }), os(4, loja, { contato_bling_id: 760701 }), os(5, real, { contato_bling_id: 760701, observacoes_internas: 'WHATSAPP: 92982733819 (JOANA TESTE)' })]);
  if (r.error) throw r.error;
  const it = await admin.from('os_bling_itens').insert({ os_bling_id: 762001, tipo: 'peca', ordem: 1, codigo: 'ZTT1234', nome: 'INDUZIDO TESTE', quantidade: 1, valor_unitario: 274 }); if (it.error) throw it.error;
  const excecaoAntes = psql("select valor from public.parametros_loja where chave = 'lista_excecao'");
  psql("insert into public.parametros_loja (chave, valor) values ('lista_excecao', '[760701]') on conflict (chave) do update set valor = excluded.valor");
  comoProducao(true);
  const browser = await chromium.launch(), erros = [];
  const png = await browser.newPage({ viewport: { width: 1000, height: 600 } }).then(async (g) => { await g.setContent('<body style="margin:0;background:linear-gradient(90deg,#579,#fb8)">'); const x = await g.screenshot(); await g.close(); return x; });
  const guardar = async (balde, caminho, corpo, tipo) => { const s = await admin.storage.from(balde).upload(caminho, corpo, { contentType: tipo, upsert: true }); if (s.error) throw s.error; FOTOS.push([balde, caminho]); };
  // Vista explodida, foto da OS e um vídeo de exemplo já liberado.
  const v = await admin.from('biblioteca_versoes').insert({ fabricante: 'Bosch', modelo: 'GBH 2-24 D', codigo_produto: 'ZTF225', tensao: '220V', apelidos: ['GBH224D'] }).select('id').single(); if (v.error) throw v.error;
  await guardar('biblioteca-tecnica', 'teste/ztf225.png', png, 'image/png');
  for (const x of [await admin.from('biblioteca_imagens').insert({ versao_id: v.data.id, pagina: 1, caminho: 'teste/ztf225.png', largura: 1000, altura: 600, bytes: png.length }), await admin.from('biblioteca_pecas').insert({ versao_id: v.data.id, pagina: 1, ordem: 1, posicao: '3', codigo: 'ZTT1234', nome: 'Induzido', x_min: 360, x_max: 520, y_min: 200, y_max: 360 })]) if (x.error) throw x.error;
  const video = Buffer.concat([Buffer.from('000000186674797069736f6d0000020069736f6d69736f32', 'hex'), Buffer.alloc(50000)]);
  await guardar('exemplos-problemas', 'teste-conversa.mp4', video, 'video/mp4');
  const dono = psql("select id from public.usuarios where email = 'marcus.teste@exemplo.com'");
  psql(`insert into public.exemplos_problemas (titulo, explicacao, modelos, tipo, caminho, posto_por, liberado_por, liberado_em) values ('Teste conversa induzido', 'O motor queimou.', 'GBH 2-24 D', 'video', 'teste-conversa.mp4', '${dono}', '${dono}', now())`);

  const entrar = async (conta, vp = { width: 1366, height: 768 }) => {
    const c = await browser.newContext({ viewport: vp }), p = await c.newPage(); p.setDefaultTimeout(15000);
    p.on('pageerror', (e) => erros.push(e.message));
    await p.route('https://drive-teste.invalid/**', (x) => x.fulfill({ contentType: 'image/png', body: png }));
    await p.goto(B + '/login'); await p.fill('#email', conta[0]); await p.fill('#senha', conta[1]); await p.click('button[type=submit]'); await p.waitForURL((u) => !u.pathname.startsWith('/login'));
    return p;
  };
  const p = await entrar(contas.vend);
  const txt = async (s, x = p) => (await x.locator(s).first().innerText()).replace(/\s+/g, ' ');
  const foto = async (nome) => { if (shots) await p.screenshot({ path: `${shots}/${nome}.png` }); };
  const abrir = async (n, s = 'conversa') => { await p.goto(`${B}/fechamento?os=${762000 + n}`); await p.waitForSelector(t(s), { state: 'attached' }); };
  const banco = () => psql("select coalesce(string_agg(situacao || ':' || coalesce(anexo, '-') || ':' || coalesce(kommo_id, '-'), ' ' order by id), '') from public.fechamento_mensagens");
  const mandou = async (n) => { for (let k = 0; k < 60; k++) { const s = await sim(); if (s.enviados.length >= n) return s; await new Promise((x) => setTimeout(x, 100)); } return sim(); };

  // Ler
  await abrir(1);
  const c1 = await txt(t('conversa'));
  ok(/Recebemos a sua máquina.*Quanto fica\? Tem desconto\?.*Neto.*lida/.test(c1), 'conversa dos dois contatos do mesmo celular, em ordem', c1);
  ok(!c1.includes('cliente de verdade'), 'não mostra a conversa de outra pessoa');
  await p.waitForFunction(() => document.querySelector('[data-teste=msg] img')?.naturalWidth > 0); await foto('conversa');
  ok(await p.evaluate(() => document.documentElement.scrollHeight <= innerHeight + 1 && document.documentElement.scrollWidth <= innerWidth), 'cabe em 1366×768 sem rolar a página');

  // Responder: Enter e dois cliques mandam uma vez só
  await p.fill(t('escrever'), 'Fica em R$ 424,00.\nPosso aprovar?');
  await p.evaluate(() => { const b = document.querySelector('[data-teste=enviar-texto]'); b.click(); b.click(); });
  await p.waitForFunction(() => /Posso aprovar/.test(document.querySelector('[data-teste=conversa] ol').innerText));
  let s = await sim();
  ok(s.enviados.length === 1 && s.enviados[0].talk === 72 && s.enviados[0].text === 'Fica em R$ 424,00.\nPosso aprovar?', 'mandou uma vez, na conversa aberta', JSON.stringify(s.enviados));
  ok(await p.inputValue(t('escrever')) === '' && banco() === 'enviada:-:env-1', 'registrado, e o campo limpo', banco());
  ok(await p.locator(`${t('conversa')} [role=alert]`).count() === 0, 'segundo clique não assusta com erro');
  ok(/Vendedora Painel · .* enviada/.test(await txt(`${t('msg')}:last-child`)), 'mostra quem da loja mandou', await txt(`${t('msg')}:last-child`));

  // Um clique: desenho, exemplo e foto anexos
  await p.click('[data-aba=vista]'); await p.waitForSelector(t('vista-colorida')); await p.click(t('mostrar-desenho'));
  await p.fill(t('explicacao-desenho'), 'Esta é a peça que queimou.'); await p.click(`.pn-jan ${t('mandar')}`); await p.waitForSelector(`.pn-jan ${t('mandou')}`);
  s = await mandou(2);
  ok(s.enviados[1]?.text === 'Esta é a peça que queimou.' && s.enviados[1].attachment?.type === 'picture' && s.arquivos[0].tipo === 'image/jpeg' && s.arquivos[0].recebido === s.arquivos[0].tamanho, 'desenho com a explicação', JSON.stringify(s));
  await foto('desenho'); await p.keyboard.press('Escape');
  await p.click('[data-aba=exemplos]'); await p.locator(t('exemplo'), { hasText: 'Teste conversa' }).locator(t('mandar')).click(); await p.waitForSelector(t('previa')); ok(/Vai para Conversa Teste Loja \(92\).*O motor queimou.*de outra máquina/.test(await txt(t('previa'))) && (await sim()).enviados.length === 2, 'exemplo: mostra para quem vai e o texto antes de mandar', await txt(t('previa'))); await foto('previa'); ok(await p.locator(t('confirmar-envio')).evaluate((e) => { const r = e.getBoundingClientRect(); return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === e; }), 'confirmar fica à vista'); await p.click(t('confirmar-envio')); s = await mandou(3);
  ok(/de outra máquina/.test(s.enviados[2]?.text ?? '') && s.enviados[2].attachment.type === 'video' && s.arquivos[1].partes === 3 && s.arquivos[1].recebido === video.length, 'vídeo de exemplo, em partes, com a legenda de outra máquina', JSON.stringify(s.enviados[2]));
  await p.waitForSelector(t('mandou')); await foto('exemplo');

  await p.fill(t('escrever'), 'Olhe a foto'); await p.setInputFiles(t('arquivo-conversa'), { name: 'f.png', mimeType: 'image/png', buffer: png }); await p.waitForSelector(t('colada')); ok((await sim()).enviados.length === 3, 'foto escolhida aparece antes de sair'); await p.click(t('enviar-texto')); s = await mandou(4);
  ok(s.enviados[3]?.text === 'Olhe a foto' && s.enviados[3].attachment.type === 'picture' && s.arquivos[2].tipo === 'image/jpeg', 'foto do computador ou celular, com o texto', JSON.stringify(s.enviados[3]));
  await p.waitForFunction(() => { const l = document.querySelector('[data-teste=conversa] ol'); return /Olhe a foto/.test(l.innerText) && l.scrollHeight - l.scrollTop - l.clientHeight < 5; }); ok(true, 'a última mensagem fica à vista'); await foto('foto-anexada');
  await p.waitForFunction(() => !document.querySelector('[data-teste=escrever]').value);

  // Ctrl+V: mostra antes de mandar, dá para tirar, e só sai com Mandar ou Enter
  const colar = (tipo, textoJunto) => p.evaluate(([b64, tipo, textoJunto]) => { const d = new DataTransfer(); d.items.add(new File([Uint8Array.from(atob(b64), (x) => x.charCodeAt(0))], 'image.png', { type: tipo })); if (textoJunto) d.setData('text/plain', textoJunto); const e = new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true }); document.querySelector('[data-teste=escrever]').dispatchEvent(e); return e.defaultPrevented; }, [png.toString('base64'), tipo, textoJunto]);
  await colar('image/png'); await p.waitForFunction(() => document.querySelector('[data-teste=colada] img')?.naturalWidth > 0); await foto('colada');
  ok(await p.evaluate(() => { const b = document.querySelector('[data-teste=enviar-texto]').getBoundingClientRect(), l = document.querySelector('.fc-lado'); return document.documentElement.scrollHeight <= innerHeight + 1 && b.right <= l.getBoundingClientRect().right; }) && (await sim()).enviados.length === 4, 'imagem colada aparece e ainda não saiu');
  await p.click(t('tirar-colada')); ok(await p.locator(t('colada')).count() === 0 && await p.locator(t('enviar-texto')).isDisabled(), 'dá para tirar a imagem colada');
  ok(!(await colar('image/png', 'R$ 10,00')) && await p.locator(t('colada')).count() === 0, 'texto do Excel, que traz figura junto: cola o texto');
  await colar('application/pdf'); ok(/só dá para colar imagem/.test(await txt(`${t('conversa')} [role=alert]`)), 'arquivo que não é imagem: avisa');
  await colar('image/png'); await p.waitForSelector(t('colada')); await p.fill(t('escrever'), 'Veja o print'); await sim({ envio: 402 }); await p.press(t('escrever'), 'Enter'); await p.waitForSelector(`${t('conversa')} [role=alert]`);
  ok(await p.locator(t('colada')).count() === 1 && await p.inputValue(t('escrever')) === 'Veja o print', 'não saiu: a imagem e o texto continuam lá'); await sim({});
  await p.press(t('escrever'), 'Enter'); s = await mandou(5);
  ok(s.enviados.length === 5 && s.enviados[4].text === 'Veja o print' && s.enviados[4].attachment?.type === 'picture', 'Enter manda a imagem colada com o texto, uma vez', JSON.stringify(s.enviados[4]));
  await p.waitForFunction(() => !document.querySelector('[data-teste=colada]') && !document.querySelector('[data-teste=escrever]').value); ok(psql("select anexo from public.fechamento_mensagens where situacao = 'enviada' order by id desc limit 1") === 'Imagem colada', 'registrada como imagem colada, e o campo limpo');

  // Chegou resposta do cliente: aparece sozinha
  await sim({ talk: 72, chegou: 'Pode aprovar!' });
  await p.waitForFunction(() => /Pode aprovar!/.test(document.querySelector('[data-teste=conversa] ol').innerText), null, { timeout: 40000 }); ok(true, 'resposta do cliente chega sem atualizar a página');

  // Não saiu, e não sei se saiu
  const tentar = async (j, texto) => { await sim(j); await p.fill(t('escrever'), texto); await p.press(t('escrever'), 'Enter'); await p.waitForSelector(`${t('conversa')} [role=alert]`); return txt(`${t('conversa')} [role=alert]`); };
  let a = await tentar({ envio: 402 }, 'Teste cota');
  ok(/envios do mês.*Nada foi enviado/.test(a) && await p.inputValue(t('escrever')) === 'Teste cota', 'cota acabou: avisa e guarda o texto', a);
  await p.fill(t('escrever'), ''); await p.reload(); await p.waitForSelector(t('escrever'));
  a = await tentar({ envio: 504 }, 'Teste incerto');
  ok(/não sei se saiu/.test(a) && banco().endsWith('recusada:-:- incerta:-:-'), 'sem resposta: pede para olhar a conversa', a + banco());
  await p.waitForFunction(() => /Teste incerto/.test(document.querySelector('[data-teste=conversa] ol').innerText)); ok(true, 'e a conversa mostra que saiu');

  // Os botões da tela não esperam o Kommo
  await sim({ espera: 3000 }); await p.goto(B + '/fechamento?os=762001'); await p.waitForSelector(t('recusar'));
  const t0 = Date.now(); await p.click(`${t('fila-os')}[data-os="96202"]`); await p.waitForFunction(() => document.querySelector('[data-teste=mesa]')?.dataset.os === '96202' && document.querySelector('[data-teste^=miolo]'));
  ok(Date.now() - t0 < 2500, 'trocar de OS não espera o Kommo', `${Date.now() - t0} ms`); await sim({});

  // Quem não pode receber por aqui
  await abrir(2);
  ok(/cliente de verdade/.test(await txt(t('conversa'))) && /desligado/.test(await txt(t('impede'))) && await p.locator(t('escrever')).count() === 0, 'cliente real: lê, mas não manda'); await foto('em-teste');
  await p.click('[data-aba=exemplos]'); await p.waitForSelector(t('exemplo')); ok(await p.locator(t('mandar')).count() === 0, 'e some o botão de um clique');
  const antes = (await sim()).enviados.length;
  const direto = (campos) => p.evaluate(async (c) => { const f = new FormData(); for (const [k, x] of Object.entries(c)) f.set(k, x); return (await fetch('/fechamento/conversa', { method: 'POST', body: f })).json(); }, campos);
  const chave = '11111111-1111-4111-8111-111111111111';
  ok(/desligado/.test((await direto({ os: '762002', chave, texto: 'x' })).erro) && (await sim()).enviados.length === antes, 'nem chamando o servidor direto');
  ok((await direto({ os: '762001', chave, texto: 'Uma vez' })).ok && /já foi mandada/.test((await direto({ os: '762001', chave, texto: 'Uma vez' })).erro) && (await sim()).enviados.length === antes + 1, 'mesma chave não manda duas vezes');
  const fora = await p.request.post(B + '/fechamento/conversa', { headers: { Origin: 'https://outro.exemplo' }, multipart: { os: '762001', chave: '21111111-1111-4111-8111-111111111111', texto: 'x' } });
  ok(fora.status() === 403, 'pedido de outro site é recusado', fora.status());
  // O gestor liga e desliga o envio a clientes
  ok(await p.locator(t('chave-envio')).count() === 0, 'vendedor não vê a chave');
  const g = await entrar(contas.gestor), chaveG = `${t('chave-envio')}[data-ligado=`;
  await g.goto(B + '/fechamento?os=762002'); await g.waitForSelector(chaveG + 'false]'); await g.click(t('mudar-envio')); await g.waitForSelector(t('confirmar-ligar'));
  ok(psql("select count(*) from public.parametros_loja where chave = 'fechamento_envio'") === '0', 'ligar pede confirmação'); if (shots) await g.screenshot({ path: `${shots}/ligar.png` });
  await g.click(t('confirmar-ligar')); await g.waitForSelector(chaveG + 'true]'); await g.waitForSelector(t('escrever'));
  ok(/Vai para Conversa Teste Real \(92\) 99998-0002/.test(await txt(t('para'), g)), 'ligado: mostra o cliente que vai receber', await txt(t('para'), g)); if (shots) await g.screenshot({ path: `${shots}/ligado.png` });
  await abrir(2); await p.fill(t('escrever'), 'Mensagem a cliente'); await p.click(t('enviar-texto')); let c2 = await mandou(antes + 2);
  ok(c2.enviados.length === antes + 2 && c2.enviados.at(-1).talk === 73 && psql("select u.nome from public.fechamento_mensagens m join public.usuarios u on u.id = m.feito_por where m.bling_id = 762002 and m.situacao = 'enviada'") === 'Vendedora Painel', 'ligado: o vendedor manda ao cliente, e fica quem mandou', JSON.stringify(c2.enviados.at(-1)));
  psql(`insert into public.contatos_bling (bling_id, nome, celular) values (760713, 'Outro DDD', '95999980002') on conflict (bling_id) do update set celular = excluded.celular; update public.os_bling set contato_bling_id = 760713 where bling_id = 762003`);
  ok(/ainda não tem conversa/.test((await direto({ os: '762003', chave: '41111111-1111-4111-8111-111111111111', texto: 'x' })).erro), 'mesmo final com outro DDD: não manda à pessoa errada');
  psql('update public.os_bling set contato_bling_id = 760712 where bling_id = 762003');
  await g.click(t('mudar-envio')); await g.waitForSelector(chaveG + 'false]');
  ok(/desligado/.test((await direto({ os: '762002', chave: '51111111-1111-4111-8111-111111111111', texto: 'x' })).erro) && (await sim()).enviados.length === antes + 2, 'desligou: o vendedor com a tela aberta já não manda');
  psql(`insert into public.fechamento_mensagens (chave, bling_id, talk_id, contato_kommo_id, texto, situacao, feito_por) select gen_random_uuid(), 762999, 1, 1, 'x', 'enviada', '${dono}' from generate_series(1, 450)`);
  await abrir(1); ok(/de 500 envios do mês/.test(await txt(t('cota'))), 'perto do limite do mês: avisa o vendedor');
  psql('delete from public.fechamento_mensagens where bling_id = 762999');
  await abrir(3); ok(/ainda não tem conversa/.test(await txt(t('impede'))) && await p.locator(t('kommo')).count() === 1, 'sem contato no Kommo: avisa e abre lá');
  await abrir(5); ok(await p.locator(t('escrever')).count() === 1 && /Falando com JOANA TESTE.*Quanto fica/.test(await txt(t('conversa'))), 'lista de exceção com pessoa de contato: fala com ela');
  await p.goto(B + '/fechamento?os=762004'); await p.waitForSelector(t('impede')); ok(/exceção/.test(await txt(t('impede'))) && await p.locator(t('kommo')).count() === 0 && (await direto({ os: '762004', chave: '31111111-1111-4111-8111-111111111111', texto: 'x' })).ok === false, 'lista de exceção: não manda');
  await sim({ talk: 72, aberta: false }); await abrir(1); ok(/fechada/.test(await txt(t('impede'))), 'conversa fechada: abrir pelo Kommo'); await sim({ talk: 72, aberta: true });
  await sim({ leitura: 403 }); await p.goto(B + '/fechamento?os=762001'); await p.waitForSelector(`${t('cliente')} [role=alert]`); ok(/External chat history/.test(await txt(`${t('cliente')} [role=alert]`)), 'sem permissão: diz qual falta'); await sim({});

  // Venda
  psql(`insert into public.fechamento_vendas (codigo, cliente_nome, celular, contato_bling_id, criado_por, atualizado_por) select 'COT-010101-TSTE', 'Conversa Teste Loja', '92982733819', 760702, id, id from public.usuarios where email = 'vendedora.painel@exemplo.com'`);
  const venda = psql("select id from public.fechamento_vendas where codigo = 'COT-010101-TSTE'");
  await p.goto(`${B}/fechamento?venda=${venda}`); await p.waitForSelector(t('conversa')); await p.fill(t('escrever'), 'Sobre a sua compra'); await p.click(t('enviar-texto'));
  await p.waitForFunction(() => /Sobre a sua compra/.test(document.querySelector('[data-teste=conversa] ol')?.innerText)); await foto('venda');
  ok(psql(`select count(*) from public.fechamento_mensagens where venda_id = ${venda} and situacao = 'enviada'`) === '1', 'na venda também manda e registra');

  // Vender mais para o cliente da OS
  await p.goto(B + '/fechamento?os=762001'); await p.click(t('vender-junto')); await p.waitForSelector(t('mesa-venda')); await p.waitForSelector(t('conversa'));
  ok(/Conversa Teste Loja/.test(await txt(t('mesa-venda'))), 'vender mais para este cliente: já vem com ele, e com a conversa');

  // Pela ficha do cliente, sem OS nem venda
  await p.goto(`${B}/fechamento?cliente=${loja}`); await p.waitForSelector(t('conversa')); await p.fill(t('escrever'), 'Falando pela ficha'); await p.click(t('enviar-texto'));
  await p.waitForFunction(() => /Falando pela ficha/.test(document.querySelector('[data-teste=conversa] ol')?.innerText)); await foto('ficha-conversa');
  ok(psql(`select situacao from public.fechamento_mensagens where cliente_id = '${loja}'`) === 'enviada', 'pela ficha do cliente também lê, manda e registra');
  await p.goto(`${B}/fechamento?cliente=${real}`); await p.waitForSelector(t('impede')); ok(/desligado/.test(await txt(t('impede'))), 'ficha de cliente real: lê e não manda');
  psql("alter table public.fechamento_mensagens rename column cliente_id to cliente_id_x; notify pgrst, 'reload schema'"); await p.waitForTimeout(1500);
  await p.goto(`${B}/fechamento?cliente=${loja}`); await p.waitForSelector(t('impede')); ok(/SQL/.test(await txt(t('impede'))), 'sem o SQL da ficha: a ficha lê e não manda');
  await abrir(1); ok(await p.locator(t('escrever')).count() === 1, 'e pela OS continua mandando');
  psql("alter table public.fechamento_mensagens rename column cliente_id_x to cliente_id; notify pgrst, 'reload schema'"); await p.waitForTimeout(1000);
  // A Chavinha não cobre nada da tela
  for (const [w, h] of [[1366, 768], [1536, 695], [1100, 700], [1000, 700]]) {
    await p.setViewportSize({ width: w, height: h });
    const cobre = await p.evaluate(() => { const c = document.createElement('div'); c.className = 'chv-lembretes'; c.innerHTML = '<div class="chv-lembrete"><div><div><b>Sem resposta</b> · Pessoa Teste</div><div class="chv-txt">Verificar a OS de teste, com um texto comprido que não cabe em uma linha só da faixa de cima da tela</div></div><div class="chv-acoes"><button>Responder</button><button>✕</button></div></div><div class="chv-lembrete">b</div>'; document.body.append(c); const caixas = [c, document.querySelector('.chv-botao')].map((x) => x.getBoundingClientRect()), alvos = [...document.querySelectorAll('main, .topo a, .topo button, .fc-barra button')].map((x) => [x.className || x.tagName, x.getBoundingClientRect()]); return caixas.flatMap((k) => alvos.filter(([, a]) => k.left < a.right && k.right > a.left && k.top < a.bottom && k.bottom > a.top).map(([n]) => n)).concat([...c.children].filter((x) => x.offsetHeight).length === 1 ? [] : ['mais de um']).join(); });
    ok(await p.evaluate(() => { const r = document.querySelector('[data-teste=aprovar]').getBoundingClientRect(), c = document.querySelector('.fc-os').getBoundingClientRect(); return r.bottom <= c.bottom && r.bottom <= innerHeight; }), `"Cliente aprovou" sempre à vista em ${w}×${h}`);
    await foto(`chavinha-${w}`); await p.evaluate(() => document.querySelector('.chv-lembretes:last-child').remove());
    ok(!cobre, `Chavinha não cobre a tela nem o menu em ${w}×${h}`, cobre);
  }
  await p.setViewportSize({ width: 1366, height: 768 });

  // Celular, PCP e sem o SQL
  await p.setViewportSize({ width: 390, height: 844 }); await abrir(1); await p.click('.fc-vistas [data-vista=conversa]'); await p.locator(t('escrever')).scrollIntoViewIfNeeded(); await foto('celular');
  ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'celular sem rolagem lateral');
  const q = await entrar(contas.pcp); const pr = await q.request.get(B + '/fechamento/conversa?os=762001', { maxRedirects: 0 });
  ok(pr.status() >= 300 && !(await pr.text()).includes('Quanto fica'), 'PCP não lê a conversa', pr.status());
  psql("alter table public.fechamento_mensagens rename to fechamento_mensagens_x; notify pgrst, 'reload schema'"); await p.waitForTimeout(1500);
  await abrir(1); ok(/SQL/.test(await txt(t('impede'))) && /Quanto fica/.test(await txt(t('conversa'))), 'sem o SQL: lê e não manda');
  psql("alter table public.fechamento_mensagens_x rename to fechamento_mensagens; notify pgrst, 'reload schema'"); await p.waitForTimeout(1000);

  ok(!erros.length, 'nenhum erro na página ' + erros.join(' | '));
  await browser.close(); comoProducao(false);
  for (const [b, c] of FOTOS) await admin.storage.from(b).remove([c]);
  limpar(); psql(excecaoAntes ? `update public.parametros_loja set valor = '${excecaoAntes}' where chave = 'lista_excecao'` : "delete from public.parametros_loja where chave = 'lista_excecao'");
  console.log(falhas ? `\n${falhas} falha(s)` : '\nTudo certo.');
  process.exit(falhas ? 1 : 0);
})().catch((e) => { comoProducao(false); console.error(e); process.exit(1); });
