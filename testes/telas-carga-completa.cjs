/* eslint-disable @typescript-eslint/no-require-imports */
// Carga completa das OS do Bling (rotina no servidor), contra o Bling simulado.
// Pré-requisitos: Bling simulado conectado (telas-bling.cjs), migração 20261208050000,
// e o servidor rodando com CARGA_URL_BASE=http://127.0.0.1:3000.
// No local a rotina do banco não alcança o servidor: o teste chama o lote ele mesmo, com o segredo.
// Uso: node --env-file=.env.local testes/telas-carga-completa.cjs /pasta/para/prints
const { chromium } = require('playwright');
const { createClient } = require('@supabase/supabase-js');
const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
const B = process.env.BASE_URL || 'http://127.0.0.1:3000';
const shots = process.argv[2];
const lote = async (segredo) => {
  const r = await fetch(B + '/api/importacao/lote', { method: 'POST', headers: { 'x-carga-segredo': segredo, 'content-type': 'application/json' }, body: '{}' });
  return { status: r.status, corpo: await r.json().catch(() => ({})) };
};
const atual = async () => (await admin.from('carga_os_bling').select('*').order('iniciado_em', { ascending: false }).limit(1).single()).data;
(async () => {
  const browser = await chromium.launch();
  let falhas = 0;
  const ok = (c, t) => { console.log((c ? 'OK    ' : 'FALHA ') + t); if (!c) falhas++; };
  const p = await (await browser.newContext({ viewport: { width: 1300, height: 900 }, deviceScaleFactor: 1 })).newPage();
  await p.goto(B + '/login');
  await p.fill('#email', 'marcus.teste@exemplo.com'); await p.fill('#senha', 'Gestor-12345');
  await p.click('button[type=submit]'); await p.waitForURL(B + '/');
  await admin.from('carga_os_bling').delete().neq('pagina_atual', -1);
  await admin.from('os_bling').delete().neq('bling_id', 0);

  ok((await lote('qualquer')).status === 200, 'sem carga rodando, o endereço não faz nada');
  await p.goto(B + '/diagnostico#carga');
  await p.click('[data-teste=iniciar-carga]');
  await p.waitForURL(/carga=iniciada/);
  let c = await atual();
  ok(c && c.situacao === 'rodando' && c.url === B + '/api/importacao/lote' && c.segredo.length === 64, 'botão inicia a carga com segredo gerado no banco');
  ok(/Rodando/.test(await p.locator('[data-teste=situacao-carga]').innerText()), 'Diagnóstico mostra "Rodando"');
  ok((await p.locator('[data-teste=pausar-carga]').count()) === 1 && (await p.locator('[data-teste=iniciar-carga]').count()) === 0, 'rodando: só o botão Pausar');

  ok((await lote('errado'.padEnd(64, '0'))).status === 403, 'segredo errado é recusado');
  ok((await lote('')).status === 403, 'sem segredo é recusado');

  // Pausar e continuar.
  await p.click('[data-teste=pausar-carga]'); await p.waitForSelector('[data-teste=continuar-carga]');
  ok((await atual()).situacao === 'pausada', 'Pausar para a carga');
  ok((await lote(c.segredo)).corpo.msg === 'sem carga rodando', 'pausada: o lote não roda');
  await p.click('[data-teste=continuar-carga]'); await p.waitForSelector('[data-teste=pausar-carga]');
  ok((await atual()).situacao === 'rodando', 'Continuar volta a rodar');

  // Trava: com lote em andamento, outro não começa.
  await admin.from('carga_os_bling').update({ em_execucao_desde: new Date().toISOString() }).eq('id', c.id);
  ok((await lote(c.segredo)).status === 202, 'um lote por vez (trava)');
  await admin.from('carga_os_bling').update({ em_execucao_desde: null }).eq('id', c.id);

  // Retomar: simula um lote anterior que já trouxe 1 OS desta carga.
  const r1 = await lote(c.segredo);
  ok(r1.status === 200 && /concluída/.test(r1.corpo.msg), 'lote traz as OS e conclui (' + r1.corpo.msg + ')');
  c = await atual();
  const { count } = await admin.from('os_bling').select('bling_id', { count: 'exact', head: true });
  ok(c.situacao === 'concluida' && c.importadas === 3 && c.total_estimado === 3 && count === 3 && c.em_execucao_desde === null && c.terminado_em,
    'carga concluída: 3 de 3, trava liberada');
  const { count: nItens } = await admin.from('os_bling_itens').select('os_bling_id', { count: 'exact', head: true });
  ok(nItens > 0, 'peças e serviços gravados (' + nItens + ')');

  await p.goto(B + '/diagnostico?ver=1#carga');
  const texto = (await p.locator('[data-teste=andamento-carga]').innerText()).replace(/\s+/g, ' ');
  ok(/Concluída/.test(texto) && /OS trazidas 3 de ~3 \(100,0%\)/.test(texto), 'Diagnóstico mostra concluída com andamento');
  if (shots) await p.locator('[data-teste=carga-completa]').screenshot({ path: shots + '/carga-completa.png' });

  // Retomável: nova carga, uma OS já trazida "nesta carga" é pulada, sem duplicar.
  await p.click('[data-teste=iniciar-carga]'); await p.waitForURL(/carga=iniciada/);
  c = await atual();
  const { data: uma } = await admin.from('os_bling').select('bling_id').limit(1).single();
  await admin.from('os_bling').update({ importado_em: new Date(Date.now() + 1000).toISOString() }).eq('bling_id', uma.bling_id);
  const r2 = await lote(c.segredo);
  c = await atual();
  const { count: count2 } = await admin.from('os_bling').select('bling_id', { count: 'exact', head: true });
  ok(r2.status === 200 && c.situacao === 'concluida' && c.ja_estavam === 1 && c.importadas === 2 && count2 === 3,
    'retoma: pula a OS já trazida e não duplica (' + JSON.stringify({ ja: c.ja_estavam, imp: c.importadas, total: count2 }) + ')');

  await browser.close();
  console.log(falhas ? `\n${falhas} falha(s).` : '\nTudo certo.');
  process.exit(falhas ? 1 : 0);
})();
