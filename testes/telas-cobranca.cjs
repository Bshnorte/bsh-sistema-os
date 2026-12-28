/* eslint-disable @typescript-eslint/no-require-imports */
const { chromium } = require('playwright');
const { createClient } = require('@supabase/supabase-js');
const { execFileSync } = require('child_process');
const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
// Central de Fechamento, etapa 4: PDF do orçamento e Pix copia e cola. Dados FICTÍCIOS, só banco local, com os simuladores
// do Bling e do Kommo recém-iniciados (os mesmos de telas-conversa.cjs e telas-fechamento-vendas.cjs). Nenhum Pix real.
// Uso: node --env-file=.env.local testes/telas-cobranca.cjs /pasta/para/prints
const B = process.env.BASE_URL || 'http://127.0.0.1:3000', BLING = 'http://127.0.0.1:3999', KOMMO = 'http://127.0.0.1:3998/_sim';
const DB = process.env.DB_URL || 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
if (!/127\.0\.0\.1|localhost/.test(process.env.NEXT_PUBLIC_SUPABASE_URL + DB)) throw new Error('Só no banco local.');
const shots = process.argv[2], t = (s) => `[data-teste=${s}]`;
const psql = (sql) => execFileSync('psql', [DB, '-v', 'ON_ERROR_STOP=1', '-qAtc', sql]).toString().trim();
const sim = async (j) => (await fetch(KOMMO, j ? { method: 'POST', body: JSON.stringify(j) } : {})).json();
const comoProducao = (s) => psql(`${s ? 'revoke all on' : 'grant all on'} public.clientes, public.contatos_cliente, public.maquinas, public.eventos ${s ? 'from' : 'to'} service_role`);
const limpar = () => psql("delete from public.fechamento_mensagens; delete from public.parametros_loja where chave = 'pix_loja'; delete from public.os_bling where bling_id between 763000 and 763999;");
(async () => {
  let falhas = 0;
  const ok = (c, x, d) => { console.log((c ? 'OK    ' : 'FALHA ') + x + (c || d === undefined ? '' : ` → ${d}`)); if (!c) falhas++; };
  limpar();
  const cel = '92982733819', hoje = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Manaus' });
  psql(`insert into public.contatos_bling (bling_id, nome, celular) values (760720, 'Cobranca Teste', '${cel}') on conflict (bling_id) do update set celular = excluded.celular`);
  const os = async (n, x = {}) => {
    const id = 763000 + n, { situacao = 'Liberado para negociação', sid = 449531, total = 424, obs = '', itens = 424 } = x;
    await fetch(`${BLING}/__teste/os`, { method: 'POST', body: JSON.stringify({ id, numero: 96300 + n, data: hoje, situacao: { id: sid, nome: situacao }, equipamento: 'MARTELETE GBH 2-24 D 220V BOSCH', contato: { id: 760720, nome: 'Cobranca Teste' }, pecas: [{ produto: { codigo: 'ZTT1234', nome: 'INDUZIDO TESTE' }, quantidade: 1, valorUnitario: itens - 150 }], servicos: [{ produto: { nome: 'MAO DE OBRA' }, horas: 1, valorUnitario: 150 }], total, observacoesInternas: obs }) });
    const r = await admin.from('os_bling').upsert({ bling_id: id, numero: String(96300 + n), situacao_nome: situacao, situacao_id: sid, data: hoje, total, equipamento: 'MARTELETE GBH 2-24 D 220V BOSCH', contato_bling_id: 760720, observacoes_internas: obs, bruto: { vendedor: { id: 14125501495 } }, origem: 'importacao' }); if (r.error) throw r.error;
    const it = await admin.from('os_bling_itens').upsert([{ os_bling_id: id, tipo: 'peca', ordem: 1, codigo: 'ZTT1234', nome: 'INDUZIDO TESTE', quantidade: 1, valor_unitario: itens - 150 }]); if (it.error) throw it.error;
  };
  await os(1); await os(2, { itens: 474 }); await os(3, { obs: 'PG R$ 100' }); await os(4, { situacao: 'Orçada', sid: 635 });
  comoProducao(true);
  const browser = await chromium.launch(), erros = [];
  const entrar = async (email, senha) => {
    const c = await browser.newContext({ viewport: { width: 1366, height: 768 } }), p = await c.newPage(); p.setDefaultTimeout(20000);
    p.on('pageerror', (e) => erros.push(e.message));
    await p.goto(B + '/login'); await p.fill('#email', email); await p.fill('#senha', senha); await p.click('button[type=submit]'); await p.waitForURL((u) => !u.pathname.startsWith('/login'));
    return p;
  };
  const g = await entrar('marcus.teste@exemplo.com', 'Gestor-12345');
  const ida = await g.request.get(B + '/api/bling/conectar', { maxRedirects: 0 });
  await g.goto(`${B}/api/bling/retorno?code=codigo-ok&state=${new URL(ida.headers().location).searchParams.get('state')}`);
  const p = await entrar('vendedora.painel@exemplo.com', 'Vendedor-12345');
  const abrir = async (n, x = p) => { await x.goto(`${B}/fechamento?os=${763000 + n}`); await x.waitForSelector(t('miolo-orcamento')); await x.waitForSelector(t('conversa'), { state: 'attached' }); };
  const pix = async (n, x = p) => { await abrir(n, x); await x.click(t('cobrar-pix')); await x.waitForSelector('.pn-jan [data-teste=pix-valor], .pn-jan [role=alert], .pn-jan [data-teste=chave-pix]'); return (await x.locator('.pn-jan').innerText()).replace(/\s+/g, ' '); };
  const foto = async (nome, x = p) => { if (shots) await x.screenshot({ path: `${shots}/${nome}.png` }); };

  // A chave: vendedor não põe, gestor põe uma vez
  ok(/Falta o gestor colocar a chave/.test(await pix(1)) && await p.locator(t('chave-pix')).count() === 0, 'sem chave: vendedor avisa o gestor');
  await pix(1, g); await foto('pix-chave', g);
  await g.fill('input[name=chave]', '11.222.333/0001-82'); await g.fill('input[name=nome]', 'Loja Teste'); await g.click('.pn-jan button[type=submit]'); await g.waitForSelector('.pn-jan [role=alert]');
  ok(/Chave inválida/.test(await g.locator('.pn-jan [role=alert]').innerText()) && psql("select count(*) from public.parametros_loja where chave = 'pix_loja'") === '0', 'chave com dígito errado não salva');
  await g.fill('input[name=chave]', '11.222.333/0001-81'); await g.click('.pn-jan button[type=submit]'); await g.waitForSelector(t('pix-valor'));
  ok(psql("select (valor->>'chave') || (atualizado_por is not null) from public.parametros_loja where chave = 'pix_loja'") === '11222333000181true', 'gestor põe a chave, e fica quem foi');
  ok(await g.locator(t('trocar-chave')).count() === 1, 'gestor pode trocar');

  // Pix
  let x = await pix(1);
  ok(/R\$ 402,80 por 24 horas\. Na retirada, R\$ 424,00/.test(x) && /Vai para Loja Teste, chave 11222333000181/.test(x) && await p.locator(t('trocar-chave')).count() === 0, 'sem desconto na OS: 5% no Pix; vendedor vê para quem vai e não troca', x);
  ok(/0002012636.*5406402\.80.*0507OS96301/.test(x), 'código com o valor e a OS'); await foto('pix');
  await p.click(`.pn-jan ${t('mandar')}`); await p.waitForSelector(t('previa')); await p.evaluate(() => { const b = document.querySelector('.pn-jan [data-teste=confirmar-envio]'); b.click(); b.click(); }); await p.waitForSelector(`.pn-jan ${t('mandou')}`);
  let s = await sim();
  ok(s.enviados.length === 2 && /No Pix: R\$ 402,80/.test(s.enviados[0].text) && /^000201\S*.*6304[0-9A-F]{4}$/.test(s.enviados[1].text), 'dois cliques, duas mensagens: o texto e só o código', JSON.stringify(s.enviados));
  ok(psql("select string_agg(anexo || ':' || situacao, ' ' order by id) from public.fechamento_mensagens") === 'Pix R$ 402,80:enviada Código Pix:enviada', 'as duas ficam registradas');
  x = await pix(2); ok(/R\$ 424,00 por 24 horas\. Na retirada, R\$ 474,00/.test(x), 'com desconto na OS: é ele que vale no Pix', x);
  x = await pix(3); ok(/R\$ 324,00, o que falta\. Já pago: R\$ 100,00/.test(x), 'parte paga: cobra o que falta', x);
  await pix(1); await fetch(`${BLING}/__teste/os-campos`, { method: 'POST', body: JSON.stringify({ id: 763001, total: 380 }) }); await p.click(`.pn-jan ${t('mandar')}`); await p.click(t('confirmar-envio')); await p.waitForSelector(`.pn-jan ${t('mandou')}`);
  ok(/mudou no Bling/.test(await p.locator(`.pn-jan ${t('mandou')}`).innerText()) && (await sim()).enviados.length === 2, 'valor mudou depois da prévia: não manda');
  await abrir(4); ok(await p.locator(t('cobrar-pix')).count() === 0, 'OS não liberada: sem Pix nem PDF');
  const direto = (c) => p.evaluate(async (d) => { const f = new FormData(); for (const [k, v] of Object.entries(d)) f.set(k, v); return (await fetch('/fechamento/conversa', { method: 'POST', body: f })).json(); }, c);
  ok(/liberada para negociação/.test((await direto({ os: '763004', chave: '41111111-1111-4111-8111-111111111111', pdf: '1' })).erro) && (await sim()).enviados.length === 2, 'nem chamando o servidor direto');

  // PDF
  await abrir(2); await p.locator(`${t('miolo-orcamento')} ${t('mandar')}`).click(); await p.click(t('confirmar-envio')); await p.waitForSelector(t('mandou')); s = await sim();
  ok(s.enviados.length === 3 && s.enviados[2].attachment?.type === 'file' && s.arquivos.at(-1).tipo === 'application/pdf' && s.arquivos.at(-1).nome === 'Orcamento_OS_96302.pdf' && s.arquivos.at(-1).recebido === s.arquivos.at(-1).tamanho, 'PDF do orçamento vai como arquivo, com o nome da OS', JSON.stringify(s.arquivos)); await foto('pdf-mandado');
  await p.setViewportSize({ width: 390, height: 844 }); await pix(2); await foto('pix-celular'); ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('.pn-jan *')].every((e) => e.getBoundingClientRect().right <= innerWidth + 1)), 'celular sem rolagem lateral');
  ok(!erros.length, 'nenhum erro na página ' + erros.join(' | '));
  await browser.close(); comoProducao(false); limpar();
  console.log(falhas ? `\n${falhas} falha(s)` : '\nTudo certo.');
  process.exit(falhas ? 1 : 0);
})().catch((e) => { comoProducao(false); console.error(e); process.exit(1); });
