/* eslint-disable @typescript-eslint/no-require-imports */
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const { createClient } = require('@supabase/supabase-js');
const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
// Programação nova do PCP (gestor, 26/12/2026, protótipo final v2). Dados FICTÍCIOS (OS 7960xx), só banco local, com o
// testes/bling-simulado.mjs no ar e o build feito. O servidor acorda na segunda 28/12/2026, 10h40.
// Uso: node --env-file=.env.local testes/telas-programacao.cjs /pasta/para/prints
const DB = process.env.DB_URL || 'postgresql://postgres:postgres@127.0.0.1:54322/postgres', shots = process.argv[2], PORTA = 3104, B = `http://127.0.0.1:${PORTA}`;
const psql = (sql) => require('child_process').execFileSync('psql', [DB, '-v', 'ON_ERROR_STOP=1', '-Atqc', sql]).toString().trim();
const t = (s) => `[data-teste="${s}"]`, dorme = (ms) => new Promise((r) => setTimeout(r, ms));
let falhas = 0;
const ok = (c, x, d) => { console.log((c ? 'OK    ' : 'FALHA ') + x + (c || d === undefined ? '' : ` → ${d}`)); if (!c) falhas++; };
(async () => {
  const contas = { gestor: ['marcus.teste@exemplo.com', 'Gestor-12345', 'gestor', 'Marcus Teste'], pcp: ['henrique.pcp@exemplo.com', 'Pcp-12345', 'pcp', 'Henrique Teste'], vend: ['vendedora.painel@exemplo.com', 'Vendedor-12345', 'vendedor', 'Vendedora Painel'] };
  for (const [email, password, perfil, nome] of Object.values(contas)) {
    if ((await admin.from('usuarios').select('id').eq('email', email).maybeSingle()).data) continue;
    const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { nome }, app_metadata: { perfil } }); if (error) throw error;
    await dorme(500); await admin.from('usuarios').update({ perfil, nome }).eq('id', data.user.id);
  }
  const limpar = () => psql("delete from public.programacao_pedidos; delete from public.oficina_travas; delete from public.oficina_ausencias; delete from public.pcp_passos; delete from public.compras_cotacoes; delete from public.compras_itens; delete from public.compras_lotes; delete from public.oficina_sugestoes; update public.oficina_plano set ordem = null, minimos = '{}'; delete from public.os_bling where bling_id between 796000 and 796999;");
  limpar();
  const x = async (p) => { const r = await p; if (r.error) throw r.error; return r.data; };
  const SIT = { Aprovada: 9002, 'Consertar equipamento': 9003, 'Em aberto': 9007 };
  const os = (n, sit, saida, eq) => ({ bling_id: 796000 + n, numero: String(79600 + n), situacao_nome: sit, situacao_id: SIT[sit], data: '2026-12-18', data_prevista: saida, total: 500, equipamento: eq, bruto: {}, origem: 'importacao' });
  const ESM = 'ESMERILHADEIRA 9557HN 220V MAKITA', FUR = 'FURADEIRA GSB 13 RE 220V BOSCH', MAR = 'MARTELO ROMPEDOR GSH 11 E 220V BOSCH', C = 'Consertar equipamento';
  const L = [os(1, C, '2026-12-28', ESM), os(2, C, '2026-12-28', FUR), os(3, C, '2026-12-29', ESM), os(4, C, '2026-12-30', MAR), os(5, C, '2026-12-31', FUR), os(6, C, '2027-01-08', ESM), os(7, 'Aprovada', '2027-01-06', ESM), os(8, 'Aprovada', '2027-01-07', FUR), os(9, 'Aprovada', '2027-01-08', MAR), os(10, C, '2026-12-10', FUR), os(11, 'Aprovada', '2026-12-09', ESM), os(12, 'Em aberto', null, MAR), os(13, 'Em aberto', null, FUR)];
  if (!psql("select 1 from public.clientes where nome = 'Programa Teste Ana'")) psql("insert into public.clientes(nome, celular, tipo_pessoa) values ('Programa Teste Ana', '92999990077', 'fisica')");
  const cli = psql("select id from public.clientes where nome = 'Programa Teste Ana' limit 1");
  // Como no Supabase de produção: o servidor não lê `clientes`; o nome vem do contato do Bling.
  psql("insert into public.contatos_bling(bling_id, nome) values (796900, 'Programa Teste Ana') on conflict do nothing; revoke select on public.clientes from service_role");
  await x(admin.from('os_bling').insert(L.map((o) => ({ ...o, cliente_id: cli, contato_bling_id: 796900 })))); psql('delete from public.os_bling_situacoes where bling_id between 796000 and 796999');
  await x(admin.from('os_bling_itens').insert(L.filter((o) => o.situacao_nome !== 'Em aberto').map((o) => ({ os_bling_id: o.bling_id, tipo: 'peca', ordem: 1, codigo: 'ZT-0001-1', nome: 'ROTOR TESTE', quantidade: 1, valor_unitario: 80 }))));
  await x(admin.from('oficina_os').upsert([{ bling_id: 796001, saida_minuto: 795, sacola: 11 }, { bling_id: 796002, saida_minuto: 795, sacola: 12 }, { bling_id: 796003, saida_minuto: 1020, sacola: null }, { bling_id: 796007, saida_minuto: null, sacola: 17 }], { onConflict: 'bling_id' }));
  await x(admin.from('oficina_os').update({ lavada_em: '2026-12-26T12:00:00Z', lavada_por: 'gabriel' }).eq('bling_id', 796007));
  await x(admin.from('oficina_pecas').upsert([{ bling_id: 796007, chave: 'ZT00011', situacao: 'ok', origem: 'Estoque' }, { bling_id: 796009, chave: 'ZT00011', situacao: 'falta' }], { onConflict: 'bling_id,chave' }));
  await admin.from('os_bling_localizacao').upsert([{ os_bling_id: 796001, local: 'b-04' }]);
  for (const o of L) await fetch(process.env.BLING_API_SIMULADO_LOCAL + '/__teste/os', { method: 'POST', body: JSON.stringify({ id: o.bling_id, numero: Number(o.numero), data: o.data, dataPrevista: o.data_prevista, situacao: { id: o.situacao_id, nome: o.situacao_nome }, contato: { id: 1, nome: 'x' } }) });

  // IA simulada, na mesma máquina: nada sai daqui e nada custa. Guarda o que recebeu.
  const recebido = []; let modo = 'pronta';
  const ia = require('http').createServer((req, res) => { let c = ''; req.on('data', (d) => { c += d; }); req.on('end', async () => {
    const j = JSON.parse(c), sis = typeof j.system === 'string' ? j.system : JSON.stringify(j.system), msg = JSON.stringify(j.messages); recebido.push(msg);
    if (modo === 'cai') { res.writeHead(500); return res.end('{}'); }
    const r = /classificar/.test(sis) ? (modo === 'pronta' ? { tipo: 'pronta', pergunta: 'Quem fica sem serviço primeiro?' } : { tipo: 'investigar' }) : { resposta: 'Comece pela 79601, que sai hoje às 13h15. Ela está com 88 parafusos. Depois separe a peça da 79608.', os: ['79601', '79608', '12345'] };
    await dorme(600); res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ id: 'x', type: 'message', role: 'assistant', model: j.model, stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(r) }], usage: { input_tokens: 9000, output_tokens: 150 } }));
  }); }).listen(3105, '127.0.0.1');
  const srv = spawn('node', ['node_modules/next/dist/bin/next', 'start', '-p', String(PORTA)], { env: { ...process.env, RELOGIO: '2026-12-28T10:40:00-04:00', ANTHROPIC_API_KEY: 'chave-de-teste', ANTHROPIC_BASE_URL: 'http://127.0.0.1:3105', NODE_OPTIONS: '--require ./testes/relogio.cjs' }, stdio: ['ignore', 'ignore', 'inherit'] });
  for (let i = 0; i < 40 && !(await fetch(B + '/login').then((r) => r.ok, () => false)); i++) await dorme(500);
  const browser = await chromium.launch(), erros = [];
  const entrar = async (c, width = 1366) => {
    const p = await (await browser.newContext({ viewport: { width, height: 900 }, deviceScaleFactor: 2 })).newPage(); p.setDefaultTimeout(12000);
    p.on('pageerror', (e) => erros.push(`${p.url()} ${e.message}`)); p.on('console', (m) => { if (m.type() === 'error') erros.push(m.text()); });
    await p.goto(B + '/login'); await p.fill('#email', c[0]); await p.fill('#senha', c[1]); await p.click('button[type=submit]'); await p.waitForURL(B + '/'); return p;
  };
  const foto = async (p, nome, inteira = true) => { if (shots) await p.screenshot({ path: `${shots}/${nome}.png`, fullPage: inteira }); };
  const aviso = async (p) => { const a = p.locator(t('of-aviso')); await a.waitFor(); const s = await a.innerText(); await a.click(); return s; };
  const abrir = async (p) => { await p.goto(B + '/pcp/programacao'); await p.waitForSelector(t('quadro')); };
  const barra = (p, n) => p.locator(t(`barra-${n}`));
  const travas = () => psql("select coalesce(string_agg(chave || ' ' || pessoa || ' ' || to_char(inicio at time zone 'America/Manaus', 'DD HH24:MI') || ' ' || coalesce(ate::text, 'fixo'), ', ' order by chave), '') from public.oficina_travas");
  /** Arrasta com o mouse a barra até um minuto do dia na linha da pessoa, ou até um elemento. */
  const arrastar = async (p, n, pessoa, min) => {
    await p.locator(t('quadro')).evaluate((e) => e.scrollIntoView({ block: 'start' })); const b = await barra(p, n).boundingBox(), l = await p.locator(`[data-pista=${pessoa}]`).boundingBox(), px = l.x + ((min - 460) / 560) * l.width;
    await p.mouse.move(b.x + 6, b.y + 12); await p.mouse.down(); await p.mouse.move(b.x + 20, b.y + 14, { steps: 3 }); await p.mouse.move(px + 6, l.y + 20, { steps: 8 }); if (n === 79605) await foto(p, 'arrastando', false); await p.mouse.up();
  };
  try {
    const v = await entrar(contas.vend); await v.goto(B + '/pcp/programacao'); ok(!(await v.locator(t('quadro')).count()), 'vendedor não abre a Programação'); await v.context().close();
    const h = await entrar(contas.pcp); await abrir(h); await foto(h, 'programacao');
    const tela = await h.locator('main').innerText();
    ok(!/R\$/.test(tela), 'sem valores'); ok(await h.locator('.of-br').count() >= 3 && await barra(h, 79601).count() === 1, 'linha do tempo de hoje');
    ok(/Prontas para montar/.test(tela) && await h.locator(`${t('agora')} > div`).count() === 4, 'oficina agora: cada pessoa e as horas prontas');
    ok(/2 OS/.test(await h.locator(t('pendencias')).innerText()) && /mais de 5 dias/.test(await h.locator(t('pendencias')).innerText()), 'vencidas viram uma pendência só');

    // ── lista ──
    await h.click(t('filtro-velha')); ok(await h.locator(`${t('lista')} tbody tr`).count() === 2, 'filtro: 2 vencidas'); ok(await h.locator('.of-br.fora').count() > 0, 'o filtro apaga as outras na linha do tempo');
    await h.click(t('filtro-todas')); ok(await h.locator(`${t('lista')} tbody tr`).count() === 10, 'mostra 10'); await h.click(t('mostrar-todas')); ok(await h.locator(`${t('lista')} tbody tr`).count() >= 13, 'e todas quando pede');
    ok(/B-04/i.test(await h.locator(t('linha-os-79601')).innerText()) && /S11/.test(await h.locator(t('linha-os-79601')).innerText()), 'linha com local e sacola');
    // Sacola clicável (gestor, 28/12/2026): abre as peças dela, só consulta.
    await h.locator(`${t('linha-os-79607')} ${t('ver-sacola-79607')}`).click(); await h.waitForSelector(t('sacola-dentro')); const sac = await h.locator(t('of-janela')).innerText();
    ok(/Sacola S17, OS 79607/.test(sac) && /Estoque/.test(sac) && !/R\$/.test(sac) && await h.locator(`${t('of-janela')} button`).count() === 1, 'a sacola abre as peças dela, sem valores e sem mudar nada', sac); await foto(h, 'programacao-sacola', false);
    await h.keyboard.press('Escape'); await h.locator(t('of-janela')).waitFor({ state: 'detached' });

    // ── A separar: marcar as OS e buscar (gestor, 28/12/2026) ──
    await h.click(t('filtro-separar')); const nSep = await h.locator(`${t('lista')} tbody tr`).count(), mk = (n) => h.getByLabel(`Marcar a OS ${n} para separar`);
    ok(nSep >= 2 && await h.locator('.of-mk input').count() >= 2 && !(await h.locator(t('separar-marcadas')).count()), 'A separar: caixinha em cada OS e nenhum botão antes de marcar', nSep);
    await mk(79608).check(); ok(/Separar a OS 79608/.test(await h.locator(t('separar-marcadas')).innerText()), 'marcou uma: o botão diz qual'); await foto(h, 'separar-marcada', false);
    await h.fill(t('separar-busca'), '79611'); ok(await h.locator(`${t('lista')} tbody tr`).count() === 1, 'busca pelo número da OS'); await h.keyboard.press('Enter');
    ok(await h.inputValue(t('separar-busca')) === '' && await mk(79611).isChecked() && await mk(79608).isChecked() && /Separar as 2 marcadas/.test(await h.locator(t('separar-marcadas')).innerText()), 'Enter marca, limpa o campo e mantém a outra marca'); await foto(h, 'separar-marcadas', false);
    await h.fill(t('separar-busca'), '79601'); ok(/A OS 79601 não está em A separar/.test(await h.locator(t('lista')).innerText()), 'OS que não está em A separar: a tela diz'); await h.fill(t('separar-busca'), '');
    await h.click(t('desmarcar')); ok(!(await h.locator('.of-mk input:checked').count()), 'desmarcar tira todas'); await mk(79608).check(); await mk(79611).check();
    await h.click(t('separar-marcadas')); await h.waitForSelector(t('separar-79608')); ok(await h.locator('.of-sep').count() === 2 && await h.locator(t('separar-79611')).count() === 1, 'abre só as marcadas'); await foto(h, 'separar-janela', false);
    for (let i = 0; i < 2; i++) { await h.locator(t('liberar-sacola')).first().click(); await aviso(h).catch(() => {}); } await h.locator(t('of-janela')).waitFor({ state: 'detached' });
    ok(!(await h.locator('.of-mk input:checked').count()), 'fechou: as marcas saem'); await h.click(t('filtro-todas')); ok(!(await h.locator('.of-mk').count()), 'caixinha só em A separar');

    // ── busca ──
    await h.fill(t('busca-campo'), '79601'); await h.waitForSelector(t('ficha')); ok(/B-04/i.test(await h.locator(t('ficha')).innerText()), 'número abre a ficha, sem apertar nada'); await foto(h, 'busca-ficha', false);
    await h.fill(t('busca-campo'), 'furadeira'); ok(await h.locator(`${t('lado-a-lado')} tbody tr`).count() >= 3 && await h.locator(`${t('lista')} tbody tr`).count() >= 3, 'máquina: acha na busca e filtra a lista');
    await h.fill(t('busca-campo'), 'S17'); ok(/79607/.test(await h.locator(t('resposta')).innerText()), 'sacola S17');
    await h.fill(t('busca-campo'), 'o que posso mandar para a oficina?'); await h.keyboard.press('Enter'); await h.waitForSelector('.of-fr'); ok(/79607/.test(await h.locator(t('resposta')).innerText()) && await h.locator(`${t('resposta')} button:has-text("Entregar")`).count() === 1, 'pergunta respondida com o botão ao lado'); await foto(h, 'busca-pergunta', false);
    // ── o que as regras não entendem vai para a IA ──
    const perg = async (x) => { await h.fill(t('busca-campo'), x); await h.keyboard.press('Enter'); };
    await perg('qual dos meninos vai ficar à toa antes?'); await h.waitForSelector('text=é quem fica sem serviço primeiro'); ok(recebido.length === 1 && !/79601/.test(recebido[0]), 'dita de outro jeito: a IA só escolhe a pergunta, sem ver dados, e a regra responde');
    modo = 'investigar'; await perg('o que eu faria primeiro para não deixar o Programa Teste Ana na mão?'); await h.waitForSelector('text=Lendo os registros'); await foto(h, 'ia-lendo', false); await h.waitForSelector(t('resposta-ia'));
    const ri = await h.locator(t('resposta')).innerText(); ok(/Comece pela 79601/.test(ri) && !/88 parafusos/.test(ri) && /79608/.test(ri) && !/12345/.test(ri) && /Escrito por IA/.test(ri), 'investiga: responde, apaga o número inventado e mostra as OS', ri); await foto(h, 'ia-resposta', false);
    ok(recebido.length === 3 && /OS 79601/.test(recebido[2]) && !recebido.some((r) => /Programa Teste Ana|R\$/.test(r)), 'a IA recebe os registros sem nome de cliente e sem valores');
    ok(Number(psql("select count(*) from public.ia_chamadas where tarefa = 'chavinha' and modelo = 'claude-sonnet-5-5' and tokens_entrada = 9000")) >= 3, 'cada chamada entra no limite da Chavinha');
    await perg('quais prazos estão em risco?'); await h.waitForSelector('text=com prazo em risco'); ok(recebido.length === 3, 'pergunta comum não gasta IA'); await h.click(t('perguntar-ia')); await h.waitForSelector(t('resposta-ia')); ok(recebido.length === 4, '"Não era isso?" vai direto investigar');
    psql("insert into public.ia_chamadas (tarefa, provedor, modelo, origem, tokens_entrada, tokens_saida, custo_usd, ms, ok) values ('chavinha', 'anthropic', 'teste-limite', 'uso', 1, 1, 10, 1, true)");
    await perg('me conta uma coisa da oficina?'); await h.waitForSelector('text=limite de gasto com IA'); ok(recebido.length === 4, 'no limite de US$ 10 a IA para e a tela diz'); psql("delete from public.ia_chamadas where modelo = 'teste-limite'");
    modo = 'cai'; await perg('por que está tudo atrasando assim?'); await h.waitForSelector('text=A IA não respondeu agora'); ok(true, 'IA fora do ar: a tela avisa e continua'); await h.click('.of-bsc button:has-text("Limpar")');

    // ── arrastar: ninguém perde, vale na hora ──
    await arrastar(h, 79605, 'adayan', 900); let s = await aviso(h).catch(async () => (await h.locator(t('efeito')).count()) ? 'janela' : 'nada'); ok(/79605: hoje 15h/.test(s), 'arrastar com o mouse: vale na hora se ninguém perde', s);
    ok(/m796005 adayan 28 15:[01]0 2026-12-28/.test(travas()), 'gravou o cadeado até o fim do dia', travas());
    await h.waitForSelector('text=1 cadeado'); await h.click(t('desfazer')); await aviso(h); ok(travas() === '', 'desfazer tira o cadeado', travas());
    ok(!(await h.locator(t('of-janela')).count()), 'soltar o mouse não abre a OS');

    // ── passar na frente mostra o efeito; com cliente esperando, pede ao Marcus ──
    const frente = async (n) => { if (await barra(h, n).count()) await barra(h, n).click(); else await h.click(`${t('linha-os-' + n)} .of-num`); await h.waitForSelector(t('horario')); };
    await h.click(t('mostrar-todas')).catch(() => {});
    await arrastar(h, 79604, 'janderson', 645); await h.waitForSelector(t('efeito')); const ef = await h.locator(t('efeito')).innerText(); await foto(h, 'efeito', false);
    ok(/Clientes que vão esperar\s*[1-9]/.test(ef) && /79601|79602/.test(ef) && /quem decide é o Marcus/.test(ef), 'o efeito mostra quem espera e manda pedir ao Marcus', ef);
    ok(await h.locator(t('melhor')).count() === 1, 'oferece um horário em que ninguém espera');
    await h.click(t('confirmar')); ok(/Pedido enviado ao Marcus/.test(await aviso(h)) && travas() === '', 'virou pedido e nada mudou'); await h.waitForSelector('text=Esperando o Marcus');

    // ── Marcus decide ──
    const m = await entrar(contas.gestor); await abrir(m); await m.click('button:has-text("Ver e decidir")'); await m.waitForSelector(t('efeito')); ok(/Pedido de Henrique/.test(await m.locator(t('efeito')).innerText()), 'Marcus vê o efeito de agora'); await foto(m, 'marcus-decide', false);
    await m.click(t('confirmar')); await aviso(m); ok(/m796004 janderson 28 10:4/.test(travas()), 'autorizou e valeu', travas());
    await abrir(h); await h.waitForSelector('text=Marcus autorizou'); await foto(h, 'autorizado'); await h.click(`${t('pendencias')} button:has-text("Entendi")`); await h.waitForSelector(`${t('pendencias')} >> text=Marcus autorizou`, { state: 'detached' }); ok(true, 'Henrique vê a resposta e tira da tela');
    await h.click(t('soltar-todos')); await Promise.race([aviso(h), h.waitForSelector(t('efeito')).then(() => h.click(t('confirmar'))).then(() => aviso(h))]); ok(travas() === '', 'soltar o cadeado', travas());

    // ── pela OS: fixar, dia, soltar ──
    await frente(79603); await foto(h, 'os-horario', false); await h.click(t('fixar')); await aviso(h); ok(/m796003 .* fixo/.test(travas()), 'fixar vale até alguém soltar', travas());
    await h.waitForSelector(t('of-janela'), { state: 'detached' }); await frente(79603); await h.click(t('soltar')); await aviso(h); ok(travas() === '', 'soltar pela OS');
    await h.waitForSelector(t('of-janela'), { state: 'detached' }); await frente(79605); await h.click(t('para-2026-12-30')); await h.waitForSelector(`${t('efeito')}, ${t('of-aviso')}`); if (await h.locator(t('efeito')).count()) await h.click(t('confirmar')); await aviso(h); ok(/m796005 \w+ 30 07:40 2026-12-30/.test(travas()), 'mudar de dia pelo botão, sem arrastar', travas());

    // ── semana ──
    await h.click(t('semana')); await h.waitForSelector(t('visao-semana')); ok(await h.locator('.of-sem .c').count() === 18 && await h.locator('.of-cs .of-cad').count() === 1, 'semana: 3 pessoas por 6 dias, com o cadeado'); await foto(h, 'semana');
    { const a = await h.locator('.of-cs[data-k=m796005]').boundingBox(), c = await h.locator('[data-cel=adayan]').nth(1).boundingBox(); await h.mouse.move(a.x + 8, a.y + 8); await h.mouse.down(); await h.mouse.move(c.x + 30, c.y + 30, { steps: 8 }); await h.mouse.up(); await h.waitForSelector(`${t('efeito')}, ${t('of-aviso')}`); if (await h.locator(t('efeito')).count()) await h.click(t('confirmar')); await aviso(h); ok(/m796005 adayan 29/.test(travas()), 'arrastar na semana muda o dia', travas()); }
    { const a = await h.locator('.of-cs[data-k=m796005]').boundingBox(), c = await h.locator('[data-cel=gabriel]').nth(2).boundingBox(); await h.mouse.move(a.x + 8, a.y + 8); await h.mouse.down(); await h.mouse.move(c.x + 30, c.y + 30, { steps: 8 }); await h.mouse.up(); s = await aviso(h); ok(/Gabriel não faz montagem/.test(s), 'quem não monta não recebe', s); }

    // ── falta de meio dia ──
    await h.click(t('faltas')); await h.click(`${t('of-janela')} button:has-text("Janderson")`); await h.click(`${t('of-janela')} button:has-text("À tarde")`); await h.waitForSelector(t('efeito-numeros')); await foto(h, 'falta', false); ok(true, 'a falta mostra o efeito antes de registrar');
    await h.click(t('marcar-falta')); s = await aviso(h); ok(/Janderson sai 13h/.test(s) && psql('select de_min || \'-\' || ate_min from public.oficina_ausencias') === '780-1020', 'registrou a falta da tarde, sem pedir', s);
    await h.click(`${t('quadro')} .of-dias button >> nth=0`); await h.waitForSelector('text=sai 13h'); await foto(h, 'com-falta'); await h.goto(B + '/oficina/janderson'); ok(await h.locator('.of').count() > 0, 'a tela do técnico abre com a falta parcial');
    await abrir(h); await h.click(`${t('linha-janderson')} button:has-text("desfazer")`); await h.waitForSelector(`${t('efeito')}, ${t('of-aviso')}`); if (await h.locator(t('efeito')).count()) await h.click(t('confirmar')); await aviso(h); ok(psql('select count(*) from public.oficina_ausencias') === '0', 'desfez a falta');

    // ── vencidas ──
    await h.goto(B + '/pcp/programacao?abrir=datas'); await h.waitForSelector(t('datas')); ok(await h.locator(`${t('datas')} li`).count() === 2, 'uma janela para as 2 vencidas'); await foto(h, 'datas', false);
    const vazia = h.locator(`${t('datas')} li:has-text("79611") input`); if (!(await vazia.inputValue())) await vazia.fill('2027-01-06');
    await h.click(t('mandar-datas')); s = await aviso(h); ok(/mandada/.test(s), 'datas mandadas ao consultor', s); ok(psql('select count(*) from public.oficina_os where bling_id in (796010, 796011) and prazo_proposto is not null') === '2', 'guardou a proposta');
    ok(psql("select data_prevista from public.os_bling where bling_id = 796010") === '2026-12-10', 'a data no Bling não muda por aqui');

    for (const [w, nome] of [[1024, 'tablet'], [390, 'celular']]) { await h.setViewportSize({ width: w, height: 800 }); await abrir(h); await h.waitForTimeout(400); ok(await h.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${nome}: cabe na largura`); await foto(h, nome); await h.click(t('semana')); ok(await h.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${nome}: semana cabe`); await foto(h, `${nome}-semana`); }

    // ── sem o SQL novo, a tela abre ──
    psql("alter table public.oficina_travas rename to oficina_travas_x"); psql("notify pgrst, 'reload schema'"); await dorme(1500);
    try { await h.setViewportSize({ width: 1366, height: 900 }); await abrir(h); ok(await h.locator(t('falta-sql-programacao')).count() === 1, 'sem o SQL, avisa e continua mostrando'); }
    finally { psql('alter table public.oficina_travas_x rename to oficina_travas'); psql("notify pgrst, 'reload schema'"); }
    // A tela inicial reclama só por causa do relógio de teste: o navegador está em outra hora.
    const bons = erros.filter((e) => !/:3104\/ Minified React error #418|favicon|Failed to load resource|WebSocket/.test(e)); ok(!bons.length, `sem erro no navegador ${bons.slice(0, 3).join(' | ')}`);
  } catch (e) {
    ok(false, `parou: ${e.stack.split('\n').filter((l) => /Error|telas-programacao|waiting for/.test(l)).slice(0, 5).join(' ')}`);
    for (const c of browser.contexts()) for (const p of c.pages()) await foto(p, `erro-${browser.contexts().indexOf(c)}`).catch(() => {});
  } finally { psql('grant select on public.clientes to service_role; delete from public.contatos_bling where bling_id = 796900'); srv.kill(); ia.close(); psql("delete from public.ia_chamadas where tokens_entrada = 9000 or modelo = 'teste-limite' or (tarefa = 'chavinha' and not ok)"); if (!process.env.MANTER) limpar(); await browser.close(); }
  console.log(falhas ? `\n${falhas} falha(s)` : '\nTudo certo');
  process.exit(falhas ? 1 : 0);
})();
