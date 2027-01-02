/* eslint-disable @typescript-eslint/no-require-imports */
// Orçamento do técnico pela tela (gestor, 01/01/2027). Dados FICTÍCIOS (OS 7960xx), banco local, Bling e IA simulados aqui:
// nada sai da máquina e nada custa. Sobe o próprio servidor (precisa do build pronto).
// Uso: node --env-file=.env.local testes/telas-orcamento-tecnico.cjs [pasta-prints]
const { chromium } = require('playwright'), http = require('http'), { spawn } = require('child_process'), { createClient } = require('@supabase/supabase-js');
if (!/^https?:\/\/(127\.0\.0\.1|localhost)/.test(process.env.NEXT_PUBLIC_SUPABASE_URL)) { console.error('Recusado: só no banco local.'); process.exit(2); }
const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
const PORTA = 3117, B = `http://127.0.0.1:${PORTA}`, S = 'http://127.0.0.1:3999', T = 796000, prints = process.argv[2];
const t = (x) => `[data-teste="${x}"]`, dorme = (ms) => new Promise((r) => setTimeout(r, ms)), certo = (r) => { if (r.error) throw new Error(JSON.stringify(r.error)); return r.data; };
let falhas = 0;
const ok = (c, m, x) => { console.log((c ? 'OK    ' : 'FALHA ') + m + (c || x === undefined ? '' : ` → ${JSON.stringify(x)}`)); if (!c) falhas++; };
const sim = async (c, corpo) => (await fetch(S + c, corpo === undefined ? {} : { method: 'POST', body: JSON.stringify(corpo) })).json();
const LAUDO = 'Induzido em curto e escovas gastas. As peças listadas precisam ser trocadas.';
(async () => {
  const filhos = [spawn(process.execPath, ['testes/bling-simulado.mjs'], { stdio: 'ignore' })], fim = () => filhos.forEach((f) => f.kill()); process.on('exit', fim);
  let iaCai = false; const pediram = [];
  const ia = http.createServer((req, res) => { let c = ''; req.on('data', (d) => { c += d; }); req.on('end', () => {
    const j = JSON.parse(c); pediram.push(c); res.writeHead(iaCai ? 400 : 200, { 'content-type': 'application/json' });
    if (iaCai) return res.end('{}');
    const r = /Não faça mais perguntas/.test(c) ? { perguntas: [], laudo: LAUDO } : { perguntas: [{ pergunta: 'Como estava o induzido?', opcoes: ['Em curto', 'Gasto'] }], laudo: '' };
    res.end(JSON.stringify({ id: 'x', type: 'message', role: 'assistant', model: j.model, stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(r) }], usage: { input_tokens: 700, output_tokens: 90 } }));
  }); }).listen(3118, '127.0.0.1');
  const contas = { gestor: ['marcus.teste@exemplo.com', 'Gestor-12345', 'gestor', 'Marcus Teste'], pcp: ['henrique.pcp@exemplo.com', 'Pcp-12345', 'pcp', 'Henrique Teste'] };
  for (const [email, password, perfil, nome] of Object.values(contas)) {
    if ((await admin.from('usuarios').select('id').eq('email', email).maybeSingle()).data) continue;
    const u = certo(await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { nome }, app_metadata: { perfil } })); await dorme(500); certo(await admin.from('usuarios').update({ perfil, nome }).eq('id', u.user.id));
  }
  // As versões não podem ser apagadas nem pelo servidor: só o dono do banco local, com os gatilhos desligados. Leva também as sobras do teste da fila.
  const limpar = async () => {
    require('child_process').execFileSync('psql', [process.env.DB_URL || 'postgresql://postgres:postgres@127.0.0.1:54322/postgres', '-v', 'ON_ERROR_STOP=1', '-qc', `set session_replication_role = replica; ${['os_fila', 'os_autorizacoes', 'orcamento_versoes', 'orcamentos_tecnicos', 'os_localizacoes', 'vistas_conferidas', 'oficina_trabalhos', 'oficina_eventos', 'revisoes_ia', 'os_bling_itens', 'os_bling'].map((x) => `delete from public.${x} where ${x === 'os_bling_itens' ? 'os_bling_id' : 'bling_id'} between 100000 and 1900000;`).join(' ')}`]);
    certo(await admin.from('biblioteca_versoes').delete().eq('codigo_produto', 'ZTF226')); };
  await limpar();
  const config = async (v) => certo(await admin.from('parametros_loja').upsert({ chave: 'orcamento_tecnico', valor: { modo: 'todas', so_os: [], protecao: false, consultores: [], ...v } }));
  await config({ modo: 'desligado' });
  const agora = new Date().toISOString(), base = { ativo: true, cadastro_em: agora };
  certo(await admin.from('pecas_base').upsert([{ ...base, produto_id: 6002, codigo: 'ZT-0001-1', chave: 'ZT00011', nome: 'Rotor teste', preco: 50 }, { ...base, produto_id: 6003, codigo: 'ZT00022', chave: 'ZT00022', nome: 'Escova teste', preco: 10 }, { ...base, produto_id: 6050, codigo: 'ZT-608-2RS', chave: 'ZT6082RS', nome: 'ROLAMENTO 608 2RS MAKITA', preco: 15 }, { ...base, produto_id: 6061, codigo: 'ZT66667', chave: 'ZT66667', nome: 'Anel novo', preco: 5 }, { ...base, produto_id: 6062, codigo: 'ZT55556', chave: 'ZT55556', nome: 'TAMPA (ZT-5555-5)', preco: 7 }]));
  const pares = ['ZT66666', 'ZT55555']; await admin.from('pecas_de_para').delete().in('antigo', pares);
  certo(await admin.from('pecas_de_para').insert([{ fonte: 'vista_bosch', tipo: 'substituido', antigo: 'ZT66666', novo: 'ZT66667', novo_texto: 'ZT66667' }, { fonte: 'bling_nome', tipo: 'substituido', antigo: 'ZT55555', novo: 'ZT55556', novo_texto: 'ZT55556' }]));
  const v = certo(await admin.from('biblioteca_versoes').insert({ fabricante: 'Bosch', modelo: 'GBH 2-24 D', codigo_produto: 'ZTF226', tensao: '220V', apelidos: ['GBH224D'] }).select('id').single());
  const browser = await chromium.launch(), pg0 = await browser.newPage({ viewport: { width: 1000, height: 600 } });
  await pg0.setContent('<body style="margin:0;background:#fff"><div style="position:absolute;left:360px;top:200px;width:160px;height:160px;border:3px solid #333;font:60px sans-serif">3</div><div style="position:absolute;left:600px;top:200px;width:100px;height:160px;border:3px solid #333;font:60px sans-serif">4</div>');
  const png = await pg0.screenshot(); await pg0.close();
  certo(await admin.storage.from('biblioteca-tecnica').upload('teste/ztf226.png', png, { contentType: 'image/png', upsert: true }));
  certo(await admin.from('biblioteca_imagens').insert({ versao_id: v.id, pagina: 1, caminho: 'teste/ztf226.png', largura: 1000, altura: 600, bytes: png.length }));
  certo(await admin.from('biblioteca_pecas').insert([['3', 'ZT00011', 'ZT-0001-1', 'Rotor', 360, 520], ['4', 'ZT00022', 'ZT-0002-2', 'Escova', 600, 700], ['5', 'ZT99999', 'ZT-9999-9', 'Mola rara', 800, 850], ['6', 'ZT88888', 'ZT-8888-8', 'ROLAMENTO 8X22X7', 20, 80], ['7/1', 'ZT77771', 'ZT-7777-1', 'Chave 127V', 100, 150], ['7/2', 'ZT77772', 'ZT-7777-2', 'Chave 220V', 160, 210], ['8', 'ZT66666', 'ZT-6666-6', 'Anel', 220, 270], ['9', 'ZT55555', 'ZT-5555-5', 'Tampa', 280, 330]].map(([posicao, codigo, codigo_formatado, nome, x_min, x_max], i) => ({ versao_id: v.id, pagina: 1, ordem: i + 1, posicao, codigo, codigo_formatado, nome, x_min, x_max, y_min: 200, y_max: 360 }))));
  const hoje = agora.slice(0, 10), AB = { id: 632, valor: 0, nome: 'Em aberto' };
  const criar = async (n) => {
    const o = { equipamento: 'MARTELETE GBH 2-24 D 220V BOSCH', total: 100 };
    await sim('/__teste/os', { id: T + n, numero: String(79600 + n), data: hoje, dataPrevista: hoje, situacao: AB, contato: { id: 9007, nome: 'TESTE BSH' }, vendedor: { id: 1 }, ...o, descricaoProblema: 'parou de bater', observacoesServico: '', observacoesInternas: 'Taxa de orçamento R$ 70,00', desconto: { valor: 0, unidade: 'REAL' }, totalServicos: 100, totalPecas: 0, servicos: [{ produto: { id: 7001, nome: 'Mão de obra', codigo: 'MO-FUR' }, horas: 1, precoLista: 100, valorUnitario: 100, valorTotal: 100 }], pecas: [] });
    certo(await admin.from('os_bling').insert({ ...(n === 4 ? { contato_bling_id: 18597773706 } : {}), bling_id: T + n, numero: String(79600 + n), situacao_nome: 'Em aberto', situacao_id: 632, data: hoje, data_prevista: hoje, ...o, problema: 'parou de bater', bruto: {}, origem: 'importacao' }));
  };
  for (const n of [1, 2, 3, 4]) await criar(n);
  filhos.push(spawn('node', ['node_modules/next/dist/bin/next', 'start', '-p', String(PORTA)], { env: { ...process.env, ANTHROPIC_API_KEY: 'chave-de-teste', ANTHROPIC_BASE_URL: 'http://127.0.0.1:3118' }, stdio: ['ignore', 'ignore', 'inherit'] }));
  for (let i = 0; i < 60 && !(await fetch(B + '/login').then((r) => r.ok, () => false)); i++) await dorme(500);
  const erros = [], entrar = async (c, vp = { width: 1366, height: 900 }) => { const p = await (await browser.newContext({ viewport: vp })).newPage(); p.setDefaultTimeout(15000); p.on('pageerror', (e) => erros.push(e.message)); await p.goto(B + '/login'); await p.fill('#email', c[0]); await p.fill('#senha', c[1]); await p.click('button[type=submit]'); await p.waitForURL(B + '/'); return p; };
  const foto = async (p, n) => { if (prints) await p.screenshot({ path: `${prints}/${n}.png` }); }, orc = async (n) => (await admin.from('orcamentos_tecnicos').select('*').eq('bling_id', T + n).maybeSingle()).data;
  const esperar = async (f, ms = 15000) => { const ate = Date.now() + ms; let x; while (!(x = await f()) && Date.now() < ate) await dorme(300); return x; };
  try {
    const g = await entrar(contas.gestor), rr = await g.request.get(B + '/api/bling/conectar', { maxRedirects: 0 });
    await g.goto(`${B}/api/bling/retorno?code=codigo-ok&state=${new URL(rr.headers()['location']).searchParams.get('state')}`);
    const p = await entrar(contas.pcp); let dono = '';
    for (const x of ['janderson', 'adayan']) { await p.goto(`${B}/oficina/${x}`); if ((await p.content()).includes('79601')) { dono = x; break; } }
    ok(dono, 'a OS de teste está na sequência de um técnico'); ok(!(await p.locator(t('orcar-79601')).count()), 'desligado: a tela continua como hoje');

    // liga pelo quadro do gestor, só numa OS
    await g.goto(B + '/consultor'); await g.click(`${t('orc-config')} summary`); await g.selectOption('#orc-modo', 'escolhidas'); await g.fill('#orc-os', '79601 79602 79604'); await g.click(t('orc-config-salvar')); await g.locator('.mensagem.ok', { hasText: 'Salvo' }).waitFor(); ok(await esperar(async () => await g.inputValue('#orc-modo') === 'escolhidas'), 'o quadro mostra o que ficou salvo');
    await p.goto(`${B}/oficina/${dono}`);
    const abrir = async (n, q = p) => {
      const b = q.locator(['retomar-', 'orcar-'].map((x) => t(x + (79600 + n))).join(', ')), unica = q.locator(`${t('abrir-orcamento')}, ${t('comecar')}`);
      await b.or(unica).first().waitFor(); await (await b.count() ? b.first() : unica.first()).click(); await q.locator(t('orc')).waitFor();
    };
    const salvo = (q = p) => q.locator(t('orc-salvo'), { hasText: /^Salvo$/ }).waitFor(), pecas = (q = p) => q.locator(t('orc-peca')), linha = (nome) => pecas().filter({ hasText: nome });
    const trechos = async (n) => certo(await admin.from('oficina_trabalhos').select('pessoa, fim, motivo, resultado').eq('bling_id', T + n).eq('tipo', 'o').order('inicio'));
    ok(!(await p.locator(t('orcar-79603')).count()), 'só as OS escolhidas ganham o botão'); ok(!(await p.content()).includes('79604'), 'OS de teste não entra na tela do técnico');
    await abrir(1); await p.locator(t('orc-vista')).waitFor();
    let txt = await p.locator('.orc-tela').innerText(); ok(['OS 79601', 'GBH 2-24 D', '220V', 'Cliente sem cadastro', 'parou de bater', 'Mão de obra'].every((x) => txt.includes(x)), 'cabeçalho com a máquina, o cliente, o problema e o serviço', txt.slice(0, 400));
    ok(!/R\$/.test(txt), 'sem valores na tela do técnico'); ok((await trechos(1)).length === 1 && !(await trechos(1))[0].fim, 'começou: o cronômetro liga sozinho');

    // em lote: um errado não perde os outros
    await p.fill(t('orc-nums'), '3 4 7 77 3'); await p.click(t('orc-nums-ver')); await p.locator(t('orc-lote')).waitFor(); txt = await p.locator(t('orc-lote')).innerText();
    ok(/Não está na lista/.test(txt) && /repetido/.test(txt) && /Mais de uma opção/.test(txt) && await p.locator(t('orc-lote-por')).isDisabled(), 'lote: aponta o que não achou, o repetido e pede a escolha', txt); await foto(p, '1-lote');
    await p.locator('label', { hasText: 'Chave 220V' }).click(); await p.click(t('orc-lote-por')); await pecas().nth(2).waitFor();
    ok(await p.inputValue(t('orc-nums')) === '77' && (await pecas().locator('.orc-qtd b').allInnerTexts()).every((x) => x === '1'), 'lote: lança com quantidade 1 e deixa só o número errado para corrigir');
    await p.click('button[aria-label="Peça 3, Rotor"]'); await p.locator(t('orc-repetida')).waitFor(); ok(await pecas().count() === 3, 'peça repetida avisa e não soma'); await p.click('text=Deixar como está');
    await p.click('button[aria-label^="Mais uma: Escova"]');
    await p.click(t('orc-pos-6')); await linha('ROLAMENTO 8X22X7').locator(t('orc-usar')).first().click(); await linha('ROLAMENTO 608 2RS MAKITA').waitFor(); ok(/No lugar de/.test(await linha('608 2RS').innerText()) && /ZT-8888-8/.test(await linha('608 2RS').innerText()), 'rolamento: sugere o 2RS da loja, o técnico confirma e a referência original fica'); txt = await linha('608 2RS').locator(t('orc-codigos')).innerText(); ok(/ZT-8888-8/.test(txt) && /ZT-608-2RS/.test(txt) && /Origem: .*confirmado pelo técnico/.test(txt), 'mostra os dois códigos e a origem', txt);
    await linha('Chave 220V').locator('text=Tirar').click();
    await p.waitForFunction(() => /Disponível|Sem estoque|não confirmada|Comprometida/.test(document.querySelector('[data-teste="orc-peca"] [data-teste="orc-estoque"]')?.textContent ?? '')); ok(true, 'estoque em palavras, só consulta');
    await p.click('text=Peça sem cadastro'); await p.fill(t('orc-livre-nome'), 'Mola adaptada'); await p.click(t('orc-livre')); await linha('Mola adaptada').locator(t('orc-fora')).waitFor(); ok(true, 'peça fora da lista pede a equivalência ou o porquê');

    // finalizar cedo demais: diz tudo o que falta, e não sai
    await p.click(t('orc-finalizar')); txt = await p.locator(t('orc-falta')).innerText(); ok(/Mola adaptada/.test(txt) && /Falta o laudo/.test(txt) && /onde a máquina desmontada/.test(txt), 'finalizar sem laudo e sem localização não passa', txt); await foto(p, '2-falta');
    await p.fill(t('orc-fora-porque'), 'a original não existe mais');

    // IA
    iaCai = true; await p.click(t('orc-ia')); await p.locator(t('orc-ia-erro')).waitFor(); ok(await pecas().count() === 4, 'IA fora do ar: nada se perde e dá para escrever à mão');
    iaCai = false; await p.click(t('orc-ia')); await p.locator(t('orc-perguntas')).waitFor(); await p.locator('label', { hasText: 'Em curto' }).click(); await p.click(t('orc-responder'));
    await p.waitForFunction((l) => document.querySelector('[data-teste="orc-laudo"]').value === l, LAUDO); ok(/Em curto/.test(pediram.at(-1)) && !/TESTE BSH/.test(pediram.join('')), 'a IA pergunta, usa a resposta e não recebe o nome do cliente');
    await p.check(t('orc-laudo-ok')); await p.click('button[aria-label^="Menos uma: Escova"]'); ok(!(await p.isChecked(t('orc-laudo-ok'))), 'mudou peça: o laudo precisa ser conferido de novo'); await p.click('button[aria-label^="Mais uma: Escova"]'); await p.check(t('orc-laudo-ok'));
    await p.fill(t('orc-local'), 'urgente'); ok(/não parece uma posição/.test(await p.locator('.orc-dir').innerText()), 'lugar que não é prateleira é recusado'); await p.fill(t('orc-local'), 'b3'); await p.locator(t('orc-local')).blur(); ok(await p.inputValue(t('orc-local')) === 'B-03', 'escreve B-03 do jeito certo');

    // segundo monitor
    const [j] = await Promise.all([p.waitForEvent('popup'), p.click(t('orc-janela'))]); await j.locator(t('orc-vista')).waitFor(); await j.locator('.orc-janela .of-s', { hasText: 'entra no orçamento aberto' }).waitFor(); await j.click(t('orc-pos-5')); await linha('Mola rara').waitFor(); await j.locator(`${t('orc-pos-5')}[aria-pressed=true]`).waitFor(); ok(true, 'outra janela: o toque na vista entra no orçamento'); if (prints) await j.screenshot({ path: `${prints}/3-janela.png` }); await j.close();
    await p.check(t('orc-laudo-ok')); await salvo(); await foto(p, '4-tela');

    // vista: conferida, errada e de volta
    await p.click(t('orc-vista-certa')); await p.locator(t('orc-vista-conf'), { hasText: 'Conferida por' }).waitFor(); ok((await admin.from('vistas_conferidas').select('situacao, autor').eq('bling_id', T + 1)).data?.[0]?.situacao === 'correta', 'vista conferida fica registrada com o nome');

    // papel sai do que está salvo e não finaliza
    await p.click(t('orc-imprimir')); await p.locator(t('orc-imp-a4')).waitFor(); await salvo(); const f = await p.context().newPage(); await f.goto(`${B}/oficina/papel/${T + 1}`); txt = await f.locator(t('papel')).innerText();
    ok(/RASCUNHO/.test(txt) && /79601/.test(txt) && /B-03/.test(txt) && /Mola rara/.test(txt) && !/R\$/.test(txt) && (await orc(1)).estado === 'rascunho', 'papel A4: rascunho, lugar, peças, sem valores, e não finaliza', txt); if (prints) { await f.emulateMedia({ media: 'print' }); await f.screenshot({ path: `${prints}/5-papel.png` }); } await f.close();

    // sem internet: guarda no computador, recupera ao reabrir
    await p.context().setOffline(true); await p.fill(t('orc-obs'), 'anotado sem internet'); await p.locator(t('orc-salvo'), { hasText: 'Guardado neste computador' }).waitFor(); ok(true, 'sem internet avisa que está guardado');
    await p.context().setOffline(false); await p.reload(); await abrir(1); await p.waitForFunction(() => document.querySelector('[data-teste="orc-obs"]')?.value === 'anotado sem internet'); ok(await esperar(async () => (await orc(1)).conteudo.observacao === 'anotado sem internet'), 'recarregou a página: volta de onde parou e salva');

    // outra pessoa
    const q = await entrar(contas.gestor); await q.goto(`${B}/oficina/${dono}`); await q.locator(t('abrir-orcamento')).click(); await q.locator(t('orc-outro')).waitFor(); ok(true, 'segunda pessoa é avisada e não edita'); await q.context().close();

    // pausar, começar outra, retomar
    // divisão arrastável, lançamento sempre à mão, áreas e fila
    const larg = () => p.locator(t('orc-esq')).evaluate((x) => x.getBoundingClientRect().width), antesL = await larg(), dv = await p.locator(t('orc-divisa')).boundingBox();
    await p.mouse.move(dv.x + 6, dv.y + 200); await p.mouse.down(); await p.mouse.move(dv.x + 156, dv.y + 200, { steps: 4 }); await p.mouse.up(); const depoisL = await larg(); ok(depoisL - antesL > 90, 'arrastar a divisão aumenta o desenho', [antesL, depoisL]); await foto(p, '12-dividido'); await p.setViewportSize({ width: 1536, height: 695 }); await foto(p, '14-notebook'); await p.click(t('orc-encolher')); await foto(p, '15-curta'); await p.click(t('orc-encolher')); await p.setViewportSize({ width: 1366, height: 900 });
    await p.locator(t('orc-rola')).evaluate((x) => { x.scrollTop = x.scrollHeight; }); ok(await p.locator(t('orc-nums')).evaluate((x) => { const r = x.getBoundingClientRect(); return document.elementFromPoint(r.x + 20, r.y + 10) === x; }), 'com a lista rolada até o fim, o campo de lançar continua à mão');
    await p.locator(t('orc-divisa')).dblclick(); ok(Math.abs(await larg() - antesL) < 3, 'dois toques voltam ao normal');
    await p.click(`button${t('orc-area-laudo')}`); ok(!(await p.locator(t('orc-laudo')).isVisible()) && /Falta|Pronto/.test(await p.locator(`button${t('orc-area-laudo')}`).innerText()), 'área fechada continua dizendo se falta'); await p.click(`button${t('orc-area-laudo')}`);
    await p.click(t('orc-fila-ver')); await p.locator(t('orc-fila-79602')).waitFor(); ok(!(await p.locator(t('orc-fila-79601')).count()) && await p.inputValue(t('orc-obs')) === 'anotado sem internet', 'a fila abre ao lado e o orçamento continua lá'); await foto(p, '13-fila');
    ok(/às/.test(await p.locator(t('orc-planejado')).innerText()) && /h/.test(await p.locator(t('orc-comecou')).innerText()) && /h/.test(await p.locator(t('orc-previsao')).innerText()), 'planejado, começo e previsão à vista', await p.locator('.orc-cab').innerText());

    // pausar na hora, motivo opcional, retomar; começar outra pela fila
    await p.click(t('orc-pausar')); await p.locator(t('orc-pausado')).waitFor(); let tr = await trechos(1); ok(tr.every((x) => x.fim) && tr.at(-1).motivo === 'Pausa' && (await sim(`/__teste/os/${T + 1}`)).situacao.id === 632, 'um toque em Pausar para o cronômetro, sem pedir motivo', tr); await foto(p, '6-pausar');
    await p.click('text=Consultar informação técnica'); await p.locator(t('orc-motivo-ok')).waitFor(); tr = await trechos(1); ok(/Consultar/.test(tr.at(-1).motivo), 'o motivo é opcional e fica anotado depois', tr);
    await p.click(t('orc-retomar')); await p.locator(t('orc-pausar')).waitFor(); ok((await trechos(1)).filter((x) => !x.fim).length === 1 && await p.inputValue(t('orc-obs')) === 'anotado sem internet', 'retoma com tudo guardado');
    await p.click(t('orc-fila-abrir-79602')); await p.click(t('orc-fila-trocar-79602')); await p.locator('.orc-os', { hasText: '79602' }).waitFor(); await p.locator(t('orc-vista')).waitFor(); ok((await trechos(1)).every((x) => x.fim), 'abrir outra pela fila pausa a primeira'); await p.click(t('orc-fila-fechar'));
    await p.fill(t('orc-nums'), '4'); await p.click(t('orc-nums-ver')); await p.click(t('orc-lote-por')); await pecas().first().waitFor(); await p.fill(t('orc-laudo'), 'Escovas gastas, motor limpo e em bom estado.'); await p.check(t('orc-laudo-ok')); await salvo(); await p.click(t('orc-voltar'));
    await abrir(1); tr = await trechos(2); ok(tr.at(-1).fim && /começou outra máquina/.test(tr.at(-1).motivo) && (await trechos(1)).filter((x) => !x.fim).length === 1, 'retomar a primeira pausa a segunda sozinho: um cronômetro por técnico', tr); ok((await orc(1)).estado === 'rascunho' && (await orc(2)).estado === 'rascunho', 'dois rascunhos ao mesmo tempo');

    // finalizar com pendência, com o Bling fora do ar: um clique
    await sim('/__teste/queda', { modo: 'fora', vezes: 50 }); await p.waitForFunction(() => document.querySelector('[data-teste="orc-laudo-ok"]')); await p.check(t('orc-laudo-ok')); await p.click(t('orc-finalizar'));
    await p.locator(t('orc-enviados'), { hasText: '79601' }).waitFor(); ok((await orc(1)).estado === 'concluido' && (await orc(1)).envio === 'fila' && /aguardando sincronização/.test(await p.locator(t('orc-enviados')).innerText()) && (await trechos(1)).at(-1).resultado, 'Bling fora do ar: conclui em um clique, encerra o tempo e avisa que falta sincronizar', await trechos(1)); await foto(p, '8-concluido');
    await g.goto(B + '/consultor'); await g.locator(t('orc-pend-79601')).waitFor(); ok(/entrando no Bling/.test(await g.locator(t('orc-pend-79601')).innerText()), 'consultor vê a pendência e que ainda não entrou no Bling');
    await esperar(async () => certo(await admin.from('os_fila').select('estado, tentativas').eq('bling_id', T + 1).eq('tipo', 'orcamento')).some((x) => x.estado === 'pendente' && x.tentativas > 0), 60000); await sim('/__teste/queda', { modo: '' });

    // celular
    const m = await entrar(contas.pcp, { width: 390, height: 800 }); await m.goto(`${B}/oficina/${dono}`); await m.locator(`${t('orc-enviados')} button`).first().click(); await m.locator(t('orc-concluido')).waitFor(); await m.click(t('orc-corrigir')); await m.locator(t('orc-vista')).waitFor();
    ok((await orc(1)).estado === 'rascunho', 'Corrigir reabre enquanto está Em aberto'); ok(await m.evaluate(() => Math.max(document.documentElement.scrollWidth, document.querySelector('.orc-tela').scrollWidth) <= innerWidth + 1), 'cabe no celular', await m.evaluate(() => document.querySelector('.orc-tela').scrollWidth)); await foto(m, '9-celular');
    if (!(await m.isChecked(t('orc-laudo-ok')))) await m.check(t('orc-laudo-ok')); await m.click(t('orc-finalizar')); ok(await esperar(async () => (await orc(1)).envio === 'confirmado', 25000), 'concluído de novo: entra no Bling', await orc(1)); await m.context().close();
    const os1 = await sim(`/__teste/os/${T + 1}`); ok(os1.total === 185 && os1.situacao.id === 635 && /LOCALIZAÇÃO ATUAL: B-03/.test(os1.observacoesInternas) && /Mola rara/.test(os1.observacoesInternas), 'Bling: parcial, com a pendência e o lugar da máquina nas observações', os1);
    await p.goto(`${B}/oficina/${dono}`); await abrir(2); await p.fill(t('orc-local'), 'PISO'); if (!(await p.isChecked(t('orc-laudo-ok')))) await p.check(t('orc-laudo-ok')); await p.click(t('orc-finalizar')); ok(await esperar(async () => (await orc(2)).envio === 'confirmado', 25000), 'segunda OS entra no Bling sozinha', await orc(2));
    const os2 = await sim(`/__teste/os/${T + 2}`); ok(os2.total === 110 && os2.situacao.id === 635 && /Taxa de orçamento R\$ 70,00/.test(os2.observacoesInternas), 'Bling: total, Orçada e taxa preservada', os2);

    await g.goto(`${B}/oficina`); txt = await g.locator(t('tempo-79601')).innerText(); ok(/previsto/.test(txt) && /pausa/.test(txt) && /terminado/.test(txt) && /Janderson|Adayan/.test(txt), 'PCP vê o tempo, o previsto e as pausas', txt); await foto(g, '11-tempos');
    // OS TESTE BSH: só o gestor, fora da programação
    const pt = await p.goto(`${B}/oficina/teste`); ok(pt.status() === 404 || !(await p.content()).includes('79604'), 'a tela de teste é só do gestor'); await g.click('a[href="/oficina/teste"]'); await g.waitForURL('**/oficina/teste'); await abrir(4, g); await g.locator(t('orc-vista')).waitFor(); ok((await trechos(4))[0]?.pessoa === 'teste', 'gestor experimenta na OS de teste, sem usar o tempo de ninguém');
    await g.fill(t('orc-nums'), '8 9'); await g.click(t('orc-nums-ver')); await g.click(t('orc-lote-por')); await pecas(g).nth(1).waitFor(); txt = await pecas(g).filter({ hasText: 'Anel novo' }).innerText(); ok(/ZT-6666-6/.test(txt) && /ZT66667/.test(txt) && /O fabricante trocou o código/.test(txt), 'troca do fabricante entra com os dois códigos e a origem', txt);
    const tp = pecas(g).filter({ hasText: 'Tampa' }).first(); await tp.locator(t('orc-usar')).first().waitFor(); ok(/Sem cadastro/.test(await tp.innerText()), 'troca que só a loja escreveu não entra sozinha: é sugestão', await tp.innerText()); await tp.locator(t('orc-usar')).first().click(); await pecas(g).filter({ hasText: 'cita o código original, confirmado pelo técnico' }).waitFor(); ok(true, 'o técnico confirma e a origem fica escrita'); await foto(g, '10-teste'); await g.click(t('orc-pausar')); await g.click('text=Continuar depois'); await g.locator(t('comecado-79604')).waitFor(); await g.goto(`${B}/oficina`); await g.locator(t('tempos-orcamento')).waitFor(); ok(!(await g.content()).includes('79604'), 'a OS de teste não aparece nos tempos nem na agenda do setor');

    const esc = (await sim('/__escritas')).escritas; ok(esc.every((e) => /^\/ordens\/servico\/\d+(\/situacoes\/\d+)?$/.test(e.caminho)), 'nenhuma escrita em estoque, pedido ou conta', esc);
    ok(!erros.length, 'sem erro na tela', erros);
  } catch (e) { falhas++; console.error('PAROU', e.message); const ps = browser.contexts().flatMap((c) => c.pages()); for (const [i, x] of ps.entries()) await x.screenshot({ path: `/tmp/parou-${i}.png` }).catch(() => {}); }
  await config({ modo: 'desligado' }); await limpar(); await browser.close(); ia.close(); fim(); console.log(falhas ? `${falhas} falha(s)` : 'tudo certo'); process.exit(falhas ? 1 : 0);
})();
