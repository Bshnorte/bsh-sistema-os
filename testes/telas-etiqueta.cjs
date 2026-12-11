/* eslint-disable @typescript-eslint/no-require-imports */
// Reimprimir etiqueta (Argox via PrintNode SIMULADO; nada é impresso). Dados fictícios (OS 771001).
// Antes: node testes/printnode-simulado.mjs 4011 e o sistema rodando com
//   PRINTNODE_API_KEY=chave-de-teste PRINTNODE_URL=http://127.0.0.1:4011
// Uso: node --env-file=.env.local testes/telas-etiqueta.cjs /pasta/para/prints
const { chromium } = require('playwright');
const { createClient } = require('@supabase/supabase-js');
const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
const B = process.env.BASE_URL || 'http://127.0.0.1:3000';
const PN = process.env.PN_URL || 'http://127.0.0.1:4011';
const shots = process.argv[2];
const DB = process.env.DB_URL || 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
// O servidor não apaga reimpressões (sem grant de delete): a limpeza do teste é direto no banco local.
const limpar = () => require('child_process').execFileSync('psql', [DB, '-qc', 'delete from public.etiquetas_impressas where bling_id = 771001; delete from public.os_bling where bling_id = 771001;']);

(async () => {
  let falhas = 0;
  const ok = (c, t) => { console.log((c ? 'OK    ' : 'FALHA ') + t); if (!c) falhas++; };
  const conta = ['vendedora.etiqueta@exemplo.com', 'Vendedor-12345', 'vendedor', 'Vendedora Etiqueta'];
  let { data: u } = await admin.from('usuarios').select('id').eq('email', conta[0]).maybeSingle();
  if (!u) {
    const { data, error } = await admin.auth.admin.createUser({ email: conta[0], password: conta[1], email_confirm: true, user_metadata: { nome: conta[3] }, app_metadata: { perfil: conta[2] } });
    if (error) throw error;
    await new Promise((r) => setTimeout(r, 500));
    await admin.from('usuarios').update({ perfil: conta[2], nome: conta[3] }).eq('id', data.user.id);
    u = { id: data.user.id };
  }
  limpar();
  const ins = await admin.from('os_bling').insert({
    bling_id: 771001, numero: '97101', situacao_nome: 'Aprovada', situacao_id: 9002, data: '2026-12-11', total: 300, origem: 'importacao',
    equipamento: 'Martelete GBH 2-24 D 220V Bosch\nsem maleta', problema: 'Não liga', bruto: { contato: { nome: 'João Ação Teste Etiqueta Longo' } },
  });
  if (ins.error) throw ins.error;
  const ctl = (q) => fetch(`${PN}/_controle?${q}`).then((r) => r.json());
  const trabalhos = () => fetch(`${PN}/_trabalhos`).then((r) => r.json());
  await ctl('pc=connected&fim=done');
  const antes = (await trabalhos()).length;

  const browser = await chromium.launch();
  const p = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  await p.goto(B + '/login');
  await p.fill('#email', conta[0]); await p.fill('#senha', conta[1]);
  await p.click('button[type=submit]'); await p.waitForURL(B + '/');
  await p.goto(B + '/painel?vend=todos&c_os=97101');
  const linha = p.locator('[data-teste=linha-os]').filter({ hasText: '97101' });
  await linha.locator('[data-teste=reimprimir-etiqueta]').click();
  const estado = linha.locator('[data-teste=estado-etiqueta]');
  await p.waitForFunction(() => document.querySelector('[data-teste=estado-etiqueta]')?.getAttribute('data-estado') === 'impressa', null, { timeout: 20000 }).catch(() => {});
  ok(await estado.getAttribute('data-estado') === 'impressa', 'vendedor reimprime: ' + (await estado.innerText()));
  if (shots) await linha.screenshot({ path: shots + '/etiqueta-painel.png' });
  const t = (await trabalhos()).slice(antes);
  ok(t.length === 1, '1 trabalho enviado ao PrintNode');
  ok(t[0]?.printerId === 76071883 && t[0]?.contentType === 'raw_base64' && t[0]?.expireAfter === 600 && t[0]?.title === 'OS 97101', 'Argox 76071883, raw, validade 600 s, título OS 97101');
  ok(t[0]?.texto.includes('141100002350040OS 97101') && t[0]?.texto.includes('121100001050490JOAO ACAO TESTE ETIQUETA\r') && t[0]?.texto.includes('121100000400040MARTELETE GBH 2-24 D 220') && t[0]?.texto.includes('Entrada: 11/12/2026'), 'conteúdo igual ao modelo do Make');
  const { data: reg } = await admin.from('etiquetas_impressas').select('usuario_nome, estado, trabalho_id').eq('bling_id', 771001);
  ok(reg?.length === 1 && reg[0].usuario_nome === conta[3] && reg[0].estado === 'impressa' && reg[0].trabalho_id === t[0]?.id, 'registrada com quem pediu e resultado');

  // Computador da Argox offline: não envia, avisa.
  await ctl('pc=disconnected');
  await p.waitForTimeout(21000); // passa a janela anti clique duplo
  await linha.locator('[data-teste=reimprimir-etiqueta]').click();
  await p.waitForFunction(() => document.querySelector('[data-teste=estado-etiqueta]')?.getAttribute('data-estado') === 'sem_conexao', null, { timeout: 15000 }).catch(() => {});
  ok(await estado.getAttribute('data-estado') === 'sem_conexao', 'Argox offline avisa: ' + (await estado.innerText()));
  ok((await trabalhos()).length === antes + 1, 'offline: nada enviado ao PrintNode');
  ok((await linha.locator('[data-teste=motivo-etiqueta]').innerText()).includes('Ligue o computador da Argox'), 'motivo aparece escrito no painel');
  if (shots) await linha.screenshot({ path: shots + '/etiqueta-offline.png' });

  // PrintNode desiste (erro/validade vencida): mostra que não imprimiu.
  await ctl('pc=connected&fim=expired');
  await linha.locator('[data-teste=reimprimir-etiqueta]').click();
  await p.waitForFunction(() => document.querySelector('[data-teste=estado-etiqueta]')?.getAttribute('data-estado') === 'falhou', null, { timeout: 20000 }).catch(() => {});
  ok(await estado.getAttribute('data-estado') === 'falhou', 'trabalho vencido avisa: ' + (await estado.innerText()));
  const { count } = await admin.from('etiquetas_impressas').select('id', { count: 'exact', head: true }).eq('bling_id', 771001);
  ok(count === 3, '3 pedidos registrados');

  await browser.close();
  await ctl('pc=connected&fim=done');
  limpar();
  console.log(falhas ? `\n${falhas} falha(s)` : '\nTudo certo.');
  process.exit(falhas ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
