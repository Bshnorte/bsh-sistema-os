/* eslint-disable @typescript-eslint/no-require-imports */
const { chromium } = require('playwright');
const { createClient } = require('@supabase/supabase-js');
const { execFileSync } = require('child_process');
const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
// Central de Fechamento, etapa 1. Dados FICTÍCIOS (OS 96xxx, clientes "Fechamento Teste"). Só banco local.
// Uso: node --env-file=.env.local testes/telas-fechamento.cjs /pasta/para/prints
const B = process.env.BASE_URL || 'http://127.0.0.1:3000';
const DB = process.env.DB_URL || 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
if (!/127\.0\.0\.1|localhost/.test(process.env.NEXT_PUBLIC_SUPABASE_URL + DB)) throw new Error('Só no banco local.');
const shots = process.argv[2];
const dataHa = (d) => new Date(Date.now() - d * 86400000).toLocaleDateString('en-CA', { timeZone: 'America/Manaus' });
const psql = (sql) => execFileSync('psql', [DB, '-v', 'ON_ERROR_STOP=1', '-qAtc', sql]).toString().trim();
const V1 = 14125501495;
// Começo de um MP4: basta para o envio; a tela não precisa tocar.
const VIDEO = Buffer.from('000000186674797069736f6d0000020069736f6d69736f32', 'hex');
const os = (n, sit, id, dias, total, x = {}) => ({
  bling_id: 760000 + n, numero: String(96000 + n), situacao_nome: sit, situacao_id: id, data: dataHa(dias), total, equipamento: x.eq ?? 'MARTELETE GBH 2-24 D 220V BOSCH',
  observacoes_internas: x.obs ?? null, observacoes_servico: x.tec ?? null, problema: 'Não liga', data_prevista: x.prev ?? null, data_conclusao: x.conc ?? null, contato_bling_id: x.contato ?? null,
  bruto: { totalServicos: 150, vendedor: { id: V1 }, desconto: { valor: 0, unidade: 'REAL' } }, origem: 'importacao',
});
const OS = [
  os(1, 'Liberado para negociação', 449531, 3, 424, { tec: 'Induzido em curto.' }), os(2, 'Em aberto', 9007, 1, 0, { eq: 'SERRA MÁRMORE 4100NH MAKITA' }),
  os(3, 'Serviço concluído', 9001, 12, 153, { conc: dataHa(2), eq: 'LIXADEIRA GSS 23 AE BOSCH' }), os(4, 'Aguardando aprovação', 42609, 5, 310, { eq: 'ESMERILHADEIRA 9557 MAKITA' }),
  os(5, 'Remontado sem conserto', 9009, 40, 200, { prev: dataHa(12), conc: dataHa(13) }), os(6, 'Aguardando consultor', 968721, 2, 777),
  os(7, 'Remontado sem conserto', 9009, 40, 200, { prev: dataHa(12), conc: dataHa(13), contato: 760700 }), os(8, 'Aguardando aprovação', 42609, 5, 250),
];
const limpar = () => psql(`delete from public.exemplos_problemas where titulo like 'Teste %'; delete from public.biblioteca_versoes where codigo_produto = 'ZTF224';delete from public.fechamento_recusas where bling_id between 760000 and 760999; delete from public.painel_contatos where bling_id between 760000 and 760999; delete from public.os_bling where bling_id between 760000 and 760999;`);
(async () => {
  let falhas = 0;
  const ok = (c, t) => { console.log((c ? 'OK    ' : 'FALHA ') + t); if (!c) falhas++; };
  const contas = { gestor: ['marcus.teste@exemplo.com', 'Gestor-12345', 'gestor', 'Marcus Teste'], vend: ['vendedora.painel@exemplo.com', 'Vendedor-12345', 'vendedor', 'Vendedora Painel'], pcp: ['pcp.painel@exemplo.com', 'Pcp-12345-pcp', 'pcp', 'Pcp Painel'] };
  for (const [email, senha, perfil, nome] of Object.values(contas)) {
    if ((await admin.from('usuarios').select('id').eq('email', email).maybeSingle()).data) continue;
    const { data, error } = await admin.auth.admin.createUser({ email, password: senha, email_confirm: true, user_metadata: { nome }, app_metadata: { perfil } });
    if (error) throw error;
    await new Promise((r) => setTimeout(r, 500));
    await admin.from('usuarios').update({ perfil, nome }).eq('id', data.user.id);
  }
  limpar();
  const cliente = (nome, cel) => { psql(`insert into public.clientes(nome, celular, tipo_pessoa) select '${nome}', '${cel}', 'juridica' where not exists (select 1 from public.clientes where nome = '${nome}')`); return psql(`select id from public.clientes where nome = '${nome}'`); };
  const a = cliente('Fechamento Teste Construtora', '92999980001'), b = cliente('Fechamento Teste Marcenaria', '92999980002');
  const r = await admin.from('os_bling').insert(OS.map((o, i) => ({ ...o, cliente_id: i < 3 ? a : i === 3 ? b : null })));
  if (r.error) throw r.error;
  const i = await admin.from('os_bling_itens').insert([{ os_bling_id: 760001, tipo: 'peca', ordem: 1, codigo: 'ZTT1234', nome: 'INDUZIDO TESTE', quantidade: 1, valor_unitario: 274 }, { os_bling_id: 760001, tipo: 'servico', ordem: 2, codigo: 'S1', nome: 'MANUTENÇÃO TESTE', quantidade: 1, valor_unitario: 150 }]);
  if (i.error) throw i.error;
  // Já estavam na situação antes de o registro começar: vale a data de conclusão do Bling.
  psql("update public.os_bling_situacoes set origem = 'inicio_registro' where bling_id between 760000 and 760999");
  // Vista explodida da máquina da OS 96001, com o induzido desenhado.
  const v = await admin.from('biblioteca_versoes').insert({ fabricante: 'Bosch', modelo: 'GBH 2-24 D', codigo_produto: 'ZTF224', tensao: '220V', apelidos: ['GBH224D'] }).select('id').single();
  if (v.error) throw v.error;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 600"><rect x="100" y="250" width="700" height="60" fill="#ccc"/><circle cx="440" cy="280" r="80" fill="#89a"/></svg>`;
  const pagina = await chromium.launch().then(async (b) => { const g = await b.newPage({ viewport: { width: 1000, height: 600 } }); await g.setContent(`<body style="margin:0">${svg}`); const x = await g.screenshot(); await b.close(); return x; });
  const sobe = await admin.storage.from('biblioteca-tecnica').upload('teste/ztf224.png', pagina, { contentType: 'image/png', upsert: true }); if (sobe.error) throw sobe.error;
  for (const r of [await admin.from('biblioteca_imagens').insert({ versao_id: v.data.id, pagina: 1, caminho: 'teste/ztf224.png', largura: 1000, altura: 600, bytes: pagina.length }),
    await admin.from('biblioteca_pecas').insert({ versao_id: v.data.id, pagina: 1, ordem: 1, posicao: '3', codigo: 'ZTT1234', nome: 'Induzido', x_min: 360, x_max: 520, y_min: 200, y_max: 360 })]) if (r.error) throw r.error;
  const excecaoAntes = psql("select valor from public.parametros_loja where chave = 'lista_excecao'");
  psql("insert into public.parametros_loja (chave, valor) values ('lista_excecao', '[760700]') on conflict (chave) do update set valor = excluded.valor");
  const copia = () => psql("select md5(string_agg(situacao_nome || coalesce(observacoes_internas, '') || coalesce(data_prevista::text, ''), ',' order by bling_id)) from public.os_bling where bling_id between 760000 and 760999");
  const antes = copia();

  const browser = await chromium.launch(), erros = [];
  const entrar = async (conta, vp = { width: 1366, height: 768 }) => {
    const c = await browser.newContext({ viewport: vp, permissions: ['clipboard-read', 'clipboard-write'] }), p = await c.newPage();
    p.on('pageerror', (e) => erros.push(e.message));
    await p.goto(B + '/login'); await p.fill('#email', conta[0]); await p.fill('#senha', conta[1]); await p.click('button[type=submit]'); await p.waitForURL((u) => !u.pathname.startsWith('/login'));
    return p;
  };
  const p = await entrar(contas.vend);
  const txt = async (s) => (await p.locator(s).first().innerText()).replace(/\s+/g, ' ');
  const pronta = (n) => p.waitForFunction((n) => document.querySelector('[data-teste=mesa]')?.dataset.os === n && document.querySelector('[data-teste^=miolo]'), String(n));
  const abrir = async (n) => { await p.goto(`${B}/fechamento?os=${760000 + n - 96000}`); await pronta(n); };
  const foto = async (nome) => { if (shots) await p.screenshot({ path: `${shots}/${nome}.png` }); };
  const fila = async (g) => (await p.locator(`[data-teste=${g}] [data-teste=fila-os]`).evaluateAll((l) => l.map((x) => x.dataset.os))).filter((n) => /^960/.test(n)).sort().join();
  const recusaNoBanco = (id) => psql(`select r.motivo, r.destino, r.dia is not null, r.taxa, r.motoboy, r.isenta, coalesce(r.pagamento, ''), r.desfeito_em is null, c.fila, c.resultado, c.desfeito_em is null from public.fechamento_recusas r join public.painel_contatos c on c.id = r.contato_id where r.bling_id = ${id} order by r.id desc limit 1`);

  // Fila e OS
  await p.click('nav >> text=Fechamento'); await p.waitForSelector('[data-teste=mesa]');
  ok(await fila('fila-hoje') === '96001,96004,96008', 'fila: só Liberado para negociação e Aguardando aprovação: ' + await fila('fila-hoje'));
  await abrir(96001);
  ok((await txt('[data-teste=mesa]')).includes('INDUZIDO TESTE') && (await txt('.fc-total')).includes('R$ 424,00') && (await txt('[data-teste=mesa]')).includes('Induzido em curto'), 'orçamento com peças, total e o que o técnico encontrou');
  const outras = await txt('[data-teste=outras]');
  ok(/Mais 2 na loja/.test(outras) && /Pronta, falta retirar.*96003.*Ainda sem orçamento.*96002/.test(outras), 'outras máquinas do cliente: ' + outras);
  await foto('mesa');
  ok(await p.evaluate(() => document.documentElement.scrollHeight <= innerHeight + 1 && document.documentElement.scrollWidth <= innerWidth), 'cabe em 1366 x 768, sem rolar a página');
  await p.click('[data-aba=vista]'); await p.waitForSelector('[data-teste=vista-colorida]');
  await p.click('[data-teste=mostrar-desenho]');
  const q0 = await p.locator('[data-teste=marcar]').boundingBox();
  await p.mouse.click(q0.x + 20, q0.y + 20);
  ok(await p.locator('[data-teste=area]').count() === 0 && await p.locator('[data-teste=marcar] rect').count() === 1, 'desenho: peça da OS já marcada, e um toque só não marca área');
  await p.mouse.move(q0.x + q0.width * 0.3, q0.y + q0.height * 0.2); await p.mouse.down(); await p.mouse.move(q0.x + q0.width * 0.6, q0.y + q0.height * 0.75, { steps: 4 }); await p.mouse.up();
  await p.waitForSelector('[data-teste=area]'); await p.click('[data-teste=copiar-desenho]'); await p.waitForSelector('text=Imagem copiada');
  // Na imagem copiada, o vermelho está na beirada da área e da peça, e não no canto.
  const cores = await p.evaluate(async () => {
    const b = await (await navigator.clipboard.read())[0].getType('image/png'), i = await createImageBitmap(b), t = new OffscreenCanvas(i.width, i.height), c = t.getContext('2d'); c.drawImage(i, 0, 0);
    const vermelho = (x, y) => { const d = c.getImageData(x - 4, y - 4, 9, 9).data; for (let n = 0; n < d.length; n += 4) if (d[n] > 180 && d[n + 1] < 90) return true; return false; };
    return [i.width, i.height, vermelho(450, 120), vermelho(360, 280), vermelho(30, 30)].join();
  });
  ok(cores === '1000,600,true,true,false', 'imagem copiada com a área e a peça marcadas: ' + cores);
  await foto('desenho'); await p.keyboard.press('Escape'); await p.click('[data-aba=fotos]');
  ok((await txt('[data-teste=miolo-fotos]')).includes('não tem foto'), 'sem foto: avisa');

  // Exemplos de problemas: separados das fotos da máquina; o do vendedor espera o gestor
  await p.click('[data-aba=exemplos]'); await p.waitForSelector('[data-teste=exemplos]');
  const novo = async (pg, arq, titulo, modelos) => {
    await pg.click('[data-teste=novo-exemplo]'); await pg.setInputFiles('[data-teste=arquivo]', arq); await pg.fill('[data-teste=titulo]', titulo); await pg.fill('[data-teste=explicacao]', 'O motor queimou.');
    if (modelos != null) await pg.fill('[data-teste=modelos]', modelos);
    await pg.evaluate(() => { const x = document.querySelector('[data-teste=salvar-exemplo]'); x.click(); x.click(); });
  };
  const video = { name: 'v.mp4', mimeType: 'video/mp4', buffer: VIDEO }, exemplo = (pg, t) => pg.locator('[data-teste=exemplo]', { hasText: t });
  await novo(p, { ...video, name: 'v.mov', mimeType: 'video/quicktime' }, 'Teste ruim');
  ok((await txt('.pn-jan [role=alert]')).includes('MP4'), 'vídeo que o WhatsApp não aceita: avisa'); await p.keyboard.press('Escape');
  await novo(p, video, 'Teste induzido'); await exemplo(p, 'Teste induzido').waitFor(); await foto('exemplos');
  ok(psql("select count(*), min(tipo), min(modelos), count(liberado_em) from public.exemplos_problemas where titulo = 'Teste induzido'") === '1|video|GBH 2-24 D|0', 'vídeo salvo uma vez, com o modelo da OS, sem liberar');
  ok((await exemplo(p, 'Teste induzido').innerText()).includes('Espera o gestor') && await p.locator('[data-teste=liberar]').count() === 0, 'vendedor não libera');
  await exemplo(p, 'Teste induzido').locator('[data-teste=copiar-legenda]').click(); await p.waitForSelector('text=Texto copiado');
  ok((await p.evaluate(() => navigator.clipboard.readText())).includes('de outra máquina'), 'texto diz que é de outra máquina');
  ok(await p.evaluate(async () => (await fetch(document.querySelector('[data-teste=exemplo] video').src)).headers.get('content-type')) === 'video/mp4', 'vídeo abre');
  const ge = await entrar(contas.gestor); await ge.goto(B + '/fechamento?os=760001'); await ge.click('[data-aba=exemplos]');
  ok(await ge.evaluate(() => { const a = [...document.querySelectorAll('.fc-fila .fc-abas button')]; return document.documentElement.scrollHeight <= innerHeight + 1 && a.every((b) => b.scrollWidth <= b.clientWidth + 1) && document.querySelector('.fc-os .fc-abas').offsetHeight < 50; }), 'gestor, com o menu em mais linhas: cabe sem rolar a página');
  const devidos = (await ge.evaluate(() => { document.querySelector('[data-aba=recusadas]').click(); return new Promise((r) => setTimeout(() => r([...document.querySelectorAll('[data-teste=fila-recusadas] .fc-i1')].map((x) => x.querySelector('b')?.innerText ?? '0')), 300)); })).map((v) => Number(v.replace(/[^\d,]/g, '').replace(',', '.')));
  ok(devidos.length > 1 && devidos.every((v, n) => !n || v <= devidos[n - 1]), 'recusadas: quem deve mais primeiro: ' + devidos.join(' '));
  if (shots) await ge.screenshot({ path: `${shots}/gestor.png` });
  await ge.click('[data-teste=liberar]'); await ge.waitForFunction(() => !document.querySelector('[data-teste=liberar]'));
  await novo(ge, { name: 'f.png', mimeType: 'image/png', buffer: pagina }, 'Teste de outro modelo', '4100NH'); await ge.waitForSelector('.fc-mais summary');
  ok(await ge.locator('.fc-mais [data-teste=exemplo]', { hasText: 'Teste de outro modelo' }).count() === 1, 'exemplo de outro modelo fica à parte, e o do gestor já vale');
  await p.click('[data-aba=fotos]'); await p.click('[data-aba=exemplos]'); await exemplo(p, 'Teste induzido').waitFor();
  ok(await p.locator('[data-teste=tirar]').count() === 0, 'liberado: o vendedor não tira');
  await exemplo(ge, 'Teste induzido').locator('[data-teste=tirar]').click(); await exemplo(ge, 'Teste induzido').waitFor({ state: 'detached' });
  ok(psql("select count(*) from public.exemplos_problemas where titulo = 'Teste induzido' and tirado_em is not null") === '1', 'gestor tira, e o registro fica');
  await ge.context().close();
  await p.locator('[data-teste=outras] button').last().click(); await pronta(96002);
  ok(await p.locator('[data-teste=nao-liberada]').count() === 1 && await p.locator('[data-teste=aprovar], [data-teste=recusar], [data-teste=registrar]').count() === 0, 'em aberto: avisa e não deixa aprovar nem recusar');
  await abrir(96006);
  ok(!(await txt('[data-teste=mesa]')).includes('777') && await p.locator('[data-teste=aprovar]').count() === 0, 'com o consultor: sem valor e sem aprovar');

  // Aprovação
  await abrir(96004); await p.click('[data-teste=aprovar]'); await foto('aprovar');
  await p.click('.pn-jan [data-val="Pix agora"]');
  ok((await txt('.pn-jan [data-teste=texto-copiar]')).includes('Conserto aprovado! OS 96004'), 'mensagem de aprovação pronta para copiar');
  await p.evaluate(() => { const x = document.querySelector('[data-teste=confirmar-aprovacao]'); x.click(); x.click(); });
  await p.waitForSelector('[data-teste=falta-bling]');
  ok(/Cliente aceitou, retirada.*Aprovada.*Data prevista/.test(await txt('[data-teste=falta-bling]')) && await p.locator('[data-teste=aprovar]').count() === 0, 'aprovada: mostra o que falta mudar no Bling');
  ok(psql('select count(*), min(resultado), min(obs) from public.painel_contatos where bling_id = 760004') === '1|aceitou|Paga: Pix agora', 'aprovação gravada uma vez, no registro do Painel');
  ok(await fila('fila-voltam') === '96004', 'sai do Falar hoje');

  // Recusa: motoboy
  await abrir(96001); await p.click('[data-teste=recusar]');
  await p.click('[data-teste=confirmar-recusa]');
  ok((await txt('.pn-jan [role=alert]')).includes('motivo'), 'sem motivo não grava');
  await p.click('.pn-jan [data-val="Preço"]'); await p.click('.pn-jan [data-val=motoboy]'); await p.click('.pn-jan [data-val=depois]'); await p.click('[data-teste=confirmar-recusa]');
  ok((await txt('.pn-jan [role=alert]')).includes('Sem data'), 'sem data não grava');
  await p.locator('.pn-jan [aria-label=Dia] button:not([disabled])').first().click();
  ok((await txt('.pn-jan')).includes('R$ 135,00'), 'taxa de R$ 105 mais motoboy de R$ 30');
  await foto('recusar');
  await p.evaluate(() => { const x = document.querySelector('[data-teste=confirmar-recusa]'); x.click(); x.click(); });
  await p.waitForSelector('[data-teste=recusa]');
  ok(recusaNoBanco(760001) === 'Preço|motoboy|t|105.00|30.00|f|depois|t|ap|nao_vai|t', 'recusa e contato gravados juntos: ' + recusaNoBanco(760001));
  const falta = await txt('[data-teste=falta-bling]');
  ok(/Montar equipamento/.test(falta) && /RECEBER NA ENTREGA/.test(falta) && /motoboy R\$ 30,00, total R\$ 135,00/.test(await p.locator('.fc-msg-recusa').textContent()), 'passos do Bling e mensagem ao cliente');
  await p.click('[data-teste=falta-bling] [data-teste=copiar]');
  ok((await p.evaluate(() => navigator.clipboard.readText())).startsWith('RECUSA DEFINITIVA'), 'copiar para o Bling');
  await foto('recusada');
  await abrir(96001);
  ok((await fila('fila-recusadas')).includes('96001') && await p.locator('[data-teste=recusar], [data-teste=aprovar]').count() === 0, 'reabriu: segue nas Recusadas, sem negociar');
  await p.click('[data-teste=desfazer-recusa]'); await p.waitForSelector('[data-teste=recusar]');
  ok(recusaNoBanco(760001).endsWith('|f|ap|nao_vai|f'), 'desfazer volta a recusa e o contato');

  // Recusa: deixa com a BSH e isenta
  await p.click('[data-teste=recusar]'); await p.click('.pn-jan [data-val="Não precisa agora"]'); await p.click('.pn-jan [data-val=fica]'); await p.click('.pn-jan [data-val=isentar]'); await p.click('[data-teste=confirmar-recusa]');
  ok((await txt('.pn-jan [role=alert]')).includes('por que') && await p.locator('.pn-jan [aria-label=Dia]').count() === 0, 'isentar pede o porquê, e não pede data');
  await p.fill('[data-teste=porque]', 'Serve para peças'); await p.click('[data-teste=confirmar-recusa]'); await p.waitForSelector('[data-teste=recusa]');
  ok(recusaNoBanco(760001) === 'Não precisa agora|fica|f|0.00|0.00|t||t|ap|nao_vai|t' && /TAXA DISPENSADA/.test(await txt('[data-teste=falta-bling]')), 'fica com a BSH, isenta');

  // Estadia das que estão na loja
  await abrir(96005);
  ok(/Estadia até hoje: R\$ 10,00/.test(await txt('[data-teste=mesa]')), '12 dias depois da data: 5 diárias de R$ 2');
  await abrir(96007);
  ok(/sem estadia/.test(await txt('[data-teste=mesa]')) && await p.locator('[data-teste=kommo]').count() === 0, 'empresa da lista de exceção: sem estadia e sem WhatsApp');

  // Tela aberta e a OS mudou no Bling
  await abrir(96008); await p.click('[data-teste=recusar]');
  psql("update public.os_bling set situacao_nome = 'Aprovada', situacao_id = 9002 where bling_id = 760008");
  await p.click('.pn-jan [data-val="Preço"]'); await p.click('.pn-jan [data-val=fica]'); await p.click('.pn-jan [data-val=pix]'); await p.click('[data-teste=confirmar-recusa]');
  await p.waitForSelector('.pn-jan [role=alert]');
  ok((await txt('.pn-jan [role=alert]')).includes('Aprovada') && recusaNoBanco(760008) === '', 'mudou no Bling: não grava a recusa');
  psql("update public.os_bling set situacao_nome = 'Aguardando aprovação', situacao_id = 42609 where bling_id = 760008");
  ok(copia() === antes, 'a cópia das OS do Bling não foi alterada');
  await p.goto(B + '/fechamento'); await p.fill('[data-teste=busca]', '9557'); await p.waitForSelector('[data-teste=achadas]');
  ok((await txt('[data-teste=achadas]')).includes('96004'), 'busca por máquina');

  // Celular
  await p.setViewportSize({ width: 390, height: 844 }); await abrir(96008); await foto('celular');
  ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'celular sem rolagem lateral');
  await p.click('[data-teste=recusar]'); await p.click('.pn-jan [data-val=busca]'); await p.waitForSelector('.pn-jan [aria-label=Dia]'); await foto('celular-recusar');
  ok(await p.evaluate(() => { const j = document.querySelector('.pn-jan'); return j.scrollWidth <= j.clientWidth; }), 'janela cabe no celular');

  // Sem o SQL, e PCP
  psql("alter table public.fechamento_recusas rename to fechamento_recusas_x; notify pgrst, 'reload schema'"); await p.waitForTimeout(1500);
  const g = await entrar(contas.gestor); await g.goto(B + '/fechamento?os=760008'); await g.waitForSelector('[data-teste^=miolo]');
  ok(await g.locator('[data-teste=sem-sql]').count() === 1 && await g.locator('[data-teste=recusar]').count() === 0, 'sem o SQL: abre, avisa o gestor e não mostra a recusa');
  psql("alter table public.exemplos_problemas rename to exemplos_problemas_x; notify pgrst, 'reload schema'"); await p.waitForTimeout(1500);
  await g.click('[data-aba=exemplos]'); await g.waitForSelector('[data-teste=exemplos-sem-sql]'); ok(true, 'sem o SQL dos exemplos: a aba avisa');
  psql("alter table public.exemplos_problemas_x rename to exemplos_problemas");
  psql("alter table public.fechamento_recusas_x rename to fechamento_recusas; notify pgrst, 'reload schema'"); await p.waitForTimeout(1500);
  const q = await entrar(contas.pcp); await q.goto(B + '/fechamento');
  ok(!q.url().includes('/fechamento') || !/R\$/.test(await q.locator('main').innerText()), 'PCP não vê valores: ' + q.url());

  ok(!erros.length, 'nenhum erro na página ' + erros.join(' | '));
  await browser.close();
  const arquivos = psql("select caminho from public.exemplos_problemas where titulo like 'Teste %'").split('\n').filter(Boolean); if (arquivos.length) await admin.storage.from('exemplos-problemas').remove(arquivos);
  await admin.storage.from('biblioteca-tecnica').remove(['teste/ztf224.png']); limpar();
  psql(excecaoAntes ? `update public.parametros_loja set valor = '${excecaoAntes}' where chave = 'lista_excecao'` : "delete from public.parametros_loja where chave = 'lista_excecao'");
  console.log(falhas ? `\n${falhas} falha(s)` : '\nTudo certo.');
  process.exit(falhas ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
