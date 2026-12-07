import { clienteDaSessao } from "@/lib/supabase/servidor";
import { dataHora } from "@/lib/formatos";
import { SITUACOES } from "@/lib/atendimento";
import LinhaDoTempo from "@/componentes/LinhaDoTempo";
import FormAtendimento, { type DadosOS } from "./FormAtendimento";
import Fotos, { type FotoTela } from "./Fotos";
import { lerOsDoContato, mensagemErroBling, servicosEmDia } from "@/lib/bling-leitura";
import { listarOsAnteriores, listarServicos } from "./dados-entrada";
import { descartarRascunho } from "./acoes";

// O atendimento (OS) por dentro: tipo, defeito, acessórios, fotos, serviço e taxa.
// Fica na tela de trabalho (/?os=<id>), abaixo do cliente e da máquina.
export default async function PainelOS({ id }: { id: string }) {
  const supabase = await clienteDaSessao();
  const { data: os } = await supabase.from("ordens_servico").select("*").eq("id", id).maybeSingle();
  if (!os) return <p className="mensagem erro">Atendimento não encontrado.</p>;

  const [{ data: cliente }, { data: maquina }, { data: contatos }, { data: fotos }, { data: nomes }] = await Promise.all([
    supabase.from("clientes").select("id, codigo, nome, celular, bling_contato_id").eq("id", os.cliente_id).single(),
    supabase.from("maquinas").select("*").eq("id", os.maquina_id).single(),
    supabase.from("contatos_cliente").select("id, nome, entrega_maquina").eq("cliente_id", os.cliente_id).eq("ativo", true).order("nome"),
    supabase.from("fotos").select("*").eq("ordem_id", id).order("criado_em"),
    supabase.rpc("nomes_usuarios"),
  ]);
  const nomePor = new Map(((nomes ?? []) as { id: string; nome: string }[]).map((n) => [n.id, n.nome]));

  // Fotos privadas: endereços temporários (1 hora) só para quem está logado.
  const listaFotos = (fotos ?? []) as { id: string; caminho: string; categoria: string; origem: string; da_entrada: boolean; criado_em: string; criado_por: string }[];
  let enderecos: Record<string, string> = {};
  if (listaFotos.length > 0) {
    const { data: assinadas } = await supabase.storage.from("fotos-os").createSignedUrls(listaFotos.map((f) => f.caminho), 3600);
    enderecos = Object.fromEntries((assinadas ?? []).filter((a) => a.signedUrl && a.path).map((a) => [a.path as string, a.signedUrl as string]));
  }
  const fotosTela: FotoTela[] = listaFotos.map((f) => ({
    id: f.id,
    url: enderecos[f.caminho] ?? null,
    categoria: f.categoria,
    origem: f.origem,
    daEntrada: f.da_entrada,
    quando: dataHora(f.criado_em),
    autor: nomePor.get(f.criado_por) ?? "usuário",
  }));

  const dados: DadosOS = {
    id: os.id,
    situacao: os.situacao,
    tipo_atendimento: os.tipo_atendimento,
    entregue_por_contato_id: os.entregue_por_contato_id ?? "",
    os_anterior_numero: os.os_anterior_numero ?? "",
    retorno_dentro_prazo: os.retorno_dentro_prazo,
    mau_uso: os.mau_uso,
    garantia_fabricante: os.garantia_fabricante ?? (maquina?.marca_normalizada === "makita" ? "makita" : maquina?.marca_normalizada === "bosch" ? "bosch" : ""),
    garantia_linha: os.garantia_linha ?? "",
    garantia_data_compra: os.garantia_data_compra ?? "",
    garantia_extensao: os.garantia_extensao,
    defeitos_rapidos: os.defeitos_rapidos ?? [],
    defeito_relatado: os.defeito_relatado ?? "",
    condicao: os.condicao ?? [],
    condicao_obs: os.condicao_obs ?? "",
    acessorios: os.acessorios ?? [],
    acessorios_nenhum: os.acessorios_nenhum,
    acessorios_obs: os.acessorios_obs ?? "",
    pedidos_cliente: os.pedidos_cliente ?? "",
    prazo_cliente: os.prazo_cliente ?? "",
    servico_descricao: os.servico_descricao ?? "",
    valor_servico: os.valor_servico === null ? null : Number(os.valor_servico),
    taxa_analise: os.taxa_analise === null ? null : Number(os.taxa_analise),
    taxa_isenta_motivo: os.taxa_isenta_motivo,
    taxa_dispensada: os.taxa_dispensada,
    taxa_dispensa_motivo: os.taxa_dispensa_motivo,
    taxa_dispensada_por: os.taxa_dispensada_por ? nomePor.get(os.taxa_dispensada_por) ?? "usuário" : null,
    ciencia_valor: os.ciencia_valor === null ? null : Number(os.ciencia_valor),
    ciencia_por: os.ciencia_por ? nomePor.get(os.ciencia_por) ?? "usuário" : null,
    ciencia_em: os.ciencia_em ? dataHora(os.ciencia_em) : null,
    temNotaFiscal: listaFotos.some((f) => f.categoria === "nota_fiscal"),
    servico_bling_id: os.servico_bling_id === null ? null : Number(os.servico_bling_id),
    os_anterior_bling_id: os.os_anterior_bling_id === null ? null : Number(os.os_anterior_bling_id),
    os_anterior_conclusao: os.os_anterior_conclusao ?? null,
    retorno_prazo_fonte: os.retorno_prazo_fonte ?? null,
  };

  // Pedaço 4: serviços e OS anteriores lidos do Bling (só leitura).
  const avisosBling: string[] = [];
  const contatoBling = cliente?.bling_contato_id ? Number(cliente.bling_contato_id) : null;
  if (os.situacao === "rascunho") {
    try {
      await servicosEmDia();
    } catch (e) {
      avisosBling.push(`Serviços: ${mensagemErroBling(e)}`);
    }
    if (contatoBling) {
      try {
        await lerOsDoContato(contatoBling);
      } catch (e) {
        avisosBling.push(`OS anteriores: ${mensagemErroBling(e)}`);
      }
    }
  }
  const [listaServicos, listaAnteriores] = await Promise.all([
    listarServicos(supabase, os.servico_bling_id === null ? null : Number(os.servico_bling_id)),
    listarOsAnteriores(supabase, contatoBling, maquina ?? null),
  ]);

  return (
    <>
      <p className="pequeno situacao-os" data-teste="situacao-os">
        <strong>{os.codigo}</strong>{" "}
        <span className={`etiqueta ${os.situacao === "desistiu_na_entrada" ? "nao" : os.situacao === "aguardando_bling" ? "sim" : ""}`}>
          {SITUACOES[os.situacao] ?? os.situacao}
        </span>{" "}
        <span className="suave">Começou em {dataHora(os.criado_em)} por {nomePor.get(os.criado_por) ?? "usuário"}. O número oficial da OS vem do Bling (pedaço 5).</span>
      </p>
      {os.situacao === "rascunho" && (
        <details className="descartar-rascunho" data-teste="descartar-rascunho">
          <summary>Descartar este rascunho</summary>
          <form action={descartarRascunho} className="linha-acao">
            <input type="hidden" name="id" value={id} />
            <span className="pequeno suave">Some da tela de trabalho. Nada é apagado: fotos já enviadas ficam guardadas.</span>
            <button type="submit" className="secundario">Sim, descartar</button>
          </form>
        </details>
      )}
      <FormAtendimento
        dados={dados}
        contatos={(contatos ?? []) as { id: string; nome: string }[]}
        fotos={<Fotos ordemId={id} fotos={fotosTela} aberta={os.situacao !== "rascunho"} />}
        historico={<LinhaDoTempo ordemId={id} />}
        servicos={listaServicos}
        osAnteriores={listaAnteriores}
        clienteNoBling={Boolean(contatoBling)}
        avisosBling={avisosBling}
      />
    </>
  );
}
