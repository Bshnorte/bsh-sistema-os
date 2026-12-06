import Link from "next/link";
import { notFound } from "next/navigation";
import { usuarioAtual } from "@/lib/usuario";
import { clienteDaSessao } from "@/lib/supabase/servidor";
import { formatarCelular, TENSOES, dataHora } from "@/lib/formatos";
import { SITUACOES } from "@/lib/atendimento";
import LinhaDoTempo from "@/componentes/LinhaDoTempo";
import FormAtendimento, { type DadosOS } from "../FormAtendimento";
import Fotos, { type FotoTela } from "../Fotos";

export default async function Atendimento({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ ok?: string; erro?: string }>;
}) {
  await usuarioAtual();
  const { id } = await params;
  const { ok, erro } = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();

  const supabase = await clienteDaSessao();
  const { data: os } = await supabase.from("ordens_servico").select("*").eq("id", id).maybeSingle();
  if (!os) notFound();

  const [{ data: cliente }, { data: maquina }, { data: contatos }, { data: fotos }, { data: nomes }] = await Promise.all([
    supabase.from("clientes").select("id, codigo, nome, celular").eq("id", os.cliente_id).single(),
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
  };

  const tensao = TENSOES.find((t) => t.valor === maquina?.tensao)?.rotulo ?? maquina?.tensao;

  return (
    <div className="ficha-2col-pagina">
      <p className="pequeno"><Link href={`/clientes/${os.cliente_id}`}>← {cliente?.nome}</Link></p>
      <div className="cabecalho-ficha">
        <div>
          <h1>Atendimento {os.codigo}</h1>
          <p className="pequeno">
            <span className={`etiqueta ${os.situacao === "desistiu_na_entrada" ? "nao" : os.situacao === "aguardando_bling" ? "sim" : ""}`}>
              {SITUACOES[os.situacao] ?? os.situacao}
            </span>{" "}
            <span className="suave">Começou em {dataHora(os.criado_em)} por {nomePor.get(os.criado_por) ?? "usuário"}. O número oficial da OS vem do Bling (pedaço 5).</span>
          </p>
        </div>
      </div>
      {ok && <p className="mensagem ok" role="status">{ok}</p>}
      {erro && <p className="mensagem erro" role="alert">{erro}</p>}

      <div className="faixa-resumo cartao">
        <div>
          <span className="suave pequeno">Cliente</span><br />
          <Link href={`/clientes/${os.cliente_id}`}><strong>{cliente?.nome}</strong></Link>
          <span className="pequeno"> · {formatarCelular(cliente?.celular)}</span>
        </div>
        <div>
          <span className="suave pequeno">Máquina</span><br />
          <strong>{maquina?.tipo} {maquina?.marca} {maquina?.modelo}</strong>
          <span className="pequeno"> · {maquina?.sem_serie ? "sem série" : `série ${maquina?.numero_serie}`} · {tensao}</span>
        </div>
      </div>

      <FormAtendimento
        dados={dados}
        contatos={(contatos ?? []) as { id: string; nome: string }[]}
        fotos={<Fotos ordemId={id} fotos={fotosTela} aberta={os.situacao !== "rascunho"} />}
        historico={<LinhaDoTempo ordemId={id} />}
      />
    </div>
  );
}
