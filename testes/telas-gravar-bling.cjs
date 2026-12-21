/* eslint-disable @typescript-eslint/no-require-imports */
const { chromium } = require('playwright');
const { createClient } = require('@supabase/supabase-js');
// Pedaço 5 (fora do teste desde 16/12/2026): gravar no Bling SIMULADO a OS aberta no balcão.
// Vendedor no Atendimento e rodízio Marcus/Neto, categoria (Venda de Serviços / Garantia),
// cliente ligado / achado pelo celular / parecido pelo nome (escolher) / novo (criado no Bling),
// sem permissão de contatos (403), nome do equipamento pela tabela, vendedor logado também grava
// e não vê "Encerrar", sem duplicar e funções só do servidor.
// Pré-requisitos: banco local (supabase db reset), Bling simulado na 3999 (reinicie a cada rodada),
// next start com BLING_API_SIMULADO_LOCAL e o Bling já conectado (rode testes/telas-bling.cjs antes),
// gestor marcus.teste@exemplo.com / Gestor-12345.
// Uso: node --env-file=.env.local testes/telas-gravar-bling.cjs [pasta-prints]
const B = process.env.BASE_URL || 'http://127.0.0.1:3000';
const SIM = 'http://127.0.0.1:3999';
const shots = process.argv[2];
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const admin = createClient(url, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
const publico = () => createClient(url, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: false } });
const MARCUS = 14125501495, NETO = 14131686065, CAIO = 15596042235;

let serie = 0;
async function prepararOs(gestor, { nome, contatoBling = null, celular, tipo = 'Martelete', vendedor = null, garantia = false }) {
  let cli = null;
  if (contatoBling) cli = (await admin.from('clientes').select('id').eq('bling_contato_id', contatoBling).maybeSingle()).data;
  if (!cli) cli = (await admin.from('clientes').select('id').eq('nome', nome).is('bling_contato_id', null).maybeSingle()).data;
  if (!cli) {
    const r = await admin.from('clientes').insert({ nome, celular, bling_contato_id: contatoBling }).select('id').single();
    if (r.error) throw r.error;
    cli = r.data;
  }
  const { data: maq, error: e2 } = await admin.from('maquinas').insert({ cliente_id: cli.id, marca: 'Makita', modelo: 'HR2470', tipo, tensao: '220V', sem_serie: false, numero_serie: 'GS' + Date.now() % 100000 + (++serie) }).select('id').single();
  if (e2) throw e2;
  const { data: osId, error: e3 } = await gestor.rpc('iniciar_atendimento', { p_maquina: maq.id });
  if (e3) throw e3;
  const campos = {
    defeitos_rapidos: ['Não liga'], defeito_relatado: 'parou de repente', condicao: ['Carcaça: Boa', 'Cabo: Bom'],
    acessorios: [{ item: 'punho' }], servico_bling_id: 7005, valor_servico: 60, nota_fiscal: '8134', prazo_cliente: '2026-12-30', vendedor_bling_id: vendedor,
  };
  if (garantia) Object.assign(campos, { tipo_atendimento: 'garantia_fabricante', garantia_fabricante: 'makita', garantia_data_compra: '2026-10-01' });
  const { error: e4 } = await gestor.from('ordens_servico').update(campos).eq('id', osId);
  if (e4) throw e4;
  return { osId, clienteId: cli.id, garantia };
}
async function abrir(gestor, osId, garantia) {
  // Garantia de fábrica exige a foto da NF para abrir (registro fictício, sem arquivo).
  if (garantia) {
    const { data: eu } = await gestor.auth.getUser();
    const { error } = await admin.from('fotos').insert({ ordem_id: osId, caminho: `teste/${osId}/nf.jpg`, origem: 'upload', categoria: 'nota_fiscal', da_entrada: true, criado_por: eu.user.id });
    if (error) throw error;
  }
  const { error: e5 } = await gestor.rpc('registrar_ciencia', { p_ordem: osId });
  if (e5 && !/taxa/i.test(e5.message)) throw e5;
  const { error: e6 } = await gestor.rpc('abrir_os', { p_ordem: osId });
  if (e6) throw e6;
}
async function abrirOs(gestor, o) { const r = await prepararOs(gestor, o); await abrir(gestor, r.osId, r.garantia); return r; }

(async () => {
  let falhas = 0;
  const ok = (c, t) => { console.log((c ? 'OK    ' : 'FALHA ') + t); if (!c) falhas++; };
  const escritas = async () => (await (await fetch(SIM + '/__escritas')).json()).escritas;
  const postsOs = async () => (await escritas()).filter((e) => e.metodo === 'POST' && e.caminho === '/ordens/servico');
  const postsContato = async () => (await escritas()).filter((e) => e.metodo === 'POST' && e.caminho === '/contatos');
  const gestor = publico();
  await gestor.auth.signInWithPassword({ email: 'marcus.teste@exemplo.com', password: 'Gestor-12345' });
  await fetch(B + '/'); // aquece
  await admin.from('servicos_bling').upsert({ bling_id: 7005, codigo: '1300', nome: 'SERVIÇO DE MANUTENÇÃO MARTELETE HR2470 MAKITA', preco: 60, ativo: true });
  const antes = (await postsOs()).length;

  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 1000 }, deviceScaleFactor: 1 });
  const p = await ctx.newPage();
  await p.goto(B + '/login');
  await p.fill('#email', 'marcus.teste@exemplo.com'); await p.fill('#senha', 'Gestor-12345');
  await p.click('button[type=submit]'); await p.waitForURL(B + '/');
  const confirmar = async (caminho) => {
    if (caminho) await p.goto(B + caminho);
    await p.click('[data-teste=confirmar-gravar]');
    await p.waitForSelector('[data-teste=ok], [data-teste=erro]');
    return (await p.locator('[data-teste=ok]').count()) ? { ok: await p.textContent('[data-teste=ok]') } : { erro: await p.textContent('[data-teste=erro]') };
  };

  ok(await p.locator('nav >> text=Gravar no Bling').count() > 0 || await p.locator('a[href="/bling-gravar"]').count() > 0, 'menu tem "Gravar no Bling"');
  await p.goto(B + '/bling-gravar');
  ok(await p.locator('[data-teste=aviso-teste]').count() === 0, 'sem aviso de fase de teste');

  // 1) Atendimento: escolher o vendedor (Caio) e abrir a OS pela tela; depois aparece "Gravar no Bling".
  const a1 = await prepararOs(gestor, { nome: 'Fulano Teste da Silva', contatoBling: 9001, celular: '92991110001' });
  await p.goto(B + '/?os=' + a1.osId);
  await p.waitForSelector('[data-teste=vendedor-atendimento]');
  ok(await p.locator('[data-teste=vendedor-atendimento] input[value=""]').isChecked(), 'Atendimento: vendedor começa em Rodízio');
  await p.check(`[data-teste=vendedor-atendimento] input[value="${CAIO}"]`);
  await p.click('button[name=acao][value=abrir]');
  await p.waitForSelector('[data-teste=os-salva]');
  const { data: l1 } = await admin.from('ordens_servico').select('situacao, vendedor_bling_id').eq('id', a1.osId).single();
  ok(l1.situacao === 'aguardando_bling' && Number(l1.vendedor_bling_id) === CAIO, 'Atendimento gravou o vendedor escolhido (Caio)');
  ok(await p.locator('[data-teste=gravar-no-bling]').isVisible(), 'OS salva mostra "Gravar no Bling (ver prévia)"');
  await p.click('[data-teste=gravar-no-bling]');
  await p.waitForSelector('[data-teste=campos-previa]');
  let previa = await p.textContent('[data-teste=campos-previa]');
  ok(previa.includes('Caio Polycarpo') && previa.includes('escolhido no Atendimento'), 'prévia: vendedor do Atendimento');
  ok(previa.includes('agora seria 1251') && previa.includes('Venda de Serviços') && previa.includes('ID 9001'), 'prévia: próximo número, categoria Venda de Serviços, contato ligado');
  ok(!previa.includes('OS DE TESTE'), 'fora do teste: sem marca de teste');
  ok((await postsOs()).length === antes, 'ver a prévia não grava nada no Bling');
  if (shots) await p.screenshot({ path: shots + '/gravar-bling-previa.png', fullPage: true });
  let r = await confirmar();
  ok(r.ok && /nº 1251/.test(r.ok) && /Em aberto/.test(r.ok) && /botão do Make/.test(r.ok), 'gravou nº 1251 Em aberto e lembra do botão do Make');
  let post = (await postsOs()).at(-1);
  ok(post && post.corpo.vendedor.id === CAIO && post.corpo.categoria.id === 14023324089 && post.corpo.contato.id === 9001 && post.corpo.total === 60 && /     REMESSA 8134$/.test(post.corpo.numeroSerieEquipamento) && post.corpo.dataPrevista === '2026-12-30', 'POST: Caio, Venda de Serviços, contato, total, série + REMESSA e Data prevista');
  const { data: g1 } = await admin.from('ordens_servico').select('bling_numero, bling_teste').eq('id', a1.osId).single();
  ok(g1.bling_numero === '1251' && g1.bling_teste === false, 'sistema guardou o número; não é teste');

  // 2) Rodízio: sem vendedor, Marcus; a próxima, Neto (a do Caio não conta).
  const a2 = await abrirOs(gestor, { nome: 'Beltrana Teste Souza', contatoBling: 9003, celular: '92993330003' });
  await p.goto(B + '/bling-gravar?os=' + a2.osId);
  ok((await p.textContent('[data-teste=vendedores]')).includes('rodízio'), 'sem escolha: rodízio');
  r = await confirmar();
  ok(r.ok && (await postsOs()).at(-1).corpo.vendedor.id === MARCUS, 'rodízio começa por Marcus');
  const a3 = await abrirOs(gestor, { nome: 'Beltrana Teste Souza', contatoBling: 9003, celular: '92993330003', garantia: true });
  await p.goto(B + '/bling-gravar?os=' + a3.osId);
  previa = await p.textContent('[data-teste=campos-previa]');
  ok(previa.includes('Jose Oliveira Santos Neto') && previa.includes('Garantia'), 'rodízio: a seguinte vai para Neto; garantia de fábrica = categoria Garantia');
  // Trocar o vendedor na prévia (Antonio) e gravar.
  await p.click('[data-teste=vendedor-Antonio]');
  await p.waitForURL(/vendedor=14809709748/);
  await p.waitForSelector('[data-teste=campos-previa]');
  ok((await p.textContent('[data-teste=campos-previa]')).includes('Antonio Aldenilton'), 'trocar vendedor na prévia');
  r = await confirmar();
  post = (await postsOs()).at(-1);
  ok(r.ok && post.corpo.vendedor.id === 14809709748 && post.corpo.categoria.id === 14605195286, 'gravou com Antonio e categoria Garantia');

  // 3) Cliente novo: sem permissão de contatos (403) explica; depois cria no Bling e liga.
  const a4 = await abrirOs(gestor, { nome: 'Zuleica Nova Cliente', celular: '92990000099' });
  await p.goto(B + '/bling-gravar?os=' + a4.osId);
  previa = await p.textContent('[data-teste=campos-previa]');
  ok(previa.includes('CLIENTE NOVO'), 'prévia avisa que o cliente será criado no Bling');
  ok((await postsContato()).length === 0, 'prévia não cria o cliente');
  await fetch(SIM + '/__teste/escrita', { method: 'POST', body: JSON.stringify({ semEscopoContatos: true }) });
  r = await confirmar();
  ok(r.erro && r.erro.includes('Gerenciar Contatos') && r.erro.includes('Reconectar'), 'sem permissão de contatos: mensagem clara');
  ok((await postsOs()).length === antes + 3, 'sem permissão: nenhuma OS gravada');
  await fetch(SIM + '/__teste/escrita', { method: 'POST', body: JSON.stringify({ semEscopoContatos: false }) });
  r = await confirmar('/bling-gravar?os=' + a4.osId);
  const pc = (await postsContato()).at(-1);
  post = (await postsOs()).at(-1);
  ok(r.ok && pc && pc.corpo.nome === 'Zuleica Nova Cliente' && pc.corpo.celular === '92990000099' && pc.corpo.tipo === 'F', 'cliente criado no Bling com nome e celular');
  const { data: c4 } = await admin.from('clientes').select('bling_contato_id').eq('id', a4.clienteId).single();
  ok(c4.bling_contato_id && post.corpo.contato.id === Number(c4.bling_contato_id), 'OS gravada com o contato novo e cliente ligado a ele');

  // 4) Mesmo celular no Bling: liga ao contato que já existe (não duplica).
  const a5 = await abrirOs(gestor, { nome: 'Xisto Primeiro', celular: '92995550005' });
  await p.goto(B + '/bling-gravar?os=' + a5.osId);
  ok((await p.textContent('[data-teste=campos-previa]')).includes('já existe no Bling (ID 9005, mesmo celular)'), 'achou pelo celular: usa o contato 9005');
  const nContatos = (await postsContato()).length;
  r = await confirmar();
  if (r.erro) console.log('  erro:', r.erro);
  ok(r.ok && (await postsOs()).at(-1).corpo.contato.id === 9005 && (await postsContato()).length === nContatos, 'gravou com 9005 sem criar contato');

  // 5) Nome parecido, celular diferente: pede para escolher; "Usar este".
  const a6 = await abrirOs(gestor, { nome: 'Oficina Teste', celular: '92990001234' });
  await p.goto(B + '/bling-gravar?os=' + a6.osId);
  ok(await p.locator('[data-teste=escolher-contato]').isVisible() && await p.locator('[data-teste=confirmar-gravar]').count() === 0, 'nome parecido: pede para escolher, sem Confirmar');
  if (shots) await p.screenshot({ path: shots + '/gravar-bling-escolher.png', fullPage: true });
  await p.click('[data-teste=usar-contato]');
  await p.waitForURL(/contato=9002/);
  await p.waitForSelector('[data-teste=campos-previa]');
  ok((await p.textContent('[data-teste=campos-previa]')).includes('ID 9002'), 'escolhido o contato 9002');
  r = await confirmar();
  ok(r.ok && (await postsOs()).at(-1).corpo.contato.id === 9002, 'gravou ligado ao 9002');
  const ultimoRodizio = (await postsOs()).at(-1).corpo.vendedor.id;

  // 6) Tabela de nomes do equipamento (gestor).
  const a7 = await abrirOs(gestor, { nome: 'Beltrana Teste Souza', contatoBling: 9003, celular: '92993330003', tipo: 'Martelos 2-4 kg' });
  await p.goto(B + '/bling-gravar?os=' + a7.osId);
  ok((await p.textContent('[data-teste=campos-previa]')).includes('MARTELETE HR2470 220V MAKITA'), 'tabela: "Martelos 2-4 kg" vira MARTELETE');
  await p.goto(B + '/bling-gravar?nomes=1');
  await p.fill('[data-teste=nome-de]', 'Serra mármore'); await p.fill('[data-teste=nome-para]', 'SERRA MARMORE X');
  await p.click('[data-teste=salvar-nome]');
  await p.waitForSelector('[data-teste=ok]');
  const { data: n1 } = await admin.from('nomes_equipamento_bling').select('para').eq('de', 'SERRA MARMORE').maybeSingle();
  ok(n1 && n1.para === 'SERRA MARMORE X', 'gestor salva nome na tabela (sem acento, maiúsculas)');
  await admin.from('nomes_equipamento_bling').delete().eq('de', 'SERRA MARMORE');

  // 7) Vendedor logado: vê a tela, grava, não vê Encerrar nem a tabela de nomes.
  const email = 'vendedor.gravar@exemplo.com';
  const { data: lista } = await admin.auth.admin.listUsers();
  if (!lista.users.some((u) => u.email === email)) await admin.auth.admin.createUser({ email, password: 'Vend-12345', email_confirm: true });
  const a8 = await abrirOs(gestor, { nome: 'Beltrana Teste Souza', contatoBling: 9003, celular: '92993330003' });
  const ctxV = await browser.newContext({ viewport: { width: 1400, height: 1000 } });
  const v = await ctxV.newPage();
  await v.goto(B + '/login'); await v.fill('#email', email); await v.fill('#senha', 'Vend-12345');
  await v.click('button[type=submit]'); await v.waitForURL(B + '/');
  await v.goto(B + '/bling-gravar?os=' + a8.osId);
  ok(await v.locator('[data-teste=confirmar-gravar]').isVisible(), 'vendedor vê a prévia e o Confirmar');
  ok(await v.locator('[data-teste=nomes-equipamento]').count() === 0 && await v.locator('[data-teste=cancelar-teste]').count() === 0, 'vendedor não vê tabela de nomes nem Encerrar');
  await v.click('[data-teste=confirmar-gravar]');
  await v.waitForSelector('[data-teste=ok]');
  ok((await postsOs()).at(-1).corpo.vendedor.id === (ultimoRodizio === MARCUS ? NETO : MARCUS), 'vendedor gravou (rodízio alterna Marcus/Neto)');
  const { data: g8 } = await admin.from('gravacoes_bling').select('criado_por').eq('ordem_id', a8.osId).eq('situacao', 'ok').maybeSingle();
  const { data: uV } = await admin.from('usuarios').select('id').eq('email', email).single();
  ok(g8 && g8.criado_por === uV.id, 'diário registra quem gravou (o vendedor)');
  await ctxV.close();


  // 8) Mensagens para a pessoa de contato (Marcus, 16/12): marca WHATSAPP nas obs internas.
  const a9 = await prepararOs(gestor, { nome: 'Beltrana Teste Souza', contatoBling: 9003, celular: '92993330003' });
  const { data: pedro, error: ePedro } = await admin.from('contatos_cliente').insert({ cliente_id: a9.clienteId, nome: 'Pedro', telefone: '92999998743', recebe_mensagens: true }).select('id').single();
  if (ePedro) throw ePedro;
  await p.goto(B + '/?os=' + a9.osId);
  await p.waitForSelector('[data-teste=pessoa-contato]');
  ok(await p.isVisible('[data-teste=pessoa-contato] >> text=Pedro'), 'Atendimento: Pedro aparece em "Quem está entregando"');
  ok(await p.isChecked('input[name=contato_os][value=""]'), 'nada pré-marcado pelo cadastro: começa no próprio cliente (Marcus, 20/12)');
  await p.check(`[data-teste=pessoa-contato] input[value="${pedro.id}"]`);
  ok(await p.isChecked('[data-teste=mensagens-para] input[name=mensagens_para_contato]'), 'escolhida a pessoa, as mensagens vão para ela');
  await p.click('button[name=acao][value=abrir]');
  await p.waitForSelector('[data-teste=os-salva]');
  const { data: l9 } = await admin.from('ordens_servico').select('mensagens_contato_id').eq('id', a9.osId).single();
  ok(l9.mensagens_contato_id === pedro.id, 'OS guardou quem recebe as mensagens');
  await p.goto(B + '/bling-gravar?os=' + a9.osId);
  ok((await p.textContent('[data-teste=campos-previa]')).includes('WHATSAPP: 92999998743 (PEDRO)'), 'prévia mostra a marca WHATSAPP');
  r = await confirmar();
  ok(r.ok && (await postsOs()).at(-1).corpo.observacoesInternas.includes('WHATSAPP: 92999998743 (PEDRO)'), 'POST leva a marca WHATSAPP nas obs internas');

  // Repetir não duplica
  await p.goto(B + '/bling-gravar?os=' + a1.osId);
  ok(await p.locator('[data-teste=confirmar-gravar]').count() === 0, 'OS já gravada não tem Confirmar de novo');
  const { error: eDup } = await admin.rpc('reservar_gravacao_bling', { p_ordem: a1.osId, p_usuario: null, p_teste: false, p_corpo: {} });
  ok(eDup && eDup.message.includes('já está no Bling'), 'banco recusa gravar a mesma OS duas vezes');
  ok((await escritas()).every((e) => e.metodo !== 'DELETE'), 'nenhum DELETE no Bling');

  // Ninguém pela chave pública chama as funções de gravação.
  const anon = publico();
  const { error: eAnon } = await anon.rpc('reservar_gravacao_bling', { p_ordem: a8.osId, p_usuario: null, p_teste: false, p_corpo: {} });
  ok(Boolean(eAnon), 'chave pública não chama reservar_gravacao_bling');
  const { error: eGest } = await gestor.rpc('registrar_os_bling', { p_ordem: a8.osId, p_bling_id: 1, p_numero: 'x', p_situacao_nome: 'x', p_usuario: null, p_teste: false, p_gravacao: 1 });
  ok(Boolean(eGest), 'gestor logado também não chama registrar_os_bling direto (só o servidor)');
  const { data: diario, error: eDiario } = await gestor.from('gravacoes_bling').select('id');
  ok(eDiario || (diario ?? []).length === 0, 'diário de gravações não é lido pelo login');
  const vend = publico();
  await vend.auth.signInWithPassword({ email, password: 'Vend-12345' });
  const { error: eNome } = await vend.from('nomes_equipamento_bling').insert({ de: 'X', para: 'Y' });
  ok(Boolean(eNome), 'vendedor não altera a tabela de nomes');

  await browser.close();
  console.log(falhas ? `\n${falhas} falha(s).` : '\nTudo certo.');
  process.exit(falhas ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
