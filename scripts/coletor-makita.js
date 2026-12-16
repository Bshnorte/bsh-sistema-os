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
  // A tabela aparece aos poucos: espera o cabeçalho com "Cód." e mais um instante.
  const pronta = () => { const t = document.querySelectorAll("tr"); return t.length >= 2 && /C[óo]d/.test(t[0].innerText); };
  for (let i = 0; i < 30 && !pronta(); i++) await espera(1000);
  if (!pronta()) throw new Error("A tabela de peças ainda não apareceu.");
  await espera(800);
  const linhasTela = [...document.querySelectorAll("tr")];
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

  // Pasta do desenho: quase sempre "WW", mas modelos antigos usam outra (ex.: 2012NB "01",
  // 2414NB "02"). Usa a mesma pasta que a própria página do site carregou.
  let pasta = "WW";
  for (let i = 0; i < 8; i++) {
    const achada = performance.getEntriesByType("resource")
      .map((r) => r.name.split("?")[0])
      .map((u) => u.match(new RegExp(`/models/${modelo}/([^/]+)/\\d+/layer[12]`)))
      .filter(Boolean)
      .pop();
    if (achada) { pasta = achada[1]; break; }
    await espera(1000);
  }
  // Sem pista na página (a lista de recursos do navegador enche): tenta WW e depois 01, 02...
  if (pasta === "WW" && !(await fetch(`https://contents.makmate.com/models/${modelo}/WW/1/layer2.min.svg`)).ok) {
    for (const p of ["01", "02", "03", "04", "05"]) {
      if ((await fetch(`https://contents.makmate.com/models/${modelo}/${p}/1/layer2.min.svg`)).ok) { pasta = p; break; }
    }
  }

  // Desenhos: PNG grande (guardado) + camada dos números (posição de cada número).
  const paginas = [];
  for (let p = 1; p <= 20; p++) {
    const base = `https://contents.makmate.com/models/${modelo}/${pasta}/${p}`;
    const camada = await fetch(`${base}/layer2.min.svg`);
    if (!camada.ok) break;
    const png = await fetch(`${base}/layer1.png`);
    if (!png.ok) throw new Error(`Desenho ${p} de ${modelo}: ${png.status}`);
    const bm = await createImageBitmap(await png.blob());
    const [largura, altura] = [bm.width, bm.height];
    const doc = new DOMParser().parseFromString(await camada.text(), "image/svg+xml");
    const vb = (doc.documentElement.getAttribute("viewBox") || "").split(/[\s,]+/).map(Number);
    if (vb.length !== 4 || !(vb[2] > 0)) throw new Error(`Camada dos números sem tamanho (${modelo}).`);
    // Mede cada número desenhando a camada num quadro escondido.
    const caixa = document.createElement("div");
    caixa.style.cssText = "position:fixed;left:-99999px;top:0;width:1000px;height:1000px;visibility:hidden";
    caixa.appendChild(document.importNode(doc.documentElement, true));
    document.body.appendChild(caixa);
    const esc = largura / vb[2];
    const folga = 1.5;
    const medidos = [...caixa.querySelectorAll("text")].map((t) => {
      const b = t.getBBox();
      const c = t.transform.baseVal.consolidate();
      const mt = c ? c.matrix : { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
      const pt = (x, y) => [mt.a * x + mt.c * y + mt.e, mt.b * x + mt.d * y + mt.f];
      const cantos = [pt(b.x, b.y), pt(b.x + b.width, b.y + b.height)];
      const xs = cantos.map((q) => q[0]), ys = cantos.map((q) => q[1]);
      return {
        n: t.textContent.trim(),
        x1: (Math.min(...xs) - vb[0] - folga) * esc, y1: (Math.min(...ys) - vb[1] - folga) * esc,
        x2: (Math.max(...xs) - vb[0] + folga) * esc, y2: (Math.max(...ys) - vb[1] + folga) * esc,
        // Origem do texto (linha de base) e tamanho da letra, para escrever o número no desenho.
        bx: (mt.e - vb[0]) * esc, by: (mt.f - vb[1]) * esc, fonte: b.height * Math.abs(mt.d) * esc * 0.82,
      };
    });
    caixa.remove();
    // O PNG da Makita vem SEM os números (ficam numa camada à parte): escreve os
    // números no desenho para a imagem guardada ficar completa.
    const tela = document.createElement("canvas");
    tela.width = largura;
    tela.height = altura;
    const g = tela.getContext("2d");
    g.fillStyle = "#fff";
    g.fillRect(0, 0, largura, altura);
    g.drawImage(bm, 0, 0);
    bm.close();
    g.fillStyle = "#000";
    g.textBaseline = "alphabetic";
    for (const n of medidos) {
      g.font = `${Math.max(8, Math.round(n.fonte))}px Arial, Helvetica, sans-serif`;
      g.fillText(n.n, n.bx, n.by);
    }
    const arquivo = await new Promise((ok) => tela.toBlob(ok, "image/png"));
    if (!arquivo) throw new Error(`Não consegui montar o desenho ${p} de ${modelo}.`);
    const numeros = medidos.map(({ n, x1, y1, x2, y2 }) => ({ n, x1, y1, x2, y2 }));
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
