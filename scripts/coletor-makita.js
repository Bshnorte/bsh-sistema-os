/* eslint-disable @typescript-eslint/no-unused-vars -- função colada no console da aba da Makita */
// Coletor da biblioteca técnica Makita (15/12/2026).
// Roda NA ABA DO WEB-MSI (makita-msi.com) que foi aberta pelo botão
// "Abrir o site da Makita" da tela /biblioteca do Sistema de OS, com o gestor
// logado no site. Abra a vista explodida do modelo (Seleção de especificação
// = TODOS) e rode: coletarMakita()
// Só LÊ o que o site mostra na tela (a tabela de peças) e o desenho (endereço
// aberto, sem login) e manda para a tela do sistema, que confere a origem e
// grava pelo login do gestor. Não usa a chave de sessão do site.
async function coletarMakita(destino = "https://bsh-sistema-os.vercel.app") {
  if (!window.opener) throw new Error("Abra esta aba pelo botão da tela Biblioteca do sistema.");
  const m = location.pathname.match(/^\/diagram-parts-list\/([^/]+)\/([A-Z]{2})/);
  if (!m) throw new Error("Abra a vista explodida de um modelo antes de coletar.");
  const [, modelo, pais] = m;
  const espera = (ms) => new Promise((r) => setTimeout(r, ms));
  for (let i = 0; i < 20 && document.querySelectorAll("tr").length < 2; i++) await espera(1000);
  const linhasTela = [...document.querySelectorAll("tr")];
  if (linhasTela.length < 2) throw new Error("A tabela de peças ainda não apareceu.");
  const limpa = (t) => t.replace(/\n?help$/, "").replace(/\n?picture_as_pdf/g, "").replace(/add_box\n?more_horiz/, "").trim();
  const cab = [...linhasTela[0].querySelectorAll("th,td")].map((c) => limpa(c.innerText));
  const col = (nome) => cab.findIndex((h) => h.toLowerCase().startsWith(nome));
  const ix = {
    item: col("item"), codigo: col("cód"), descricao: col("descri"), cor: col("cor"), intercambiabilidade: col("intercamb"),
    quantidade: col("quant"), infotec: col("infotec"), observacao: col("observa"), novoAntigo: col("novo"), modelo: col("modelo"),
  };
  if (ix.item < 0 || ix.codigo < 0) throw new Error("A tabela do site mudou: não achei as colunas Item e Código.");
  const linhas = linhasTela.slice(1).map((tr) => {
    const c = [...tr.querySelectorAll("td")].map((td) => limpa(td.innerText));
    return Object.fromEntries(Object.entries(ix).map(([k, i]) => [k, i >= 0 ? c[i] ?? "" : ""]));
  }).filter((l) => l.codigo);
  const descricao = (document.body.innerText.match(/Descrição\s*\n\s*(.+)/) || [])[1] || "";

  // Desenhos: PNG grande (guardado) + camada dos números (posição de cada número).
  const paginas = [];
  for (let p = 1; p <= 20; p++) {
    const base = `https://contents.makmate.com/models/${modelo}/WW/${p}`;
    const camada = await fetch(`${base}/layer2.min.svg`);
    if (!camada.ok) break;
    const png = await fetch(`${base}/layer1.png`);
    if (!png.ok) throw new Error(`Desenho ${p} de ${modelo}: ${png.status}`);
    const arquivo = await png.blob();
    const bm = await createImageBitmap(arquivo);
    const [largura, altura] = [bm.width, bm.height];
    bm.close();
    const doc = new DOMParser().parseFromString(await camada.text(), "image/svg+xml");
    const vb = (doc.documentElement.getAttribute("viewBox") || "").split(/[\s,]+/).map(Number);
    if (vb.length !== 4 || !(vb[2] > 0)) throw new Error(`Camada dos números sem tamanho (${modelo}).`);
    // Mede cada número desenhando a camada num quadro escondido.
    const caixa = document.createElement("div");
    caixa.style.cssText = "position:fixed;left:-99999px;top:0;width:1000px;height:1000px;visibility:hidden";
    caixa.appendChild(document.importNode(doc.documentElement, true));
    document.body.appendChild(caixa);
    const esc = largura / vb[2];
    const numeros = [...caixa.querySelectorAll("text")].map((t) => {
      const b = t.getBBox();
      const c = t.transform.baseVal.consolidate();
      const mt = c ? c.matrix : { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
      const pt = (x, y) => [mt.a * x + mt.c * y + mt.e, mt.b * x + mt.d * y + mt.f];
      const cantos = [pt(b.x, b.y), pt(b.x + b.width, b.y + b.height)];
      const xs = cantos.map((q) => q[0]), ys = cantos.map((q) => q[1]);
      const folga = 1.5;
      return {
        n: t.textContent.trim(),
        x1: (Math.min(...xs) - vb[0] - folga) * esc, y1: (Math.min(...ys) - vb[1] - folga) * esc,
        x2: (Math.max(...xs) - vb[0] + folga) * esc, y2: (Math.max(...ys) - vb[1] + folga) * esc,
      };
    });
    caixa.remove();
    paginas.push({ pagina: p, imagemUrl: `${base}/layer1.png`, largura, altura, numeros, arquivo });
  }
  if (!paginas.length) throw new Error(`Sem desenho para ${modelo}.`);
  const item = {
    modelo, pais, descricao: descricao.trim(), origemUrl: location.origin + location.pathname, linhas,
    paginas: paginas.map(({ arquivo, ...p }) => p),
    imagens: paginas.map((p) => ({ pagina: p.pagina, url: p.imagemUrl, arquivo: p.arquivo })),
  };
  window.opener.postMessage({ tipo: "bsh-biblioteca-makita", versao: 1, itens: [item] }, destino);
  return `${modelo}: ${linhas.length} linhas e ${paginas.length} desenho(s) enviados para ${destino}`;
}
