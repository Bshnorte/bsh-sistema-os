import Link from "next/link";
import { notFound } from "next/navigation";
import { usuarioAtual } from "@/lib/usuario";
import { clienteDaSessao } from "@/lib/supabase/servidor";
import { formatarCelular, TENSOES, dataHora } from "@/lib/formatos";
import { SITUACOES } from "@/lib/atendimento";
import LinhaDoTempo from "@/componentes/LinhaDoTempo";
import FormAtendimento, { type DadosOS } from "../FormAtendimento";
import Fotos, { type FotoTela } from "../Fotos";
import { lerOsDoContato, mensagemErroBling, servicosEmDia } from "@/lib/bling-leitura";
import type { OsAnterior, ServicoBling } from "../OsAnteriores";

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
  const [{ data: servicos }, { data: anteriores }] = await Promise.all([
    supabase.from("servicos_bling").select("bling_id, codigo, nome, preco, ativo").order("nome"),
    contatoBling
      ? supabase.from("os_bling").select("*").eq("contato_bling_id", contatoBling).order("data", { ascending: false }).limit(10)
      : Promise.resolve({ data: [] }),
  ]);
  const listaServicos: ServicoBling[] = ((servicos ?? []) as { bling_id: number; codigo: string | null; nome: string; preco: number; ativo: boolean }[])
    .filter((x) => x.ativo || Number(x.bling_id) === Number(os.servico_bling_id))
    .map((x) => ({ id: Number(x.bling_id), codigo: x.codigo ?? "", nome: x.nome, preco: Number(x.preco) }));
  // Mesma máquina: série ou modelo, sem espaço/traço ("HR 2470" = "HR2470").
  const compacto = (t: string) => t.normalize("NFD").replace(/[^A-Za-z0-9]/g, "").toUpperCase();
  const serie = compacto(maquina?.numero_serie ?? "");
  const modeloCompacto = compacto(maquina?.modelo ?? "");
  const listaAnteriores: OsAnterior[] = ((anteriores ?? []) as Record<string, unknown>[]).map((o) => ({
    id: Number(o.bling_id),
    numero: String(o.numero),
    data: (o.data as string | null) ?? null,
    conclusao: (o.data_conclusao as string | null) ?? null,
    situacao: (o.situacao_nome as string | null) ?? "",
    equipamento: (o.equipamento as string | null) ?? "",
    serie: (o.numero_serie as string | null) ?? "",
    problema: (o.problema as string | null) ?? "",
    obsServico: (o.observacoes_servico as string | null) ?? "",
    servicos: (o.servicos as OsAnterior["servicos"]) ?? [],
    pecas: (o.pecas as OsAnterior["pecas"]) ?? [],
    total: o.total === null ? null : Number(o.total),
    mesmaMaquina:
      (serie.length >= 4 && compacto(String(o.numero_serie ?? "")).includes(serie)) ||
      (modeloCompacto.length >= 3 && compacto(`${o.equipamento ?? ""} ${((o.servicos as { nome?: string }[] | null) ?? []).map((x) => x.nome ?? "").join(" ")}`).includes(modeloCompacto)),
  }));

  const tensao = TENSOES.find((t) => t.valor === maquina?.tensao)?.rotulo ?? maquina?.tensao;

  return (
    <div className="ficha-2col-pagina">
      <p className="pequeno"><Link href="/">← Novo atendimento</Link> · <Link href={`/?cliente=${os.cliente_id}`}>Outra máquina deste cliente</Link></p>
      <div className="cabecalho-ficha">
        <div>
          <h1>3. Atendimento {os.codigo}</h1>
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
          <span className="suave pequeno">1. Cliente</span><br />
          <Link href={`/clientes/${os.cliente_id}`}><strong>{cliente?.nome}</strong></Link>
          <span className="pequeno"> · {formatarCelular(cliente?.celular)}</span>
        </div>
        <div>
          <span className="suave pequeno">2. Máquina</span><br />
          <strong>{maquina?.tipo} {maquina?.marca} {maquina?.modelo}</strong>
          <span className="pequeno"> · {maquina?.sem_serie ? "sem série" : `série ${maquina?.numero_serie}`} · {tensao}</span>
        </div>
      </div>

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
    </div>
  );
}
