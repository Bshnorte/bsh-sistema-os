/* eslint-disable @typescript-eslint/no-require-imports */
const { chromium } = require('playwright');
const { createClient } = require('@supabase/supabase-js');
const { execFileSync } = require('child_process');
const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
// Central de Fechamento, etapa 2: vendas em andamento e ficha do cliente. Dados FICTÍCIOS, só banco local, com o
// testes/bling-simulado.mjs recém-iniciado e o next start com BLING_API_SIMULADO_LOCAL e BLING_CLIENT_ID/SECRET de teste.
// Uso: node --env-file=.env.local testes/telas-fechamento-vendas.cjs /pasta/para/prints
const B = process.env.BASE_URL || 'http://127.0.0.1:3000', SIM = 'http://127.0.0.1:3999';
const DB = process.env.DB_URL || 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
if (!/127\.0\.0\.1|localhost/.test(process.env.NEXT_PUBLIC_SUPABASE_URL + DB)) throw new Error('Só no banco local.');
const shots = process.argv[2], t = (s) => `[data-teste=${s}]`;
const psql = (sql) => execFileSync('psql', [DB, '-v', 'ON_ERROR_STOP=1', '-qAtc', sql]).toString().trim();
const escritas = async () => (await (await fetch(SIM + '/__escritas')).json()).escritas;
const limpar = () => psql("delete from public.fechamento_vendas_contatos; delete from public.fechamento_vendas; delete from public.os_bling where bling_id between 761000 and 761999;");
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
  // O cliente da OS é o contato 9001 do Bling simulado, com uma compra antiga.
  psql("insert into public.clientes(nome, celular, tipo_pessoa, bling_contato_id) select 'Fulano Teste da Silva', '92991110001', 'fisica', 9001 where not exists (select 1 from public.clientes where bling_contato_id = 9001)");
  const cli = psql('select id from public.clientes where bling_contato_id = 9001');
  const hoje = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Manaus' });
  const r = await admin.from('os_bling').insert([{ bling_id: 761001, numero: '96101', situacao_nome: 'Liberado para negociação', situacao_id: 449531, data: hoje, total: 424, equipamento: 'MARTELETE GBH 2-24 D 220V BOSCH', contato_bling_id: 9001, cliente_id: cli, bruto: { vendedor: { id: 14125501495 } }, origem: 'importacao' }]);
  if (r.error) throw r.error;

  const browser = await chromium.launch(), erros = [];
  const entrar = async (conta) => {
    const c = await browser.newContext({ viewport: { width: 1366, height: 768 } }), p = await c.newPage(); p.setDefaultTimeout(15000);
    p.on('pageerror', (e) => erros.push(e.message));
    await p.goto(B + '/login'); await p.fill('#email', conta[0]); await p.fill('#senha', conta[1]); await p.click('button[type=submit]'); await p.waitForURL((u) => !u.pathname.startsWith('/login'));
    return p;
  };
  const g = await entrar(contas.gestor);
  const con = await g.request.get(B + '/api/bling/conectar', { maxRedirects: 0 });
  await g.goto(`${B}/api/bling/retorno?code=codigo-ok&state=${new URL(con.headers().location).searchParams.get('state')}`);
  const p = await entrar(contas.vend);
  const foto = async (nome, x = p) => { if (shots) await x.screenshot({ path: `${shots}/${nome}.png` }); };
  const txt = async (s, x = p) => (await x.locator(s).first().innerText()).replace(/\s+/g, ' ');
  const salvo = (x = p) => x.waitForFunction(() => document.querySelector('[data-teste=estado]')?.textContent === 'Salvo');
  const cabe = (x = p) => x.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.documentElement.scrollHeight <= innerHeight + 1);
  const venda = (id, campos) => psql(`select ${campos} from public.fechamento_vendas where id = ${id}`);

  // Vender junto com o conserto: já nasce com o cliente da OS.
  await p.goto(B + '/fechamento?os=761001'); await p.click(t('vender-junto')); await p.waitForSelector(t('mesa-venda'));
  const v1 = await p.getAttribute(t('mesa-venda'), 'data-venda');
  ok(venda(v1, "contato_bling_id || '|' || situacao || '|' || total") === '9001|aberta|0.00', 'vender junto: venda aberta com o cliente da OS', venda(v1, '*'));
  await p.fill(t('produto'), 'ZT-7000-1'); await p.click(t('buscar-produto')); await p.waitForSelector(t('item-cotacao')); await salvo();
  ok(/500,00/.test(await txt(t('total-venda'))) && /40%/.test(await txt(t('total-venda'))), 'código entra direto, com total e margem', await txt(t('total-venda')));
  await p.click(`${t('item-cotacao')} [aria-label=Mais]`); await p.click(`${t('item-cotacao')} [aria-label=Mais]`); await p.waitForFunction(() => document.querySelector('[data-teste=estado]')?.textContent !== 'Salvo').catch(() => {}); await salvo();
  ok(venda(v1, "total || '|' || (itens->0->>'quantidade')") === '1500.00|3', 'salva sozinho', venda(v1, 'total, versao'));
  await p.waitForTimeout(500); await foto('venda'); ok(await cabe(), 'cabe em 1366×768');
  await p.reload(); await p.waitForSelector(t('item-cotacao')); ok(/1\.500,00/.test(await txt(t('total-venda'))), 'volta igual ao recarregar');

  // Duas telas na mesma venda: a segunda não grava por cima.
  await g.goto(`${B}/fechamento?venda=${v1}`); await g.waitForSelector(t('item-cotacao'));
  await p.click(`${t('item-cotacao')} [aria-label=Menos]`); await p.waitForFunction(() => document.querySelector('[data-teste=estado]')?.textContent === 'Salvo');
  await g.click(`${t('item-cotacao')} [aria-label=Mais]`); await g.waitForSelector('.fc-faixa.vm');
  ok(/outra tela/.test(await txt('.fc-faixa.vm', g)) && venda(v1, "itens->0->>'quantidade'") === '2', 'conflito avisa e não grava por cima');
  await g.click('text=Abrir de novo'); await g.waitForFunction(() => /1\.000,00/.test(document.querySelector('[data-teste=total-venda]')?.textContent ?? '')); ok(true, 'abrir de novo mostra a versão certa');

  // Retorno combinado
  await p.click(t('retorno')); const domingo = [1, 2, 3, 4, 5, 6, 7].map((n) => new Date(Date.parse(hoje + 'T12:00:00Z') + n * 86400000)).find((d) => d.getUTCDay() === 0).toISOString().slice(0, 10);
  await p.fill(t('outro-dia'), domingo); await p.click(t('confirmar-retorno')); ok(/não abre/i.test(await txt('.pn-jan [role=alert]')), 'retorno em domingo é recusado');
  await p.locator('.pn-jan [role=group]').nth(1).locator('button').first().click();
  await p.locator('.pn-jan [role=group]').first().locator('button').first().click(); await foto('retorno');
  ok(await p.evaluate(() => { const r = document.querySelector('.pn-jan').getBoundingClientRect(); return Math.abs(r.left + r.right - innerWidth) < 30 && r.top > 5; }) && await p.locator('.pn-jan [role=alert]').count() === 0, 'janela no meio e sem o aviso antigo');
  await p.click(t('confirmar-retorno')); await p.waitForSelector('.pn-jan', { state: 'detached' });
  ok(psql(`select count(*) from public.fechamento_vendas_contatos where venda_id = ${v1} and volta_em > '${hoje}'`) === '1', 'retorno gravado para outro dia');
  ok(/Voltam outro dia/i.test(await txt('.fc-lista')), 'venda vai para "Voltam outro dia"', await txt('.fc-lista'));

  // Não vai comprar, e reabrir
  await p.click(t('perder')); await p.locator('.pn-jan [data-val]').first().click(); await p.click(t('confirmar-perda')); await p.waitForSelector(t('reabrir'));
  ok(venda(v1, 'situacao') === 'perdida' && await p.locator(t('retorno')).count() === 0, 'perda registrada, sem mexer mais');
  await p.click(t('reabrir')); await p.waitForSelector(t('retorno')); ok(venda(v1, "situacao || coalesce(motivo_perda, '')") === 'aberta', 'reaberta');

  // Escolher no desenho: vai à Cotação com a venda e volta.
  await p.click(t('no-desenho')); await p.waitForURL(/cotacao\?venda=/); await p.waitForSelector(t('item-cotacao'));
  await p.click(`${t('item-cotacao')} [aria-label=Menos]`); await foto('cotacao'); await p.click(t('voltar-venda')); await p.waitForURL(/fechamento\?venda=/); await p.waitForSelector(t('total-venda'));
  ok(/R\$ 500,00/.test(await txt(t('total-venda'))) && venda(v1, 'total') === '500.00', 'cotação devolve a lista à venda', await txt(t('total-venda')));

  // Pedido no Bling (simulado): só com a prévia e Confirmar; fecha a venda e não duplica.
  const antes = (await escritas()).length;
  if (await p.locator(`${t('fechamento')} button.on`).count() === 0) await p.locator(`${t('fechamento')} .cot-tipos button, ${t('fechamento')} button`).first().click();
  await p.click('text=Lançar pedido de venda'); await p.waitForSelector(t('previa-pedido')); ok((await escritas()).length === antes, 'a prévia não grava nada'); await foto('previa');
  await p.click('text=Confirmar e gravar no Bling'); await p.waitForSelector(t('virou-pedido')); await foto('pedido');
  const novas = (await escritas()).slice(antes);
  ok(novas.length === 1 && novas[0].caminho === '/pedidos/vendas' && novas[0].corpo.itens[0].valor === 500, 'um pedido gravado', JSON.stringify(novas));
  ok(/^fechada\|88\d+\|\d+$/.test(venda(v1, "situacao || '|' || pedido_bling_id || '|' || pedido_numero")), 'venda fechada com o número do pedido', venda(v1, 'situacao, pedido_bling_id'));
  await p.goto(`${B}/cotacao?venda=${v1}`); ok(/fechamento\?venda=/.test(p.url()), 'venda fechada não abre na cotação');

  // Cotação avulsa guardada no Fechamento
  await p.goto(B + '/cotacao'); await p.fill('textarea', 'ZT-7000-1 2'); await p.click('text=Pôr na cotação'); await p.waitForSelector(t('item-cotacao'));
  await p.click(t('guardar-venda')); await p.waitForURL(/fechamento\?venda=/); await p.waitForSelector(t('total-venda'));
  ok(/1\.000,00/.test(await txt(t('total-venda'))) && await p.evaluate(() => !Object.values(localStorage).some((v) => v.includes('ZT-7000-1'))), 'cotação avulsa vira venda e sai do navegador');
  // Busca de cliente e ficha
  await p.fill(t('busca'), 'Fulano Teste'); await p.locator(`${t('clientes-achados')} li button`).first().click(); await p.waitForSelector(t('ficha-cliente'));
  await p.waitForFunction(() => /Pedido 301/.test(document.querySelector('[data-teste=ficha-cliente]').textContent)); const f = await txt(t('ficha-cliente')); await foto('ficha');
  ok(/OS 96101/.test(f) && /230,00/.test(f), 'ficha mostra a OS aberta e as compras', f); ok(await cabe(), 'ficha cabe na tela');
  await p.click(t('vender-cliente')); await p.waitForSelector(t('mesa-venda')); ok(/Fulano/.test(await txt(`${t('mesa-venda')} h2`)), 'nova venda pela ficha já com o cliente');
  await p.fill(t('busca'), 'Beltrana'); await p.click(t('no-bling')); await p.waitForSelector(`${t('clientes-achados')} li button`); ok(/Beltrana Teste/.test(await txt(t('clientes-achados'))), 'procura no cadastro do Bling');
  await p.fill(t('busca'), ''); await p.click(t('nova-venda')); await p.waitForFunction(() => document.querySelector('[data-teste=mesa-venda] h2')?.textContent === 'Nova venda'); await foto('vazia');
  const quantas = () => Number(psql('select count(*) from public.fechamento_vendas')), eram = quantas(); await p.click(t('nova-venda')); await p.waitForTimeout(1000); await p.click(t('nova-venda')); await p.waitForTimeout(500);
  ok(quantas() === eram && psql("select count(*) from public.fechamento_vendas where cliente_nome is null and itens = '[]'::jsonb") === '0', 'abrir venda nova não grava nada vazio');
  await p.fill(t('produto'), 'ZT-7000-1'); await p.click(t('buscar-produto')); await p.waitForSelector(t('item-cotacao')); await salvo(); await p.waitForFunction(() => /venda=\d+/.test(location.search));
  ok(quantas() === eram + 1 && await p.getAttribute(t('mesa-venda'), 'data-venda') === new URL(p.url()).searchParams.get('venda'), 'o primeiro produto grava uma venda só, e ela ganha endereço');
  await p.click(`${t('item-cotacao')} [aria-label=Mais]`); await p.waitForTimeout(1500); ok(quantas() === eram + 1 && /1\.000,00/.test(await txt(t('total-venda'))), 'e segue salvando na mesma venda');
  ok((await escritas()).length === antes + 1, 'nada mais foi ao Bling');
  // Celular
  await p.setViewportSize({ width: 390, height: 844 }); await p.goto(`${B}/fechamento?venda=${v1}`); await p.waitForSelector(t('mesa-venda')); await foto('venda-celular');
  ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'celular sem rolagem lateral');

  // Sem o SQL, e PCP
  psql("alter table public.fechamento_vendas rename to fechamento_vendas_x; notify pgrst, 'reload schema'"); await p.waitForTimeout(1500);
  try {
    await g.goto(B + '/fechamento?os=761001'); await g.waitForSelector('[data-teste^=miolo]');
    ok(/fechamento_vendas/.test(await txt(t('sem-sql'), g)) && await g.locator(`${t('nova-venda')}, ${t('vender-junto')}`).count() === 0, 'sem o SQL: abre, avisa e esconde as vendas');
  } finally { psql("alter table public.fechamento_vendas_x rename to fechamento_vendas; notify pgrst, 'reload schema'"); }
  const q = await entrar(contas.pcp); await q.goto(`${B}/fechamento?venda=${v1}`);
  ok(!q.url().includes('/fechamento') || !/R\$/.test(await q.locator('main').innerText()), 'PCP não vê valores: ' + q.url());
  ok(!erros.length, 'nenhum erro na página ' + erros.join(' | '));
  await browser.close(); limpar();
  console.log(falhas ? `\n${falhas} falha(s)` : '\nTudo certo.');
  process.exit(falhas ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
