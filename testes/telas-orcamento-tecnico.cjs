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
    require('child_process').execFileSync('psql', [process.env.DB_URL || 'postgresql://postgres:postgres@127.0.0.1:54322/postgres', '-v', 'ON_ERROR_STOP=1', '-qc', `set session_replication_role = replica; ${['os_fila', 'os_autorizacoes', 'orcamento_versoes', 'orcamentos_tecnicos', 'os_localizacoes', 'oficina_trabalhos', 'oficina_eventos', 'revisoes_ia', 'os_bling_itens', 'os_bling'].map((x) => `delete from public.${x} where ${x === 'os_bling_itens' ? 'os_bling_id' : 'bling_id'} between ${T} and 1900000;`).join(' ')}`]);
    certo(await admin.from('biblioteca_versoes').delete().eq('codigo_produto', 'ZTF226')); };
  await limpar();
  const config = async (v) => certo(await admin.from('parametros_loja').upsert({ chave: 'orcamento_tecnico', valor: { modo: 'todas', so_os: [], protecao: false, consultores: [], ...v } }));
  await config({ modo: 'desligado' });
  const agora = new Date().toISOString(), base = { ativo: true, cadastro_em: agora };
  certo(await admin.from('pecas_base').upsert([{ ...base, produto_id: 6002, codigo: 'ZT-0001-1', chave: 'ZT00011', nome: 'Rotor teste', preco: 50 }, { ...base, produto_id: 6003, codigo: 'ZT00022', chave: 'ZT00022', nome: 'Escova teste', preco: 10 }]));
  const v = certo(await admin.from('biblioteca_versoes').insert({ fabricante: 'Bosch', modelo: 'GBH 2-24 D', codigo_produto: 'ZTF226', tensao: '220V', apelidos: ['GBH224D'] }).select('id').single());
  const browser = await chromium.launch(), pg0 = await browser.newPage({ viewport: { width: 1000, height: 600 } });
  await pg0.setContent('<body style="margin:0;background:#fff"><div style="position:absolute;left:360px;top:200px;width:160px;height:160px;border:3px solid #333;font:60px sans-serif">3</div><div style="position:absolute;left:600px;top:200px;width:100px;height:160px;border:3px solid #333;font:60px sans-serif">4</div>');
  const png = await pg0.screenshot(); await pg0.close();
  certo(await admin.storage.from('biblioteca-tecnica').upload('teste/ztf226.png', png, { contentType: 'image/png', upsert: true }));
  certo(await admin.from('biblioteca_imagens').insert({ versao_id: v.id, pagina: 1, caminho: 'teste/ztf226.png', largura: 1000, altura: 600, bytes: png.length }));
  certo(await admin.from('biblioteca_pecas').insert([['3', 'ZT00011', 'ZT-0001-1', 'Rotor', 360, 520], ['4', 'ZT00022', 'ZT-0002-2', 'Escova', 600, 700], ['5', 'ZT99999', 'ZT-9999-9', 'Mola rara', 800, 850]].map(([posicao, codigo, codigo_formatado, nome, x_min, x_max], i) => ({ versao_id: v.id, pagina: 1, ordem: i + 1, posicao, codigo, codigo_formatado, nome, x_min, x_max, y_min: 200, y_max: 360 }))));
  const hoje = agora.slice(0, 10), AB = { id: 632, valor: 0, nome: 'Em aberto' };
  const criar = async (n) => {
    const o = { equipamento: 'MARTELETE GBH 2-24 D 220V BOSCH', total: 100 };
    await sim('/__teste/os', { id: T + n, numero: String(79600 + n), data: hoje, dataPrevista: hoje, situacao: AB, contato: { id: 9007, nome: 'TESTE BSH' }, vendedor: { id: 1 }, ...o, descricaoProblema: 'parou de bater', observacoesServico: '', observacoesInternas: 'Taxa de orçamento R$ 70,00', desconto: { valor: 0, unidade: 'REAL' }, totalServicos: 100, totalPecas: 0, servicos: [{ produto: { id: 7001, nome: 'Mão de obra', codigo: 'MO-FUR' }, horas: 1, precoLista: 100, valorUnitario: 100, valorTotal: 100 }], pecas: [] });
    certo(await admin.from('os_bling').insert({ bling_id: T + n, numero: String(79600 + n), situacao_nome: 'Em aberto', situacao_id: 632, data: hoje, data_prevista: hoje, ...o, problema: 'parou de bater', bruto: {}, origem: 'importacao' }));
  };
  for (const n of [1, 2, 3]) await criar(n);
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
    await g.goto(B + '/consultor'); await g.click(`${t('orc-config')} summary`); await g.selectOption('#orc-modo', 'escolhidas'); await g.fill('#orc-os', '79601 79602'); await g.click(t('orc-config-salvar')); await g.locator('.mensagem.ok', { hasText: 'Salvo' }).waitFor(); ok(await esperar(async () => await g.inputValue('#orc-modo') === 'escolhidas'), 'o quadro mostra o que ficou salvo');
    await p.goto(`${B}/oficina/${dono}`);
    const abrir = async (n, q = p) => { await q.locator(`${t('orcar-' + (79600 + n))}, ${t('abrir-orcamento')}`).first().waitFor(); const b = q.locator(t('orcar-' + (79600 + n))); await (await b.count() ? b.first() : q.locator(t('abrir-orcamento'))).click(); await q.locator(t('orc')).waitFor(); };
    ok(!(await p.locator(t('orcar-79603')).count()), 'só as OS escolhidas ganham o botão');
    await abrir(1); await p.locator(t('orc-vista')).waitFor(); await foto(p, '1-aberto');

    // peças pelo desenho, pela lista, pela busca e sem cadastro
    await p.click('button[aria-label="Peça 3, Rotor"]'); await p.locator(t('orc-peca')).first().waitFor();
    await p.click(t('orc-pos-4')); await p.locator(t('orc-peca')).nth(1).waitFor(); await p.click('button[aria-label^="Mais uma: Escova"]');
    let txt = await p.locator(t('orc')).innerText();
    ok(/Total R\$\s170,00/.test(txt), 'soma: 50 + 2 x 10 + 100', txt.match(/Total.*/)?.[0]); await p.waitForFunction(() => /livres?/.test(document.querySelector('[data-teste="orc-peca"]').textContent)); ok(true, 'mostra o disponível de cada peça');
    await p.click('button[aria-label="Peça 3, Rotor"]'); await p.waitForFunction(() => document.querySelectorAll('[data-teste="orc-peca"]').length === 1); ok(true, 'tocar de novo tira a peça');
    await p.fill(t('orc-busca'), 'rotor'); await p.keyboard.press('Enter'); await p.locator(t('orc-achada')).first().click(); await p.locator(t('orc-peca')).nth(1).waitFor(); ok(true, 'busca por nome inclui a peça');
    await p.click('button[aria-label="Peça 3, Rotor"]'); await p.locator('button[aria-label="Peça 3, Rotor"][aria-pressed=true]').waitFor(); ok(await p.locator(t('orc-peca')).count() === 2 && await p.locator('button[aria-label="Mais uma: Rotor teste"]').locator('xpath=preceding-sibling::b').innerText() === '1', 'tocar no desenho a peça que veio da busca não soma outra');
    await p.click(t('orc-pos-5')); await p.locator('text=Sem cadastro, o consultor resolve').waitFor(); ok(true, 'peça do desenho sem cadastro entra como pendência');

    // IA
    iaCai = true; await p.click(t('orc-ia')); await p.locator(t('orc-ia-erro')).waitFor(); ok(await p.locator(t('orc-peca')).count() === 3, 'IA fora do ar: nada se perde e dá para escrever à mão');
    iaCai = false; await p.click(t('orc-ia')); await p.locator(t('orc-perguntas')).waitFor(); await p.locator('label', { hasText: 'Em curto' }).click(); await foto(p, '2-perguntas'); await p.click(t('orc-responder'));
    await p.waitForFunction((l) => document.querySelector('[data-teste="orc-laudo"]').value === l, LAUDO); ok(/Em curto/.test(pediram.at(-1)) && !/TESTE BSH/.test(pediram.join('')), 'a IA pergunta, usa a resposta e não recebe o nome do cliente');
    await p.fill(t('orc-local'), 'b-03');

    // sem internet: guarda no computador, recupera ao reabrir
    await p.locator(t('orc-salvo'), { hasText: /^Salvo$/ }).waitFor(); await p.context().setOffline(true); await p.fill(t('orc-obs'), 'anotado sem internet'); await p.locator(t('orc-salvo'), { hasText: 'Guardado neste computador' }).waitFor(); ok(true, 'sem internet avisa que está guardado');
    await p.context().setOffline(false); await p.reload(); await abrir(1); await p.waitForFunction(() => document.querySelector('[data-teste="orc-obs"]')?.value === 'anotado sem internet'); await esperar(async () => (await orc(1)).conteudo.observacao === 'anotado sem internet'); ok((await orc(1)).conteudo.observacao === 'anotado sem internet', 'recarregou a página: volta de onde parou e salva');

    // outra pessoa
    const q = await entrar(contas.gestor); await q.goto(`${B}/oficina/${dono}`); await (await q.locator(t('orcar-79601')).count() ? q.locator(t('orcar-79601')).first() : q.locator(t('abrir-orcamento'))).click(); await q.locator(t('orc-outro')).waitFor(); ok(true, 'segunda pessoa é avisada e não edita'); await q.close();

    // vários rascunhos
    await p.click('text=Guardar e fechar'); await abrir(2); await p.click(t('orc-pos-4')); await p.locator(t('orc-peca')).first().waitFor(); await p.fill(t('orc-laudo'), 'Escovas gastas, motor limpo e em bom estado.'); await p.locator(t('orc-salvo'), { hasText: /^Salvo$/ }).waitFor(); await p.click('text=Guardar e fechar'); ok((await orc(1)).estado === 'rascunho' && (await orc(2)).estado === 'rascunho', 'duas máquinas em rascunho ao mesmo tempo');

    // concluir com pendência, com o Bling fora do ar
    await sim('/__teste/queda', { modo: 'fora', vezes: 50 }); await abrir(1); await p.click(t('orc-concluir')); await p.locator(t('orc-revisar')).waitFor(); ok(await p.locator(t('orc-confirmar')).isDisabled(), 'só conclui depois de conferir'); await p.click(t('orc-confirma')); await foto(p, '3-revisar'); await p.click(t('orc-confirmar'));
    await p.locator(t('orc-enviados'), { hasText: '79601' }).waitFor(); ok((await orc(1)).estado === 'concluido' && (await orc(1)).envio === 'fila', 'Bling fora do ar: o técnico conclui e fica na fila'); await foto(p, '4-enviado');
    // pendência no consultor
    await g.goto(B + '/consultor'); await g.locator(t('orc-pend-79601')).waitFor(); await foto(g, '5-consultor'); ok(/entrando no Bling/.test(await g.locator(t('orc-pend-79601')).innerText()), 'consultor vê a pendência e que ainda não entrou no Bling');
    await esperar(async () => certo(await admin.from('os_fila').select('estado, tentativas').eq('bling_id', T + 1).eq('tipo', 'orcamento')).some((x) => x.estado === 'pendente' && x.tentativas > 0), 60000); await sim('/__teste/queda', { modo: '' });
    // tela no celular: nada passa da largura
    const m = await entrar(contas.pcp, { width: 390, height: 800 }); await m.goto(`${B}/oficina/${dono}`); await m.locator(`${t('orc-enviados')} button`).first().click(); await m.locator(t('orc-concluido')).waitFor(); await m.click(t('orc-corrigir')); await m.locator(`${t('orc')}, ${t('orc-aviso')}, .of-r`).first().waitFor(); await m.locator(t('orc-vista')).waitFor();
    ok((await orc(1)).estado === 'rascunho', 'Corrigir reabre enquanto está Em aberto'); ok(await m.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'cabe no celular', await m.evaluate(() => document.documentElement.scrollWidth)); await foto(m, '6-celular');
    await m.click(t('orc-concluir')); await m.click(t('orc-confirma')); await m.click(t('orc-confirmar')); ok(await esperar(async () => (await orc(1)).envio === 'confirmado'), 'concluído de novo: entra no Bling');
    const os1 = await sim(`/__teste/os/${T + 1}`); ok(os1.total === 170 && os1.situacao.id === 635 && /LOCALIZAÇÃO ATUAL: B-03/.test(os1.observacoesInternas) && /Mola rara/.test(os1.observacoesInternas), 'Bling: parcial, com a pendência e o lugar da máquina nas observações', os1);
    await g.reload(); await g.locator(t('orc-pend-79601')).locator('input[name=como]').fill('Entrou com outro código'); await g.locator(t('orc-pend-79601')).locator(t('resolver')).click(); ok(await esperar(async () => (await orc(1)).pendencias === 0), 'consultor resolve a pendência'); ok(await esperar(async () => !/PENDENTE/.test((await sim(`/__teste/os/${T + 1}`)).observacoesInternas)), 'e a marca de pendência sai da OS no Bling');
    // segunda OS, com o Bling normal
    await abrir(2); await p.click(t('orc-concluir')); await p.click(t('orc-confirma')); await p.click(t('orc-confirmar')); ok(await esperar(async () => (await orc(2)).envio === 'confirmado'), 'segunda OS entra no Bling sozinha', await orc(2));
    const os2 = await sim(`/__teste/os/${T + 2}`); ok(os2.total === 110 && os2.situacao.id === 635 && /Taxa de orçamento R\$ 70,00/.test(os2.observacoesInternas), 'Bling: total, Orçada e taxa preservada', os2);

    const esc = (await sim('/__escritas')).escritas; ok(esc.every((e) => /^\/ordens\/servico\/\d+(\/situacoes\/\d+)?$/.test(e.caminho)), 'nenhuma escrita em estoque, pedido ou conta', esc);
    ok(!erros.length, 'sem erro na tela', erros);
  } catch (e) { falhas++; console.error('PAROU', e.message); const ps = browser.contexts().flatMap((c) => c.pages()); for (const [i, x] of ps.entries()) await x.screenshot({ path: `/tmp/parou-${i}.png` }).catch(() => {}); }
  await config({ modo: 'desligado' }); await limpar(); await browser.close(); ia.close(); fim(); console.log(falhas ? `${falhas} falha(s)` : 'tudo certo'); process.exit(falhas ? 1 : 0);
})();
