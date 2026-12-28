/* eslint-disable @typescript-eslint/no-require-imports */
const { chromium } = require('playwright');
const { createClient } = require('@supabase/supabase-js');
const { execFileSync } = require('child_process');
const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
// Central de Fechamento, etapa 4, parte 2: desconto com a margem em cores, ou brinde. Dados FICTÍCIOS, só banco local, com os simuladores
// do Bling e do Kommo recém-iniciados (os mesmos de telas-conversa.cjs e telas-fechamento-vendas.cjs). Nenhum Pix real.
// Uso: node --env-file=.env.local testes/telas-desconto.cjs /pasta/para/prints
const B = process.env.BASE_URL || 'http://127.0.0.1:3000', BLING = 'http://127.0.0.1:3999', KOMMO = 'http://127.0.0.1:3998/_sim';
const DB = process.env.DB_URL || 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
if (!/127\.0\.0\.1|localhost/.test(process.env.NEXT_PUBLIC_SUPABASE_URL + DB)) throw new Error('Só no banco local.');
const shots = process.argv[2], t = (s) => `[data-teste=${s}]`;
const psql = (sql) => execFileSync('psql', [DB, '-v', 'ON_ERROR_STOP=1', '-qAtc', sql]).toString().trim();
const sim = async (j) => (await fetch(KOMMO, j ? { method: 'POST', body: JSON.stringify(j) } : {})).json();
const comoProducao = (s) => psql(`${s ? 'revoke all on' : 'grant all on'} public.clientes, public.contatos_cliente, public.maquinas, public.eventos ${s ? 'from' : 'to'} service_role`);
const limpar = () => psql("delete from public.fechamento_mensagens; delete from public.fechamento_combinados where bling_id between 764000 and 764999; delete from public.fechamento_brindes where nome like 'ZT %'; delete from public.parametros_loja where chave = 'pix_loja'; delete from public.os_bling where bling_id between 764000 and 764999;");
(async () => {
  let falhas = 0;
  const ok = (c, x, d) => { console.log((c ? 'OK    ' : 'FALHA ') + x + (c || d === undefined ? '' : ` → ${d}`)); if (!c) falhas++; };
  limpar();
  const cel = '92982733819', hoje = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Manaus' });
  psql(`insert into public.contatos_bling (bling_id, nome, celular) values (760820, 'Desconto Teste', '${cel}') on conflict (bling_id) do update set celular = excluded.celular`);
  // Peça de R$ 350 que custa R$ 300 (ZT-7000-1 do simulador) e mão de obra de R$ 150: cheio R$ 500.
  const os = async (n, x = {}) => {
    const id = 764000 + n, { situacao = 'Liberado para negociação', sid = 449531, total = 500, obs = '', codigo = 'ZT-7000-1', soBling = false } = x;
    const linhas = [{ tipo: 'peca', ordem: 1, codigo, nome: 'INDUZIDO TESTE', quantidade: 1, valor_unitario: 350 }, { tipo: 'servico', ordem: 1, codigo: null, nome: 'MAO DE OBRA', quantidade: 1, valor_unitario: 150 }];
    if (soBling) { await fetch(`${BLING}/__teste/os-campos`, { method: 'POST', body: JSON.stringify({ id, total, observacoesInternas: obs }) }); psql(`update public.os_bling set lido_em = now() - interval '1 hour' where bling_id = ${id}`); return; }
    await fetch(`${BLING}/__teste/os`, { method: 'POST', body: JSON.stringify({ id, numero: 96400 + n, data: hoje, situacao: { id: sid, nome: situacao }, equipamento: 'MARTELETE GBH 2-24 D 220V BOSCH', contato: { id: 760820, nome: 'Desconto Teste' }, pecas: [{ produto: { codigo, nome: 'INDUZIDO TESTE' }, quantidade: 1, valorUnitario: 350 }], servicos: [{ produto: { nome: 'MAO DE OBRA' }, horas: 1, valorUnitario: 150 }], total, observacoesInternas: obs }) });
    const r = await admin.from('os_bling').upsert({ bling_id: id, numero: String(96400 + n), situacao_nome: situacao, situacao_id: sid, data: hoje, total, equipamento: 'MARTELETE GBH 2-24 D 220V BOSCH', contato_bling_id: 760820, observacoes_internas: obs, bruto: { vendedor: { id: 14125501495 } }, origem: 'importacao' }); if (r.error) throw r.error;
    const it = await admin.from('os_bling_itens').upsert(linhas.map((l) => ({ os_bling_id: id, ...l }))); if (it.error) throw it.error;
  };
  await os(1); await os(2, { codigo: 'ZTT1234' }); await os(3, { total: 450 });
  psql(`insert into public.parametros_loja (chave, valor) values ('pix_loja', '{"chave":"11222333000181","nome":"Loja Teste","cidade":"Manaus"}')`);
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
  const abrir = async (n, x = p) => { await x.goto(`${B}/fechamento?os=${764000 + n}`); await x.waitForSelector(t('miolo-orcamento')); await x.waitForSelector(t('conversa'), { state: 'attached' }); };
  const janela = async (n, x = p) => { await abrir(n, x); await x.click(t('desconto')); await x.waitForSelector('.pn-jan [data-teste=cliente-paga], .pn-jan [role=alert]'); };
  const cor = async (x = p) => `${(await x.locator(t('margem')).innerText())} ${(await x.locator(t('margem')).getAttribute('class')).split(' ')[1]}`;
  const texto = async (q, x = p) => (await x.locator(q).innerText()).replace(/\s+/g, ' ');
  const salvar = async (x = p) => { await x.click(t('salvar-combinado')); await x.waitForSelector(t('combinado')); };
  const pix = async (n) => { await abrir(n); await p.click(t('cobrar-pix')); await p.waitForSelector('.pn-jan [data-teste=pix-valor], .pn-jan [role=alert]'); return texto('.pn-jan'); };
  const foto = async (nome, x = p) => { if (shots) await x.screenshot({ path: `${shots}/${nome}.png` }); };

  // Cores da margem que sobra
  await janela(1); const cores = [await cor()];
  for (const n of [5, 10, 15]) { await p.click(`[data-pct="${n}"]`); cores.push(await cor()); if (n === 10) await foto('desconto'); }
  ok(cores.join(' | ') === 'Margem 40,0% verde | Margem 36,8% verde | Margem 33,3% laranja | Margem 29,4% vermelho', 'a cor segue as faixas do gestor', cores.join(' | '));
  ok(await p.locator(t('salvar-combinado')).isEnabled(), 'margem vermelha não trava');
  await p.fill(t('outro-desconto'), '500'); ok(await p.locator(t('salvar-combinado')).isDisabled(), 'só trava desconto que zera a OS');
  await p.click(t('esconder-margem')); ok(await p.locator(t('margem')).count() === 0 && !/custa|Margem \d/.test(await texto('.pn-jan')), 'dá para esconder margem e custo do cliente ao lado');
  ok(/ainda não colocou nenhum brinde/.test(await texto('.pn-jan')) && await p.locator(t('lista-brindes')).count() === 0, 'vendedor não mexe na lista de brindes');

  // Lista de brindes: só o gestor
  await janela(1, g); await g.click(`${t('lista-brindes')} summary`); await g.fill('input[name=nome]', 'ZT Jogo de discos'); await g.click(`${t('lista-brindes')} form button`); await g.waitForSelector(`${t('lista-brindes')} [role=alert]`);
  ok(/quanto o brinde custa/.test(await texto(`${t('lista-brindes')} [role=alert]`, g)), 'brinde sem custo não entra');
  await g.fill('input[name=custo]', '22'); await g.fill('input[name=venda]', '80'); await g.click(`${t('lista-brindes')} form button`); await g.waitForSelector(t('brinde'));
  await g.click(t('brinde')); ok(await cor(g) === 'Margem 35,6% verde', 'o custo do brinde entra na margem', await cor(g)); await foto('brinde', g);

  // Combinar o desconto
  await janela(1); await p.click('[data-pct="10"]'); await salvar();
  let c = await texto(t('combinado')); ok(/R\$ 450,00, com R\$ 50,00 de desconto/.test(c) && /Colocar R\$ 50,00 de desconto na OS\. O total fica R\$ 450,00/.test(c) && !/argem/.test(c), 'combinado aparece com o que falta no Bling, sem margem', c); await foto('combinado');
  ok(psql('select tipo, cheio, desconto, custo_pecas, margem from public.fechamento_combinados where bling_id = 764001') === 'desconto|500.00|50.00|300.00|33.3', 'fica gravada a margem para o gestor');
  let x = await pix(1); ok(/R\$ 450,00 por 24 horas\. Na retirada, R\$ 500,00/.test(x), 'Pix cobra o combinado, sem mais 5%', x);
  await abrir(1); await p.locator(`${t('miolo-orcamento')} .fc-cobrar`).first().locator(t('mandar')).click(); await p.click(t('confirmar-envio')); await p.waitForSelector(t('mandou'));
  ok(/ainda não está no Bling/.test(await texto(t('mandou'))) && (await sim()).enviados.length === 0, 'PDF não sai com valor diferente do combinado');
  await p.click(`${t('combinado')} ${t('mandar')}`); await p.click(t('confirmar-envio')); await p.waitForSelector(`${t('combinado')} ${t('mandou')}`); let s = await sim();
  ok(s.enviados.length === 1 && /conserto sai por \*R\$ 450,00\*/.test(s.enviados[0].text) && !/argem|custo|33,3/.test(s.enviados[0].text), 'mensagem do combinado, sem margem', JSON.stringify(s.enviados));
  await os(1, { total: 450, soBling: true }); await abrir(1); ok(!/Falta pôr no Bling/.test(await texto(t('combinado'))), 'com o desconto no Bling, o aviso some');
  await p.locator(`${t('miolo-orcamento')} .fc-cobrar`).first().locator(t('mandar')).click(); await p.click(t('confirmar-envio')); await p.waitForSelector(t('mandou')); ok((await sim()).enviados.length === 2, 'e o PDF sai');

  // Trocar por brinde encerra o desconto
  await janela(1); await p.click(t('brinde')); await p.click(t('salvar-combinado')); await p.waitForFunction(() => /brinde/.test(document.querySelector('[data-teste=combinado]')?.innerText ?? '')); c = await texto(t('combinado'));
  ok(/R\$ 500,00 com brinde: ZT Jogo de discos/.test(c) && /Tirar o desconto da OS/.test(c) && /BRINDE COMBINADO: ZT Jogo de discos/.test(c), 'brinde no lugar do desconto: pede para tirar o desconto e anotar', c);
  ok(psql("select string_agg(tipo || (desfeito_em is null), ' ' order by id) from public.fechamento_combinados where bling_id = 764001") === 'descontofalse brindetrue', 'só um vale; o outro fica no histórico');
  x = await pix(1); ok(/R\$ 500,00, com brinde: ZT Jogo de discos/.test(x), 'Pix com o brinde e valor cheio', x);

  // Orçamento mudou, peça sem custo, desconto que já existia, tirar
  await os(1, { total: 560, soBling: true }); await abrir(1); ok(/orçamento mudou/.test(await texto(t('combinado'))), 'orçamento mudou: pede para refazer');
  ok(/orçamento mudou/.test(await pix(1)), 'e o Pix não cobra o valor velho');
  await abrir(1); await p.click(t('tirar-combinado')); await p.waitForSelector(t('combinado'), { state: 'detached' }); ok(psql('select count(*) from public.fechamento_combinados where bling_id = 764001 and desfeito_em is null and desfeito_por is null') === '0', 'dá para tirar');
  await janela(2); ok(/Sem custo no cadastro: INDUZIDO TESTE/.test(await texto(t('sem-custo'))) && await p.locator(t('margem')).count() === 0, 'peça sem custo: diz qual, sem inventar cor'); await p.click('[data-pct="5"]'); await salvar();
  ok(psql('select margem is null from public.fechamento_combinados where bling_id = 764002') === 't', 'e deixa combinar assim mesmo');
  await janela(3); ok(/R\$ 450,00/.test(await texto(t('cliente-paga'))) && await cor() === 'Margem 33,3% laranja', 'começa pelo desconto que já está na OS', await cor());

  // Sem o SQL, tudo o que já existia segue
  psql("alter table public.fechamento_combinados rename to fechamento_combinados_x; alter table public.fechamento_brindes rename to fechamento_brindes_x; notify pgrst, 'reload schema'"); await p.waitForTimeout(1500);
  try { await janela(3); ok(/Falta rodar no banco o SQL/.test(await texto('.pn-jan')), 'sem o SQL: a tela abre e avisa'); ok(/R\$ 450,00 por 24 horas/.test(await pix(3)), 'sem o SQL: o Pix segue como antes'); }
  finally { psql("alter table public.fechamento_combinados_x rename to fechamento_combinados; alter table public.fechamento_brindes_x rename to fechamento_brindes; notify pgrst, 'reload schema'"); await p.waitForTimeout(1500); }
  await p.setViewportSize({ width: 390, height: 844 }); await janela(3); await foto('desconto-celular'); ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('.pn-jan *')].every((e) => e.getBoundingClientRect().right <= innerWidth + 1)), 'celular sem rolagem lateral');
  ok(!erros.length, 'nenhum erro na página ' + erros.join(' | '));
  await browser.close(); comoProducao(false); limpar();
  console.log(falhas ? `\n${falhas} falha(s)` : '\nTudo certo.');
  process.exit(falhas ? 1 : 0);
})().catch((e) => { comoProducao(false); console.error(e); process.exit(1); });
