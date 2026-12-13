/* eslint-disable @typescript-eslint/no-require-imports */
// Atualização automática da situação das OS do Bling, contra o Bling simulado.
// Pré-requisitos: Bling simulado conectado (telas-bling.cjs), migração 20261209010000,
// servidor com CARGA_URL_BASE=http://127.0.0.1:3000. Este teste MUDA as OS do simulador:
// reinicie o simulador depois dele.
// Uso: node --env-file=.env.local testes/telas-atualizacao-situacoes.cjs /pasta/para/prints
const { chromium } = require('playwright');
const { execSync } = require('node:child_process');
const { createClient } = require('@supabase/supabase-js');
const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
const B = process.env.BASE_URL || 'http://127.0.0.1:3000';
const SIM = 'http://127.0.0.1:3999';
const shots = process.argv[2];
const rota = async (segredo) => {
  const r = await fetch(B + '/api/importacao/situacoes', { method: 'POST', headers: { 'x-atualizacao-segredo': segredo, 'content-type': 'application/json' }, body: '{}' });
  return { status: r.status, corpo: await r.json().catch(() => ({})) };
};
const sim = (caminho, corpo) => fetch(SIM + caminho, { method: 'POST', body: JSON.stringify(corpo) });
const cfg = async () => (await admin.from('atualizacao_os_bling').select('*').eq('id', 1).single()).data;
const os = async (id) => (await admin.from('os_bling').select('situacao_id, situacao_nome').eq('bling_id', id).maybeSingle()).data;
// Clica "Atualizar agora" e espera a rodada terminar (o aviso da anterior pode já estar na tela).
const atualizarAgora = async (p) => {
  const antes = (await cfg()).rodadas;
  await p.click('[data-teste=atualizar-agora]');
  for (let i = 0; i < 100 && (await cfg()).rodadas === antes; i++) await new Promise((r) => setTimeout(r, 200));
  await p.waitForSelector('[data-teste=atualizacao-feita]');
};
const temRotina = () => execSync(`docker exec supabase_db_bsh-sistema-os psql -U postgres -tAc "select count(*) from cron.job where jobname='atualizar-situacoes-os'"`).toString().trim() === '1';
(async () => {
  const browser = await chromium.launch();
  let falhas = 0;
  const ok = (c, t) => { console.log((c ? 'OK    ' : 'FALHA ') + t); if (!c) falhas++; };
  const p = await (await browser.newContext({ viewport: { width: 1300, height: 900 }, deviceScaleFactor: 1 })).newPage();
  await p.goto(B + '/login');
  await p.fill('#email', 'marcus.teste@exemplo.com'); await p.fill('#senha', 'Gestor-12345');
  await p.click('button[type=submit]'); await p.waitForURL(B + '/');
  await admin.from('os_bling').delete().neq('bling_id', 0);
  execSync(`docker exec supabase_db_bsh-sistema-os psql -U postgres -qc "delete from public.clientes_bling_auto; update public.clientes set bling_contato_id = null where bling_contato_id = 9002"`);
  await admin.rpc('desligar_atualizacao_os_bling');
  await admin.from('atualizacao_os_bling').update({ em_execucao_desde: null, ultima_em: null, ultima_ok_em: null, ultimo_resultado: null, ultimo_erro: null, rodadas: 0, chamadas: 0 }).eq('id', 1);

  await p.goto(B + '/diagnostico?ver=1#atualizacao');
  const cartao = p.locator('[data-teste=atualizacao-situacoes]');
  ok(/Desligada/.test(await cartao.locator('[data-teste=atualizacao-ligada]').innerText()) && /ainda não rodou/.test(await cartao.locator('[data-teste=ultima-atualizacao]').innerText()),
    'Diagnóstico mostra a automática desligada e que ainda não rodou');

  // 1ª rodada: a cópia está vazia, as 3 OS do Bling entram como novas.
  await atualizarAgora(p);
  let c = await cfg();
  ok(c.ultimo_resultado.novas === 3 && c.ultimo_resultado.conferidas === 3 && c.ultimo_resultado.mudaram === 0 && c.ultimo_erro === null && c.ultima_ok_em,
    '"Atualizar agora": traz as 3 OS novas e confere as abertas pelo filtro de situação (' + JSON.stringify(c.ultimo_resultado) + ')');
  ok(/3 OS nova/.test(await cartao.locator('[data-teste=resultado-atualizacao]').innerText()) && !/ainda não rodou/.test(await cartao.locator('[data-teste=ultima-atualizacao]').innerText()),
    'Diagnóstico mostra a data da última atualização e o resultado');
  const pedidos1 = c.ultimo_resultado.chamadas;

  ok(c.ultimo_resultado.relidas === 0, 'rodízio não relê as OS que a própria rodada acabou de ler');

  // Situação igual, mas alguém anotou o pagamento nas Observações internas: o rodízio pega.
  await sim('/__teste/os-campos', { id: 5001, observacoesInternas: 'PAGOU R$ 50,00 PIX 12/12' });
  await atualizarAgora(p);
  c = await cfg();
  ok(c.ultimo_resultado.novas === 0 && c.ultimo_resultado.mudaram + c.ultimo_resultado.sumiram === 0 && c.ultimo_resultado.relidas === 3 && c.ultimo_resultado.chamadas <= 2 + 3,
    'sem mudança de situação: 2 listas + rodízio relê as 3 abertas (' + c.ultimo_resultado.chamadas + ' de ' + pedidos1 + ' pedidos)');
  ok((await admin.from('os_bling').select('observacoes_internas').eq('bling_id', 5001).single()).data.observacoes_internas === 'PAGOU R$ 50,00 PIX 12/12',
    'pagamento anotado sem mudar a situação chega à cópia pelo rodízio');
  ok(/relidas no rodízio/.test(await cartao.locator('[data-teste=resultado-atualizacao]').innerText()), 'Diagnóstico mostra quantas foram relidas no rodízio');

  // No Bling: 5003 foi finalizada, 5001 voltou para "Em aberto", entrou a OS 5004.
  await sim('/__teste/os-situacao', { id: 5003, situacao: { id: 641, valor: 3, nome: 'Finalizada' } });
  await sim('/__teste/os-situacao', { id: 5001, situacao: { id: 632, valor: 0, nome: 'Em aberto' } });
  await sim('/__teste/os', { id: 5004, numero: '1300', data: new Date().toISOString().slice(0, 10), dataConclusao: '0000-00-00', situacao: { id: 632, valor: 0, nome: 'Em aberto' }, contato: { id: 9002 }, equipamento: 'Lavadora GPO 180' });
  await atualizarAgora(p);
  c = await cfg();
  const r = c.ultimo_resultado;
  ok(r.novas === 1 && r.mudaram === 1 && r.sumiram === 1, 'pega a OS nova, a que mudou entre situações abertas e a que foi finalizada (' + JSON.stringify(r) + ')');
  ok((await os(5003)).situacao_id === 641 && (await os(5003)).situacao_nome === 'Finalizada', 'OS finalizada no Bling fica "Finalizada" na cópia');
  ok((await os(5001)).situacao_nome === 'Em aberto' && (await os(5004)) !== null, 'OS que mudou de situação e OS nova atualizadas na cópia');
  // Cliente novo no Bling (contato 9002 não estava na base): a rodada liga ou cria o cliente.
  const os5004 = (await admin.from('os_bling').select('cliente_id').eq('bling_id', 5004).single()).data;
  const cli5004 = os5004.cliente_id ? (await admin.from('clientes').select('nome, bling_contato_id').eq('id', os5004.cliente_id).single()).data : null;
  const auto = (await admin.from('clientes_bling_auto').select('resultado').eq('contato_bling_id', 9002).maybeSingle()).data;
  ok(cli5004?.bling_contato_id === 9002 && ['criado', 'ligado_pelo_celular'].includes(auto?.resultado) && r.clientes >= 1,
    'OS nova de cliente que só existe no Bling chega com o cliente ligado (' + (cli5004?.nome ?? 'sem cliente') + ', ' + auto?.resultado + ')');
  await admin.from('os_bling').update({ situacao_id: 999 }).eq('bling_id', 5003);
  await atualizarAgora(p);
  ok((await os(5003)).situacao_id === 641, 'OS finalizada não é mais pedida na lista das abertas, mas uma situação desconhecida é relida');
  if (shots) { await p.goto(B + '/diagnostico?ver=2#atualizacao', { waitUntil: 'networkidle' }); await p.locator('#atualizacao').scrollIntoViewIfNeeded(); await p.screenshot({ path: shots + '/atualizacao-situacoes.png' }); }

  // Rotina do banco: segredo, ligar/desligar, trava.
  c = await cfg();
  ok((await rota('errado'.padEnd(64, '0'))).status === 403 && (await rota('')).status === 403, 'segredo errado ou vazio é recusado');
  ok((await rota(c.segredo)).corpo.msg === 'desligada', 'desligada: a rotina não faz nada');
  await p.click('[data-teste=ligar-atualizacao]'); await p.waitForURL(/atualizacao=ligada/);
  c = await cfg();
  ok(c.ligada && c.url === B + '/api/importacao/situacoes' && temRotina(), 'Ligar: grava o endereço e agenda a rotina de 5 em 5 minutos');
  ok(/Ligada, a cada 5 minutos/.test(await cartao.locator('[data-teste=atualizacao-ligada]').innerText()), 'Diagnóstico mostra "Ligada, a cada 5 minutos"');
  const pela = await rota(c.segredo);
  ok(pela.status === 200 && /conferidas/.test(pela.corpo.msg), 'ligada: a rotina roda (' + pela.corpo.msg + ')');
  await admin.from('atualizacao_os_bling').update({ em_execucao_desde: new Date().toISOString() }).eq('id', 1);
  ok((await rota(c.segredo)).status === 202, 'uma rodada por vez (trava)');
  await p.click('[data-teste=atualizar-agora]'); await p.waitForURL(/atualizacao=andamento/);
  ok(true, '"Atualizar agora" com rodada em andamento avisa em vez de rodar junto');
  await admin.from('atualizacao_os_bling').update({ em_execucao_desde: null }).eq('id', 1);
  await p.click('[data-teste=desligar-atualizacao]'); await p.waitForSelector('[data-teste=ligar-atualizacao]');
  ok(!(await cfg()).ligada && !temRotina(), 'Desligar para a rotina');

  await browser.close();
  console.log(falhas ? `\n${falhas} falha(s).` : '\nTudo certo.');
  process.exit(falhas ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
