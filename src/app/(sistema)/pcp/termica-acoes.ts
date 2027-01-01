"use server";

import { exigirOficina } from "@/lib/usuario";
import { estadoDoTrabalho, type EstadoEtiqueta } from "@/lib/etiqueta";
import { impressoraErrada, PAPEL_TESTE, PAPEL_TESTE_10, pickingBase64, type PapelTermica, type TipoPapel } from "@/lib/picking-termica";
import { orcamentoBase64 } from "@/lib/orcamento-papel";
import { papelDoOrcamento } from "@/lib/orcamento-papel-servidor";
import { retiradaBase64 } from "@/lib/retirada-papel";
import { enviarCru, estadoImpressora, estadoNoPrintnode, impressoraPicking, printnodeConfigurado } from "@/lib/printnode";

// Picking direto na térmica do PCP, sem a janela de imprimir do navegador. Não grava nada: o papel é o
// que a tela já mostra (abrir de novo a separação criaria outro lote).

export type Impressao = { trabalho: number | null; estado: EstadoEtiqueta; texto: string };
const falhou = (texto: string): Impressao => ({ trabalho: null, estado: "falhou", texto });

async function mandar(titulo: string, comandos: string): Promise<Impressao> {
  if (!printnodeConfigurado()) return falhou("A chave do PrintNode não está configurada neste endereço do sistema.");
  const id = impressoraPicking(), p = await estadoImpressora(id);
  if (p.nome && impressoraErrada(p.nome)) return falhou(`Não enviei: no PrintNode, o número ${id} é "${p.nome}", que não é a térmica do picking.`);
  if (p.conectada === false) return { trabalho: null, estado: "sem_conexao", texto: `Não enviei: ${p.nome ?? "impressora do picking"}, ${p.detalhe}. Confira o computador dela e a internet.` };
  const envio = await enviarCru(id, titulo, comandos);
  if (!envio.trabalho) return falhou(envio.erro ?? "O PrintNode não aceitou.");
  return { trabalho: envio.trabalho, estado: "na_fila", texto: `Enviando para ${p.nome ?? "a térmica"}…` };
}

export async function imprimirNaTermica(d: PapelTermica, tipo: TipoPapel): Promise<Impressao> {
  await exigirOficina();
  if (!Array.isArray(d?.folhas) || !d.folhas.length || d.folhas.length > 30 || d.folhas.some((f) => !Array.isArray(f?.pecas) || f.pecas.length > 200)) return falhou("Não entendi o que imprimir. Feche e abra de novo.");
  return mandar(d.lote ? `Picking lote ${d.lote}` : `Picking OS ${d.folhas[0].n}`, pickingBase64(d, tipo));
}

/** Orçamento técnico em 80 mm, sem valores. Lê o que está guardado; não finaliza nem muda a OS. */
export async function imprimirOrcamento(id: number): Promise<Impressao> {
  await exigirOficina();
  const p = Number.isSafeInteger(id) ? await papelDoOrcamento(id).catch(() => null) : null;
  return p ? mandar(`Orçamento OS ${p.n}`, orcamentoBase64(p)) : falhou("Não achei este orçamento. Atualize a tela.");
}

export async function testarTermica(dez = false): Promise<Impressao> {
  await exigirOficina();
  return mandar("Teste do picking", pickingBase64(dez === true ? PAPEL_TESTE_10 : PAPEL_TESTE, "pickings"));
}

/** Papel da retirada de exemplo: não mexe em OS nenhuma. */
export async function testarRetirada(): Promise<Impressao> {
  const u = await exigirOficina();
  return mandar("Teste da retirada", retiradaBase64({ numero: "00000", maquina: "MÁQUINA DE EXEMPLO M9510 MAKITA", cliente: "Teste da impressora", saldo: 137, linhas: [{ rotulo: "Serviço", valor: 120 }, { rotulo: "Peças", valor: 80 }, { rotulo: "Desconto", valor: -19 }, { rotulo: "Já pago", valor: -50 }, { rotulo: "Taxa de armazenagem", valor: 6 }], atendente: u.nome, quando: new Date().toISOString() }));
}

export async function acompanharTermica(trabalho: number): Promise<Impressao> {
  await exigirOficina();
  if (!Number.isSafeInteger(trabalho)) return falhou("Pedido não encontrado.");
  const estado = estadoDoTrabalho(await estadoNoPrintnode(trabalho));
  return { trabalho, estado, texto: estado === "impressa" ? "Enviado para a térmica." : estado === "falhou" ? "Não imprimiu: o PrintNode desistiu. Confira se a térmica está ligada e com papel." : "Na fila da térmica…" };
}
