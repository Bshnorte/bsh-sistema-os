"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { basesPorValor, chaveModelo, familiaModelo, reais } from "@/lib/hunter";
import { chaveSituacao } from "@/lib/padronizacao";
import type { BuscaOs, BuscaPeca, DetalheMaquina, Parada } from "./dados";
import { saldosNoBling } from "../makita/acoes";
import EstoqueLivre from "@/componentes/EstoqueLivre";
import PecaInventariada from "@/componentes/PecaInventariada";
import { chaveCodigo } from "@/lib/makita";
import { procurarPeca, verMaquina } from "./acoes";
import BotaoUsei from "./BotaoUsei";
import PelaOs from "./PelaOs";
import { contar, dias, Opcao, situacao, situacoesDe, Local, Localizacao, NomePadrao } from "./partes";

// Busca de máquinas do Hunter (gestor, 21 e 22/12/2026; protótipo v5 aprovado): nº da OS que precisa
// de peças (PelaOs), modelo + tensão, função + tensão ou código da peça. Modelo e função filtram na
// hora, sem ir ao servidor.
export type Modo = "os" | "modelo" | "funcao" | "peca";
export type Inicio = { modo: Modo; os: string; modelo: string; tipo: string; peca: string; tensao: string; sits: string[] };

const TENSOES: [string, string][] = [["127V", "110V / 127V"], ["220V", "220V"], ["bateria", "Bateria"], ["bivolt", "Bivolt"]];
const POR_VEZ = 10;
const FUNCOES_VISIVEIS = 12;
const rotuloTensao = (t: string) => TENSOES.find(([v]) => v === t)?.[1] ?? "";

export default function Busca({ paradas, inicio, pecaInicial, osInicial, gestor }: { paradas: Parada[]; inicio: Inicio; pecaInicial: BuscaPeca | null; osInicial: BuscaOs | null; gestor: boolean }) {
  const modelos = useMemo(() => contar(paradas.filter((m) => m.familia), (m) => m.familia, (m) => m.nomeModelo), [paradas]);
  const funcoes = useMemo(() => contar(paradas, (m) => m.tipo.chave, (m) => m.tipo.nome), [paradas]);
  // Situações com máquina na loja, na ordem das doadoras (Sucata e Teste separadas, como no Bling).
  const situacoes = useMemo(() => situacoesDe(paradas), [paradas]);
  const porOs = useMemo(() => new Map(paradas.map((m) => [m.os, m])), [paradas]);

  const [modo, setModo] = useState<Modo>(inicio.modo);
  const [textoModelo, setTextoModelo] = useState(inicio.modelo);
  const [tipo, setTipo] = useState(inicio.tipo);
  const [todasFuncoes, setTodasFuncoes] = useState(false);
  const [textoPeca, setTextoPeca] = useState(inicio.peca);
  const [peca, setPeca] = useState<BuscaPeca | null>(pecaInicial);
  const [buscando, setBuscando] = useState(false);
  const [erro, setErro] = useState("");
  const [modeloDaPeca, setModeloDaPeca] = useState("");
  const [verPedidas, setVerPedidas] = useState(false);
  const [tensaoPedida, setTensao] = useState(inicio.tensao);
  const [sits, setSits] = useState<string[]>(inicio.sits);
  const [mostrar, setMostrar] = useState(POR_VEZ);
  const [tocada, setTocada] = useState(0);
  const [detalhes, setDetalhes] = useState<Record<number, DetalheMaquina | null>>({});
  const pedido = useRef(0);
  const espera = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  // Modelo digitado: o igual, ou o único que contém o texto.
  const q = chaveModelo(textoModelo);
  const contem = q ? modelos.filter((m) => m.chave.includes(q) || chaveModelo(m.nome).includes(q)) : modelos;
  const modelo = q ? modelos.find((m) => m.chave === familiaModelo(textoModelo)) ?? (contem.length === 1 ? contem[0] : undefined) : undefined;
  const sugeridos = modelo ? [modelo, ...modelos.filter((m) => m !== modelo)] : contem;

  const r = peca?.resultado ?? null;
  const pedidas = new Set(r?.pedidas);
  const daPeca = r ? [...r.boas, ...(verPedidas ? r.pedidas : [])].flatMap((os) => porOs.get(os) ?? []) : [];
  const modelosDaPeca = contar(r ? [...r.boas, ...r.pedidas].flatMap((os) => porOs.get(os) ?? []) : [], (m) => m.familia, (m) => m.nomeModelo);

  const servem =
    modo === "os" ? []
    : modo === "modelo" ? basesPorValor(modelo ? paradas.filter((m) => m.familia === modelo.chave) : [])
    : modo === "funcao" ? basesPorValor(paradas.filter((m) => m.tipo.chave === tipo))
    : daPeca.filter((m) => !modeloDaPeca || m.familia === modeloDaPeca);
  const naSituacao = sits.length ? servem.filter((m) => sits.includes(chaveSituacao(m.situacao))) : servem;
  const qtdTensao = (t: string) => naSituacao.filter((m) => m.tensao === t).length;
  // Tensão que não existe no que foi buscado não deixa a tela vazia: mostra todas.
  const tensao = tensaoPedida && servem.some((m) => m.tensao === tensaoPedida) ? tensaoPedida : "";
  const naTensao = tensao ? servem.filter((m) => m.tensao === tensao) : servem;
  const qtdSituacao = (s: string) => naTensao.filter((m) => chaveSituacao(m.situacao) === s).length;
  const lista = tensao ? naSituacao.filter((m) => m.tensao === tensao) : naSituacao;
  const semTensao = tensao === "127V" || tensao === "220V" ? naSituacao.filter((m) => !m.tensao).length : 0;
  const escolhida = lista.find((m) => m.os === tocada) ?? lista[0];
  const osEscolhida = escolhida?.os;

  useEffect(() => {
    if (!osEscolhida || osEscolhida in detalhes) return;
    let vivo = true;
    const m = porOs.get(osEscolhida);
    const t = setTimeout(() => {
      verMaquina(osEscolhida, m?.modelo ?? "", m?.tensao ?? "").catch(() => null).then((d) => vivo && setDetalhes((a) => ({ ...a, [osEscolhida]: d })));
    }, 250);
    return () => { vivo = false; clearTimeout(t); };
  }, [osEscolhida, detalhes, porOs]);

  const recomecar = () => { setMostrar(POR_VEZ); setTocada(0); };

  async function procurar(codigo: string) {
    const n = ++pedido.current;
    setBuscando(true);
    setErro("");
    try {
      const achado = await procurarPeca(codigo);
      if (n === pedido.current) setPeca(achado);
    } catch {
      if (n === pedido.current) setErro("Não consegui procurar agora. Tente de novo.");
    } finally {
      if (n === pedido.current) setBuscando(false);
    }
  }
  function digitarPeca(texto: string, ja = false) {
    setTextoPeca(texto);
    setModeloDaPeca("");
    setVerPedidas(false);
    recomecar();
    clearTimeout(espera.current);
    pedido.current++;
    setPeca(null);
    setErro("");
    const da = chaveModelo(texto).length >= 4;
    setBuscando(da);
    if (da) espera.current = setTimeout(() => procurar(texto), ja ? 0 : 450);
  }
  function aoMarcar(os: number) {
    setDetalhes((a) => { const b = { ...a }; delete b[os]; return b; });
    void procurar(textoPeca);
  }

  const alvo = modo === "modelo" ? modelo?.nome ?? "" : modo === "funcao" ? funcoes.find((f) => f.chave === tipo)?.nome ?? "" : r ? `${r.nome || "Peça"} (${r.codigo})` : "";
  const linkPlano = (os: number) => {
    const p = new URLSearchParams({ modo, base: String(os) });
    if (modo === "modelo" && modelo) p.set("modelo", modelo.nome);
    if (modo === "funcao") p.set("tipo", tipo);
    if (modo === "peca") p.set("peca", textoPeca);
    if (tensao) p.set("tensao", tensao);
    if (sits.length) p.set("sit", sits.join(","));
    return `/hunter?${p}#plano`;
  };
  const det = osEscolhida ? detalhes[osEscolhida] : undefined;

  return (
    <>
      <div className="escolha-hunter" role="group" aria-label="Buscar máquinas por">
        {([["os", "Nº da OS", "Máquina que precisa de peças"], ["modelo", "Modelo + tensão", "Ex.: HR2630 em 127V"], ["funcao", "Função + tensão", "Ex.: martelete em 220V"], ["peca", "Código da peça", "Mostra as máquinas que usam a peça"]] as const).map(([v, t, s]) => (
          <button key={v} type="button" aria-pressed={modo === v} data-teste={`modo-${v}`} onClick={() => { setModo(v); recomecar(); }}>
            <strong>{t}</strong><span>{s}</span>
          </button>
        ))}
      </div>

      {modo === "os" && <PelaOs porOs={porOs} inicio={inicio.os} achada={osInicial} gestor={gestor} />}
      {modo !== "os" && <>
      <section className="cartao" data-teste="hunter-filtros">
        {modo === "modelo" && (
          <>
            <div className="hcampo">
              <label htmlFor="hunter-modelo">Modelo</label>
              <input id="hunter-modelo" value={textoModelo} autoComplete="off" placeholder="Digite: hr2630, gbh 224…" onChange={(e) => { setTextoModelo(e.target.value); recomecar(); }} />
            </div>
            <div className="hcampo" data-teste="hunter-modelos">
              <span className="hrotulo">{q && !modelo ? "Achei" : "Mais comuns"}</span>
              {sugeridos.slice(0, 10).map((m) => (
                <Opcao key={m.chave} ativo={m === modelo} qtd={m.qtd} onClick={() => { setTextoModelo(m.nome); recomecar(); }}>{m.nome}</Opcao>
              ))}
              {sugeridos.length === 0 && <span className="suave">Nenhum modelo com isso parado na loja.</span>}
            </div>
          </>
        )}
        {modo === "funcao" && (
          <div className="hcampo" data-teste="hunter-funcoes">
            <span className="hrotulo">Função</span>
            {funcoes.filter((f, i) => todasFuncoes || i < FUNCOES_VISIVEIS || f.chave === tipo).map((f) => (
              <Opcao key={f.chave} ativo={f.chave === tipo} qtd={f.qtd} teste={f.chave} onClick={() => { setTipo(f.chave); recomecar(); }}>{f.nome}</Opcao>
            ))}
            {!todasFuncoes && funcoes.length > FUNCOES_VISIVEIS && <Opcao ativo={false} onClick={() => setTodasFuncoes(true)}>Mais funções…</Opcao>}
          </div>
        )}
        {modo === "peca" && (
          <>
            <div className="hcampo">
              <label htmlFor="hunter-peca">Código</label>
              <input id="hunter-peca" value={textoPeca} autoComplete="off" placeholder="Digite o código da peça" onChange={(e) => digitarPeca(e.target.value)} />
              {buscando && <span className="suave" role="status">Procurando…</span>}
            </div>
            {erro && <p className="mensagem erro" role="alert">{erro}</p>}
            {r && modelosDaPeca.length > 0 && (
              <div className="hcampo" data-teste="hunter-usada-em">
                <span className="hrotulo">Usada em</span>
                {modelosDaPeca.length > 1 && <Opcao ativo={!modeloDaPeca} onClick={() => { setModeloDaPeca(""); recomecar(); }}>Todos os modelos</Opcao>}
                {modelosDaPeca.map((m) => (
                  <Opcao key={m.chave} ativo={modeloDaPeca === m.chave || modelosDaPeca.length === 1} onClick={() => { setModeloDaPeca(m.chave); recomecar(); }}>{m.nome}</Opcao>
                ))}
              </div>
            )}
            {r && r.tambem.length > 0 && <p className="suave pequeno">Mesma peça com outro código, também procurada: {r.tambem.join(", ")}</p>}
            {peca && !r && (
              <div className="hcampo" data-teste="hunter-sugestoes">
                {peca.sugestoes.length > 0 ? <span className="hrotulo">Achei</span> : <span className="suave">Não achei este código nas vistas explodidas nem nas OS.</span>}
                {peca.sugestoes.map((s) => <Opcao key={s.codigo} ativo={false} onClick={() => digitarPeca(s.codigo, true)}>{s.codigo} · {s.nome}</Opcao>)}
              </div>
            )}
          </>
        )}
        {servem.length > 0 && (
          <div className="hcampo" data-teste="hunter-tensao">
            <span className="hrotulo">Tensão</span>
            {TENSOES.filter(([v], i) => i < 2 || servem.some((m) => m.tensao === v)).map(([v, t]) => (
              <Opcao key={v} ativo={tensao === v} qtd={qtdTensao(v)} desligada={!qtdTensao(v) && tensao !== v} teste={v} onClick={() => { setTensao(v); recomecar(); }}>{t}</Opcao>
            ))}
            <Opcao ativo={!tensao} qtd={naSituacao.length} teste="todas" onClick={() => { setTensao(""); recomecar(); }}>Todas</Opcao>
          </div>
        )}
        {servem.length > 0 && (
          <div className="hcampo" data-teste="hunter-situacao">
            <span className="hrotulo">Situação</span>
            <Opcao ativo={!sits.length} qtd={naTensao.length} teste="todas" onClick={() => { setSits([]); recomecar(); }}>Todas</Opcao>
            {situacoes.map((s) => (
              <Opcao key={s.chave} ativo={sits.includes(s.chave)} qtd={qtdSituacao(s.chave)} desligada={!qtdSituacao(s.chave) && !sits.includes(s.chave)} teste={s.chave}
                onClick={() => { setSits(sits.includes(s.chave) ? sits.filter((x) => x !== s.chave) : [...sits, s.chave]); recomecar(); }}>{s.nome}</Opcao>
            ))}
          </div>
        )}
      </section>

      {(servem.length > 0 || r) && (
        <div className="hresultado">
          <section className="cartao" data-teste="hunter-lista">
            <h2 className="htitulo" aria-live="polite">{lista.length} {lista.length === 1 ? "máquina" : "máquinas"} · {alvo}{tensao && ` · ${rotuloTensao(tensao)}`}{sits.length > 0 && ` · ${situacoes.filter((s) => sits.includes(s.chave)).map((s) => s.nome).join(" + ")}`}</h2>
            {modo === "peca" && r && <NaLoja key={r.codigo} codigo={r.codigo} />}
            <p className="suave pequeno">
              {modo === "peca"
                ? <>{verPedidas ? "As já pedidas para troca aparecem marcadas, no fim." : "Só as que têm a peça boa provável (não foi pedida para troca), na ordem das doadoras."}{r?.valor ? ` Último preço: ${reais(r.valor)}.` : ""}</>
                : "Montar equipamento primeiro, sucata e teste por último. Em cada situação, a mais barata de consertar."}
              {semTensao > 0 && ` Mais ${semTensao} sem tensão cadastrada: veja em “Todas”.`}
            </p>
            {servem.length > 0 && lista.length === 0 && <p className="mensagem aviso">Nenhuma máquina nesta situação. Toque em “Todas”.</p>}
            {modo === "peca" && servem.length === 0 && <p className="mensagem aviso">Nenhuma máquina parada na loja tem esta peça boa provável.</p>}
            {lista.slice(0, mostrar).map((m) => (
              <button key={m.os} type="button" className="hlinha" aria-pressed={m.os === osEscolhida} data-os={m.numero} onClick={() => setTocada(m.os)}>
                <span><strong>OS {m.numero}</strong><Local local={m.local} /></span>
                <span>
                  <strong>{m.modelo || "modelo?"}</strong> {m.tensao ? <span className="selo">{m.tensao}</span> : <span className="selo selo-laranja">tensão?</span>}
                  {modo === "peca" && pedidas.has(m.os) && <> <span className="selo selo-laranja">já pedida</span></>}
                  <small>{situacao(m.situacao)}{m.semPadrao && " · nome a conferir"}{m.conferir && ` · na OS está escrito ${m.conferir}`}</small>
                </span>
                <span className="hdir">{dias(m)}</span>
                <span className="hdir">{m.total ? reais(m.total) : "sem valor"}</span>
              </button>
            ))}
            <div className="hmais">
              {lista.length > mostrar && <button type="button" className="secundario" onClick={() => setMostrar(mostrar + POR_VEZ)}>Ver mais {Math.min(POR_VEZ, lista.length - mostrar)} (faltam {lista.length - mostrar})</button>}
              {modo === "peca" && pedidas.size > 0 && (
                <button type="button" className="secundario" data-teste="ver-pedidas" onClick={() => { setVerPedidas(!verPedidas); recomecar(); }}>
                  {verPedidas ? "Esconder" : "Mostrar também"} as {pedidas.size} onde a peça já foi pedida para troca
                </button>
              )}
            </div>
            {modo === "peca" && r && r.reservadas.length > 0 && (
              <p className="suave pequeno" data-teste="reservadas">Reservada na Lista de compra (não sugere mais): {r.reservadas.map((x) => `a da OS ${porOs.get(x.os)?.numero ?? "?"} vai para a OS ${x.para}`).join("; ")}.</p>
            )}
            {modo === "peca" && r && r.tiradas.length > 0 && (
              <div className="ja-usadas">
                <p className="suave pequeno">Já tirada (não sugere mais):</p>
                {r.tiradas.map((t) => (
                  <div key={t.os} className="linha-usada" data-os={porOs.get(t.os)?.numero}>
                    OS <strong>{porOs.get(t.os)?.numero}</strong> {t.naoServe && "conferida, não serve "}<BotaoUsei os={t.os} codigo={t.codigo} usada aoMarcar={() => aoMarcar(t.os)} />
                  </div>
                ))}
              </div>
            )}
          </section>

          {escolhida && (
            <section className="cartao" data-teste="hunter-detalhe">
              <h2 className="htitulo">{escolhida.tipo.nome} {escolhida.modelo} {escolhida.tensao}</h2>
              <p className="suave pequeno">{[escolhida.marca, `OS ${escolhida.numero}`, situacao(escolhida.situacao), escolhida.dias == null ? "" : `parada há ${dias(escolhida)}`].filter(Boolean).join(" · ")}</p>
              {modo === "peca" && r && (pedidas.has(escolhida.os)
                ? <p className="selo selo-laranja">Peça já pedida para troca nesta OS</p>
                : <BotaoUsei os={escolhida.os} codigo={r.codigo} usada={false} aoMarcar={() => aoMarcar(escolhida.os)} />)}
              {escolhida.semPadrao && <p className="suave pequeno">Nome lido da OS, ainda não conferido em <NomePadrao gestor={gestor} />.</p>}
              {escolhida.conferir && <p className="suave pequeno">Na OS está escrito <strong>{escolhida.conferir}</strong>: confira em <NomePadrao gestor={gestor} />.</p>}
              <Localizacao os={escolhida.os} local={escolhida.local} />
              <p><Link href={linkPlano(escolhida.os)} className={modo === "peca" ? "" : "botao"} data-teste="montar">Montar esta máquina</Link></p>
              {det === undefined && <p className="suave pequeno" role="status">Lendo as peças…</p>}
              {det === null && <p className="suave pequeno">Não consegui ler as peças desta OS.</p>}
              {det && (
                <>
                  <h3>Pedidas para troca (ruins prováveis)</h3>
                  {det.pedidas.length ? <ul>{det.pedidas.map((x, i) => <li key={i}><strong className="hcod">{x.codigo}</strong> {x.nome}</li>)}</ul> : <p className="suave pequeno">Nenhuma peça orçada.</p>}
                  {det.boas.length > 0 && <><h3>Boas prováveis (as mais trocadas neste modelo)</h3><ul>{det.boas.map((x) => <li key={x.codigo}><strong className="hcod">{x.codigo}</strong> {x.nome}</li>)}</ul></>}
                  {det.tiradas.length > 0 && <p className="suave pequeno">Já tiradas desta máquina: {det.tiradas.join(", ")}</p>}
                </>
              )}
            </section>
          )}
        </div>
      )}
      </>}
    </>
  );
}

/** Antes de desmontar outra máquina: a peça está na loja, livre ou na sacola de alguma OS? (gestor, 26/12) */
function NaLoja({ codigo }: { codigo: string }) {
  const [saldo, setSaldo] = useState<number | null | undefined>(undefined);
  const [erro, setErro] = useState("");
  useEffect(() => {
    let vivo = true;
    void saldosNoBling([codigo]).catch(() => ({ erro: "Não consegui ler o Bling agora.", saldos: undefined })).then((x) => {
      if (!vivo) return;
      if (x.erro) setErro(x.erro); else setSaldo(x.saldos?.[chaveCodigo(codigo)]?.saldo ?? null);
    });
    return () => { vivo = false; };
  }, [codigo]);
  return <p data-teste="hunter-na-loja">{erro ? `Estoque da loja: ${erro}` : saldo === undefined ? "Lendo o estoque da loja…" : <EstoqueLivre codigo={codigo} saldo={saldo} rotulo="Na loja:" vazio="sem cadastro no Bling" />} <PecaInventariada codigo={codigo} /></p>;
}
