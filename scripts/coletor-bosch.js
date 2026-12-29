/* eslint-disable @typescript-eslint/no-unused-vars -- função colada no console da aba da Bosch */
// Coletor da biblioteca técnica Bosch (15/12/2026).
// Roda NA ABA DO SITE DA BOSCH que foi aberta pelo botão "Abrir o site da Bosch"
// da tela /biblioteca do Sistema de OS (a aba precisa ter sido aberta por ela).
// Só LÊ dados públicos do site (vista explodida e desenho) e manda para a tela
// do sistema, que confere a origem e grava pelo login do gestor.
//
// Uso: coletarBosch([30194, 30195, 23116, 23117], { "3611BA02D0": "GBH 2-24 D, GBH 2-24D" })
//   ids  = número interno da Bosch (vem da busca /spareparts/api/search/results?q=...)
//   apelidos (opcional) = como o modelo aparece no cadastro, por código da máquina.
//   secao = "skil" para máquina Skil (aba aberta por "Abrir o site da Skil"): entra com a marca Skil.
async function coletarBosch(ids, apelidos = {}, destino = "https://bsh-sistema-os.vercel.app", secao = "bosch-pt") {
  if (!window.opener) throw new Error("Abra esta aba pelo botão da tela Biblioteca do sistema.");
  const itens = [];
  for (const id of ids) {
    const caminho = `/br/pt/${secao}/spareparts/api/product/explosionDiagram/${id}`;
    const r = await fetch(caminho);
    if (!r.ok) throw new Error(`Bosch respondeu ${r.status} para ${id}`);
    const diagrama = (await r.json()).data;
    const imagens = [];
    for (const p of diagrama.spareParts) {
      const g = await fetch(p.imagePath);
      if (!g.ok) throw new Error(`Desenho ${p.imagePath}: ${g.status}`);
      imagens.push({ pagina: p.page, url: p.imagePath, arquivo: await g.blob() });
    }
    const codigo = String(diagrama.productDetails.productNumber).replace(/\s/g, "");
    itens.push({ origemUrl: location.origin + caminho, diagrama, imagens, apelidos: apelidos[codigo] });
  }
  window.opener.postMessage({ tipo: "bsh-biblioteca-bosch", versao: 1, itens }, destino);
  return `${itens.length} versão(ões) enviadas para ${destino}`;
}
