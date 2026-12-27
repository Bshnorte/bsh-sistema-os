/* eslint-disable @typescript-eslint/no-require-imports */
const { chromium } = require('playwright');
const { createClient } = require('@supabase/supabase-js');
const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
// Visão do setor e agenda para o comercial (gestor, 25/12/2026, protótipo V3). Dados FICTÍCIOS (OS 7920xx),
// só banco local. Uso: node --env-file=.env.local testes/telas-setor.cjs /pasta/para/prints
// HOJE=2026-12-23 quando o servidor de teste roda com outra data.
const B = process.env.BASE_URL || 'http://127.0.0.1:3000', DB = process.env.DB_URL || 'postgresql://postgres:postgres@127.0.0.1:54322/postgres', shots = process.argv[2];
const psql = (sql) => require('child_process').execFileSync('psql', [DB, '-v', 'ON_ERROR_STOP=1', '-Atqc', sql]).toString().trim();
const base = process.env.HOJE ? Date.parse(`${process.env.HOJE}T12:00:00Z`) : Date.now() - 4 * 3600e3;
const util = (n) => { const d = new Date(base), s = Math.sign(n); for (let i = 0; i < Math.abs(n);) { d.setUTCDate(d.getUTCDate() + s); if (d.getUTCDay() % 6) i++; } return d.toISOString().slice(0, 10); };
const MAQ = ['ESMERILHADEIRA 9557HN 220V MAKITA', 'FURADEIRA GSB 13 RE 220V BOSCH', 'MARTELO ROMPEDOR GSH 11 E 220V BOSCH', 'MARTELETE GBH 2-24 D 127V BOSCH'];
const SIT = { orcar: ['Em aberto', 9007], aprov: ['Aprovada', 9002], cons: ['Consertar equipamento', 9003], montar: ['Montar equipamento', 9011], fim: ['Serviço concluído', 9004], orc: ['Orçada', 9001] };
let n = 0;
const os = (sit, data, saida, m = {}) => { n++; return { bling_id: 792000 + n, numero: String(79200 + n), situacao_nome: SIT[sit][0], situacao_id: SIT[sit][1], data, data_prevista: saida, total: 500, equipamento: MAQ[n % 4], bruto: {}, origem: 'importacao', ...m }; };
(async () => {
  let falhas = 0;
  const ok = (c, t) => { console.log((c ? 'OK    ' : 'FALHA ') + t); if (!c) falhas++; };
  const contas = { gestor: ['marcus.teste@exemplo.com', 'Gestor-12345', 'gestor', 'Marcus Teste'], pcp: ['henrique.pcp@exemplo.com', 'Pcp-12345', 'pcp', 'Henrique Teste'], vend: ['vendedora.painel@exemplo.com', 'Vendedor-12345', 'vendedor', 'Vendedora Painel'] };
  for (const [email, password, perfil, nome] of Object.values(contas)) {
    if ((await admin.from('usuarios').select('id').eq('email', email).maybeSingle()).data) continue;
    const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { nome }, app_metadata: { perfil } }); if (error) throw error;
    await new Promise((r) => setTimeout(r, 500)); await admin.from('usuarios').update({ perfil, nome }).eq('id', data.user.id);
  }
  const feriados = psql("select valor from public.parametros_loja where chave = 'feriados'");
  const limpar = () => psql("delete from public.oficina_ausencias; update public.oficina_plano set ordem = null, minimos = '{}'; delete from public.os_bling where bling_id between 792000 and 792999");
  limpar(); psql("update public.parametros_loja set valor = '[]' where chave = 'feriados'");
  psql("insert into public.clientes(nome, celular, tipo_pessoa) select 'Painel Teste Carlos', '92999990002', 'fisica' where not exists (select 1 from public.clientes where nome = 'Painel Teste Carlos')");
  const cliente_id = psql("select id from public.clientes where nome = 'Painel Teste Carlos' limit 1");
  const l = [
    ...Array.from({ length: 5 }, (_, i) => os('orcar', util(-i), null)), ...Array.from({ length: 5 }, (_, i) => os('aprov', util(-2), util(2 + i))),
    ...Array.from({ length: 9 }, (_, i) => os('cons', util(-4), util(i < 2 ? 0 : 1 + (i % 5)))), os('montar', util(-9), util(3), { observacoes_internas: 'TAXA PAGA NO PIX' }),
    os('montar', util(-20), util(-9), { observacoes_internas: 'taxa paga' }), os('montar', util(-20), null), os('montar', util(-19), util(4)), os('montar', util(-30), null, { observacoes_internas: 'PG R$ 105' }),
    os('cons', util(-6), util(0)), os('cons', util(-6), util(-1)), os('orcar', util(-3), null), os('orc', util(-3), null),
  ];
  let r = await admin.from('os_bling').insert(l.map((o) => ({ ...o, cliente_id }))); if (r.error) throw r.error;
  const montar = l.filter((o) => o.situacao_nome === 'Montar equipamento').map((o) => o.numero), cons = l.filter((o) => o.situacao_nome === 'Consertar equipamento');
  // Histórico: duas consertadas, um orçamento e uma lavagem feitos hoje; uma pausada.
  const agora = new Date(process.env.HOJE ? base - 2 * 3600e3 - 3600e3 : Date.now() - 60e3).toISOString();
  for (const o of cons.slice(-2)) await admin.from('os_bling').update({ situacao_nome: SIT.fim[0], situacao_id: SIT.fim[1] }).eq('bling_id', o.bling_id);
  const orcou = l.filter((o) => o.situacao_nome === 'Em aberto').at(-1); await admin.from('os_bling').update({ situacao_nome: 'Orçada', situacao_id: 9001 }).eq('bling_id', orcou.bling_id);
  psql(`update public.os_bling_situacoes set visto_em = '${agora}' where bling_id between 792000 and 792999 and origem = 'mudanca'`);
  const parada = cons[2], suja = l.filter((o) => o.situacao_nome === 'Aprovada')[0], limpa = l.filter((o) => o.situacao_nome === 'Aprovada')[1];
  r = await admin.from('oficina_trabalhos').insert([{ bling_id: limpa.bling_id, tipo: 'l', pessoa: 'gabriel', inicio: agora, fim: agora, resultado: 'terminou' }, { bling_id: parada.bling_id, tipo: 'm', pessoa: 'adayan', inicio: agora, fim: agora, resultado: 'parou', motivo: 'Outro', texto: 'A carcaça não encaixa' }]); if (r.error) throw r.error;
  await admin.from('oficina_os').upsert({ bling_id: limpa.bling_id, lavada_em: agora, lavada_por: 'Gabriel' });
  await admin.from('os_bling_itens').insert({ os_bling_id: suja.bling_id, tipo: 'peca', ordem: 1, codigo: 'ZT00022', nome: 'ESCOVA TESTE', quantidade: 1, valor_unitario: 80 });

  const browser = await chromium.launch(), erros = [];
  const entrar = async (c, width = 1366) => {
    const p = await (await browser.newContext({ viewport: { width, height: 900 }, deviceScaleFactor: 1 })).newPage();
    p.setDefaultTimeout(12000); if (process.env.HOJE) await p.clock.setFixedTime(new Date(base + 2.4 * 3600e3)); p.on('pageerror', (e) => erros.push(p.url() + ' ' + e.message.slice(0, 160))); p.on('console', (m) => { if (m.type() === 'error') erros.push(m.text()); });
    await p.goto(B + '/login'); await p.fill('#email', c[0]); await p.fill('#senha', c[1]); await p.click('button[type=submit]'); await p.waitForURL(B + '/'); return p;
  };
  const foto = async (p, nome) => { if (shots) await p.screenshot({ path: `${shots}/${nome}.png`, fullPage: true }); };
  const t = (s) => `[data-teste="${s}"]`, texto = (p, s) => p.locator(s).first().innerText(), lateral = (p) => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);
  const aviso = async (p) => { const a = p.locator(t('of-aviso')); await a.waitFor({ timeout: 15000 }); const x = await a.innerText(); await a.click(); return x; };
  // A escrita no Bling simulado precisa da conexão de teste.
  const conectar = async () => {
    const g = await entrar(contas.gestor), r = await g.request.get(B + '/api/bling/conectar', { maxRedirects: 0 });
    await g.goto(`${B}/api/bling/retorno?code=codigo-ok&state=${new URL(r.headers()['location']).searchParams.get('state')}`); await g.context().close();
  };
  const setor = async () => {
    const h = await entrar(contas.pcp); await h.goto(B + '/oficina'); await h.waitForSelector(t('indicadores')); await foto(h, 'setor');
    ok(!/R\$/.test(await h.locator('main').innerText()), 'visão do setor sem valores');
    ok(/Consertadas\s*2/.test(await texto(h, t('ind-m'))) && /Lavadas\s*1/.test(await texto(h, t('ind-l'))) && /Orçamentos\s*1/.test(await texto(h, t('ind-o'))), 'indicadores de hoje: 2 consertadas, 1 lavada, 1 orçamento');
    ok(await h.locator('.of-v-ln').count() <= 5 && /Orçamento parado há/.test(await texto(h, t('criticas'))), 'críticas: até 5 linhas, com orçamento parado');
    await h.click(t('ver-todas')); ok(await h.locator('.of-v-ln').count() > 5 && /carcaça não encaixa/.test(await texto(h, t('criticas'))), 'ver todas mostra a pausada'); await foto(h, 'criticas');
    await h.click(t('periodo')); await foto(h, 'periodo'); await h.click('.of-v-menu >> text=Mês'); await h.waitForSelector('text=até agora'); ok(/p=mes/.test(h.url()), 'período do mês'); await foto(h, 'mes');
    await h.click(t('periodo')); await h.fill('input[name=de]', '2026-12-20'); await h.fill('input[name=ate]', '2026-12-01'); await h.click('text=Ver este período'); ok(await h.locator('text=o começo vem antes do fim').count() === 1, 'período ao contrário avisa'); await h.keyboard.press('Escape');
    ok(await h.locator('.of-v-di').count() === 6 && await h.locator('.of-v-q').count() === 24, 'semana: 6 dias com 4 quadrados');
    // Procura um dia com montagem programada e abre pelo quadrado.
    const cheio = async () => { for (let i = 0; i < 2; i++) { const q = h.locator(`.of-v-di:not(.pa) ${t('q-m')}:not(.v)`); if (await q.count()) return q.first(); await h.click(t('proximo')); } throw new Error('sem montagem programada'); };
    await (await cheio()).click(); await h.waitForSelector(t('visao-dia')); await h.waitForTimeout(500); await foto(h, 'dia-montagem'); await h.click('.of-v-sg >> text=Todos'); await foto(h, 'dia');
    ok(/Montagem/.test(await texto(h, t('visao-dia'))), 'o dia abre com os horários');
    await h.locator('.of-v-bl.t-m').last().click(); await h.waitForSelector(t('of-janela')); await foto(h, 'resolver');
    ok(await h.locator(t('avisar-consultor')).count() === 1, 'resolver: avisar o consultor'); await h.click(t('proximo-dia'));
    const fim = await Promise.race([aviso(h), h.waitForSelector(t('efeito')).then(() => 'efeito')]); ok(/^OS \d+: |efeito/.test(fim), `passar para o próximo dia: ${fim}`); await foto(h, 'mudou'); await h.keyboard.press('Escape');
    await h.click('.of-v-sg >> text=Semana por horário'); await h.waitForSelector(t('visao-hora')); await foto(h, 'hora'); ok(true, 'semana por horário');
    await h.click(t('disponiveis')); ok((await h.locator(`${t('consulta')} li`).count()) === 4 && !(await h.locator('text=Ver no Hunter').count()), 'disponíveis para peças: 4 sem data ou sem taxa'); await foto(h, 'pecas'); await h.keyboard.press('Escape');
    await h.click(t('vai-chegar')); ok(/esperando o cliente/.test(await texto(h, t('consulta'))), 'o que vai chegar'); await h.keyboard.press('Escape');
    await h.goto(B + '/pcp/programacao'); await h.waitForSelector(t('quadro')); ok(await h.locator(`${t('quadro')} .of-dias button:has-text("Sáb")`).count() === 1, 'programação tem o sábado'); await foto(h, 'programacao');
    await h.goto(B + '/agenda-oficina'); await h.waitForSelector(t('montagem-comercial')); ok(!(await h.locator('text=Colocar data').count()), 'PCP vê a agenda do comercial, sem colocar data');
    for (const w of [1024, 768, 390]) { await h.setViewportSize({ width: w, height: 800 }); for (const tela of ['/oficina', '/agenda-oficina', '/pcp/programacao']) { await h.goto(B + tela); await h.waitForSelector('.of'); await h.waitForTimeout(300); ok(await lateral(h), `${w}: ${tela} cabe na largura`); await foto(h, `${w}${tela.replace(/\//g, '-')}`); if (tela === '/oficina') { await h.click('.of-v-sg >> text="Dia"'); await h.waitForTimeout(200); ok(await lateral(h), `${w}: visão do dia cabe`); await foto(h, `${w}-dia`); } } }
  };
  const comercial = async () => {
    const v = await entrar(contas.vend); await v.goto(B + '/oficina'); ok(!(await v.locator(t('indicadores')).count()), 'vendedor não abre a Visão do setor');
    await v.goto(B + '/'); await v.goto(B + '/agenda-oficina'); await v.waitForSelector(t('montagem-comercial')); await foto(v, 'comercial');
    ok(!/R\$|Lavagem|Orçamento/.test(await texto(v, t('montagem-comercial'))), 'comercial: só a montagem, sem valores');
    ok(await v.locator('[data-teste^="espera-"]').count() === 4, 'esperando o cliente: 4');
    const [, , semNada, comData, comTaxa] = montar;
    await v.click(`${t('espera-' + semNada)} button`); await v.waitForSelector(t('colocar-data')); ok(await v.locator(t('confirmar-data')).isDisabled() && /Falta o cliente/.test(await texto(v, t('explica'))), 'sem confirmar não coloca');
    await v.check(t('confirmou')); ok(/Falta marcar a taxa/.test(await texto(v, t('explica'))), 'sem taxa não coloca'); await v.check(t('taxa-liberar'));
    await v.selectOption(t('dia-busca'), ''); ok(await v.locator(t('confirmar-data')).isDisabled() && /Sem data/.test(await texto(v, t('explica'))), 'liberar sem pagamento, mas sem data: não libera');
    await v.selectOption(t('dia-busca'), { index: 3 }); await foto(v, 'colocar-data'); await v.click(t('confirmar-data')); await v.waitForSelector(t('copiar-data'));
    ok(/LIBERADO SEM PAGAMENTO POR VENDEDORA/.test(await texto(v, t('copiar-data'))) && /Data prevista/.test(await texto(v, t('copiar-data'))), 'com a escrita desligada, mostra o que pôr no Bling'); await foto(v, 'copiar'); await v.keyboard.press('Escape');
    await v.click(`${t('espera-' + comTaxa)} button`); await v.waitForSelector('text=já registrada no Bling'); ok(!(await v.locator(t('taxa-pix')).count()), 'com a taxa no Bling, só pede a data'); await v.keyboard.press('Escape');
    // No Resumo da OS (Painel) também não se libera sem data.
    await v.goto(B + `/painel?q=${semNada}&sits=${encodeURIComponent("Montar equipamento")}`); await v.locator(`button:has-text("${semNada}")`).first().click(); const bloco = v.locator(t('data-remontagem')); await bloco.scrollIntoViewIfNeeded(); await bloco.locator('button').click(); await v.waitForSelector(`${t('data-remontagem')} ${t('colocar-data')}`);
    await v.check(t('confirmou')); await v.check(t('taxa-liberar')); await v.selectOption(t('dia-busca'), ''); ok(await v.locator(t('confirmar-data')).isDisabled(), 'Resumo da OS: liberar sem pagamento pede a data'); await v.selectOption(t('dia-busca'), { index: 2 }); await foto(v, 'resumo');
    // Escrita ligada só para uma OS de teste: grava data e linha, e a máquina sai da lista.
    const antes = psql("select coalesce((select valor::text from public.parametros_loja where chave = 'oficina'), '')");
    psql(`insert into public.parametros_loja (chave, valor) values ('oficina', '{"bling_obs":["remontar"],"bling_so_os":["${comData}"]}') on conflict (chave) do update set valor = excluded.valor`);
    try {
      const alvo = l.find((o) => o.numero === comData);
      await fetch('http://127.0.0.1:3999/__teste/os', { method: 'POST', body: JSON.stringify({ id: alvo.bling_id, numero: comData, data: alvo.data, dataPrevista: alvo.data_prevista, observacoesInternas: 'linha antiga', situacao: { id: 41403 }, contato: { id: 9001 }, equipamento: alvo.equipamento, total: 500 }) });
      await v.goto(B + '/agenda-oficina'); await v.click(`${t('espera-' + comData)} button`); await v.check(t('confirmou')); await v.check(t('taxa-dinheiro')); await v.selectOption(t('dia-busca'), { index: 4 }); const dia = await v.inputValue(t('dia-busca')); await v.click(t('confirmar-data'));
      ok(/entrou na remontagem/.test(await aviso(v)), 'colocou na agenda');
      const b = await (await fetch(`http://127.0.0.1:3999/__teste/os/${alvo.bling_id}`)).json(); ok(b.dataPrevista === dia && /^linha antiga\nTAXA PAGA EM DINHEIRO em .* marcada por VENDEDORA$/.test(b.observacoesInternas), 'Bling simulado recebeu a data e a linha, sem perder o que já havia');
      await v.waitForSelector(t('espera-' + comData), { state: 'detached' }); ok(true, 'saiu da lista de espera');
    } finally { psql(antes ? `update public.parametros_loja set valor = '${antes}' where chave = 'oficina'` : "delete from public.parametros_loja where chave = 'oficina'"); }
  };
  try {
    await conectar(); const x = await Promise.allSettled([setor(), comercial()]);
    for (const y of x) if (y.status === 'rejected') ok(false, `parou: ${y.reason.message.split('\n').slice(0, 5).join(' ')}`);
    if (falhas) for (const c of browser.contexts()) for (const p of c.pages()) await foto(p, `erro-${browser.contexts().indexOf(c)}`).catch(() => {});
    const bons = erros.filter((e) => !/favicon|Failed to load resource|WebSocket/.test(e)); ok(!bons.length, `sem erro no navegador ${bons.slice(0, 3).join(' | ')}`);
  } finally { psql(`update public.parametros_loja set valor = '${feriados}' where chave = 'feriados'`); if (!process.env.MANTER) limpar(); await browser.close(); }
  console.log(falhas ? `\n${falhas} falha(s)` : '\nTudo certo'); process.exit(falhas ? 1 : 0);
})();
