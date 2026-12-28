"use client";

import { startTransition, useActionState, useEffect, useState, type ReactNode } from "react";
import { marcarBaseEntrada, zerarBaseEntrada } from "./SairDoAtendimento";
import {
  GRUPOS_MAQUINA,
  acessoriosParaTela,
  grupoDaMaquina,
  DEFEITOS_RAPIDOS,
  calcularTaxa,
  dataCurta,
  fimGarantia,
  hojeManaus,
  lerValor,
  reais,
  somarDiasUteis,
  type Acessorio,
} from "@/lib/atendimento";
import { descartarRascunho, registrarEntrada, salvarAtendimento, type EstadoAtendimento } from "./acoes";
import { enviarFotosPendentes, limparFotosPendentes, temFotoPendente, temFotosPendentes } from "./Fotos";
import { EVENTO_MARCA, EVENTO_SERVICO } from "../maquinas/FormMaquina";
import CalendarioPrazo from "./CalendarioPrazo";
import { VENDEDORES_BLING, textoEquipamento } from "@/lib/os-para-bling";
import { avisosTensao, categoriaPeloNome, sugerirCategorias, tipoNaoInformado, todasCategorias, type OpcaoCategoria } from "@/lib/categorias-servico";
import { CARACTERISTICAS } from "@/lib/condicao-fisica";
import CondicaoFisica from "./CondicaoFisica";
import CampoNotaFiscal from "./CampoNotaFiscal";
import PessoaContato from "./PessoaContato";
import OsAnteriores, { diasDesde, ehMesmaMaquina, type OsAnterior, type ServicoBling } from "./OsAnteriores";

/** Pessoa de contato do cliente (contatos_cliente). */
export type ContatoDaOs = { id: string; nome: string; telefone?: string | null; recebe_mensagens?: boolean };

export type DadosOS = {
  id: string;
  situacao: string;
  tipo_atendimento: string;
  entregue_por_contato_id: string;
  os_anterior_numero: string;
  retorno_dentro_prazo: boolean | null;
  mau_uso: boolean | null;
  garantia_fabricante: string;
  garantia_linha: string;
  garantia_data_compra: string;
  garantia_extensao: boolean;
  defeitos_rapidos: string[];
  defeito_relatado: string;
  condicao: string[];
  condicao_obs: string;
  acessorios: Acessorio[];
  acessorios_nenhum: boolean;
  acessorios_obs: string;
  pedidos_cliente: string;
  prazo_cliente: string;
  /** Pessoa de contato que recebe as mensagens (WhatsApp); "" = celular do cadastro. */
  mensagens_contato_id: string;
  /** Vendedor do Bling escolhido na entrada; null = rodízio Marcus/Neto. */
  vendedor_bling_id: number | null;
  nota_fiscal: string;
  servico_descricao: string;
  valor_servico: number | null;
  taxa_analise: number | null;
  taxa_isenta_motivo: string | null;
  taxa_dispensada: boolean;
  taxa_dispensa_motivo: string | null;
  taxa_dispensada_por: string | null;
  ciencia_valor: number | null;
  ciencia_por: string | null;
  ciencia_em: string | null;
  temNotaFiscal: boolean;
  servico_bling_id: number | null;
  os_anterior_bling_id: number | null;
  os_anterior_conclusao: string | null;
  retorno_prazo_fonte: string | null;
};

const BOTOES_TIPO = [
  { chave: "normal", tipo: "normal", fabricante: null, titulo: "🔧 Serviço normal", sub: "orçamento" },
  { chave: "bosch", tipo: "garantia_fabricante", fabricante: "bosch", titulo: "Garantia BOSCH", sub: "fabricante" },
  { chave: "makita", tipo: "garantia_fabricante", fabricante: "makita", titulo: "Garantia MAKITA", sub: "fabricante" },
  { chave: "retorno", tipo: "retorno", fabricante: null, titulo: "↩ Retorno de serviço", sub: "garantia da loja · 90 dias" },
] as const;

/**
 * O que falta para abrir a OS, conferido na tela antes de gravar qualquer coisa
 * (as mesmas regras do banco). Assim a OS só é criada quando pode ser aberta.
 */
/** Data da nota: aaaa-mm-dd de verdade, entre 2000 e hoje. */
function dataNotaValida(v: string): boolean {
  return /^(19|20)\d{2}-\d{2}-\d{2}$/.test(v) && v >= "2000-01-01" && v <= hojeManaus();
}

function faltasParaAbrir(form: HTMLFormElement): string[] {
  const marcado = (sel: string) => Boolean(form.querySelector(sel));
  const valor = (sel: string) => ((form.querySelector(sel) as HTMLInputElement | null)?.value ?? "").trim();
  const f: string[] = [];
  if (valor("#defeito_relatado").length < 2 && !marcado('input[name="defeitos_rapidos"]:checked')) f.push("defeito relatado");
  const semCondicao = CARACTERISTICAS.filter((l) => form.querySelector(`[data-linha="${l.campo}"]`) && !marcado(`input[name="${l.campo}"]:checked`));
  if (semCondicao.length) f.push(`condição física (${semCondicao.map((l) => l.nome.toLowerCase()).join(", ")}; nota, N/A ou Não avaliado)`);
  if (!marcado('input[name="acessorios_nenhum"]:checked') && !marcado('input[name^="acc_"][type="checkbox"]:checked')) f.push('acessórios (ou "Nenhum")');
  const servico = valor('[name="servico_bling_id"]');
  if (!/^\d+$/.test(servico) && !(Number(valor("#valor_servico").replace(/\./g, "").replace(",", ".")) > 0)) f.push("mão de obra");
  // Tipo da máquina "Não informado" trava (gestor, 22/12/2026; OS 95089 foi ao Bling assim).
  const maq = maquinaDaTela();
  if (maq.modelo && tipoNaoInformado(maq.tipo)) f.push('função da máquina (furadeira, martelete…): está como "Não informado"');
  const tipo = valor('input[name="tipo_atendimento"]:checked');
  if (tipo === "retorno" && ((!marcado('input[name="mau_uso"]:checked') && !valor('input[type="hidden"][name="mau_uso"]'))
      || (!marcado('input[name="retorno_dentro_prazo"]:checked') && !valor('input[type="hidden"][name="retorno_dentro_prazo"]'))
      || !valor('[name="os_anterior_numero"]'))) f.push("dados do retorno (OS anterior, prazo e mau uso)");
  if (tipo === "garantia_fabricante") {
    const fab = valor('input[name="garantia_fabricante"]');
    const dataNota = valor("#garantia_data_compra");
    if (!fab || !dataNota || (fab === "bosch" && !marcado('input[name="garantia_linha"]:checked'))) {
      f.push("dados da garantia (linha Bosch e data da nota)");
    } else if (!dataNotaValida(dataNota)) {
      // Ex.: ano com 5 dígitos (20255): o campo aceita, mas não é data (Marcus, 16/12).
      f.push("data da nota fiscal válida (confira o ano: dd/mm/aaaa, não pode ser depois de hoje)");
    }
    if (!temFotoPendente("nota_fiscal")) f.push('foto da nota fiscal (em Fotos, tipo "Nota fiscal")');
  }
  return f;
}

/** Marca da máquina da entrada, como está na tela agora ("" se ainda não definida). */
function marcaDaTela(): string {
  const maquina = document.querySelector('input[name="maquina_id"]:checked') as HTMLInputElement | null;
  if (maquina && maquina.value !== "nova") return maquina.dataset.marca ?? "";
  const campo = (document.querySelector('input[name="marca"]:checked') ?? document.querySelector('input[type="hidden"][name="marca"]')) as HTMLInputElement | null;
  const valor = campo?.value ?? "";
  if (valor === "outra") return (document.querySelector('input[name="marca_outra"]') as HTMLInputElement | null)?.value || "outra";
  return valor;
}

/** Modelo, série, tipo e tensão da máquina da entrada, como estão na tela agora. */
function maquinaDaTela(): { modelo: string; serie: string; tipo: string; tensao: string } {
  const maquina = document.querySelector('input[name="maquina_id"]:checked') as HTMLInputElement | null;
  if (maquina && maquina.value !== "nova") {
    return { modelo: maquina.dataset.modelo ?? "", serie: maquina.dataset.serie ?? "", tipo: maquina.dataset.tipo ?? "", tensao: maquina.dataset.tensao ?? "" };
  }
  const v = (sel: string) => ((document.querySelector(sel) as HTMLInputElement | null)?.value ?? "").trim();
  return { modelo: v('input[name="modelo"]'), serie: v('input[name="numero_serie"]'), tipo: v('input[name="tipo"]'), tensao: v('input[name="tensao"]:checked') };
}

/** Linha de serviço como sai na OS do Bling e no orçamento (1 hora × preço). */
function linhaServico(nome: string, preco: number): string {
  return `${nome} · 1 h × ${reais(preco)} = ${reais(preco)}`;
}

/** "Outras máquinas" não é serviço de verdade (gestor, 22/12): a tela oferece a categoria. */
const ehOutrasMaquinas = (nome: string) => /OUTRAS?\s+M[AÁ]QUINAS?/i.test(nome);

const valorSimNao = (v: boolean | null) => (v === true ? "sim" : v === false ? "nao" : "");

export default function FormAtendimento({
  dados: d,
  contatos,
  fotos,
  historico,
  servicos,
  osAnteriores,
  clienteNoBling,
  avisosBling,
  novo,
  antes,
  marcaMaquina = "",
  maquinaTexto = "",
  maquinaOs,
  agenda,
}: {
  dados: DadosOS;
  contatos: ContatoDaOs[];
  fotos: ReactNode;
  historico: ReactNode;
  servicos: ServicoBling[];
  osAnteriores: OsAnterior[];
  clienteNoBling: boolean;
  avisosBling: string[];
  /** Entrada nova: cliente e máquina vão no mesmo formulário e tudo é gravado num envio só. */
  novo?: boolean;
  /** Blocos de cliente e máquina (só na entrada nova), dentro do mesmo formulário. */
  antes?: (estado: EstadoAtendimento, acessorios: ReactNode, contato: ReactNode) => ReactNode;
  /** Prazo do orçamento pela fila (só na entrada nova; gestor, 16/12). */
  agenda?: ReactNode;
  /** Marca da máquina da OS já aberta (na entrada nova vem da tela). */
  marcaMaquina?: string;
  /** Função e modelo da máquina da OS já aberta, para mostrar só os acessórios do grupo dela. */
  maquinaTexto?: string;
  /** Máquina da OS já aberta (tipo, modelo, tensão), para as categorias e os avisos de tensão. */
  maquinaOs?: { tipo: string; modelo: string; tensao: string; marca: string };
}) {
  const [estadoSalvo, acao, enviandoAcao] = useActionState<EstadoAtendimento, FormData>(salvarAtendimento, {});
  // Entrada nova: cliente, máquina e OS gravados juntos; depois sobem as fotos
  // e o botão apertado (abrir, desistir) é repetido na OS já gravada.
  const [estadoNovo, setEstadoNovo] = useState<EstadoAtendimento>({});
  const [ocupado, setOcupado] = useState(false);
  const estado = novo ? estadoNovo : estadoSalvo;
  const [subindoFotos, setSubindoFotos] = useState(false);
  const enviando = novo ? ocupado : enviandoAcao || subindoFotos;
  // Entrada nova montada (atendimento novo): ninguém mexeu ainda.
  useEffect(() => {
    if (!novo) return;
    zerarBaseEntrada();
    return zerarBaseEntrada;
  }, [novo]);

  async function enviarEntrada(fd: FormData) {
    setOcupado(true);
    // A tela continua no modo "entrada nova" mesmo depois que o cliente existir.
    const url = new URL(window.location.href);
    if (!url.searchParams.has("cliente") && url.searchParams.get("novo") !== "1") {
      url.searchParams.set("novo", "1");
      window.history.replaceState(null, "", url.toString());
    }
    try {
      const r = await registrarEntrada({}, fd);
      if (!r.criado) {
        setEstadoNovo(r);
        setOcupado(false);
        return;
      }
      const { id, acao: botao } = r.criado;
      // Sem rascunho (gestor, 08/12): as fotos sobem e a OS é aberta em seguida.
      // As fotos ficam na tela até a OS abrir; se não abrir, nada se perde aqui.
      await enviarFotosPendentes(id, true);
      fd.set("id", id);
      fd.set("acao", botao);
      await registrarEntrada({}, fd);
    } catch (e) {
      // redirect() do servidor chega aqui como navegação: não é erro.
      if (e && typeof e === "object" && "digest" in e && String((e as { digest: unknown }).digest).startsWith("NEXT_REDIRECT")) {
        // A OS não abriu (o servidor volta com "erro="): a tela continua preenchida,
        // então as fotos esperando e o botão também voltam (Marcus, 16/12: a foto da
        // nota "sumia" e o botão ficava preso em "Gravando…").
        if (String((e as { digest: unknown }).digest).includes("erro=")) {
          setOcupado(false);
          throw e;
        }
        limparFotosPendentes();
        throw e;
      }
      setEstadoNovo({ erro: "Não foi possível salvar agora. Confira a internet e tente de novo." });
      setOcupado(false);
    }
  }
  const rascunho = d.situacao === "rascunho";

  // Estado da tela (só o que muda o que aparece; o resto é formulário comum).
  const [tipoEscolhido, setTipo] = useState(d.tipo_atendimento);
  const [valorTexto, setValorTexto] = useState(d.valor_servico === null ? "" : d.valor_servico.toFixed(2).replace(".", ","));
  const [dentroPrazo, setDentroPrazo] = useState(valorSimNao(d.retorno_dentro_prazo));
  // Mau uso no retorno (gestor, 21/12/2026): quem avalia é o técnico; o atendente só marca
  // "Sim" quando o mau uso já é visível na entrada. Gravado como mau_uso = false.
  const [mauUso, setMauUso] = useState(valorSimNao(d.mau_uso) || "nao");
  const [fabricante, setFabricante] = useState(d.garantia_fabricante);
  const [linha, setLinha] = useState(d.garantia_linha);
  const [dataCompra, setDataCompra] = useState(d.garantia_data_compra);
  const [extensao, setExtensao] = useState(d.garantia_extensao);
  // Garantia só da marca da máquina (gestor, 08/12): Makita não mostra Bosch e vice-versa;
  // marca ainda não definida mostra as duas. Na entrada nova a marca é lida da própria tela
  // (marca escolhida, marca vinda do catálogo do Bling ou máquina do cliente tocada).
  const [marca, setMarca] = useState(marcaMaquina);
  // Entrada nova: modelo e série na tela, para achar as OS anteriores da mesma máquina.
  const [maquinaTela, setMaquinaTela] = useState({ modelo: "", serie: "", tipo: "", tensao: "" });
  const [osLigada, setOsLigada] = useState<OsAnterior | null>(null);
  useEffect(() => {
    if (!novo) return;
    const ler = () => {
      setMarca(marcaDaTela());
      const m = maquinaDaTela();
      setMaquinaTela((a) => (a.modelo === m.modelo && a.serie === m.serie && a.tipo === m.tipo && a.tensao === m.tensao ? a : m));
    };
    const atualizar = () => { ler(); requestAnimationFrame(ler); };
    atualizar();
    window.addEventListener(EVENTO_MARCA, atualizar);
    document.addEventListener("change", atualizar);
    document.addEventListener("click", atualizar);
    document.addEventListener("input", atualizar);
    return () => {
      window.removeEventListener(EVENTO_MARCA, atualizar);
      document.removeEventListener("change", atualizar);
      document.removeEventListener("click", atualizar);
      document.removeEventListener("input", atualizar);
    };
  }, [novo]);
  const marcaNorm = ["bosch", "makita"].includes(marca.trim().toLowerCase()) ? marca.trim().toLowerCase() : marca.trim() ? "outra" : "";
  // A marca mudou e a garantia marcada não é desta máquina: fica como serviço normal.
  const tipo = rascunho && marcaNorm && tipoEscolhido === "garantia_fabricante" && fabricante !== marcaNorm ? "normal" : tipoEscolhido;
  const botoesTipo = BOTOES_TIPO.filter((b) => b.fabricante === null || !marcaNorm || b.fabricante === marcaNorm);
  const [nenhum, setNenhum] = useState(d.acessorios_nenhum);
  const [prazo, setPrazo] = useState(d.prazo_cliente);
  // Quem entrega e recebe as mensagens: na própria tela, sem pré-marcar pelo cadastro (Marcus, 20-21/12).
  const blocoContato = (
    <fieldset disabled={!rascunho} className="sem-borda">
      <PessoaContato contatos={contatos} entreguePor={d.entregue_por_contato_id} mensagensPara={d.mensagens_contato_id} novo={novo} />
    </fieldset>
  );

  const [servicoId, setServicoId] = useState(
    d.servico_bling_id !== null ? String(d.servico_bling_id) : d.valor_servico !== null ? "outro" : "",
  );
  const [digitar, setDigitar] = useState(false);
  // Serviço por categoria escolhido (gestor, 22/12/2026); reaberta, volta pela descrição gravada.
  const [categoria, setCategoria] = useState<OpcaoCategoria | null>(() =>
    d.servico_bling_id === null ? categoriaPeloNome(d.servico_descricao, servicos) : null);
  const [verTodas, setVerTodas] = useState(false);
  // Entrada nova: a máquina escolhida (catálogo do Bling) já traz o serviço e o preço.
  useEffect(() => {
    if (!novo) return;
    const ouvir = (ev: Event) => {
      const id = (ev as CustomEvent<number | null>).detail;
      setServicoId(id === null ? "" : String(id));
      setCategoria(null);
      if (id !== null) setDigitar(false);
    };
    window.addEventListener(EVENTO_SERVICO, ouvir);
    return () => window.removeEventListener(EVENTO_SERVICO, ouvir);
  }, [novo]);
  const servico = servicos.find((x) => String(x.id) === servicoId) ?? null;
  // Serviço por categoria (gestor, 22/12/2026): máquina sem serviço próprio no Bling.
  const maquinaAtual = novo ? { ...maquinaTela, marca } : (maquinaOs ?? { tipo: "", modelo: "", tensao: "", marca: marcaMaquina });
  const opcoesCategoria = sugerirCategorias(maquinaAtual.tipo, maquinaAtual.tensao, servicos);
  function escolherCategoria(op: OpcaoCategoria) {
    setCategoria(op);
    setVerTodas(false);
    if (op.servicoId !== null) { setServicoId(String(op.servicoId)); setDigitar(false); }
    else { setServicoId("outro"); setValorTexto(op.preco.toFixed(2).replace(".", ",")); }
  }
  function trocarCategoria() {
    setCategoria(null);
    setServicoId("");
    setValorTexto("");
  }
  // Categoria ainda não cadastrada no Bling: vai como descrição + valor (a gravação no Bling espera o cadastro).
  const categoriaSemBling = categoria !== null && categoria.servicoId === null;
  const mostrarCategorias = !categoriaSemBling && (!servico || ehOutrasMaquinas(servico.nome));
  const avisosDeTensao = maquinaAtual.modelo || maquinaAtual.tipo ? avisosTensao(maquinaAtual.modelo, maquinaAtual.tensao) : [];
  const equipamentoPrevia = maquinaAtual.modelo
    ? textoEquipamento({ tipo: tipoNaoInformado(maquinaAtual.tipo) ? "" : maquinaAtual.tipo, marca: maquinaAtual.marca, modelo: maquinaAtual.modelo, tensao: maquinaAtual.tensao, numeroSerie: "" })
    : "";
  // Prazo do retorno calculado pelo banco com a data de conclusão do Bling.
  // Entrada nova: a OS escolhida fica só na tela até "Abrir OS".
  const anteriores = novo ? osAnteriores.map((o) => ({ ...o, mesmaMaquina: ehMesmaMaquina(o, maquinaTela.modelo, maquinaTela.serie) })) : osAnteriores;
  const ligadaId = novo ? (osLigada?.id ?? null) : d.os_anterior_bling_id;
  const ligadaNumero = novo ? (osLigada?.numero ?? "") : d.os_anterior_numero;
  const ligadaDentro = novo
    ? (osLigada?.conclusao ? (diasDesde(osLigada.conclusao) <= 90 ? "sim" : "nao") : "")
    : valorSimNao(d.retorno_dentro_prazo);
  const prazoDoBling = novo ? Boolean(osLigada?.conclusao) : d.retorno_prazo_fonte === "bling_conclusao" && d.os_anterior_bling_id !== null;
  const prazoEfetivo = prazoDoBling ? ligadaDentro : dentroPrazo;

  const valor = servico ? servico.preco : categoriaSemBling ? categoria.preco : lerValor(valorTexto);
  // Toda garantia entra EM ANÁLISE (gestor, 21/12/2026): nunca é dada na entrada, então a
  // taxa é sempre calculada e informada; só é cobrada se a garantia for negada.
  const garantiaEmAnalise = (tipo === "retorno" && prazoEfetivo === "sim" && mauUso === "nao") || tipo === "garantia_fabricante";
  const taxa = calcularTaxa(Number.isNaN(valor) ? null : valor);
  const cienciaRegistrada = d.ciencia_em !== null && d.ciencia_valor === taxa;
  const precisaCiencia = taxa !== null && taxa > 0 && !d.taxa_dispensada;
  const podeAbrir = taxa !== null;

  const fim = tipo === "garantia_fabricante" ? fimGarantia(fabricante, linha, dataCompra) : null;
  const vencida = fim !== null && fim.toISOString().slice(0, 10) < hojeManaus();
  const padrao = somarDiasUteis(hojeManaus(), 4);
  const tem = (a: string) => d.acessorios.find((x) => x.item === a);
  // Só os acessórios do grupo da máquina (gestor, 09/12); fora dos grupos, só "Acessório" para digitar.
  const grupo = grupoDaMaquina(novo ? `${maquinaTela.tipo} ${maquinaTela.modelo}` : maquinaTexto);
  const listaAcessorios = acessoriosParaTela(grupo, d.acessorios.map((x) => x.item));

  // Acessórios entregues: parte do conjunto da máquina, ficam no bloco da Máquina (gestor, 08/12).
  const blocoAcessorios = (
    <fieldset disabled={!rascunho} className="sem-borda acessorios-maquina" data-teste="acessorios-maquina">
              <fieldset className="opcoes">
                <legend>Acessórios entregues *{grupo && <span className="suave pequeno" data-teste="grupo-maquina"> · {GRUPOS_MAQUINA[grupo].nome}</span>}</legend>
                <label><input type="checkbox" name="acessorios_nenhum" checked={nenhum} onChange={(e) => setNenhum(e.target.checked)} /> Nenhum</label>
                {!nenhum && listaAcessorios.map((a) => (
                  <label key={a.valor}>
                    <input type="checkbox" name={`acc_${a.valor}`} defaultChecked={Boolean(tem(a.valor))} /> {a.rotulo}
                    {a.quantidade && (
                      <input type="number" name={`acc_${a.valor}_qtd`} min={1} max={99} defaultValue={tem(a.valor)?.qtd ?? 1} aria-label="Quantidade de baterias" className="qtd" />
                    )}
                  </label>
                ))}
                {!nenhum && (
                  <label>
                    <input type="checkbox" name="acc_outro" defaultChecked={Boolean(tem("outro"))} /> {listaAcessorios.length ? "Outro:" : "Acessório:"}
                    <input name="acc_outro_texto" defaultValue={tem("outro")?.texto ?? ""} maxLength={200} aria-label="Outro acessório" className="curto" />
                  </label>
                )}
              </fieldset>
              <input name="acessorios_obs" aria-label="Observação dos acessórios" defaultValue={d.acessorios_obs} maxLength={500} placeholder="Observação dos acessórios (opcional)" />
    </fieldset>
  );

  // Entrada nova: envio sem reiniciar o formulário (nada do que foi preenchido se perde num erro).
  const propsForm = novo
    ? {
        onSubmit: (ev: React.FormEvent<HTMLFormElement>) => {
          ev.preventDefault();
          if (ocupado) return;
          const botao = (ev.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
          if (botao?.value === "abrir") {
            const faltas = faltasParaAbrir(ev.currentTarget);
            if (faltas.length) {
              setEstadoNovo({ erro: `Para abrir a OS falta: ${faltas.join("; ")}.` });
              if (faltas.includes("mão de obra")) { setDigitar(true); setServicoId("outro"); }
              return;
            }
          }
          void enviarEntrada(new FormData(ev.currentTarget, botao));
        },
      }
    : {
        action: acao,
        key: JSON.stringify(estado),
        // Rascunho: as fotos escolhidas sobem primeiro, só na hora de salvar.
        onSubmit: (ev: React.FormEvent<HTMLFormElement>) => {
          const botao = (ev.nativeEvent as SubmitEvent).submitter as HTMLElement | null;
          if (!temFotosPendentes() || botao?.dataset.semFotos) return;
          ev.preventDefault();
          const fd = new FormData(ev.currentTarget, botao);
          setSubindoFotos(true);
          void enviarFotosPendentes(d.id).then(() => {
            startTransition(() => acao(fd));
            setSubindoFotos(false);
          });
        },
      };

  return (
    <form {...propsForm} id={novo ? "form-entrada" : undefined}
      // Entrada nova: guarda como a tela estava antes do primeiro toque, para
      // saber depois se há algo preenchido ("Sair e perder tudo?", gestor 15/12).
      onPointerDownCapture={novo ? marcarBaseEntrada : undefined}
      onKeyDownCapture={novo ? marcarBaseEntrada : undefined}>
      <input type="hidden" name="id" value={d.id} />
      {antes ? antes(estado, blocoAcessorios, blocoContato) : <>{blocoContato}<div className="cartao acessorios-os">{blocoAcessorios}</div></>}
      {estado.erro && <p className="mensagem erro" role="alert">{estado.erro}</p>}

      <fieldset disabled={!rascunho} className="sem-borda">
            <div className="cartao">
              <h2 className="sec-tipo"><span className="n">★</span>Tipo de atendimento</h2>
              {/* Na entrada nova o Nº da NF / remessa fica ao lado do Modelo; no atendimento aberto, aqui. */}
              {!novo && <div className="linha-modelo so-nf"><CampoNotaFiscal valor={d.nota_fiscal} /></div>}
              {/* Quatro botões grandes, como no protótipo aprovado: garantia já diz o fabricante. */}
              <div className="botoes-tipo" role="radiogroup" aria-label="Tipo de atendimento">
                {botoesTipo.map((b) => {
                  const marcado = tipo === b.tipo && (b.fabricante === null || fabricante === b.fabricante);
                  return (
                    <label key={b.chave} className={`tipo-${b.chave}`}>
                      <input type="radio" name="tipo_atendimento" value={b.tipo} checked={marcado}
                        onChange={() => { setTipo(b.tipo); if (b.fabricante) setFabricante(b.fabricante); }} />
                      {b.titulo}<small>{b.sub}</small>
                    </label>
                  );
                })}
              </div>

              {tipo === "retorno" && (
                <div className="bloco-destaque">
                  <strong>OS anterior (retorno de serviço)</strong>
                  {clienteNoBling ? (
                    <OsAnteriores ordemId={d.id} lista={anteriores} vinculada={ligadaId} editavel={rascunho}
                      aoEscolher={novo ? setOsLigada : undefined} />
                  ) : (
                    <p className="suave pequeno">Este cliente não está ligado a um contato do Bling, então o sistema não lista as OS dele. Ligue o cliente ao Bling na ficha dele, ou digite o número abaixo.</p>
                  )}
                  {clienteNoBling && osAnteriores.length === 0 && <p className="suave pequeno">Nenhuma OS deste cliente no Bling.</p>}
                  {ligadaId === null ? (
                    <>
                      <label htmlFor="os_anterior_numero">Número da OS anterior *</label>
                      <input id="os_anterior_numero" name="os_anterior_numero" defaultValue={d.os_anterior_numero} maxLength={30} />
                    </>
                  ) : (
                    <>
                      <input type="hidden" name="os_anterior_numero" value={ligadaNumero} />
                      {novo && <input type="hidden" name="os_anterior_bling_id" value={ligadaId} />}
                    </>
                  )}
                  {prazoDoBling ? (
                    <input type="hidden" name="retorno_dentro_prazo" value={ligadaDentro} />
                  ) : (
                    <fieldset className="opcoes">
                      <legend>Dentro de 90 dias da conclusão do serviço? *</legend>
                      {ligadaId !== null && <p className="suave pequeno">A OS no Bling não tem data de conclusão: o atendente confere.</p>}
                      <label><input type="radio" name="retorno_dentro_prazo" value="sim" checked={dentroPrazo === "sim"} onChange={() => setDentroPrazo("sim")} /> Sim</label>
                      <label><input type="radio" name="retorno_dentro_prazo" value="nao" checked={dentroPrazo === "nao"} onChange={() => setDentroPrazo("nao")} /> Não</label>
                    </fieldset>
                  )}
                  {prazoEfetivo === "nao" ? (
                    <input type="hidden" name="mau_uso" value="nao" />
                  ) : (
                    <fieldset className="opcoes" data-teste="mau-uso">
                      <legend>Mau uso? *</legend>
                      <label><input type="radio" name="mau_uso" value="nao" checked={mauUso === "nao"} onChange={() => setMauUso("nao")} /> Técnico vai avaliar</label>
                      <label><input type="radio" name="mau_uso" value="sim" checked={mauUso === "sim"} onChange={() => setMauUso("sim")} /> Sim, visível na entrada</label>
                      <p className="suave pequeno">
                        {mauUso === "sim"
                          ? "Entra como serviço normal (sem garantia), com orçamento e taxa de análise."
                          : "A garantia entra em análise: se o técnico constatar mau uso, a garantia é negada e vale o orçamento normal."}
                      </p>
                    </fieldset>
                  )}
                </div>
              )}

              {tipo === "garantia_fabricante" && (
                <div className="bloco-destaque">
                  <input type="hidden" name="garantia_fabricante" value={fabricante} />
                  {fabricante === "bosch" && (
                    <fieldset className="opcoes">
                      <legend>Linha Bosch *</legend>
                      <label><input type="radio" name="garantia_linha" value="industrial" checked={linha === "industrial"} onChange={() => setLinha("industrial")} /> Industrial (2 anos)</label>
                      <label><input type="radio" name="garantia_linha" value="profissional" checked={linha === "profissional"} onChange={() => setLinha("profissional")} /> Profissional (1 ano)</label>
                    </fieldset>
                  )}
                  <div className="campos-2">
                    <div>
                      <label htmlFor="garantia_data_compra">Data da nota fiscal *</label>
                      <input id="garantia_data_compra" name="garantia_data_compra" type="date" min="2000-01-01" max={hojeManaus()} value={dataCompra} onChange={(e) => setDataCompra(e.target.value)} />
                      {dataCompra && !dataNotaValida(dataCompra) && (
                        <p className="mensagem erro pequeno" data-teste="data-nota-invalida">Data inválida: confira o ano (4 números) e que não seja depois de hoje.</p>
                      )}
                    </div>
                    {fabricante === "bosch" && (
                      <div className="opcoes" style={{ alignSelf: "end" }}>
                        <label><input type="checkbox" name="garantia_extensao" checked={extensao} onChange={(e) => setExtensao(e.target.checked)} /> Extensão conferida no site da Bosch</label>
                      </div>
                    )}
                  </div>
                  {fim && (
                    <p className={`mensagem ${vencida && !extensao ? "aviso" : "ok"}`}>
                      Garantia padrão até {fim.toLocaleDateString("pt-BR")}.
                      {vencida && !extensao && " Vencida pelo prazo padrão: o consultor técnico decide."}
                      {vencida && extensao && " Vencida no prazo padrão, mas com extensão conferida no site."}
                    </p>
                  )}
                  <p className={`pequeno ${d.temNotaFiscal ? "suave" : ""}`}>
                    {d.temNotaFiscal ? "Foto da nota fiscal anexada." : "Sem nota fiscal não é recebida como garantia: anexe a foto da nota em Fotos (tipo \"Nota fiscal\")."}
                  </p>
                </div>
              )}

            </div>

      </fieldset>

      <div className="ficha-2col">
        <div className="coluna">
          <fieldset disabled={!rascunho} className="sem-borda">
            <div className="cartao">
              <h2>Defeito relatado pelo cliente *</h2>
              <p className="suave pequeno">Nas palavras do cliente. O que o técnico constatar fica separado, depois.</p>
              <div className="opcoes">
                {DEFEITOS_RAPIDOS.map((x) => (
                  <label key={x}><input type="checkbox" name="defeitos_rapidos" value={x} defaultChecked={d.defeitos_rapidos.includes(x)} /> {x}</label>
                ))}
              </div>
              <textarea id="defeito_relatado" name="defeito_relatado" aria-label="Defeito relatado" defaultValue={d.defeito_relatado} maxLength={2000}
                rows={1} className="defeito-curto" placeholder="Outro defeito (opcional)" />
              {/* Observações do cliente (gestor, 08/12): o que trocar, o que não precisa, cabo etc. Compõem o orçamento. */}
              <label htmlFor="pedidos_cliente">Observações do cliente</label>
              <textarea id="pedidos_cliente" name="pedidos_cliente" defaultValue={d.pedidos_cliente} maxLength={1000} rows={5} className="obs-cliente"
                placeholder={"O que o cliente pede na manutenção, para compor o orçamento.\nEx.: trocar o cabo; não precisa trocar o carvão; ligar antes de fazer."} />
              {agenda}
              <span className="rotulo">Prazo que o cliente precisa</span>
              <CalendarioPrazo valor={prazo} aoEscolher={setPrazo} hoje={hojeManaus()} />
              {prazo && prazo < padrao && (
                <p className="mensagem aviso pequeno">Antes do prazo padrão: 4 dias úteis contados da aprovação do orçamento (se aprovar hoje, {dataCurta(padrao)}).</p>
              )}
              {/* Vendedor da OS no Bling (Marcus, 16/12): sem escolha, rodízio Marcus/Neto. */}
              <fieldset className="opcoes" data-teste="vendedor-atendimento">
                <legend>Vendedor</legend>
                <label><input type="radio" name="vendedor_bling_id" value="" defaultChecked={!d.vendedor_bling_id} /> Rodízio</label>
                {VENDEDORES_BLING.map((v) => (
                  <label key={v.id}><input type="radio" name="vendedor_bling_id" value={String(v.id)} defaultChecked={d.vendedor_bling_id === v.id} /> {v.curto}</label>
                ))}
              </fieldset>
            </div>

            <CondicaoFisica inicial={d.condicao} obs={d.condicao_obs} editavel={rascunho} />
          </fieldset>
        </div>

        <div className="coluna">
          {fotos}

          <fieldset disabled={!rascunho} className="sem-borda">
            <div className="cartao">
              <h2>Serviço e taxa de análise</h2>
              {avisosBling.map((a) => <p key={a} className="mensagem aviso pequeno">{a}</p>)}
              {avisosDeTensao.map((a) => <p key={a} className="mensagem aviso pequeno" data-teste="aviso-tensao">⚡ {a}</p>)}
              {categoriaSemBling ? (
                <div className="servico-da-os" data-teste="categoria-escolhida">
                  <input type="hidden" name="servico_bling_id" value="" />
                  <input type="hidden" name="servico_descricao" value={categoria.nome} />
                  <input type="hidden" name="valor_servico" value={categoria.preco.toFixed(2).replace(".", ",")} />
                  <span className="suave pequeno">Serviço por categoria</span>
                  <strong>{categoria.nome}</strong>
                  <span className="pequeno">Mão de obra: <strong>{reais(categoria.preco)}</strong></span>
                  <p className="mensagem aviso pequeno">Esta categoria ainda não está cadastrada no Bling: a OS abre aqui, mas só vai ao Bling depois do cadastro.</p>
                  {rascunho && <button type="button" className="link" onClick={trocarCategoria}>Trocar o serviço</button>}
                </div>
              ) : servico && !ehOutrasMaquinas(servico.nome) ? (
                <div className="servico-da-os" data-teste="servico-da-os">
                  <input type="hidden" id="servico_bling_id" name="servico_bling_id" value={servicoId} />
                  <span className="suave pequeno">{categoria && categoria.servicoId === servico.id ? "Serviço por categoria (Bling)" : "Serviço da máquina (Bling)"}</span>
                  <strong>{servico.nome}</strong>
                  <span className="pequeno">Mão de obra pelo Bling: <strong>{reais(servico.preco)}</strong></span>
                  {rascunho && categoria && categoria.servicoId === servico.id && <button type="button" className="link" onClick={trocarCategoria}>Trocar o serviço</button>}
                </div>
              ) : null}
              {rascunho && mostrarCategorias && (opcoesCategoria.length > 0 || maquinaAtual.modelo !== "") && (
                <div className="categorias-servico" data-teste="categorias-servico">
                  <p className="mensagem aviso pequeno">
                    {servico
                      ? <>Em vez de <b>{servico.nome}</b>, escolha a categoria da máquina (1 toque):</>
                      : opcoesCategoria.length
                        ? <>Máquina sem serviço próprio na tabela do Bling. Escolha a categoria (1 toque):</>
                        : <>Máquina sem serviço próprio na tabela do Bling e sem categoria pela função. Veja todas as categorias:</>}
                  </p>
                  <div className="opcoes-categoria">
                    {opcoesCategoria.map((op) => (
                      <button key={op.nome} type="button" className={op.sugerida ? "botao-categoria sugerida" : "botao-categoria"} onClick={() => escolherCategoria(op)} data-teste="botao-categoria">
                        <span>{op.categoria.rotulo} <span className="suave">(REF. {op.categoria.ref})</span></span>
                        <strong>{reais(op.preco)}</strong>
                        {op.sugerida && <span className="etiqueta-sugerida">sugerida</span>}
                      </button>
                    ))}
                  </div>
                  <button type="button" className="link pequeno" onClick={() => setVerTodas((v) => !v)}>
                    {verTodas ? "Fechar a lista" : "Ver todas as categorias"}
                  </button>
                  {verTodas && (
                    <div className="opcoes-categoria todas" data-teste="todas-categorias">
                      {todasCategorias(servicos).map((op) => (
                        <button key={op.nome} type="button" className="botao-categoria" onClick={() => escolherCategoria(op)}>
                          <span>{op.categoria.rotulo} <span className="suave">(REF. {op.categoria.ref})</span></span>
                          <strong>{reais(op.preco)}</strong>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
              {categoriaSemBling || (servico && !ehOutrasMaquinas(servico.nome)) ? null : servico ? (
                <input type="hidden" id="servico_bling_id" name="servico_bling_id" value={servicoId} />
              ) : novo && servicoId === "" && !digitar ? (
                <p className="suave pequeno" data-teste="servico-pela-maquina">
                  O serviço e a mão de obra vêm da máquina escolhida no passo 2 (tabela do Bling).{" "}
                  <button type="button" className="link" onClick={() => { setDigitar(true); setServicoId("outro"); }}>Máquina fora da tabela do Bling? Digitar a mão de obra</button>
                </p>
              ) : (
                <>
                  <p className="mensagem aviso pequeno">Esta máquina não está ligada a um serviço da tabela do Bling. Escolha o serviço ou digite a mão de obra.</p>
                  <label htmlFor="servico_bling_id">Serviço (tabela do Bling) *</label>
                  <select id="servico_bling_id" name="servico_bling_id" value={servicoId} onChange={(e) => setServicoId(e.target.value)}>
                    <option value="">{servicos.length ? "Escolha o serviço…" : "Tabela do Bling indisponível"}</option>
                    {servicos.map((x) => (
                      <option key={x.id} value={x.id}>{x.nome}{x.codigo && ` (${x.codigo})`} · {reais(x.preco)}</option>
                    ))}
                    <option value="outro">Outro, não está no Bling (digitar)</option>
                  </select>
                  {servicoId !== "" && (
                    <div className="campos-2">
                      <div>
                        <label htmlFor="servico_descricao">Serviço não cadastrado no Bling</label>
                        <input id="servico_descricao" name="servico_descricao" defaultValue={d.servico_bling_id === null ? d.servico_descricao : ""} maxLength={200} placeholder="Ex.: Manutenção furadeira" />
                      </div>
                      <div>
                        <label htmlFor="valor_servico">Valor da mão de obra (R$) *</label>
                        <input id="valor_servico" name="valor_servico" inputMode="decimal" value={valorTexto} onChange={(e) => setValorTexto(e.target.value)} placeholder="95,00" />
                      </div>
                    </div>
                  )}
                </>
              )}
              {(servico || categoriaSemBling) && (
                <p className="previa-bling pequeno" data-teste="previa-servico">
                  <span className="suave">Como sai no Bling e no orçamento:</span><br />
                  <code>{servico ? linhaServico(servico.nome, servico.preco) : linhaServico(categoria!.nome, categoria!.preco)}</code>
                  {equipamentoPrevia && <><br /><code>Equipamento: {equipamentoPrevia}</code></>}
                </p>
              )}
              <div className="caixa-taxa">
                <p className="taxa">
                  <b>Taxa de análise</b> <strong>{taxa === null ? "—" : reais(taxa)}</strong>
                </p>
                <p className="suave pequeno">
                  70% da mão de obra, arredondado para cima de R$ 5 em R$ 5.{" "}
                  {garantiaEmAnalise
                    ? "Garantia em análise: a taxa só é cobrada se a garantia for negada (mau uso ou recusa do fabricante) e o cliente recusar o orçamento."
                    : "Só é cobrada se o cliente recusar o orçamento."}
                </p>

              {d.taxa_dispensada ? (
                <p className="mensagem ok">Taxa retirada por {d.taxa_dispensada_por}. Motivo: {d.taxa_dispensa_motivo}</p>
              ) : precisaCiencia ? (
                cienciaRegistrada ? (
                  <p className="pequeno suave">Cliente informado da taxa de {reais(d.ciencia_valor)} ({d.ciencia_em}, {d.ciencia_por}).</p>
                ) : (
                  <p className="pequeno suave" data-teste="taxa-padrao">A taxa já vem aplicada. Informe o cliente: ao abrir a OS, fica registrado que ele foi avisado.</p>
                )
              ) : null}

              {rascunho && !d.taxa_dispensada && taxa !== null && taxa > 0 && (
                <details className="retirar-taxa">
                  <summary>Retirar taxa</summary>
                  <label htmlFor="motivo_dispensa">Motivo *</label>
                  <textarea id="motivo_dispensa" name="motivo_dispensa" maxLength={500} />
                  {novo ? (
                    <p className="suave pequeno">A taxa é retirada ao clicar em &quot;Abrir OS&quot;, com este motivo.</p>
                  ) : (
                    <div className="acoes">
                      <button type="submit" name="acao" value="dispensar" className="secundario pequeno" disabled={enviando}>Confirmar retirada da taxa</button>
                    </div>
                  )}
                </details>
              )}
              </div>
            </div>

            {rascunho && (
              <div className="cartao concluir">
                <h2>Concluir</h2>
                {estado.erro && <p className="mensagem erro" role="alert" data-teste="erro-abrir">{estado.erro}</p>}
                <button type="submit" name="acao" value="abrir" className="grande" disabled={enviando || (!novo && !podeAbrir)}>
                  {enviando ? "Gravando…" : "Abrir OS"}
                </button>
                {!podeAbrir && (
                  <p className="pequeno suave">
                    Falta a mão de obra: escolha uma máquina da tabela do Bling ou digite o valor em &quot;Serviço e taxa de análise&quot;.
                  </p>
                )}
                <details>
                  <summary>Cliente não aceitou a taxa (desistiu na entrada)</summary>
                  <p className="suave pequeno">A OS não é aberta e nada vai ao Bling. O atendimento fica registrado.</p>
                  <label htmlFor="motivo_desistencia">Observação (opcional)</label>
                  <input id="motivo_desistencia" name="motivo_desistencia" maxLength={500} />
                  <div className="acoes">
                    <button type="submit" name="acao" value="desistir" className="perigo" disabled={enviando}>Registrar desistência</button>
                  </div>
                </details>
                <details className="cancelar-atendimento" data-teste="cancelar-atendimento">
                  <summary>Cancelar atendimento</summary>
                  <p className="suave pequeno">
                    {novo
                      ? "Apaga tudo o que foi preenchido nesta tela e volta à tela vazia."
                      : "Limpa a tela e volta ao começo. O rascunho sai da tela de trabalho; fotos já enviadas ficam guardadas (não podem ser apagadas)."}
                  </p>
                  <div className="acoes">
                    {novo ? (
                      <button type="button" className="perigo" disabled={enviando}
                        onClick={() => { limparFotosPendentes(); window.location.assign("/"); }}>Sim, cancelar e apagar tudo</button>
                    ) : (
                      <button type="submit" formAction={descartarRascunho} formNoValidate className="perigo" disabled={enviando}
                        data-sem-fotos="1" onClick={() => limparFotosPendentes()}>
                        Sim, cancelar e apagar tudo
                      </button>
                    )}
                  </div>
                </details>
              </div>
            )}
          </fieldset>

          {!novo && (
            <div className="cartao">
              <h2>Histórico deste atendimento</h2>
              {historico}
            </div>
          )}
        </div>
      </div>
    </form>
  );
}
