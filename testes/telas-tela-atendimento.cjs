/* eslint-disable @typescript-eslint/no-require-imports */
const { chromium } = require('playwright');
// Tela principal = Atendimento (decisão do gestor em 07/12/2026): cliente,
// máquina e atendimento na mesma tela, sem passar pela ficha.
// Pré-requisitos: Bling simulado conectado (telas-bling.cjs) e testes/limpar-clientes-local.sh.
// Uso: node --env-file=.env.local testes/telas-tela-atendimento.cjs /pasta/para/prints
const B = process.env.BASE_URL || 'http://127.0.0.1:3000';
const shots = process.argv[2];
(async () => {
  const browser = await chromium.launch();
  let falhas = 0;
  const ok = (c, t) => { console.log((c ? 'OK    ' : 'FALHA ') + t); if (!c) falhas++; };
  const ctx = await browser.newContext({ viewport: { width: 1300, height: 900 }, deviceScaleFactor: 1 });
  const p = await ctx.newPage();
  await p.goto(B + '/login');
  await p.fill('#email', 'marcus.teste@exemplo.com'); await p.fill('#senha', 'Gestor-12345');
  await p.click('button[type=submit]'); await p.waitForURL(B + '/');
  ok(await p.isVisible('h1:has-text("Atendimento")') && await p.isVisible('[data-teste=passo-cliente]'), 'ao entrar, a tela principal é o Atendimento');

  // Cliente que não existe: cadastra na própria tela
  ok(await p.locator('form.busca button').count() === 0, 'busca sem botão "Buscar"');
  await p.fill('input[name=termo]', 'Cicrano Novo Teste'); await p.waitForURL(/termo=/);
  ok(true, 'a busca roda sozinha enquanto digita');
  await p.waitForSelector('[data-teste=cliente-novo][open]');
  ok((await p.inputValue('#nome')) === 'Cicrano Novo Teste', 'sem resultado: o cadastro aparece aberto, com o nome digitado');
  await p.fill('#celular', '92988776655');
  await p.click('[data-teste=cliente-novo] button[type=submit]');
  await p.waitForSelector('[data-teste=passo-maquina]');
  ok(new URL(p.url()).pathname === '/' && await p.isVisible('[data-teste=passo-cliente] >> text=Cicrano Novo Teste'), 'cliente cadastrado sem sair da tela de atendimento');
  ok(await p.isVisible('[data-teste=ligar-bling] >> text=não está ligado ao Bling'), 'cliente sem ligação com o Bling: a tela avisa por que não há histórico');

  // Máquina nova pelo catálogo, na mesma tela
  ok(await p.isVisible('[data-teste=maquina-nova][open]'), 'cliente sem máquina: o cadastro da máquina já aparece aberto');
  await p.fill('#busca_catalogo', 'gsb 13');
  await p.locator('[data-teste=achados-catalogo] button').first().click();
  ok(await p.isVisible('[data-teste=servico-da-maquina] >> text=Bosch GSB 13 RE') && await p.locator('#modelo').count() === 0
    && await p.locator('input[name=marca][type=radio]').count() === 0 && await p.locator('#busca_catalogo').count() === 0, 'máquina achada no Bling: marca, modelo e tipo não são pedidos de novo, só série e tensão');
  await p.click('[data-teste=servico-da-maquina] >> text=Corrigir dados');
  ok((await p.inputValue('#modelo')) === 'GSB 13 RE' && await p.isChecked('input[name=marca][value=Bosch]'), '"Corrigir dados" mostra os campos já preenchidos');
  await p.click('[data-teste=servico-da-maquina] >> text=Pronto');
  await p.click('[data-teste=servico-da-maquina] >> text=Não é esta');
  ok(await p.isVisible('#busca_catalogo'), '"Não é esta" volta a mostrar a busca');
  await p.fill('#busca_catalogo', 'gsb 13');
  await p.locator('[data-teste=achados-catalogo] button').first().click();
  ok(await p.locator('select#tensao').count() === 0 && await p.locator('input[name=tensao][type=radio]').count() === 5 && await p.locator('input[name=sem_serie]').count() === 0,
    'tensão com as opções à vista (1 clique) e série sem botão de "sem série"');
  await p.fill('#numero_serie', 'TELA-0001'); await p.check('input[name=tensao][value="127V"]');
  if (shots) await p.screenshot({ path: shots + '/tela-atendimento-maquina.png', fullPage: true });
  await p.click('[data-teste=cadastrar-e-abrir]');
  await p.waitForURL(/[?&]os=[0-9a-f-]{36}/, { waitUntil: 'networkidle' });
  ok(await p.isVisible('[data-teste=passo-os]') && await p.isVisible('text=Mão de obra pelo Bling: R$ 40,00'), 'atendimento abre com cliente, máquina e preço do Bling');
  ok(new URL(p.url()).pathname === '/' && await p.isVisible('[data-teste=passo-cliente]') && await p.isVisible('[data-teste=passo-maquina]')
    && await p.isVisible('text=Defeito relatado pelo cliente') && await p.isVisible('text=Tipo da próxima foto'),
    'tela única: cliente, máquina, defeito e fotos na mesma tela de trabalho');
  if (shots) await p.screenshot({ path: shots + '/tela-atendimento-os.png', fullPage: true });

  // Volta: aparece em andamento; cliente existente é achado e atendido
  await p.goto(B + '/');
  ok(await p.isVisible('[data-teste=em-andamento] >> text=Cicrano Novo Teste'), 'atendimento aparece em "Em andamento"');
  await p.fill('input[name=termo]', 'cicrano teste'); await p.waitForURL(/termo=/);
  await p.click('[data-teste=clientes-achados] >> text=Atender');
  await p.waitForSelector('[data-teste=passo-maquina]');
  ok(await p.isVisible('[data-teste=passo-maquina] >> text=Continuar atendimento'), 'máquina com atendimento aberto mostra "Continuar atendimento"');

  // Cliente só no Bling: traz e segue para a máquina
  await p.goto(B + '/');
  await p.fill('input[name=termo]', 'beltrana souza'); await p.waitForURL(/termo=/);
  await p.click('[data-teste=resultado-bling] >> text=Trazer do Bling e atender');
  await p.waitForSelector('[data-teste=passo-maquina]');
  ok(await p.isVisible('text=Cliente trazido do Bling.') && await p.isVisible('[data-teste=passo-cliente] >> text=ligado ao Bling'), 'cliente do Bling é trazido e o atendimento segue na mesma tela');
  const hist = p.locator('[data-teste=historico-cliente]');
  ok(await hist.locator('text=Atendimentos anteriores no Bling (1)').isVisible() && await hist.locator('text=OS 1250').isVisible() && await hist.locator('text=Serra Makita').isVisible(),
    'histórico de OS do Bling aparece logo ao escolher o cliente, antes da máquina');
  ok(await p.locator('button:has-text("Só cadastrar")').count() === 0 && await p.locator('[data-teste=cadastrar-e-abrir]').count() === 1, 'um só botão para cadastrar a máquina e abrir o atendimento');
  if (shots) await p.screenshot({ path: shots + '/tela-atendimento-inicio.png', fullPage: true });

  await browser.close();
  console.log(falhas ? `\n${falhas} falha(s).` : '\nTudo certo.');
  process.exit(falhas ? 1 : 0);
})();
