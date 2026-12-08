/* eslint-disable @typescript-eslint/no-require-imports */
// Carga dos clientes das OS do Bling (rotina no servidor), contra o Bling simulado.
// Pré-requisitos: Bling simulado conectado (telas-bling.cjs), migrações 20261208050000/060000,
// e o servidor rodando com CARGA_URL_BASE=http://127.0.0.1:3000.
// O teste chama o lote ele mesmo, com o segredo (no local a rotina do banco não alcança o servidor).
// Uso: node --env-file=.env.local testes/telas-carga-clientes.cjs /pasta/para/prints
const { chromium } = require('playwright');
const { createClient } = require('@supabase/supabase-js');
const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
const B = process.env.BASE_URL || 'http://127.0.0.1:3000';
const shots = process.argv[2];
const lote = async (segredo) => {
  const r = await fetch(B + '/api/importacao/clientes', { method: 'POST', headers: { 'x-carga-segredo': segredo, 'content-type': 'application/json' }, body: '{}' });
  return { status: r.status, corpo: await r.json().catch(() => ({})) };
};
const atual = async () => (await admin.from('carga_os_bling').select('*').eq('tipo', 'clientes').order('iniciado_em', { ascending: false }).limit(1).single()).data;
(async () => {
  const browser = await chromium.launch();
  let falhas = 0;
  const ok = (c, t) => { console.log((c ? 'OK    ' : 'FALHA ') + t); if (!c) falhas++; };
  const p = await (await browser.newContext({ viewport: { width: 1300, height: 900 }, deviceScaleFactor: 1 })).newPage();
  await p.goto(B + '/login');
  await p.fill('#email', 'marcus.teste@exemplo.com'); await p.fill('#senha', 'Gestor-12345');
  await p.click('button[type=submit]'); await p.waitForURL(B + '/');

  // OS "importadas" fictícias: 9001 (2 OS) e 9002 viram cliente; 9003 já é cliente;
  // 9004 sem telefone; 9005 e 9006 com o mesmo CPF; 9999 não existe mais no Bling.
  await admin.from('clientes_bling_tentativas').delete().neq('resultado', '-');
  await admin.from('carga_os_bling').delete().neq('pagina_atual', -1);
  await admin.from('os_bling').delete().neq('bling_id', 0);
  const os = [[6001, 9001], [6002, 9001], [6003, 9002], [6004, 9003], [6005, 9004], [6006, 9005], [6007, 9006], [6008, 9999]]
    .map(([id, c]) => ({ bling_id: id, numero: String(id), contato_bling_id: c, origem: 'importacao' }));
  const { error: eOs } = await admin.from('os_bling').insert(os); if (eOs) console.log(eOs.message);
  const { data: jaCli, error: eCli } = await admin.from('clientes').insert({ nome: 'Beltrana Já Cadastrada', celular: '92993330003', bling_contato_id: 9003 }).select('id').single();
  if (eCli) console.log(eCli.message);

  await p.goto(B + '/diagnostico#carga-clientes');
  await p.click('[data-teste=iniciar-clientes]');
  await p.waitForURL(/carga=iniciada/);
  let c = await atual();
  ok(c && c.tipo === 'clientes' && c.situacao === 'rodando' && c.url === B + '/api/importacao/clientes', 'botão inicia a importação de clientes');
  ok(/Rodando/.test(await p.locator('[data-teste=situacao-clientes]').innerText()), 'Diagnóstico mostra "Rodando"');
  ok((await lote('errado'.padEnd(64, '0'))).status === 403, 'segredo errado é recusado');

  const r1 = await lote(c.segredo);
  c = await atual();
  ok(r1.status === 200 && /concluída/.test(r1.corpo.msg), 'lote conclui (' + r1.corpo.msg + ')');
  ok(c.total_estimado === 6, 'conta 6 contatos sem cliente (' + c.total_estimado + ')');
  ok(c.importadas === 3 && c.sem_celular === 1 && c.documento_repetido === 1 && c.erros === 1,
    'cria 3, 1 sem telefone, 1 CPF repetido, 1 não achado (' + JSON.stringify({ i: c.importadas, s: c.sem_celular, d: c.documento_repetido, e: c.erros }) + ')');
  const { data: cli } = await admin.from('clientes').select('nome, celular, documento, tipo_pessoa, bling_contato_id').order('bling_contato_id');
  const por = Object.fromEntries(cli.map((x) => [x.bling_contato_id, x]));
  ok(por[9001]?.celular === '92991110001' && por[9001].nome === 'Fulano Teste da Silva', 'cliente com nome e celular do Bling');
  ok(por[9002]?.celular === '9232220002' && por[9002].tipo_pessoa === 'juridica', 'empresa com telefone fixo vira cliente (pessoa jurídica)');
  ok(por[9005]?.documento === '52998224725' && !por[9006] && !por[9004], 'CPF repetido e sem telefone não criam cliente');
  const { data: lig } = await admin.from('os_bling').select('bling_id, cliente_id').order('bling_id');
  const ligadas = lig.filter((x) => x.cliente_id).map((x) => x.bling_id);
  ok(JSON.stringify(ligadas) === JSON.stringify([6001, 6002, 6003, 6004, 6006]) && lig.find((x) => x.bling_id === 6004).cliente_id === jaCli.id,
    'OS ligadas aos clientes, inclusive o que já existia (' + ligadas.join(',') + ')');
  ok(c.ligadas === 5, 'guarda quantas OS estão ligadas');
  const { data: ev } = await admin.from('eventos').select('tipo').eq('tipo', 'cliente_trazido_do_bling');
  ok(ev.length >= 3, 'cada cliente criado fica na linha do tempo');

  await p.goto(B + '/diagnostico?ver=1#carga-clientes');
  const texto = (await p.locator('[data-teste=andamento-clientes]').innerText()).replace(/\s+/g, ' ');
  ok(/Concluída/.test(texto) && /Clientes criados 3/.test(texto) && /OS ligadas a cliente 5 de 8/.test(texto), 'Diagnóstico mostra o resultado');
  if (shots) await p.locator('[data-teste=carga-clientes]').screenshot({ path: shots + '/carga-clientes.png' });

  // Rodar de novo: só os que faltam, sem duplicar.
  await p.click('[data-teste=iniciar-clientes]'); await p.waitForURL(/carga=iniciada/);
  c = await atual();
  await lote(c.segredo);
  c = await atual();
  const { count } = await admin.from('clientes').select('id', { count: 'exact', head: true });
  ok(c.situacao === 'concluida' && c.total_estimado === 3 && c.importadas === 0 && count === 4, 'rodar de novo não duplica (' + count + ' clientes)');

  // Pausar e continuar.
  await p.goto(B + '/diagnostico?ver=2#carga-clientes');
  await p.click('[data-teste=iniciar-clientes]'); await p.waitForURL(/carga=iniciada/);
  await p.click('[data-teste=pausar-clientes]'); await p.waitForSelector('[data-teste=continuar-clientes]');
  ok((await atual()).situacao === 'pausada', 'Pausar para');
  await p.click('[data-teste=continuar-clientes]'); await p.waitForSelector('[data-teste=pausar-clientes]');
  ok((await atual()).situacao === 'rodando', 'Continuar volta a rodar');
  await lote((await atual()).segredo);

  await admin.from('os_bling').delete().neq('bling_id', 0);
  await browser.close();
  console.log(falhas ? `\n${falhas} falha(s).` : '\nTudo certo.');
  process.exit(falhas ? 1 : 0);
})();
