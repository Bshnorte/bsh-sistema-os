import "server-only";
import { blingGet } from "@/lib/bling";
import { buscarOsBlingPorNumero } from "@/lib/bling-leitura";
import { clienteAdmin } from "@/lib/supabase/admin";
import { finaisDoContatoEnsaio } from "@/lib/kommo-envio";
import { finalCelular } from "@/lib/kommo";
import { ehClienteTeste } from "@/lib/os-para-bling";
import { pareceGarantia, saudacaoOrcamento, temEmojiQueOKommoApaga, textoBoasVindas, textoCombinado, textoOrcamento, totaisOrcamento, type ItemOrcamento } from "@/lib/mensagens-cliente";

type ItemApi = { produto?: { id?: number; nome?: string }; descricao?: string; valorTotal?: number; valorUnitario?: number; horas?: number; quantidade?: number };
type OsApi = {
  id: number; numero?: string | number; data?: string;
  situacao?: { nome?: string };
  contato?: { id?: number; nome?: string };
  equipamento?: string; descricaoProblema?: string; observacoes?: string; observacoesInternas?: string; observacoesServico?: string;
  servicos?: ItemApi[]; pecas?: ItemApi[]; totalServicos?: number; total?: number;
};

export type OsEnsaio = {
  blingId: number;
  numero: string;
  situacao: string;
  cliente: string;
  valorServico: number;
  mensagem: string;
  combinado: string;
  /** Motivos que impedem o ensaio (vazio = pode rodar). */
  bloqueios: string[];
  orcamento: { mensagem: string; total: number; bloqueios: string[] };
};

const so = (t: string) => t.replace(/\D/g, "").replace(/^0+/, "");

/** Lê a OS direto do Bling (nunca da tela) e monta os textos. Lança erro se não achar. */
export async function lerOsDoEnsaio(numero: string): Promise<OsEnsaio> {
  const alvo = so(numero);
  if (!alvo || alvo.length > 9) throw new Error("Digite o número da OS (só números).");
  const { data: local } = await clienteAdmin().from("os_bling").select("bling_id").eq("numero", alvo).limit(2);
  let ids = (local ?? []).map((o) => Number(o.bling_id));
  if (ids.length === 0) ids = (await buscarOsBlingPorNumero(alvo)).map((o) => o.bling_id);
  if (ids.length === 0) throw new Error(`Não achei a OS ${alvo} no Bling.`);
  if (ids.length > 1) throw new Error(`Há mais de uma OS com o número ${alvo} no Bling. Use outra OS de teste.`);

  const os = (await blingGet<{ data?: OsApi }>(`/ordens/servico/${ids[0]}`)).data;
  if (!os) throw new Error("O Bling não devolveu a OS.");
  const contatoId = Number(os.contato?.id ?? 0);
  const contato = contatoId ? (await blingGet<{ data?: { nome?: string; fantasia?: string; celular?: string; telefone?: string } }>(`/contatos/${contatoId}`)).data : undefined;
  const cliente = String(contato?.nome ?? os.contato?.nome ?? "").trim();
  const finaisBling = [contato?.celular, contato?.telefone].map((t) => finalCelular(t)).filter((t): t is string => Boolean(t));
  const finaisKommo = await finaisDoContatoEnsaio();
  const valorServico = Number(os.totalServicos ?? 0) || (os.servicos ?? []).reduce((s, i) => s + Number(i.valorTotal ?? i.valorUnitario ?? 0), 0);

  const mensagem = textoBoasVindas({ numero: String(os.numero ?? alvo), cliente: saudacaoOrcamento(contato?.nome ?? cliente, contato?.fantasia), equipamento: os.equipamento ?? "", problema: os.descricaoProblema ?? "" });
  const combinado = textoCombinado(valorServico);
  const bloqueios: string[] = [];
  const trava: string[] = [];
  // Trava: nome "TESTE BSH" no cadastro do Bling E o mesmo celular do contato Marcus no Kommo.
  if (!ehClienteTeste(cliente)) trava.push(`Esta OS é de outro cliente (${cliente || `contato ${contatoId || "?"}`}). O ensaio só roda com OS do cliente TESTE BSH.`);
  else if (!finaisBling.some((f) => finaisKommo.includes(f))) trava.push("O cadastro TESTE BSH desta OS no Bling não tem o mesmo celular do seu contato no Kommo. Ensaio não roda.");
  bloqueios.push(...trava);
  if (!(valorServico > 0)) bloqueios.push("A OS está sem valor de serviço: o Combinado sairia com taxa R$ 0,00 (o Make também não envia).");
  if (pareceGarantia(os.equipamento, os.descricaoProblema, os.observacoes, os.observacoesServico, os.observacoesInternas)) bloqueios.push("A OS fala em garantia: o ensaio é só do formato normal (garantia usa outro texto e não leva Combinado).");
  if (!String(os.descricaoProblema ?? "").trim()) bloqueios.push("A OS está sem problema relatado.");
  if (temEmojiQueOKommoApaga(mensagem + combinado)) bloqueios.push("O texto tem emoji que o Kommo apaga.");

  // Orçamento (ensaio do orçamento, autorizado por Marcus em 20/12/2026).
  const pecas: ItemOrcamento[] = [];
  for (const i of os.pecas ?? []) {
    let nome = String(i.produto?.nome ?? i.descricao ?? "").trim();
    if (!nome && i.produto?.id) nome = String((await blingGet<{ data?: { nome?: string } }>(`/produtos/${i.produto.id}`)).data?.nome ?? "").trim();
    pecas.push({ nome, valor: Number(i.valorTotal ?? i.valorUnitario ?? 0) });
  }
  const dadosOrc = { numero: String(os.numero ?? alvo), saudacao: saudacaoOrcamento(contato?.nome ?? cliente, contato?.fantasia), equipamento: os.equipamento ?? "", problema: os.descricaoProblema ?? "", pecas, maoDeObra: valorServico };
  const orcMensagem = textoOrcamento(dadosOrc);
  const { total } = totaisOrcamento(dadosOrc);
  const textoOs = [os.equipamento, os.descricaoProblema, os.observacoes, os.observacoesServico, os.observacoesInternas].join(" | ");
  const sem = textoOs.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const orcBloqueios = [...trava];
  if (/liberado/i.test(os.situacao?.nome ?? "")) orcBloqueios.push("A OS está em Liberado para negociação: o Make também mandaria o orçamento (ele confere essa situação a cada 15 min). Deixe a OS em Orçada.");
  if (!(valorServico > 0)) orcBloqueios.push("A OS está sem mão de obra lançada.");
  if (pecas.some((p) => !p.nome || !(p.valor > 0))) orcBloqueios.push("Há peça sem nome ou com valor zerado.");
  if (sem.includes("garantia negada") || sem.includes("conserto inviavel")) orcBloqueios.push("A OS tem GARANTIA NEGADA ou CONSERTO INVIAVEL: o ensaio é só do orçamento normal.");
  else if (pareceGarantia(textoOs)) orcBloqueios.push("A OS fala em garantia: o ensaio é só do orçamento normal.");
  const totalBling = Number(os.total ?? 0);
  if (totalBling > 0 && Math.abs(totalBling - total) >= 0.01) orcBloqueios.push(`O total do Bling (R$ ${totalBling.toFixed(2)}) é diferente da soma das peças e mão de obra (R$ ${total.toFixed(2)}): provavelmente há desconto, que o ensaio ainda não cobre.`);
  if (temEmojiQueOKommoApaga(orcMensagem)) orcBloqueios.push("O texto tem emoji que o Kommo apaga.");

  return {
    blingId: os.id, numero: String(os.numero ?? alvo), situacao: os.situacao?.nome ?? "", cliente, valorServico, mensagem, combinado, bloqueios,
    orcamento: { mensagem: orcMensagem, total, bloqueios: orcBloqueios },
  };
}
