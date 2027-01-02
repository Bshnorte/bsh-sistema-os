// O que o robô sabe fazer na tela de ordens de serviço do Bling. Só três coisas: olhar, lançar e estornar o
// estoque de UMA OS. Ele só clica em botão com um destes textos exatos; qualquer coisa fora do esperado = para.
const PODE_CLICAR = ["Limpar", "Lançar estoque", "Estornar estoque", "Lançar"];
const LISTA = "/ordem.servicos.php#list";

export class SemLogin extends Error {}

async function clicarEm(alvo, texto) {
  if (!PODE_CLICAR.includes(texto)) throw new Error(`o robô não pode clicar em "${texto}"`);
  const t = (await alvo.innerText()).trim();
  if (t !== texto) throw new Error(`esperava o botão "${texto}" e achei "${t}"`);
  await alvo.click();
}
/** Está na lista de OS, com alguém logado? */
export async function abrirLista(page, base) {
  await page.goto("about:blank");
  await page.goto(base + LISTA, { waitUntil: "domcontentloaded", timeout: 60_000 });
  const campo = page.locator("#pesquisa-mini"), senha = page.locator('input[type="password"]');
  await campo.or(senha).first().waitFor({ state: "visible", timeout: 60_000 }).catch(() => { throw new Error("a lista de OS não abriu no Bling"); });
  if (await senha.first().isVisible().catch(() => false)) throw new SemLogin("precisa entrar no Bling");
}
/** Abre a lista do zero, procura a OS e confere o número e o id dela. */
export async function acharOs(page, base, os, numero) {
  await abrirLista(page, base);
  await page.locator("tr.linhaItem").first().waitFor({ timeout: 20_000 }).catch(() => {}); // lista vazia também serve
  const limpar = page.locator(".clear-all a.action-link").first();
  if (await limpar.isVisible().catch(() => false)) { await clicarEm(limpar, "Limpar"); await limpar.waitFor({ state: "hidden", timeout: 30_000 }); }
  const campo = page.locator("#pesquisa-mini"), linha = page.locator(`tr.linhaItem[id="${Number(os)}"]`);
  await campo.fill(String(numero)); await campo.press("Enter");
  // Espera a pesquisa valer: sobra só quem tem o número procurado.
  await page.waitForFunction((n) => { const l = [...document.querySelectorAll("tr.linhaItem")]; return l.length > 0 && l.every((x) => x.innerText.includes(n)); }, String(numero), { timeout: 45_000 }).catch(() => { throw new Error(`não achei a OS ${numero} na lista do Bling`); });
  if (await linha.count() !== 1) throw new Error(`a OS ${numero} não é a mesma no Bling`);
  if ((await linha.locator("td").nth(1).locator("span").last().innerText()).trim() !== String(numero)) throw new Error(`o número da OS ${numero} não confere na lista`);
  return linha;
}
const abrirMenu = async (linha) => { const m = linha.locator(".context-menu-item"); await m.locator("button.dropdown-toggle").click(); return m.locator("ul.dropdown-menu a"); };
const acao = (itens, texto) => itens.filter({ hasText: new RegExp(`^\\s*${texto}\\s*$`) });
/** true = estoque lançado. Precisa de duas provas iguais: o marcador da linha e o que o menu oferece. Senão, null. */
export async function marcador(page, linha) {
  const marca = (await linha.locator('[title="Estoque lançado"]').count()) > 0, itens = await abrirMenu(linha);
  await acao(itens, "(Lançar|Estornar) estoque").first().waitFor({ state: "visible", timeout: 15_000 }).catch(() => {});
  const lanca = (await acao(itens, "Lançar estoque").count()) > 0, estorna = (await acao(itens, "Estornar estoque").count()) > 0;
  await page.keyboard.press("Escape");
  return marca && estorna && !lanca ? true : !marca && lanca && !estorna ? false : null;
}
/** Clica uma vez e devolve o que o Bling disse. Se aconteceu mesmo, quem diz é o marcador, lido depois do zero. */
export async function mexer(page, linha, tarefa, antesDoClique) {
  const texto = tarefa.acao === "lancar" ? "Lançar estoque" : "Estornar estoque", item = acao(await abrirMenu(linha), texto);
  await item.waitFor({ state: "visible", timeout: 15_000 });
  antesDoClique();
  await clicarEm(item, texto);
  if (tarefa.acao === "lancar") {
    const ok = page.locator('button, a, input[type="button"]').filter({ hasText: /^\s*Lançar\s*$/ }).filter({ visible: true });
    await page.getByText("Depósitos", { exact: true }).filter({ visible: true }).first().waitFor({ timeout: 30_000 }).catch(() => { throw new Error('a janela "Depósitos" não abriu'); });
    if (await ok.count() !== 1) throw new Error('não achei o botão "Lançar" da janela "Depósitos"');
    const escolhidos = await page.locator("select").filter({ visible: true }).evaluateAll((l) => l.map((s) => s.selectedOptions[0]?.textContent.trim()));
    if (tarefa.deposito && !escolhidos.includes(tarefa.deposito)) throw new Error(`a janela não está com o depósito "${tarefa.deposito}"`);
    await clicarEm(ok, "Lançar");
  }
  const erro = page.getByText(/não foi possível|saldo insuficiente|ocorreu um erro/i).filter({ visible: true }).first();
  const falou = await erro.waitFor({ timeout: 12_000 }).then(() => true, () => false);
  return falou ? (await erro.innerText()).replace(/\s+/g, " ").trim().slice(0, 400) : "";
}
