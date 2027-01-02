/* eslint-disable @next/next/no-img-element -- endereços temporários do armazenamento privado */
"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { acharReferencias, erroDoLocal, faltaPorArea, impedimentos, lerLocal, mesmoCodigo, naLista, pendencias, type ConteudoOrc, type Disponivel, type ItemDaVista, type PecaOrc } from "@/lib/orcamento-tecnico";
import type { PecaAchada } from "@/lib/pecas-base";
import type { Relogio } from "@/lib/relogio-orcamento";
import { abrirOrcamento, comecarOrcamento, concluirOrcamento, motivoDaPausa, pausarOrcamento, reabrirOrcamento, salvarOrcamento, verPecas, type Cabecalho, type Vistas } from "../orcamento-acoes";
import { Imprimir } from "./Imprimir";
import { Laudo } from "./OrcLaudo";
import { Lancar, Peca, type Pedido } from "./OrcPecas";
import { Area, DuasAreas, FilaAoLado, TemposDaOs, usePreferencia, type Horarios, type NaFila } from "./OrcPartes";
import { VistaTecnica } from "./OrcVista";
import { Cronometro, insistir } from "./Cronometro";

// Orçamento do técnico (especificação do gestor, 01/01/2027): uma tela só, da análise ao laudo. Começar, Pausar/Retomar e
// Finalizar orçamento. Salva sozinho no sistema e, antes disso, neste computador: internet ou Bling fora não perdem o trabalho.
// Sem valores: preço é assunto do consultor.

const novoId = () => crypto.randomUUID();
/** Um por aba do navegador: recarregar a página continua a mesma edição. */
function estaAba(): string { const k = "orc-aba"; let v = sessionStorage.getItem(k); if (!v) { v = novoId(); sessionStorage.setItem(k, v); } return v; }
type Copia = { revisao: number; conteudo: ConteudoOrc };
const chaveCopia = (id: number) => `orc-${id}`;
const lerCopia = (id: number): Copia | null => { try { return JSON.parse(localStorage.getItem(chaveCopia(id)) ?? "null"); } catch { return null; } };
const porCopia = (id: number, c: Copia | null) => { try { if (c) localStorage.setItem(chaveCopia(id), JSON.stringify(c)); else localStorage.removeItem(chaveCopia(id)); } catch { /* sem espaço: fica o salvamento no sistema */ } };
const MOTIVOS = ["Intervalo", "Consultar informação técnica", "Interrupção", "Continuar depois"];

type Estado = { tipo: "abrindo" } | { tipo: "erro"; texto: string } | { tipo: "outro"; nome: string } | { tipo: "concluido"; sincronizado: boolean } | { tipo: "edita" };
export type Mudar = (f: (x: ConteudoOrc) => ConteudoOrc) => void;

export function Orcamento({ id, n, pessoa, prazo, horarios, fila, trocarPara, fechar, pronto }: { id: number; n: string; pessoa: { id: string; nome: string }; prazo: string; horarios: Horarios; fila: NaFila[]; trocarPara: (id: number) => void; fechar: () => void; pronto: (texto: string) => void }) {
  const [estado, setEstado] = useState<Estado>({ tipo: "abrindo" }), [cab, setCab] = useState<Cabecalho | null>(null), [vistas, setVistas] = useState<Vistas | null>(null), [relogio, setRelogio] = useState<Relogio | null>(null);
  const [c, setC] = useState<ConteudoOrc | null>(null), [salvo, setSalvo] = useState<"salvo" | "salvando" | "local">("salvo"), [perdida, setPerdida] = useState<Copia | null>(null);
  const [disp, setDisp] = useState<Record<string, Disponivel | null>>({}), [aviso, setAviso] = useState(""), [repetida, setRepetida] = useState<PecaOrc | null>(null), [tentou, setTentou] = useState(false), [soServico, setSoServico] = useState(false), [ocupado, setOcupado] = useState(false), [motivo, setMotivo] = useState<"" | "perguntar" | "anotado">(""), [foto, setFoto] = useState("");
  const [lista, setLista] = useState<ItemDaVista[]>([]), [verFila, setVerFila] = usePreferencia<boolean>("orc-fila", false), [curto, setCurto] = usePreferencia<boolean>("orc-entrada-curta", false);
  const [fechadas, setFechadas] = useState<Record<string, boolean>>({});
  const rev = useRef(0), atual = useRef<ConteudoOrc | null>(null), sujo = useRef(false), emVoo = useRef<Promise<void> | null>(null), caixa = useRef<HTMLDivElement>(null);

  const receber = useCallback((conteudo: ConteudoOrc, revisao: number, mudou = false) => { rev.current = revisao; atual.current = conteudo; sujo.current = mudou; setC(conteudo); setEstado({ tipo: "edita" }); }, []);
  const abrir = useCallback(async (forcar = false) => {
    const aba = estaAba(), r = await insistir(() => abrirOrcamento(id, aba, pessoa.id, forcar)).catch(() => ({ erro: "Sem resposta do sistema. Confira a internet e abra de novo." }));
    if ("erro" in r) return setEstado({ tipo: "erro", texto: r.erro });
    setCab(r.cab); setVistas(r.vistas); setRelogio(r.relogio);
    if (r.orc.estado === "concluido") return setEstado({ tipo: "concluido", sincronizado: r.orc.envio === "confirmado" });
    if (r.orc.editor !== aba) return setEstado({ tipo: "outro", nome: r.orc.editor_nome ?? "Outra pessoa" });
    const copia = lerCopia(id), igual = copia && JSON.stringify(copia.conteudo) === JSON.stringify(r.orc.conteudo);
    // A cópia deste computador continua de onde o sistema parou: vale ela. Se o sistema andou, a pessoa escolhe.
    if (copia && !igual && copia.revisao === r.orc.revisao) return receber(copia.conteudo, r.orc.revisao, true);
    setPerdida(copia && !igual ? copia : null);
    receber(r.orc.conteudo, r.orc.revisao);
  }, [id, pessoa.id, receber]);
  useEffect(() => { let vivo = true; void Promise.resolve().then(() => { if (vivo) void abrir(); }); return () => { vivo = false; }; }, [abrir]);
  useEffect(() => { const antes = document.activeElement as HTMLElement | null; caixa.current?.focus(); document.body.style.overflow = "hidden"; return () => { document.body.style.overflow = ""; antes?.focus?.(); }; }, []);

  /** Salva o que estiver pendente. Um envio por vez: o seguinte leva tudo o que mudou no meio. */
  const perdeu = useRef(false);
  const salvar = useCallback(async (): Promise<boolean> => {
    if (emVoo.current) await emVoo.current;
    if (!sujo.current || !atual.current) return true;
    let foi = false;
    emVoo.current = (async () => {
      const enviado = atual.current!; sujo.current = false; setSalvo("salvando");
      const r = await salvarOrcamento(id, estaAba(), rev.current, enviado, perdeu.current).catch(() => ({ erro: "sem internet", tipo: "rede" } as { erro: string; tipo?: string }));
      perdeu.current = "erro" in r && r.tipo === "rede";
      if ("revisao" in r) { rev.current = r.revisao; foi = true; if (!sujo.current) { porCopia(id, null); setSalvo("salvo"); } else porCopia(id, { revisao: r.revisao, conteudo: atual.current! }); return; }
      sujo.current = true;
      if (r.tipo === "editor" || r.tipo === "velha") setEstado({ tipo: "outro", nome: "Outra pessoa ou outra aba" });
      else if (r.tipo === "concluido") setEstado({ tipo: "concluido", sincronizado: false });
      else setSalvo("local");
    })();
    await emVoo.current; emVoo.current = null;
    return foi;
  }, [id]);
  const mudar = useCallback<Mudar>((f) => {
    if (!atual.current) return;
    const antes = atual.current; let x = f(antes);
    if (x === antes) return;
    // Mudou o laudo ou as peças: a conferência do laudo vale só para o que foi conferido.
    const pecas = (y: ConteudoOrc) => y.pecas.map((p) => `${p.codigo}|${p.nome}|${p.qtd}`).join(";");
    if (x.laudoOk && (x.laudo !== antes.laudo || pecas(x) !== pecas(antes))) x = { ...x, laudoOk: false };
    atual.current = x; sujo.current = true; setC(x); setSalvo((s) => (s === "local" ? s : "salvando")); porCopia(id, { revisao: rev.current, conteudo: x });
  }, [id]);
  useEffect(() => { if (!c || estado.tipo !== "edita" || !sujo.current) return; const t = setTimeout(() => void salvar(), 1200); return () => clearTimeout(t); }, [c, estado.tipo, salvar]);
  // Sem internet: tenta de novo sozinho até entrar.
  useEffect(() => { const t = setInterval(() => { if (sujo.current && !emVoo.current) void salvar(); }, 15_000); return () => clearInterval(t); }, [salvar]);
  // Fechou a tela no meio: salva o que faltava.
  useEffect(() => () => { if (sujo.current) void salvar(); }, [salvar]);

  // Estoque das peças do orçamento, lido no Bling na hora.
  const codigos = useMemo(() => [...new Set((c?.pecas ?? []).filter((p) => p.produtoId && p.codigo && !(p.codigo in disp)).map((p) => p.codigo))], [c, disp]);
  useEffect(() => {
    if (!codigos.length) return;
    const t = setTimeout(() => { void verPecas(id, codigos).then((r) => setDisp((d) => ({ ...d, ...Object.fromEntries(codigos.map((k) => [k, "pecas" in r ? r.pecas[k]?.disp ?? null : null])) }))).catch(() => {}); }, 300);
    return () => clearTimeout(t);
  }, [codigos, id]);

  /** Abriu uma vista: cada peça já lançada é procurada na lista dela. */
  const aoAbrirVista = useCallback((l: ItemDaVista[]) => {
    setLista(l);
    if (l.length) mudar((x) => {
      let igual = true;
      const pecas = x.pecas.map((p) => {
        const item = naLista([p.desenho ?? "", p.original?.codigo ?? "", p.codigo].filter(Boolean), l), fora = !item;
        if (Boolean(p.fora) === fora && (fora || (p.posicao && p.desenho))) return p;
        igual = false; const { fora: _f, ...resto } = p; void _f;
        return item ? { ...resto, posicao: item.posicao, desenho: item.codigo } : { ...p, fora: true };
      });
      return igual ? x : { ...x, pecas };
    });
  }, [mudar]);

  /** Põe a peça com quantidade 1. A que já está no orçamento não soma: avisa. */
  const por = useCallback((a: PecaAchada | null, pedido: Pedido): boolean => {
    const x = atual.current;
    if (!x) return false;
    const item = pedido.desenho ? null : naLista([pedido.codigo, a?.codigo ?? "", a?.no_lugar_de ?? ""].filter(Boolean), lista), desenho = pedido.desenho ?? item?.codigo, posicao = pedido.posicao ?? item?.posicao;
    const ja = x.pecas.find((p) => (desenho && p.desenho ? mesmoCodigo(p.desenho, desenho) : false) || (a ? p.produtoId === a.produtoId : p.produtoId == null && p.codigo === pedido.codigo && p.nome === pedido.nome));
    if (ja) { setRepetida(ja); return false; }
    const nova: PecaOrc = { uid: novoId(), produtoId: a?.produtoId ?? null, codigo: a?.codigo ?? pedido.codigo, nome: a?.nome || pedido.nome, qtd: pedido.qtd ?? 1, lista: a?.preco ?? null, ...(posicao ? { posicao } : {}), ...(desenho ? { desenho } : {}), ...(pedido.troca ? { troca: pedido.troca } : a?.no_lugar_de ? { troca: { codigo: a.no_lugar_de, origem: a.origem ?? "" } } : {}), ...(lista.length && !desenho ? { fora: true } : {}) };
    setRepetida(null); mudar((y) => ({ ...y, pecas: [...y.pecas, nova] }));
    return true;
  }, [lista, mudar]);
  /** Da vista ou da lista técnica: acha o cadastro de cada uma e lança. */
  const porDaLista = useCallback(async (itens: ItemDaVista[]) => {
    setAviso(""); setRepetida(null);
    const r = await verPecas(id, itens.flatMap((p) => [p.codigo, ...(p.substituto ? [p.substituto] : [])])).catch(() => null), lidas = r && "pecas" in r ? r.pecas : null;
    if (!lidas) setAviso("Não consegui ler o cadastro agora. As peças entraram como pendentes para o consultor.");
    for (const p of itens) {
      const mesma = lidas?.[p.codigo], nova = !mesma && p.substituto ? lidas?.[p.substituto] : undefined;
      por(mesma ?? nova ?? null, { codigo: p.codigo, nome: p.nome, posicao: p.posicao, desenho: p.codigo, ...(nova ? { troca: { codigo: p.codigo, origem: "O fabricante indica o código novo na vista explodida" } } : {}) });
    }
  }, [id, por]);
  const marcadas = useMemo(() => (c?.pecas ?? []).flatMap((p) => (p.desenho ? [p.desenho] : [])), [c]);

  const ligar = async () => { setOcupado(true); const r = await insistir(() => comecarOrcamento(id, pessoa.id, horarios.planejado)).catch(() => ({ erro: "Sem resposta do sistema. Confira a internet e tente de novo." })); setOcupado(false); if ("erro" in r) return setAviso(r.erro); setAviso(""); setMotivo(""); setRelogio(r.relogio); };
  // Um toque para o cronômetro. O rascunho vai junto e o motivo é opcional, depois.
  const parar = async () => { setOcupado(true); const [r] = await Promise.all([insistir(() => pausarOrcamento(id, pessoa.id, "")).catch(() => ({ erro: "Sem resposta do sistema. O cronômetro continua ligado." })), salvar()]); setOcupado(false); if ("erro" in r) return setAviso(r.erro); setAviso(""); setRelogio(r.relogio); setMotivo("perguntar"); };
  const dizerMotivo = async (m: string) => { setOcupado(true); const r = await motivoDaPausa(id, pessoa.id, m).catch(() => ({ erro: "Não consegui anotar o motivo. A pausa continua valendo." })); setOcupado(false); if ("erro" in r) return setAviso(r.erro); setMotivo("anotado"); };
  const outraOs = async (outra: number) => { setOcupado(true); await salvar(); setOcupado(false); trocarPara(outra); };
  const moldura = (corpo: React.ReactNode) => <div className="orc-tela of-janela" role="dialog" aria-modal="true" aria-label={`Orçamento da OS ${n}`} tabIndex={-1} ref={caixa}>{corpo}</div>;
  const simples = (corpo: React.ReactNode) => moldura(<div className="orc-simples"><h2>OS {n}</h2>{corpo}<div className="of-acoes"><button type="button" className="of-b gd" onClick={fechar}>Voltar à programação</button></div></div>);

  if (estado.tipo === "abrindo") return simples(<p className="of-s">Abrindo o orçamento…</p>);
  if (estado.tipo === "erro") return simples(<><p className="of-r" data-teste="orc-erro">{estado.texto}</p><button type="button" className="of-b p gd" onClick={() => { setEstado({ tipo: "abrindo" }); void abrir(); }}>Tentar de novo</button></>);
  if (estado.tipo === "concluido") return simples(
    <div data-teste="orc-concluido"><p><b>{estado.sincronizado ? "Orçamento concluído e gravado no Bling." : "Orçamento concluído — aguardando sincronização."}</b></p>{aviso && <p className="of-r">{aviso}</p>}<div className="of-acoes"><Imprimir id={id} /><button type="button" className="of-b gd" disabled={ocupado} data-teste="orc-corrigir" onClick={async () => {
      setOcupado(true); const r = await reabrirOrcamento(id, estaAba(), pessoa.id).catch(() => ({ erro: "Sem resposta do sistema. Tente de novo." }));
      if ("erro" in r) { setOcupado(false); return setAviso(r.erro); }
      setAviso(""); porCopia(id, null); receber(r.orc.conteudo, r.orc.revisao); await ligar();
    }}>Corrigir o orçamento</button></div></div>
  );
  if (estado.tipo === "outro") return simples(
    <div data-teste="orc-outro"><p><b>{estado.nome}</b> está com este orçamento aberto. Só uma pessoa edita por vez.</p>{c && <p className="of-s">O que você tinha feito está guardado neste computador.</p>}
      <div className="of-acoes"><button type="button" className="of-b" onClick={() => void abrir()}>Ver se já liberou</button><button type="button" className="of-b v" onClick={() => void abrir(true)} data-teste="orc-assumir">Sou eu em outra tela, continuar aqui</button></div></div>
  );
  if (!c || !cab) return null;

  const areas = faltaPorArea(c, soServico), obrigatorio = [["pecas", "Peças"], ["laudo", "Laudo"], ["local", "Localização"]].filter(([k]) => areas[k as keyof typeof areas]);
  const irPara = (k: string) => { setFechadas((f) => ({ ...f, [k]: false })); setTimeout(() => document.getElementById(`orc-area-${k}`)?.scrollIntoView({ block: "start", behavior: "smooth" }), 50); };
  const area = (k: string) => ({ nome: k, falta: areas[k as keyof typeof areas], aberta: !fechadas[k], mudar: (v: boolean) => setFechadas((f) => ({ ...f, [k]: !v })) });
  const pend = pendencias(c), correndo = Boolean(relogio?.desde), erros = [...impedimentos(c), ...(!c.pecas.length && !soServico ? ["Nenhuma peça lançada. Se for só mão de obra, marque abaixo da lista de peças."] : [])];
  const trocar = (uid: string, f: (p: PecaOrc) => PecaOrc) => mudar((x) => ({ ...x, pecas: x.pecas.map((p) => (p.uid === uid ? f(p) : p)) }));
  const tirar = (uid: string) => { setRepetida(null); mudar((x) => ({ ...x, pecas: x.pecas.filter((p) => p.uid !== uid) })); };
  const finalizar = async () => {
    setTentou(true); setAviso("");
    if (erros.length) { setFechadas({}); return; }
    setOcupado(true); await salvar();
    const r = sujo.current ? { erro: "Sem ligação com o sistema. O orçamento está guardado neste computador. Finalize quando a internet voltar." } : await concluirOrcamento(id, estaAba(), rev.current, atual.current!, pessoa.id).catch(() => ({ erro: "Não tive a confirmação. Abra a OS de novo para ver se concluiu." }));
    setOcupado(false);
    if ("erro" in r) return setAviso(r.erro);
    porCopia(id, null); pronto(`OS ${n}: ${r.ok}`);
  };
  return moldura(<>
    <header className="orc-cab" data-teste="orc">
      <button type="button" className="of-b" aria-expanded={verFila} onClick={() => setVerFila(!verFila)} data-teste="orc-fila-ver">☰ Fila ({fila.filter((f) => f.id !== id).length})</button>
      <b className="orc-os">OS {n}</b>
      <div className="orc-maq"><b>{cab.modelo || "Máquina sem nome"}</b><span>{[cab.marca, cab.tensao || "tensão não informada", cab.codigo && `nº técnico ${cab.codigo}`].filter(Boolean).join(" · ")} · {cab.cliente || "cliente não informado"}</span></div>
      {prazo && <div className="orc-num"><span>Prazo</span><b>{prazo}</b></div>}
      <TemposDaOs relogio={relogio} horarios={horarios} />
      <div className="orc-num"><span>{correndo ? "Tempo usado" : "Em pausa"}</span><b data-teste="orc-relogio"><Cronometro relogio={relogio} /></b></div>
      <span className={`orc-salvo${salvo === "local" ? " local" : ""}`} role="status" data-teste="orc-salvo">{salvo === "salvo" ? "Salvo" : salvo === "salvando" ? "Salvando…" : "Guardado neste computador, esperando a internet"}</span>
    </header>
    <section className={`orc-info${curto ? " curta" : ""}`} aria-label="Dados da entrada" data-teste="orc-info">
      <div><h3>Acessórios recebidos</h3><p>{cab.acessorios.join(", ") || "Não anotados na entrada"}</p></div>
      <div><h3>O cliente contou</h3><p>{cab.problema || "Nada anotado"}{cab.combinado && <><br /><span className="of-s">{cab.combinado}</span></>}</p></div>
      <Servico cab={cab} c={c} mudar={mudar} />
      <div><h3>Fotos da entrada</h3>{cab.fotos.length ? <div className="orc-fotos">{cab.fotos.map((f) => <button key={f.url} type="button" onClick={() => setFoto(f.url)} aria-label={`Ampliar foto: ${f.nome}`}><img src={f.url} alt={f.nome} /></button>)}</div> : <p className="of-s">Nenhuma foto</p>}</div>
      <button type="button" className="of-ln orc-encolher" aria-expanded={!curto} onClick={() => setCurto(!curto)} data-teste="orc-encolher">{curto ? "Mostrar tudo" : "Recolher"}</button>
    </section>
    {!correndo && <div className="orc-pausa" data-teste="orc-pausado"><b>Em pausa.</b> {salvo === "local" ? "O rascunho está guardado neste computador." : "O rascunho está guardado."}<button type="button" className="of-b ok gd" disabled={ocupado} onClick={() => void ligar()} data-teste="orc-retomar">{relogio ? "Retomar" : "Começar"}</button>
      {motivo === "perguntar" && <span className="orc-motivos" data-teste="orc-motivos">Motivo, se quiser dizer:{MOTIVOS.map((m) => <button key={m} type="button" className="of-b" disabled={ocupado} onClick={() => void dizerMotivo(m)}>{m}</button>)}</span>}{motivo === "anotado" && <span data-teste="orc-motivo-ok">Motivo anotado.</span>}</div>}
    <div className="orc-meio">
      {verFila && <FilaAoLado id={id} fila={fila} ocupado={ocupado} abrir={(o) => void outraOs(o)} fechar={() => setVerFila(false)} />}
      <DuasAreas parado={!correndo} esquerda={<>
        {perdida && <div className="of-comb"><p>Este computador tem uma cópia antiga deste orçamento que não chegou ao sistema.</p><div className="of-acoes"><button type="button" className="of-b" onClick={() => { const x = perdida.conteudo; setPerdida(null); mudar(() => x); }}>Usar a cópia</button><button type="button" className="of-b" onClick={() => { setPerdida(null); porCopia(id, null); }}>Descartar</button></div></div>}
        {vistas && <VistaTecnica id={id} n={n} pessoa={pessoa.id} codigo={cab.codigo} vistas={vistas} mudouVistas={setVistas} marcadas={marcadas} escolher={(p) => porDaLista([p])} aoAbrir={aoAbrirVista} />}
      </>} direita={<>
        <div className="orc-fixo">
        <Lancar id={id} lista={lista} postas={marcadas} achar={acharReferencias} por={por} porDaLista={porDaLista} />
        {repetida && <div className="orc-alerta" role="alert" data-teste="orc-repetida"><p><b>{repetida.nome}</b> já está no orçamento, com {repetida.qtd}.</p><div className="of-acoes"><button type="button" className="of-b" onClick={() => { trocar(repetida.uid, (p) => ({ ...p, qtd: p.qtd + 1 })); setRepetida(null); }}>Pôr mais uma</button><button type="button" className="of-b v" onClick={() => tirar(repetida.uid)}>Tirar do orçamento</button><button type="button" className="of-b" onClick={() => setRepetida(null)}>Deixar como está</button></div></div>}
        </div>
        <div className="orc-rola" data-teste="orc-rola">
        <Area {...area("pecas")} titulo={`Peças (${c.pecas.length})`} resumo={pend.length ? `parcial: ${pend.length} ${pend.length === 1 ? "pendência" : "pendências"} para o consultor` : ""}>
        {!c.pecas.length && <label className="of-ch"><input type="checkbox" checked={soServico} onChange={(e) => setSoServico(e.target.checked)} data-teste="orc-so-servico" />É só mão de obra, sem peça</label>}
        {c.pecas.map((p) => <Peca key={p.uid} id={id} p={p} disp={disp[p.codigo]} lista={lista} outras={c.pecas} trocar={(f) => trocar(p.uid, f)} tirar={() => tirar(p.uid)} avisar={setAviso} />)}
        </Area>
        <Area {...area("laudo")} titulo="Laudo técnico"><Laudo id={id} c={c} mudar={mudar} /></Area>
        <Area {...area("local")} titulo="Localização" resumo={c.local}>
        <p><label htmlFor="orc-local">Onde a máquina desmontada ficou guardada</label></p>
        <input id="orc-local" className="orc-local" maxLength={20} placeholder="Ex.: B-03" autoComplete="off" value={c.local} onChange={(e) => mudar((x) => ({ ...x, local: e.target.value.toUpperCase() }))} onBlur={() => mudar((x) => (erroDoLocal(x.local) || lerLocal(x.local) === x.local ? x : { ...x, local: lerLocal(x.local) }))} data-teste="orc-local" />
        <p className="of-s">{c.local && erroDoLocal(c.local) ? <span className="of-am">{erroDoLocal(c.local)}</span> : <>Obrigatório para finalizar.{cab.ultimoLocal && ` Última posição conhecida: ${cab.ultimoLocal}. Escreva onde ela está agora.`}</>}</p>
        </Area>
        </div>
      </>} />
    </div>
    <footer className="orc-pe">
      {tentou && erros.length > 0 && <div className="orc-falta" role="alert" data-teste="orc-falta"><b>Falta para finalizar:</b><ul>{erros.map((e) => <li key={e}>{e}</li>)}</ul></div>}
      {aviso && <p className="of-r" role="alert" data-teste="orc-aviso">{aviso}</p>}
      <div className="orc-botoes">
        <button type="button" className="of-b gd" onClick={() => { void salvar(); fechar(); }} data-teste="orc-voltar">Voltar</button>
        <Imprimir id={id} antes={salvar} />
        {correndo && <button type="button" className="of-b gd" disabled={ocupado} onClick={() => void parar()} data-teste="orc-pausar">Pausar</button>}
        <span className="orc-obrig" data-teste="orc-obrig">{obrigatorio.length ? <>Falta: {obrigatorio.map(([k, nome]) => <button key={k} type="button" className="of-b" onClick={() => irPara(k)}>{nome}</button>)}</> : "Tudo pronto para finalizar"}</span>
        <button type="button" className="of-b ok orc-finalizar" disabled={ocupado || !correndo} onClick={() => void finalizar()} data-teste="orc-finalizar">{ocupado ? "Aguarde…" : "Finalizar orçamento"}</button>
      </div>
    </footer>
    {foto && <button type="button" className="orc-foto" onClick={() => setFoto("")} aria-label="Fechar a foto"><img src={foto} alt="Foto da entrada ampliada" /></button>}
  </>);
}

function Servico({ cab, c, mudar }: { cab: Cabecalho; c: ConteudoOrc; mudar: Mudar }) {
  const [abre, setAbre] = useState(false), errado = c.servicoErrado != null && c.servicoErrado !== "";
  return (
    <div><h3>Serviço da entrada</h3><p>{cab.servico || "Sem mão de obra definida. O consultor resolve."}</p>
      {abre || errado ? <input className="orc-largo" aria-label="O que está errado no serviço" placeholder="O que está errado? O consultor corrige" maxLength={200} autoFocus={abre} value={c.servicoErrado ?? ""} onChange={(e) => mudar((x) => ({ ...x, servicoErrado: e.target.value }))} onBlur={() => setAbre(false)} data-teste="orc-servico-errado" />
        : <button type="button" className="of-ln" onClick={() => setAbre(true)} data-teste="orc-servico">O serviço está errado</button>}</div>
  );
}
