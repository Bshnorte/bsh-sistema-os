/* eslint-disable @typescript-eslint/no-require-imports */
const { chromium } = require('playwright');
const { createClient } = require('@supabase/supabase-js');
const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
// Tela principal = Atendimento (decisão do gestor em 07/12/2026): cliente,
// máquina e atendimento na mesma tela, sem passar pela ficha.
// Pré-requisitos: Bling simulado conectado (telas-bling.cjs) e testes/limpar-clientes-local.sh.
// Uso: node --env-file=.env.local testes/telas-tela-atendimento.cjs /pasta/para/prints
const B = process.env.BASE_URL || 'http://127.0.0.1:3000';
const shots = process.argv[2];
// Botão "Máquinas anteriores": usa a primeira da relação (com histórico na tela, confirma na coluna da esquerda).
async function usarPrimeiraAnterior(p) {
  await p.click('[data-teste=maquinas-anteriores]');
  await p.click('[data-teste=lista-anteriores] button >> nth=0');
  const usar = p.locator('[data-teste=usar-vista]');
  if (await usar.count()) await usar.click();
}
(async () => {
  const browser = await chromium.launch();
  let falhas = 0;
  const ok = (c, t) => { console.log((c ? 'OK    ' : 'FALHA ') + t); if (!c) falhas++; };
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  const p = await ctx.newPage();
  await p.goto(B + '/login');
  await p.fill('#email', 'marcus.teste@exemplo.com'); await p.fill('#senha', 'Gestor-12345');
  await p.click('button[type=submit]'); await p.waitForURL(B + '/');
  ok(await p.isVisible('h1:has-text("Atendimento")') && await p.isVisible('[data-teste=passo-cliente]'), 'ao entrar, a tela principal é o Atendimento');
  ok(await p.isVisible('[data-teste=cliente-novo]') && await p.isVisible('[data-teste=passo-maquina]') && await p.isVisible('text=Defeito relatado pelo cliente')
    && await p.isVisible('text=Tipo da próxima foto') && await p.isVisible('button[value=abrir]') && await p.locator('[data-teste=passo-os-vazio]').count() === 0,
    'ao entrar, a tela de atendimento já está completa (cliente, máquina, defeito, fotos, taxa e Abrir OS)');
  if (shots) await p.screenshot({ path: shots + '/tela-inicial-completa.png', fullPage: true });

  // Cliente que não existe: cliente, máquina e OS na mesma tela, salvos uma vez só (gestor, 07/12)
  const fs = require('fs'); const path = require('path'); const os = require('os');
  const foto = path.join(shots || os.tmpdir(), 'foto-unica.jpg');
  fs.writeFileSync(foto, Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=', 'base64'));
  ok(await p.locator('form.busca button').count() === 0, 'busca sem botão "Buscar"');
  await p.fill('input[name=termo]', 'Cicrano Novo Teste'); await p.waitForURL(/termo=/);
  ok(true, 'a busca roda sozinha enquanto digita');
  await p.waitForSelector('[data-teste=cliente-novo]');
  ok((await p.inputValue('#nome')) === 'Cicrano Novo Teste', 'sem resultado: os campos do cliente novo aparecem, com o nome digitado');
  ok(await p.isVisible('[data-teste=passo-maquina] [data-teste=campos-maquina]') && await p.isVisible('text=Defeito relatado pelo cliente') && await p.isVisible('text=Tipo da próxima foto'),
    'cliente, máquina, defeito e fotos aparecem juntos, sem salvar nada antes');
  ok(await p.locator('text=Máquina nova').count() === 0 && await p.locator('[data-teste=cadastrar-e-abrir]').count() === 0
    && await p.locator('button:has-text("Cadastrar cliente")').count() === 0, 'sem "+ Máquina nova" e sem botões intermediários de cadastrar');
  ok(await p.isVisible('[data-teste=servico-pela-maquina]') && await p.locator('select#servico_bling_id').count() === 0,
    'sem lista de serviços: o serviço vem da máquina');
  ok(await p.locator('[data-teste=em-andamento]').count() === 0 && await p.locator('button[value=salvar]').count() === 0,
    'sem rascunho de OS: não há lista de rascunhos nem botão "Salvar rascunho"');
  await p.fill('#celular', '92988776655');
  ok(await p.isVisible('label.tipo-bosch') && await p.isVisible('label.tipo-makita') && await p.isVisible('label.tipo-retorno'),
    'sem marca escolhida: as duas garantias de fábrica aparecem');
  await p.check('input[name=marca][value=Makita]');
  ok(await p.isVisible('label.tipo-makita') && await p.locator('label.tipo-bosch').count() === 0, 'marcou Makita: só a garantia MAKITA');
  await p.check('input[name=marca][value=Bosch]');
  ok(await p.isVisible('label.tipo-bosch') && await p.locator('label.tipo-makita').count() === 0, 'trocou para Bosch: só a garantia BOSCH');
  ok(await p.locator('[data-teste=passo-maquina] [data-teste=acessorios-maquina] input[name=acc_outro]').count() === 1,
    'acessórios entregues ficam dentro do bloco da Máquina');
  ok(await p.locator('[data-teste=acessorios-maquina] input[name^=acc_]:not([name$=_qtd]):not([name=acc_outro_texto])').count() === 1 &&
    await p.isVisible('[data-teste=acessorios-maquina] >> text=Acessório:') && await p.isVisible('[data-teste=acessorios-maquina] >> text=Nenhum'),
    'máquina sem grupo: só "Nenhum" e "Acessório" com campo para digitar');
  ok(await p.locator('text=Tipo de equipamento').count() === 0 && !(await p.locator('#tipo').evaluate((e) => e.required)), 'sem "Tipo de equipamento" obrigatório: "Função da máquina" é opcional');
  ok(await p.locator('#busca_catalogo').count() === 0, 'sem campo separado de procurar na tabela: digita no próprio Modelo');
  await p.fill('#modelo', 'gsb 13');
  await p.locator('[data-teste=achados-catalogo] button').first().click();
  ok(await p.isVisible('[data-teste=servico-da-maquina] >> text=Bosch GSB 13 RE') && await p.locator('#modelo').count() === 0,
    'máquina achada no catálogo do Bling: marca, modelo e tipo não são pedidos de novo');
  ok(await p.isVisible('[data-teste=funcao-maquina] >> text=Furadeira') && await p.locator('#tipo').count() === 0, 'função da máquina vem sozinha do serviço do Bling');
  // Errou a máquina: um clique em "Trocar máquina" limpa e volta ao Modelo vazio
  await p.click('[data-teste=trocar-maquina]');
  ok(await p.locator('[data-teste=servico-da-maquina]').count() === 0 && (await p.inputValue('#modelo')) === ''
    && await p.isVisible('[data-teste=servico-pela-maquina]') && await p.locator('text=Corrigir dados').count() === 0,
    '"✕ Trocar máquina" apaga a máquina escolhida e deixa o Modelo vazio para escolher outra');
  await p.fill('#modelo', 'gsb 13');
  await p.locator('[data-teste=achados-catalogo] button').first().click();
  const caixaFuncao = await p.locator('[data-teste=funcao-maquina]').boundingBox();
  const caixaNf = await p.locator('#nota_fiscal').boundingBox();
  const caixaSerie = await p.locator('#numero_serie').boundingBox();
  ok(Math.abs(caixaFuncao.y - caixaNf.y) < 40 && caixaFuncao.x < caixaNf.x && Math.abs(caixaSerie.y - caixaNf.y) < 5 && caixaSerie.x > caixaNf.x,
    'função, Nº da NF e série na mesma linha (função à esquerda, depois nota e série)');
  ok(await p.isVisible('label.tipo-bosch') && await p.locator('label.tipo-makita').count() === 0, 'máquina Bosch: só aparece a garantia BOSCH');
  ok((await p.inputValue('#servico_bling_id')) !== '' && await p.isVisible('text=Mão de obra pelo Bling: R$ 40,00'), 'a máquina escolhida já põe o serviço e o preço do Bling na OS');
  ok(await p.isVisible('[data-teste=servico-da-os]') && await p.locator('select#servico_bling_id').count() === 0 && await p.isVisible('.taxa >> text=R$ 30,00'),
    'serviço da máquina aparece pronto (sem escolher) e a taxa já sai dele');
  ok(await p.locator('input[name=tensao][type=radio]').count() === 5, 'tensão com as opções à vista (1 clique)');
  ok(await p.locator('text=Modelo a conferir').count() === 0, 'sem caixa "Modelo a conferir"');
  await p.fill('#nota_fiscal', 'NF 4567-A');
  await p.fill('#numero_serie', 'TELA-0001'); await p.check('input[name=tensao][value="127V"]');
  await p.check('input[name=defeitos_rapidos][value="Não liga"]');
  await p.fill('#defeito_relatado', 'Parou de repente');
  await p.click('[data-teste=condicao-tudo-bom]');
  ok(await p.isVisible('[data-teste=grupo-maquina] >> text=Furadeira') && await p.locator('input[name=acc_maleta]').count() === 0 &&
    await p.locator('input[name=acc_disco_broca]').count() === 0 && await p.isVisible('input[name=acc_chave_mandril]'),
    'furadeira: mostra os acessórios da furadeira (Mandril, Chave do mandril...) e não maleta/disco/broca');
  await p.check('input[name=acc_mandril]');
  await p.check('input[name=acc_bateria]'); await p.fill('input[name=acc_bateria_qtd]', '2');
  // Prazo: calendário já aberto, de hoje até 1 mês; um clique no dia
  const diasAtivos = p.locator('[data-teste=calendario-prazo] button.cal-dia:not([disabled])');
  const nAtivos = await diasAtivos.count();
  ok(nAtivos >= 29 && nAtivos <= 32 && await p.locator('[data-teste=calendario-prazo] button.cal-dia.hoje:not([disabled])').count() === 1,
    'prazo: calendário aberto com os dias de hoje até 1 mês à frente (o resto desabilitado)');
  const diaPrazo = await diasAtivos.nth(10).getAttribute('data-dia');
  await diasAtivos.nth(10).click();
  ok((await p.inputValue('input[name=prazo_cliente]')) === diaPrazo, 'um clique no dia já escolhe o prazo');
  ok((await p.locator('input[name=categoria_foto]').count()) === 2 && await p.isVisible('[data-teste=categoria-foto] >> text=Nota fiscal'),
    'tipo da foto só "Máquina" ou "Nota fiscal"');
  await p.check('input[name=categoria_foto][value=maquina]');
  await p.setInputFiles('input[data-teste=arquivo-foto]', foto);
  await p.waitForSelector('[data-teste=fotos-esperando] img');
  ok(await p.isVisible('text=sobe ao salvar'), 'foto tirada antes de salvar fica esperando e sobe junto');
  ok(await p.isVisible('[data-teste=perfil-lateral] [data-teste=perfil-novo]'), 'cliente novo: o perfil do cliente já aparece à direita');
  await p.fill('[data-teste=perfil-novo] textarea', 'Serralheiro, gosta de Makita');
  await p.click('[data-teste=salvar-perfil-novo]');
  ok(await p.isVisible('[data-teste=nota-pendente] >> text=Serralheiro, gosta de Makita') && await p.isVisible('[data-teste=nota-pendente] >> text=será gravada ao abrir a OS')
    && (await p.inputValue('[data-teste=perfil-novo] textarea')) === '', 'cliente novo: "Salvar no perfil" põe a anotação na lista (gravada ao abrir a OS) e limpa a caixa');
  await p.fill('[data-teste=perfil-novo] textarea', 'Anotação para remover');
  await p.click('[data-teste=salvar-perfil-novo]');
  await p.click('[data-teste=nota-pendente]:has-text("Anotação para remover") >> text=remover');
  ok(await p.locator('[data-teste=nota-pendente]').count() === 1, 'anotação ainda não gravada pode ser removida');
  if (shots) await p.screenshot({ path: shots + '/tela-unica-preenchida.png', fullPage: true });
  await p.click('button[value=abrir]');
  await p.waitForURL(/[?&]salva=[0-9a-f-]{36}/, { waitUntil: 'networkidle' }).catch(async (e) => { console.log('ALERTAS', await p.locator('[role=alert]').allTextContents()); await p.screenshot({ path: '/tmp/prints/falha.png', fullPage: true }); throw e; });
  {
    const { data: nn } = await admin.from('notas_cliente').select('texto, clientes!inner(nome)').eq('clientes.nome', 'Cicrano Novo Teste');
    ok((nn ?? []).some((n) => n.texto === 'Serralheiro, gosta de Makita'), 'o que foi escrito no perfil do cliente novo é gravado ao abrir a OS');
  }
  ok(await p.isVisible('[data-teste=os-salva] >> text=OS salva') && await p.isVisible('[data-teste=os-salva] >> text=Cicrano Novo Teste')
    && await p.isVisible('[data-teste=os-salva] >> text=GSB 13 RE'), 'ao abrir a OS, mostra que foi salva com número, cliente e máquina');
  ok(await p.isVisible('[data-teste=cliente-novo]') && (await p.inputValue('#nome')) === '' && (await p.inputValue('input[name=termo]')) === ''
    && (await p.inputValue('#nota_fiscal')) === '' && await p.locator('[data-teste=servico-da-maquina]').count() === 0 && (await p.inputValue('#modelo')) === '',
    'a tela já vem limpa para o próximo atendimento (cliente, busca, máquina e NF)');
  if (shots) await p.screenshot({ path: shots + '/os-salva.png' });
  await p.click('[data-teste=os-salva] >> text=Ver esta OS');
  await p.waitForURL(/[?&]os=[0-9a-f-]{36}/, { waitUntil: 'networkidle' });
  ok(await p.isVisible('text=Aberta, aguardando Bling') && await p.isVisible('[data-teste=passo-cliente] >> text=Cicrano Novo Teste')
    && await p.isVisible('[data-teste=passo-maquina] >> text=GSB 13 RE') && await p.isVisible('.grade-fotos img'),
    'um clique em "Abrir OS" grava cliente, máquina, OS e foto de uma vez');
  ok(await p.isVisible('[data-teste=ligar-bling] >> text=não está ligado ao Bling'), 'cliente sem ligação com o Bling: a tela avisa por que não há histórico');
  if (shots) await p.screenshot({ path: shots + '/tela-unica-aberta.png', fullPage: true });
  const codigoAtd = (await p.locator('[data-teste=situacao-os] strong').first().textContent()).trim();

  ok((await p.inputValue('#nota_fiscal')) === 'NF 4567-A', 'Nº da NF / remessa gravado na OS');
  ok((await p.inputValue('input[name=prazo_cliente]')) === diaPrazo && await p.isVisible(`[data-teste=calendario-prazo] button.escolhido[data-dia="${diaPrazo}"]`),
    'prazo escolhido no calendário fica gravado na OS');
  ok(await p.isVisible('label.tipo-bosch') && await p.locator('label.tipo-makita').count() === 0 && await p.isChecked('input[name=acc_mandril]') &&
    (await p.inputValue('input[name=acc_bateria_qtd]')) === '2',
    'OS aberta: garantia só da marca da máquina; acessórios gravados');
  // Busca pela nota fiscal / remessa: lista as máquinas daquela nota
  await p.goto(B + '/');
  await p.fill('input[name=termo]', 'nf4567a'); await p.waitForURL(/termo=/);
  await p.waitForSelector('[data-teste=remessa-achada]');
  ok(await p.isVisible('[data-teste=remessa-achada] >> text=1 máquina') && await p.isVisible('[data-teste=remessa-achada] >> text=GSB 13 RE'),
    'busca pela NF / remessa mostra quantas e quais máquinas vieram nela');

  // Busca pelo número da OS (gestor, 07/12): código do sistema e nº do Bling
  await p.goto(B + '/');
  await p.fill('input[name=termo]', codigoAtd.toLowerCase()); await p.waitForURL(/termo=/);
  await p.waitForSelector('[data-teste=os-achadas]');
  await p.click('[data-teste=os-achadas] >> text=Abrir OS');
  await p.waitForURL(/[?&]os=[0-9a-f-]{36}/);
  ok(await p.isVisible('[data-teste=situacao-os] >> text=' + codigoAtd), 'busca pelo código ' + codigoAtd + ' abre a OS e o cliente');
  await p.goto(B + '/');
  await p.fill('input[name=termo]', 'OS 1201'); await p.waitForURL(/termo=/);
  await p.waitForSelector('[data-teste=os-achadas]');
  ok(await p.isVisible('[data-teste=os-achadas] >> text=OS 1201 (Bling)') && await p.isVisible('[data-teste=os-achadas] >> text=Fulano Teste da Silva')
    && await p.isVisible('[data-teste=os-achadas] >> text=Trazer cliente do Bling e atender'),
    'busca pelo nº da OS do Bling acha a OS, mostra de quem é e oferece trazer o cliente');

  // Erro de máquina não perde o que foi digitado
  await p.goto(B + '/?novo=1&termo=Fulana%20Erro');
  await p.fill('#celular', '92988770000');
  await p.fill('#defeito_relatado', 'Não pode sumir');
  await p.click('button[value=abrir]');
  await p.waitForSelector('[role=alert]');
  ok((await p.inputValue('#defeito_relatado')) === 'Não pode sumir' && new URL(p.url()).searchParams.get('os') === null,
    'faltando a máquina: avisa e nada do que foi digitado se perde');
  await p.check('input[name=categoria_foto][value=maquina]');
  await p.setInputFiles('input[data-teste=arquivo-foto]', foto);
  await p.waitForSelector('[data-teste=fotos-esperando] img');
  await p.click('[data-teste=cancelar-atendimento] summary');
  await p.click('[data-teste=cancelar-atendimento] >> text=Sim, cancelar e apagar tudo');
  await p.waitForURL(B + '/');
  ok((await p.inputValue('#defeito_relatado')) === '' && (await p.inputValue('#nome')) === '' && await p.locator('[data-teste=fotos-esperando]').count() === 0,
    'Cancelar atendimento apaga tudo o que foi preenchido (inclusive fotos que não subiram) e volta à tela vazia');

  // Volta: aparece em andamento; cliente existente é achado e atendido
  await p.goto(B + '/');
  await p.fill('input[name=termo]', 'cicrano teste'); await p.waitForURL(/termo=/);
  await p.click('[data-teste=clientes-achados] >> text=Atender');
  await p.waitForURL(/[?&]cliente=/); await p.waitForSelector('[data-teste=passo-maquina]');
  ok(await p.isVisible('[data-teste=maquinas-anteriores]') && await p.locator('[data-teste=lista-anteriores]').count() === 0
    && await p.inputValue('input[name=maquina_id]') === 'nova' && await p.inputValue('#modelo') === '',
    'cliente existente: abre com a máquina nova em branco; as que ele já trouxe ficam no botão, fechado');
  const urlCliente = p.url();
  await usarPrimeiraAnterior(p);
  ok(await p.isVisible('text=Mão de obra pelo Bling: R$ 40,00'), 'escolher a máquina com um toque já traz o serviço do Bling');
  ok(await p.isVisible('label.tipo-bosch') && await p.locator('label.tipo-makita').count() === 0, 'máquina Bosch do cliente tocada: só a garantia BOSCH');
  // Máquina digitada fora da tabela do Bling (sem mão de obra): Abrir OS avisa o que falta
  await p.click('[data-teste=outra-maquina]');
  await p.check('input[name=marca][value=Bosch]');
  await p.fill('#modelo', 'QQ-777 digitada'); await p.check('input[name=tensao][value="220V"]');
  await p.fill('#defeito_relatado', 'não liga');
  const antes = (await admin.from('ordens_servico').select('id', { count: 'exact', head: true })).count;
  await p.click('button[value=abrir]');
  await p.waitForSelector('[data-teste=erro-abrir]');
  const textoErro = await p.textContent('[data-teste=erro-abrir]');
  ok(/mão de obra/i.test(textoErro), 'máquina fora da tabela do Bling: Abrir OS mostra o que falta (mão de obra): ' + textoErro.trim());
  ok((await admin.from('ordens_servico').select('id', { count: 'exact', head: true })).count === antes,
    'enquanto faltar algo, nada é gravado (sem rascunho)');
  // Cliente só no Bling: traz e segue para a máquina
  await p.goto(B + '/');
  await p.fill('input[name=termo]', 'beltrana souza'); await p.waitForURL(/termo=/);
  await p.click('[data-teste=resultado-bling] >> text=Trazer do Bling e atender');
  await p.waitForURL(/[?&]cliente=/); await p.waitForSelector('[data-teste=passo-maquina]');
  ok(await p.isVisible('text=Cliente trazido do Bling.') && await p.isVisible('[data-teste=passo-cliente] >> text=ligado ao Bling'), 'cliente do Bling é trazido e o atendimento segue na mesma tela');
  const hist = p.locator('[data-teste=historico-cliente]');
  ok(await hist.locator('text=Atendimentos anteriores no Bling (1)').isVisible() && await hist.locator('text=OS 1250').isVisible() && await hist.locator('text=Serra Makita').isVisible(),
    'histórico de OS do Bling aparece logo ao escolher o cliente, antes da máquina');
  ok(await p.locator('[data-teste=cadastrar-e-abrir]').count() === 0 && await p.isVisible('button[value=abrir]'), 'um só botão final (Abrir OS) para máquina e atendimento');
  if (shots) await p.screenshot({ path: shots + '/tela-atendimento-inicio.png', fullPage: true });
  await p.goto(B + '/');
  await p.fill('input[name=termo]', '1250'); await p.waitForURL(/termo=/);
  await p.waitForSelector('[data-teste=os-achadas]');
  await p.click('[data-teste=os-achadas] >> text=Atender');
  await p.waitForSelector('[data-teste=historico-cliente] >> text=OS 1250');
  ok(await p.isVisible('[data-teste=passo-cliente] >> text=Beltrana Teste Souza'), 'OS do Bling de cliente já ligado: "Atender" abre o cliente com a OS no histórico');

  // Perfil do cliente e oportunidades de venda (gestor, 08/12): anotar com um clique, sem sair da tela
  await p.fill('#modelo', 'xyz-digitado');
  await p.check('[data-teste=anotar-perfil] input[name=tipo_nota][value=preferencia]');
  await p.fill('[data-teste=anotar-perfil] textarea[name=texto_nota]', 'Gosta de Makita e usa bateria');
  await p.click('[data-teste=anotar-perfil] button[type=submit]');
  await p.waitForSelector('[data-teste=perfil-cliente] >> text=Gosta de Makita e usa bateria');
  ok(await p.isVisible('[data-teste=perfil-lateral] [data-teste=perfil-cliente] [data-teste=anotar-perfil]')
    && await p.locator('[data-teste=historico-cliente] [data-teste=perfil-cliente]').count() === 0, 'perfil fica na coluna da direita, com o campo de anotar no alto');
  const caixaPerfil = await p.locator('[data-teste=perfil-cliente]').boundingBox();
  const caixaOport = await p.locator('[data-teste=oportunidades]').boundingBox();
  const caixaHist = await p.locator('[data-teste=historico-cliente]').boundingBox();
  ok(caixaPerfil.x > caixaHist.x + 300 && caixaOport.y > caixaPerfil.y, 'perfil à direita, oportunidades logo abaixo do perfil');
  ok(await p.isVisible('[data-teste=perfil-cliente] [data-teste=nota-perfil] >> text=Preferência') && await p.isVisible('[data-teste=nota-perfil] >> text=Marcus'),
    'perfil: anotação gravada com tipo, data e quem anotou, na mesma tela');
  ok((await p.inputValue('#modelo')) === 'xyz-digitado', 'anotar no perfil não apaga o que já foi digitado no atendimento');
  await p.check('[data-teste=anotar-perfil] input[name=tipo_nota][value=reclamacao]');
  await p.fill('[data-teste=anotar-perfil] textarea[name=texto_nota]', 'Achou caro o último orçamento');
  await p.click('[data-teste=anotar-perfil] button[type=submit]');
  await p.waitForSelector('[data-teste=alerta-perfil] >> text=Achou caro o último orçamento');
  ok(true, 'última reclamação aparece destacada no perfil');
  await p.check('[data-teste=anotar-perfil] input[name=tipo_nota][value=oportunidade]');
  await p.fill('[data-teste=anotar-perfil] input[name=produto]', 'Martelete Makita HR2470');
  await p.fill('[data-teste=anotar-perfil] textarea[name=texto_nota]', 'Vai comprar mês que vem');
  await p.click('[data-teste=anotar-perfil] button[type=submit]');
  await p.waitForSelector('[data-teste=oportunidade] >> text=Martelete Makita HR2470');
  ok(await p.isVisible('[data-teste=oportunidade] >> text=Aberta') && await p.isVisible('[data-teste=oportunidade] >> text=Vai comprar mês que vem'),
    'oportunidade de venda anotada aparece destacada, situação "Aberta"');
  const urlBeltrana = p.url();
  await p.goto(B + '/'); await p.goto(urlBeltrana);
  ok(await p.isVisible('[data-teste=oportunidade] >> text=Martelete Makita HR2470'), 'no próximo atendimento do cliente a oportunidade continua lá');
  await p.click('[data-teste=oportunidade] button:has-text("Ofereci")');
  await p.waitForSelector('[data-teste=oportunidade] >> text=Oferecida');
  ok(true, 'botão "Ofereci" muda a situação para Oferecida');
  await p.click('[data-teste=oportunidade] button:has-text("Aceitou")');
  await p.waitForSelector('[data-teste=oportunidades] summary:has-text("Encerradas (1)")');
  ok(await p.locator('[data-teste=oportunidade]').count() === 0, '"Aceitou" encerra a oportunidade (fica em Encerradas)');
  if (shots) await p.screenshot({ path: shots + '/perfil-oportunidades.png', fullPage: true });

  await browser.close();
  console.log(falhas ? `\n${falhas} falha(s).` : '\nTudo certo.');
  process.exit(falhas ? 1 : 0);
})();
