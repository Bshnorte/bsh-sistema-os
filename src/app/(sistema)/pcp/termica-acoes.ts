"use server";

import { exigirOficina } from "@/lib/usuario";
import { clienteAdmin } from "@/lib/supabase/admin";
import { registrarPapel } from "@/lib/oficina-servidor";
import { estadoDoTrabalho, type EstadoEtiqueta } from "@/lib/etiqueta";
import { impressoraErrada, PAPEL_TESTE, PAPEL_TESTE_10, pickingBase64, type PapelTermica, type TipoPapel } from "@/lib/picking-termica";
import { enviarCru, estadoImpressora, estadoNoPrintnode, impressoraPicking, printnodeConfigurado } from "@/lib/printnode";

// Picking direto na térmica do PCP, sem a janela de imprimir do navegador. Só anota no histórico que o papel saiu: ele é o
// que a tela já mostra (abrir de novo a separação criaria outro lote).

export type Impressao = { trabalho: number | null; estado: EstadoEtiqueta; texto: string };
const falhou = (texto: string): Impressao => ({ trabalho: null, estado: "falhou", texto });

async function mandar(titulo: string, d: PapelTermica, tipo: TipoPapel): Promise<Impressao> {
  if (!printnodeConfigurado()) return falhou("A chave do PrintNode não está configurada neste endereço do sistema.");
  const id = impressoraPicking(), p = await estadoImpressora(id);
  if (p.nome && impressoraErrada(p.nome)) return falhou(`Não enviei: no PrintNode, o número ${id} é "${p.nome}", que não é a térmica do picking.`);
  if (p.conectada === false) return { trabalho: null, estado: "sem_conexao", texto: `Não enviei: ${p.nome ?? "impressora do picking"}, ${p.detalhe}. Confira o computador dela e a internet.` };
  const envio = await enviarCru(id, titulo, pickingBase64(d, tipo));
  if (!envio.trabalho) return falhou(envio.erro ?? "O PrintNode não aceitou.");
  return { trabalho: envio.trabalho, estado: "na_fila", texto: `Enviando para ${p.nome ?? "a térmica"}…` };
}

/** Papel com o número da sacola na mão de alguém: a sacola fica reservada mesmo sem peça marcada. */
export async function anotarPapel(folhas: { id?: number; sacola: number }[]): Promise<void> {
  const eu = await exigirOficina(), admin = clienteAdmin();
  for (const f of folhas.slice(0, 30)) if (Number.isSafeInteger(f.id) && Number.isSafeInteger(f.sacola)) await registrarPapel(admin, eu.nome.trim().split(" ")[0], f.id as number, f.sacola);
}

export async function imprimirNaTermica(d: PapelTermica, tipo: TipoPapel): Promise<Impressao> {
  await exigirOficina();
  if (!Array.isArray(d?.folhas) || !d.folhas.length || d.folhas.length > 30 || d.folhas.some((f) => !Array.isArray(f?.pecas) || f.pecas.length > 200)) return falhou("Não entendi o que imprimir. Feche e abra de novo.");
  const r = await mandar(d.lote ? `Picking lote ${d.lote}` : `Picking OS ${d.folhas[0].n}`, d, tipo);
  if (r.trabalho) await anotarPapel(d.folhas).catch((e) => console.error("oficina papel", e instanceof Error ? e.message : e));
  return r;
}

export async function testarTermica(dez = false): Promise<Impressao> {
  await exigirOficina();
  return mandar("Teste do picking", dez === true ? PAPEL_TESTE_10 : PAPEL_TESTE, "pickings");
}

export async function acompanharTermica(trabalho: number): Promise<Impressao> {
  await exigirOficina();
  if (!Number.isSafeInteger(trabalho)) return falhou("Pedido não encontrado.");
  const estado = estadoDoTrabalho(await estadoNoPrintnode(trabalho));
  return { trabalho, estado, texto: estado === "impressa" ? "Enviado para a térmica." : estado === "falhou" ? "Não imprimiu: o PrintNode desistiu. Confira se a térmica está ligada e com papel." : "Na fila da térmica…" };
}
