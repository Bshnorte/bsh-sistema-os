// Modo Cliente (BSH Flow v1.0, seção 5; gestor 20/12/2026): RASCUNHO de explicação para o
// consultor usar quando o cliente resiste ou pede argumento. Nunca é enviado pelo sistema.
// Só mostra o que o cliente já vê no orçamento (peças, mão de obra, total) e a explicação:
// NUNCA custo, margem, fornecedor, estoque de terceiros nem máquinas doadoras (Hunter).

import { ondeComprar, type Calculo } from "./revisao-ia.ts";
import type { Cenario } from "./cenarios-revisao.ts";

const reais = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const primeira = (t: string) => String(t ?? "").split(/\r?\n/)[0].trim();

export function rascunhoCliente(k: Pick<Calculo, "os" | "pecas" | "servicos" | "totais">, cenarios: Cenario[] = []): string {
  const maquina = primeira(k.os.equipamento) || "sua máquina";
  const linhas: string[] = [];
  linhas.push(`Olá! Segue a explicação do orçamento da OS ${k.os.numero} (${maquina}).`);
  const defeito = primeira(k.os.problema);
  if (defeito) linhas.push(`Defeito relatado: ${defeito}.`);
  if (k.pecas.length) {
    linhas.push("", "Peças necessárias:");
    for (const p of k.pecas) linhas.push(`• ${p.nome || p.codigo}${p.quantidade !== 1 ? ` (${String(p.quantidade).replace(".", ",")} un.)` : ""}: ${reais(p.cobrado)}`);
  }
  const mo = k.servicos.reduce((s, x) => s + x.valor, 0);
  if (mo > 0) linhas.push(`Mão de obra: ${reais(mo)}`);
  linhas.push(`Total: ${reais(k.totais.total)}`);
  if (k.totais.pixPercentual > 0) linhas.push(`No Pix: ${reais(k.totais.pixPaga)}`);
  if (k.pecas.length) {
    const fora = k.pecas.filter((p) => ondeComprar(p).fonte !== "loja").length;
    linhas.push("", fora ? "Prazo: parte das peças é encomendada; confirmamos a data assim que o orçamento for aprovado." : "Prazo: as peças estão disponíveis na loja.");
  }
  const alt = cenarios.find((c) => c.id === "alternativa");
  if (alt) linhas.push("", `Também avaliamos uma opção mais simples, por aproximadamente ${reais(alt.receita)}, que depende da confirmação do técnico. Se preferir, conferimos para você.`);
  linhas.push("", "O serviço tem garantia de 90 dias. Qualquer dúvida, estou à disposição.");
  return linhas.join("\n");
}
