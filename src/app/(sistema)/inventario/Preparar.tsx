"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { GRUPOS, nomeGrupo, SEM_LOCAL, textoQtd, type Painel } from "@/lib/inventario";
import { Janela } from "../pcp/ui";
import { dataHora, ler, mandar, mandarSeguro, SEM_REDE, type Resposta } from "./ajuda";
import { Sacolas } from "./Sacolas";
import type { Avisar } from "./Inventario";

type Dados = {
  validar: { duvidosos: { id: number; sku: string; nome: string; bling: number | null }[]; semCadastro: { sku: string; nome: string }[]; gav: { sku: string; original: string; local: string }[]; semSaldo: number; negativos: number; repetidos: { skus: string; n: number }[] } | null;
  pessoas: { id: string; nome: string; perfil: string; pode: boolean }[]; sessoes: { id: number; nome: string; ensaio: boolean; status: string; criado_em: string }[];
};
const STATUS: Record<string, string> = { preparando: "em preparação", aberta: "aberto", concluida: "encerrado", cancelada: "cancelado" };

export function Preparar({ painel, avisar, atualizar, abriu }: { painel: Painel | null; avisar: Avisar; atualizar: (id?: number) => Promise<void>; abriu: () => void }) {
  const s = painel?.sessao ?? null, vivo = s?.status === "preparando" || s?.status === "aberta";
  const [d, setD] = useState<Dados | null>(null), [ocupado, setOcupado] = useState(false), [lendo, setLendo] = useState<string | null>(null);
  const [nome, setNome] = useState(""), [ensaio, setEnsaio] = useState(true), [novo, setNovo] = useState({ grupo: "OUTRAS", l: "" }), [junta, setJunta] = useState({ de: "", para: "" });
  const [confirma, setConfirma] = useState<"aberta" | "concluida" | "cancelada" | null>(null);
  const parar = useRef(false);
  const id = s?.id;
  const carregar = useCallback(async () => { try { setD(await ler<Dados>({ ver: "ajustes", sessao: id })); } catch (e) { avisar(e instanceof Error ? e.message : SEM_REDE, true); } }, [id, avisar]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- leitura ao abrir
  useEffect(() => { void carregar(); return () => { parar.current = true; }; }, [carregar]);

  const fazer = async (corpo: Record<string, unknown>, ok: string, depois?: (r: Resposta) => Promise<void> | void) => {
    setOcupado(true);
    try {
      const r = "op" in corpo ? await mandarSeguro(corpo) : await mandar(corpo);
      if (r.erro) avisar(r.erro, true); else { avisar(ok); await depois?.(r); await atualizar(r.id && corpo.acao === "criar" ? r.id : undefined); await carregar(); }
    } catch { avisar(SEM_REDE, true); } finally { setOcupado(false); }
  };
  const lerBling = async (sessao: number, antigos: boolean, soMontar = false) => {
    parar.current = false; setLendo("Começando…");
    try {
      let pagina: number | null = soMontar ? null : 1, falhas = 0;
      while (!parar.current) {
        let r: Resposta;
        try { r = await mandar({ acao: "base", sessao, pagina, antigos }, 120_000); if (r.erro) throw new Error(r.erro); falhas = 0; }
        catch (e) { if (++falhas < 3) { await new Promise((x) => setTimeout(x, 3000 * falhas)); continue; } throw e; }
        pagina = r.pagina ?? null; setLendo(r.texto ?? "");
        if (r.fim) { avisar("Base do inventário pronta. Confira os avisos e abra a contagem."); break; }
      }
      await atualizar(sessao); await carregar();
    } catch (e) { avisar(e instanceof Error && e.name !== "TimeoutError" ? e.message : SEM_REDE, true); } finally { setLendo(null); }
  };
  const posicoes = painel?.posicoes ?? [], v = d?.validar;

  return (
    <>
      {!vivo && (
        <section className="of-cx k"><h2>Novo inventário</h2>
          <form className="inv-form" onSubmit={(e) => { e.preventDefault(); void fazer({ acao: "criar", nome, ensaio }, "Inventário criado. Agora leia o Bling."); }}>
            <label>Nome<input value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Inventário geral" required maxLength={80} data-teste="prep-nome" /></label>
            <label className="inv-caixa"><input type="checkbox" checked={ensaio} onChange={(e) => setEnsaio(e.target.checked)} data-teste="prep-ensaio" /> É um ensaio, para treinar a equipe</label>
            <button className="of-b p" disabled={ocupado} data-teste="prep-criar">Criar</button>
          </form>
        </section>
      )}
      {s?.status === "preparando" && (
        <section className="of-cx k"><h2>1. Ler a base no Bling</h2>
          <p>Lê os produtos ativos, o saldo físico e as sacolas de agora. Só leitura: nada muda no Bling nem no BSHFlow. Leva alguns minutos; deixe esta página aberta.</p>
          <p className="of-s">{s.base ? `Saldos lidos em ${dataHora(s.base)}. Leia de novo perto da hora de começar.` : "Ainda não lida."}</p>
          {lendo != null ? <p className="of-o" role="status" data-teste="prep-lendo">{lendo} <button type="button" className="of-ln" onClick={() => { parar.current = true; }}>Parar</button></p> : (
            <div className="of-acoes">
              <button type="button" className="of-b p" disabled={ocupado} onClick={() => void (s.base ? mandar({ acao: "recomecar", sessao: s.id }).then((r) => (r.erro ? avisar(r.erro, true) : lerBling(s.id, false))).catch(() => avisar(SEM_REDE, true)) : lerBling(s.id, false))} data-teste="prep-ler">{s.base ? "Ler tudo de novo" : "Ler o Bling"}</button>
              {s.base && <button type="button" className="of-b" onClick={() => void lerBling(s.id, true, true)}>Reler também as localizações (demora perto de 1 hora)</button>}
            </div>)}
        </section>
      )}
      {vivo && s?.base && v && (
        <section className="of-cx" data-teste="prep-validar"><h2>{s.status === "preparando" ? "2. Conferir" : "Conferir"}</h2>
          <p>{painel!.skus.toLocaleString("pt-BR")} produtos em {posicoes.length} posições. {painel!.semLocal.toLocaleString("pt-BR")} sem localização, {painel!.servicos.toLocaleString("pt-BR")} serviços de fora{v.negativos ? `, ${v.negativos} com saldo negativo` : ""}{v.semSaldo ? `, ${v.semSaldo} sem saldo informado pelo Bling` : ""}.</p>
          {v.duvidosos.length > 0 && <><h3>Classificar ({v.duvidosos.length}). Precisa estar resolvido para encerrar.</h3><ul className="of-lista" data-teste="prep-duvidosos">{v.duvidosos.map((x) => <li key={x.id}><span><b>{x.sku || "sem código"}</b> {x.nome}<small>Bling {textoQtd(x.bling)}</small></span><span className="of-acoes"><button type="button" className="of-b" disabled={ocupado} onClick={() => void fazer({ acao: "classificar", produto: x.id, inventariar: true }, "Fica no inventário.")}>É mercadoria</button><button type="button" className="of-b" disabled={ocupado} onClick={() => void fazer({ acao: "classificar", produto: x.id, inventariar: false }, "Saiu do inventário.")}>Não é</button></span></li>)}</ul></>}
          {v.gav.length > 0 && <details data-teste="prep-gav"><summary>{v.gav.length} produtos ainda com GAV no Bling. Aqui contam como LOC</summary><p>{v.gav.map((x) => `${x.sku} (${x.original} → ${x.local})`).join(", ")}</p></details>}
          {v.repetidos.length > 0 && <details><summary>{v.repetidos.length} códigos repetidos no Bling</summary><p>{v.repetidos.map((x) => x.skus).join("; ")}</p></details>}
          {v.semCadastro.length > 0 && <details><summary>{v.semCadastro.length} peças de sacola sem cadastro no Bling</summary><p>{v.semCadastro.map((x) => `${x.sku} ${x.nome}`).join("; ")}</p></details>}
        </section>
      )}
      {vivo && s?.base && (
        <section className="of-cx"><h2>{s.status === "preparando" ? "3. Mapa das posições" : "Mapa das posições"}</h2>
          <form className="of-acoes" onSubmit={(e) => { e.preventDefault(); void fazer({ acao: "posicao", op: 1, sessao: s.id, grupo: novo.grupo, localizacao: novo.l }, "Posição criada.", () => setNovo((x) => ({ ...x, l: "" }))); }}>
            <label>Criar posição que falta <select value={novo.grupo} onChange={(e) => setNovo({ ...novo, grupo: e.target.value })} aria-label="Grupo da posição nova">{GRUPOS.filter((g) => g !== "SACOLAS" && g !== SEM_LOCAL).map((g) => <option key={g} value={g}>{nomeGrupo(g)}</option>)}</select></label>
            <input value={novo.l} onChange={(e) => setNovo({ ...novo, l: e.target.value })} placeholder="Nome da posição" aria-label="Nome da posição nova" required maxLength={60} data-teste="prep-posicao" /><button className="of-b" disabled={ocupado}>Criar</button>
          </form>
          {s.status === "preparando" && <form className="of-acoes" onSubmit={(e) => { e.preventDefault(); void fazer({ acao: "juntar", sessao: s.id, pos: Number(junta.de), destino: Number(junta.para) }, "Posições juntadas. O endereço original continua guardado.", () => setJunta({ de: "", para: "" })); }}>
            <label>São o mesmo lugar: <select value={junta.de} onChange={(e) => setJunta({ ...junta, de: e.target.value })} required aria-label="Endereço que some" data-teste="prep-junta-de"><option value="">escolha</option>{posicoes.filter((p) => p.g === "OUTRAS" || p.g === "LOJA" || p.g === "OFICINA").filter((p) => p.t === "posicao").map((p) => <option key={p.id} value={p.id}>{p.l} ({p.n})</option>)}</select></label>
            <label>e <select value={junta.para} onChange={(e) => setJunta({ ...junta, para: e.target.value })} required aria-label="Endereço que fica" data-teste="prep-junta-para"><option value="">escolha</option>{posicoes.filter((p) => p.t !== "sacola" && String(p.id) !== junta.de).map((p) => <option key={p.id} value={p.id}>{p.l}</option>)}</select></label><button className="of-b" disabled={ocupado}>Juntar</button>
            <span className="of-s">Ler o Bling de novo desfaz as junções.</span></form>}
        </section>
      )}
      {s?.status === "aberta" && <Sacolas sessao={s.id} avisar={avisar} atualizar={atualizar} />}
      {vivo && s && (
        <section className="of-cx"><h2>{s.status === "preparando" ? "4. Abrir a contagem" : "Encerrar"}</h2>
          <p>{s.status === "preparando" ? "Depois de aberta, a base não muda mais." : "Só encerra com todas as posições concluídas e a classificação resolvida."}</p>
          <div className="of-acoes">{s.status === "preparando" ? <button type="button" className="of-b ok" disabled={ocupado || !s.base || lendo != null} onClick={() => setConfirma("aberta")} data-teste="prep-abrir">Abrir a contagem</button> : <button type="button" className="of-b ok" disabled={ocupado} onClick={() => setConfirma("concluida")} data-teste="prep-encerrar">Encerrar o inventário</button>}
            <button type="button" className="of-b v" disabled={ocupado} onClick={() => setConfirma("cancelada")} data-teste="prep-cancelar">Cancelar este inventário</button></div>
        </section>
      )}
      <section className="of-cx"><h2>Quem pode contar</h2><p className="of-s">O gestor sempre pode. As outras pessoas só depois de liberadas aqui.</p>
        {d ? <ul className="inv-pessoas" data-teste="prep-pessoas">{d.pessoas.map((p) => <li key={p.id}><label className="inv-caixa"><input type="checkbox" checked={p.pode} disabled={ocupado || p.perfil === "gestor"} onChange={(e) => void fazer({ acao: "acesso", pessoa: p.id, liberar: e.target.checked }, e.target.checked ? `${p.nome} pode contar.` : `${p.nome} não pode mais contar.`)} /> {p.nome}{p.perfil === "gestor" && <small>gestor</small>}</label></li>)}</ul> : <p className="of-s">Lendo…</p>}
      </section>
      {d && d.sessoes.length > 0 && <section className="of-cx"><h2>Inventários</h2><ul className="of-lista">{d.sessoes.map((x) => <li key={x.id}><span><b>{x.nome}</b>{x.ensaio && " (ensaio)"}<small>{STATUS[x.status]}, criado em {dataHora(x.criado_em)}</small></span>{x.id !== s?.id && x.status !== "cancelada" && <a className="of-b" href={`/inventario?s=${x.id}`}>Ver</a>}</li>)}</ul></section>}
      {confirma && s && (
        <Janela titulo={confirma === "aberta" ? "Abrir a contagem?" : confirma === "concluida" ? "Encerrar o inventário?" : "Cancelar o inventário?"} fechar={() => setConfirma(null)}>
          <p>{confirma === "aberta" ? `Saldos do Bling lidos em ${dataHora(s.base)}. ${s.ensaio ? "É um ensaio." : "Este é o inventário oficial."}` : confirma === "concluida" ? "Depois disso ninguém muda mais as contagens. Nada é ajustado no Bling." : "As contagens ficam guardadas, mas este inventário não volta a abrir."}</p>
          <div className="of-acoes"><button type="button" className={`of-b ${confirma === "cancelada" ? "v" : "ok"}`} disabled={ocupado} onClick={() => { const c = confirma; setConfirma(null); void fazer({ acao: "status", sessao: s.id, status: c }, c === "aberta" ? "Contagem aberta." : c === "concluida" ? "Inventário encerrado." : "Inventário cancelado.", () => { if (c === "aberta") abriu(); }); }} data-teste="prep-confirmar">Confirmar</button><button type="button" className="of-b" onClick={() => setConfirma(null)}>Voltar</button></div>
        </Janela>
      )}
    </>
  );
}
