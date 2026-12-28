/* eslint-disable @typescript-eslint/no-require-imports */
const { chromium } = require('playwright');
const { createClient } = require('@supabase/supabase-js');
const { execFileSync } = require('child_process');
const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
// Central de Fechamento: colunas que se ajustam, conversa grande e rascunho que não se perde. Dados FICTÍCIOS, só banco
// local, com os simuladores do Bling e do Kommo recém-iniciados. Uso: node --env-file=.env.local testes/telas-arranjo.cjs /pasta/para/prints
const B = process.env.BASE_URL || 'http://127.0.0.1:3000', BLING = 'http://127.0.0.1:3999', KOMMO = 'http://127.0.0.1:3998/_sim';
const DB = process.env.DB_URL || 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
if (!/127\.0\.0\.1|localhost/.test(process.env.NEXT_PUBLIC_SUPABASE_URL + DB)) throw new Error('Só no banco local.');
const shots = process.argv[2], t = (s) => `[data-teste=${s}]`;
const psql = (sql) => execFileSync('psql', [DB, '-v', 'ON_ERROR_STOP=1', '-qAtc', sql]).toString().trim();
const sim = async (j) => (await fetch(KOMMO, j ? { method: 'POST', body: JSON.stringify(j) } : {})).json();
const limpar = () => psql('delete from public.fechamento_mensagens; delete from public.os_bling where bling_id between 765000 and 765999;');
(async () => {
  let falhas = 0;
  const ok = (c, x, d) => { console.log((c ? 'OK    ' : 'FALHA ') + x + (c || d === undefined ? '' : ` → ${d}`)); if (!c) falhas++; };
  limpar();
  const hoje = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Manaus' });
  psql(`insert into public.contatos_bling (bling_id, nome, celular) values (760920, 'Arranjo Teste', '92982733819') on conflict (bling_id) do update set celular = excluded.celular`);
  for (const n of [1, 2]) {
    const campos = { equipamento: 'MARTELETE GBH 2-24 D 220V BOSCH', total: 424 }, id = 765000 + n, numero = 96500 + n;
    await fetch(`${BLING}/__teste/os`, { method: 'POST', body: JSON.stringify({ id, numero, data: hoje, situacao: { id: 449531, nome: 'Liberado para negociação' }, contato: { id: 760920, nome: 'Arranjo Teste' }, pecas: [{ produto: { codigo: 'ZTT1234', nome: 'INDUZIDO TESTE' }, quantidade: 1, valorUnitario: 424 }], ...campos }) });
    const r = await admin.from('os_bling').upsert({ bling_id: id, numero: String(numero), situacao_nome: 'Liberado para negociação', situacao_id: 449531, data: hoje, contato_bling_id: 760920, bruto: { vendedor: { id: 14125501495 } }, origem: 'importacao', ...campos }); if (r.error) throw r.error;
  }
  const browser = await chromium.launch(), erros = [];
  const entrar = async (email, senha) => {
    const c = await browser.newContext({ viewport: { width: 1366, height: 768 } }), p = await c.newPage(); p.setDefaultTimeout(20000);
    p.on('pageerror', (e) => erros.push(e.message)); p.on('console', (m) => { if (m.type() === 'error' && /hydrat/i.test(m.text())) erros.push(m.text()); });
    await p.goto(B + '/login'); await p.fill('#email', email); await p.fill('#senha', senha); await p.click('button[type=submit]'); await p.waitForURL((u) => !u.pathname.startsWith('/login'));
    return p;
  };
  const g = await entrar('marcus.teste@exemplo.com', 'Gestor-12345');
  const ida = await g.request.get(B + '/api/bling/conectar', { maxRedirects: 0 });
  await g.goto(`${B}/api/bling/retorno?code=codigo-ok&state=${new URL(ida.headers().location).searchParams.get('state')}`);
  const p = await entrar('vendedora.painel@exemplo.com', 'Vendedor-12345');
  const abrir = async (n, x = p) => { await x.goto(`${B}/fechamento?os=${765000 + n}`); await x.waitForSelector(t('miolo-orcamento')); await x.waitForSelector(t('escrever'), { state: 'attached' }); };
  const larg = (s, x = p) => x.locator(s).evaluate((e) => Math.round(e.getBoundingClientRect().width));
  const cabe = (x = p) => x.evaluate(() => document.documentElement.scrollHeight <= innerHeight + 1 && document.documentElement.scrollWidth <= innerWidth && ['.fc-os .fc-pe', '[data-teste=enviar-texto]'].every((s) => { const r = document.querySelector(s).getBoundingClientRect(); return r.bottom <= innerHeight && r.right <= innerWidth && r.left >= 0; }));
  const foto = async (nome, x = p) => { if (shots) await x.screenshot({ path: `${shots}/${nome}.png` }); };

  await abrir(1, g); await foto('arranjo-gestor', g);
  ok(await g.locator('.topo').evaluate((e) => e.offsetHeight) <= 64 && await cabe(g), 'gestor: uma faixa azul só, e tudo cabe', await g.locator('.topo').evaluate((e) => e.offsetHeight));
  await g.click(t('menu')); ok(await g.locator('nav >> text=Diagnóstico').isVisible() && await cabe(g), 'o menu das outras telas abre no botão, e ainda cabe'); await foto('arranjo-menu', g);
  await abrir(1); await foto('arranjo-igual'); ok(await cabe(), 'vendedor: cabe em 1366 x 768'); ok(!(await p.locator(t('mostrar-fila')).isVisible()), 'fila aberta: sem o botão de mostrar');
  ok(await p.locator('.fc-conversa ol').evaluate((e) => e.offsetHeight) > 400, 'a conversa usa a altura toda', await p.locator('.fc-conversa ol').evaluate((e) => e.offsetHeight));

  // Rascunho: não se perde ao mudar as colunas nem ao trocar de cliente
  await p.fill(t('escrever'), 'Escrevendo para a 96501');
  const antes = await larg('.fc-lado'), d = await p.locator(t('divisoria-conversa')).boundingBox();
  await p.mouse.move(d.x + 5, d.y + 200); await p.mouse.down(); await p.mouse.move(d.x - 115, d.y + 200, { steps: 6 }); await p.mouse.up();
  ok(Math.abs(await larg('.fc-lado') - antes - 120) <= 3 && await p.inputValue(t('escrever')) === 'Escrevendo para a 96501', 'arrastar alarga a conversa e o texto fica', `${antes} ${await larg('.fc-lado')}`);
  await p.focus(t('divisoria-fila')); const f0 = await larg('.fc-fila'); await p.keyboard.press('ArrowRight'); ok(await larg('.fc-fila') === f0 + 20, 'setas também ajustam');
  await p.click(t('aumentar')); ok(await larg('.fc-lado') > 750 && await larg('.fc-fila') === 44 && await cabe(), 'conversa grande, com a fila recolhida', await larg('.fc-lado')); await foto('arranjo-conversa');
  ok(await p.inputValue(t('escrever')) === 'Escrevendo para a 96501', 'o texto continua lá');
  await p.click(t('aumentar')); ok(Math.abs(await larg('.fc-lado') - antes - 120) <= 3, 'voltar ao normal volta à largura da pessoa');
  await p.click('[data-modo=negociacao]'); ok(await larg('.fc-lado') === 300 && await cabe(), 'negociação grande'); await foto('arranjo-negociacao'); await p.click('[data-modo=igual]');
  await p.click(`${t('fila-os')}[data-os="96502"]`); await p.waitForFunction(() => document.querySelector('[data-teste=mesa]')?.dataset.os === '96502' && document.querySelector('[data-teste=escrever]')); ok(await p.inputValue(t('escrever')) === '', 'outro cliente abre em branco');
  await p.fill(t('escrever'), 'Texto da 96502'); await p.click(`${t('fila-os')}[data-os="96501"]`); await p.waitForFunction(() => document.querySelector('[data-teste=escrever]')?.value === 'Escrevendo para a 96501'); ok(true, 'e a volta traz o que estava escrito');

  // Trocar de cliente no meio do envio não manda duas vezes nem deixa o texto para trás
  await sim({ espera: 2500 }); await p.click(t('enviar-texto')); await p.waitForTimeout(200);
  await p.click(`${t('fila-os')}[data-os="96502"]`); await p.waitForFunction(() => document.querySelector('[data-teste=mesa]')?.dataset.os === '96502'); await p.click(`${t('fila-os')}[data-os="96501"]`);
  await p.waitForFunction(() => document.querySelector('[data-teste=mesa]')?.dataset.os === '96501' && document.querySelector('[data-teste=escrever]')); if (await p.locator(t('enviar-texto')).isEnabled()) await p.click(t('enviar-texto'));
  await p.waitForFunction(() => document.querySelector('[data-teste=escrever]')?.value === ''); await p.waitForTimeout(3000); await sim({ espera: 0 });
  ok((await sim()).enviados.filter((m) => m.text === 'Escrevendo para a 96501').length === 1, 'trocar no meio do envio: sai uma vez só, e o texto some', JSON.stringify((await sim()).enviados));

  // Fica guardado por pessoa
  await p.click(t('recolher-fila')); await p.reload(); await p.waitForSelector(t('mostrar-fila')); await p.waitForSelector(t('escrever'));
  ok(await larg('.fc-fila') === 44 && Math.abs(await larg('.fc-lado') - antes - 120) <= 3, 'recarregar mantém o arranjo'); await foto('arranjo-sem-fila'); await p.click(t('mostrar-fila')); ok(await larg('.fc-fila') === f0 + 20, 'a fila volta do tamanho que estava');
  await abrir(1, g); ok(await larg('.fc-lado', g) === antes, 'o arranjo de um não muda o do outro');
  for (const [w, h] of [[1920, 1080], [1536, 695], [1100, 700]]) { await p.setViewportSize({ width: w, height: h }); ok(await cabe(), `cabe em ${w} x ${h}`); await foto(`arranjo-${w}`); }
  await p.setViewportSize({ width: 800, height: 1000 }); await foto('arranjo-800'); ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth) && await p.locator(t('escrever')).isVisible(), 'tablet: sem rolagem lateral');

  // Celular: uma parte por vez
  await p.setViewportSize({ width: 390, height: 844 }); await abrir(1); await foto('arranjo-celular');
  ok(await p.locator('.fc-os').isVisible() && !(await p.locator('.fc-lado').isVisible()) && !(await p.locator('.fc-fila').isVisible()), 'celular: abre na negociação');
  const dentro = () => p.evaluate(() => [...document.querySelectorAll('.fc-mesa button, .fc-mesa .pn-cx')].every((e) => { const r = e.getBoundingClientRect(); return !r.width || (r.right <= innerWidth && r.left >= 0); })); ok(await dentro(), 'celular: nenhum botão cortado');
  await p.click('.fc-vistas [data-vista=conversa]'); await p.fill(t('escrever'), 'Pelo celular'); ok(await dentro(), 'celular: conversa inteira na tela'); await foto('arranjo-celular-conversa'); await p.click('.fc-vistas [data-vista=fila]'); await foto('arranjo-celular-fila');
  await p.click(`${t('fila-os')}[data-os="96502"]`); ok(await p.locator('.fc-os').isVisible() && await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'escolher na fila abre a negociação, sem rolagem lateral');
  ok(!erros.length, 'nenhum erro na página ' + erros.join(' | '));
  await browser.close(); limpar();
  console.log(falhas ? `\n${falhas} falha(s)` : '\nTudo certo.');
  process.exit(falhas ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
