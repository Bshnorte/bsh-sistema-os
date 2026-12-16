/* eslint-disable @typescript-eslint/no-require-imports */
const { chromium } = require('playwright');
const { createClient } = require('@supabase/supabase-js');
// Pedaço 5 (teste): gravar no Bling SIMULADO a OS aberta no balcão.
// Prévia, Confirmar, número lido do Bling, sem duplicar, cliente que não é
// TESTE BSH bloqueado, sem escopo (403), encerrar (situação Sucata, a loja não tem Cancelada), limite de 3 e funções só do servidor.
// Pré-requisitos: banco local (supabase start), Bling simulado na 3999, next start com
// BLING_API_SIMULADO_LOCAL e o Bling já conectado (rode testes/telas-bling.cjs antes),
// gestor marcus.teste@exemplo.com / Gestor-12345.
// Uso: node --env-file=.env.local testes/telas-gravar-bling.cjs [pasta-prints]
const B = process.env.BASE_URL || 'http://127.0.0.1:3000';
const SIM = 'http://127.0.0.1:3999';
const shots = process.argv[2];
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const admin = createClient(url, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
const publico = () => createClient(url, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: false } });

async function abrirOs(gestor, nomeCliente, contatoBling, celular) {
  let { data: cli } = await admin.from('clientes').select('id').eq('bling_contato_id', contatoBling).maybeSingle();
  if (!cli) {
    const r = await admin.from('clientes').insert({ nome: nomeCliente, celular, bling_contato_id: contatoBling }).select('id').single();
    if (r.error) throw r.error;
    cli = r.data;
  }
  const { data: maq, error: e2 } = await admin.from('maquinas').insert({ cliente_id: cli.id, marca: 'Makita', modelo: 'HR2470', tipo: 'Martelete', tensao: '220V', sem_serie: false, numero_serie: 'SER' + Date.now() % 100000 + Math.floor(Math.random() * 1000) }).select('id').single();
  if (e2) throw e2;
  const { data: osId, error: e3 } = await gestor.rpc('iniciar_atendimento', { p_maquina: maq.id });
  if (e3) throw e3;
  const { error: e4 } = await gestor.from('ordens_servico').update({
    defeitos_rapidos: ['Não liga'], defeito_relatado: 'parou de repente', condicao: ['Carcaça: Boa', 'Cabo: Bom'],
    acessorios: [{ item: 'punho' }], servico_bling_id: 7005, valor_servico: 60, nota_fiscal: '8134', prazo_cliente: '2026-12-30',
  }).eq('id', osId);
  if (e4) throw e4;
  const { error: e5 } = await gestor.rpc('registrar_ciencia', { p_ordem: osId });
  if (e5) throw e5;
  const { error: e6 } = await gestor.rpc('abrir_os', { p_ordem: osId });
  if (e6) throw e6;
  return osId;
}

(async () => {
  let falhas = 0;
  const ok = (c, t) => { console.log((c ? 'OK    ' : 'FALHA ') + t); if (!c) falhas++; };
  const escritas = async () => (await (await fetch(SIM + '/__escritas')).json()).escritas;
  const gestor = publico();
  await gestor.auth.signInWithPassword({ email: 'marcus.teste@exemplo.com', password: 'Gestor-12345' });
  await fetch(B + '/'); // aquece
  await admin.from('servicos_bling').upsert({ bling_id: 7005, codigo: '1300', nome: 'SERVIÇO DE MANUTENÇÃO MARTELETE HR2470 MAKITA', preco: 60, ativo: true });
  const antes = (await escritas()).length;

  const osTeste = await abrirOs(gestor, 'TESTE BSH', 9007, '92997770007');
  const osReal = await abrirOs(gestor, 'Fulano Teste da Silva', 9001, '92991110001');

  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 1000 }, deviceScaleFactor: 1 });
  const p = await ctx.newPage();
  await p.goto(B + '/login');
  await p.fill('#email', 'marcus.teste@exemplo.com'); await p.fill('#senha', 'Gestor-12345');
  await p.click('button[type=submit]'); await p.waitForURL(B + '/');

  await p.goto(B + '/diagnostico');
  ok(await p.locator('[data-teste=link-gravar-bling]').isVisible(), 'Diagnóstico tem o link "Gravar OS no Bling (teste)"');
  await p.goto(B + '/bling-gravar');
  ok((await p.textContent('[data-teste=restam-teste]')).trim() === '3', 'mostra que restam 3 OS de teste');

  // Cliente que não é TESTE BSH: prévia aparece, mas sem botão de gravar.
  await p.goto(B + '/bling-gravar?os=' + osReal);
  ok(await p.locator('[data-teste=bloqueio]').isVisible(), 'cliente real fica bloqueado na fase de teste');
  ok(await p.locator('[data-teste=confirmar-gravar]').count() === 0, 'cliente real não tem botão Confirmar');

  // Prévia do TESTE BSH
  await p.goto(B + '/bling-gravar?os=' + osTeste);
  const previa = await p.textContent('[data-teste=campos-previa]');
  ok(previa.includes('agora seria 1251') && previa.includes('Marcus Cesar'), 'prévia mostra o próximo número e o vendedor');
  ok(previa.includes('MARTELETE HR2470 220V MAKITA') && previa.includes('OS DE TESTE DO SISTEMA NOVO - CANCELAR') && previa.includes('ID 9007'), 'prévia mostra equipamento, marca de teste e contato');
  ok((await escritas()).length === antes, 'ver a prévia não grava nada no Bling');
  if (shots) await p.screenshot({ path: shots + '/gravar-bling-previa.png', fullPage: true });

  // Sem escopo de escrita: o Bling responde 403 e o sistema explica.
  await fetch(SIM + '/__teste/escrita', { method: 'POST', body: JSON.stringify({ semEscopo: true }) });
  await p.click('[data-teste=confirmar-gravar]');
  await p.waitForSelector('[data-teste=erro]');
  ok((await p.textContent('[data-teste=erro]')).includes('permissão de escrita'), 'sem escopo: mensagem para liberar o escopo');
  await fetch(SIM + '/__teste/escrita', { method: 'POST', body: JSON.stringify({ semEscopo: false }) });

  // Confirmar de verdade
  await p.goto(B + '/bling-gravar?os=' + osTeste);
  await p.click('[data-teste=confirmar-gravar]');
  await p.waitForSelector('[data-teste=ok]');
  const msg = await p.textContent('[data-teste=ok]');
  ok(/nº 1251/.test(msg) && /Em aberto/.test(msg), 'gravou: número do Bling (1251) e situação Em aberto lidos de volta');
  ok(!/Atenção: no Bling o total/.test(msg), 'total lido do Bling confere (sem aviso)');
  const posts = (await escritas()).filter((e) => e.metodo === 'POST');
  ok(posts.length === 1, 'um único POST ao Bling');
  ok(posts[0] && posts[0].corpo.numero === '1251' && posts[0].corpo.vendedor.id === 14125501495 && posts[0].corpo.contato.id === 9007 && posts[0].corpo.servicos[0].produto.id === 7005 && posts[0].corpo.servicos[0].horas === 1 && posts[0].corpo.servicos[0].valorTotal === 60 && posts[0].corpo.total === 60 && /     REMESSA 8134$/.test(posts[0].corpo.numeroSerieEquipamento) && posts[0].corpo.dataPrevista === '2026-12-30', 'POST com próximo número livre (1251), vendedor Marcus, contato, serviço com 1 hora e totais, série + REMESSA e Data prevista');
  const { data: linha } = await admin.from('ordens_servico').select('bling_os_id, bling_numero, bling_teste, bling_situacao_nome').eq('id', osTeste).single();
  ok(linha.bling_os_id && linha.bling_numero === '1251' && linha.bling_teste, 'sistema guardou ID e número do Bling, marcado como teste');
  ok((await p.textContent('[data-teste=restam-teste]')).trim() === '2', 'restam 2 OS de teste');
  if (shots) await p.screenshot({ path: shots + '/gravar-bling-gravada.png', fullPage: true });

  // Repetir não duplica
  await p.goto(B + '/bling-gravar?os=' + osTeste);
  ok(await p.locator('[data-teste=confirmar-gravar]').count() === 0, 'OS já gravada não tem Confirmar de novo');
  const { error: eDup } = await admin.rpc('reservar_gravacao_bling', { p_ordem: osTeste, p_usuario: null, p_teste: true, p_corpo: {} });
  ok(eDup && eDup.message.includes('já está no Bling'), 'banco recusa gravar a mesma OS duas vezes');

  // Encerrar (situação Sucata, nunca apagar)
  await p.goto(B + '/bling-gravar');
  await p.click('[data-teste=cancelar-teste]');
  await p.waitForSelector('[data-teste=ok]');
  ok((await p.textContent('[data-teste=ok]')).includes('Sucata'), 'encerrou no Bling (situação Sucata)');
  const patch = (await escritas()).filter((e) => e.metodo === 'PATCH');
  ok(patch.length === 1 && patch[0].caminho.endsWith('/situacoes/44931'), 'PATCH de situação para Sucata (44931), sem DELETE');
  ok(await p.locator('[data-teste=cancelar-teste]').count() === 0, 'depois de encerrada some o botão');
  if (shots) await p.screenshot({ path: shots + '/gravar-bling-cancelada.png', fullPage: true });

  // Limite de 3 OS de teste: usa as 2 que faltam pelo banco e confere a recusa.
  await admin.from('gravacoes_bling').insert([{ ordem_id: osTeste, acao: 'criar', situacao: 'ok', teste: true }, { ordem_id: osTeste, acao: 'criar', situacao: 'ok', teste: true }]);
  const osTeste2 = await abrirOs(gestor, 'TESTE BSH', 9007, '92997770007');
  await p.goto(B + '/bling-gravar?os=' + osTeste2);
  await p.click('[data-teste=confirmar-gravar]');
  await p.waitForSelector('[data-teste=erro]');
  ok((await p.textContent('[data-teste=erro]')).includes('limite de 3'), 'quarta OS de teste é recusada (limite 3)');
  ok((await escritas()).filter((e) => e.metodo === 'POST').length === 1, 'nenhum POST a mais depois do limite');

  // Vendedor não entra; ninguém pela chave pública chama as funções de gravação.
  const anon = publico();
  const { error: eAnon } = await anon.rpc('reservar_gravacao_bling', { p_ordem: osTeste2, p_usuario: null, p_teste: true, p_corpo: {} });
  ok(Boolean(eAnon), 'chave pública não chama reservar_gravacao_bling');
  const { error: eGest } = await gestor.rpc('registrar_os_bling', { p_ordem: osTeste2, p_bling_id: 1, p_numero: 'x', p_situacao_nome: 'x', p_usuario: null, p_teste: true, p_gravacao: 1 });
  ok(Boolean(eGest), 'gestor logado também não chama registrar_os_bling direto (só o servidor)');
  const { data: diario, error: eDiario } = await gestor.from('gravacoes_bling').select('id');
  ok(eDiario || (diario ?? []).length === 0, 'diário de gravações não é lido pelo login');

  await browser.close();
  console.log(falhas ? `\n${falhas} falha(s).` : '\nTudo certo.');
  process.exit(falhas ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
