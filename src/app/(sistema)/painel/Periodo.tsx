"use client";

import { useEffect, useRef, useState } from "react";

// Filtro pela data de ENTRADA da OS, no estilo do seletor de período do Bling
// (gestor, 13/12/2026): um botão 📅 abre o calendário do mês com os atalhos ao lado.
// Atalhos relativos (Hoje, Este mês...) vão como "per" (a visão salva continua valendo
// nos dias seguintes); um dia, um mês escolhido ou um período customizado vão como de/até.

type Modo = "" | "hoje" | "semana" | "semana_ant" | "mes" | "mes_ant" | "mes_sel" | "custom" | "dia";
const ATALHOS: { modo: Modo; rotulo: string }[] = [
  { modo: "hoje", rotulo: "Hoje" },
  { modo: "semana", rotulo: "Esta semana" },
  { modo: "semana_ant", rotulo: "Semana passada" },
  { modo: "mes", rotulo: "Este mês" },
  { modo: "mes_ant", rotulo: "Mês passado" },
  { modo: "mes_sel", rotulo: "Selecionar mês" },
  { modo: "custom", rotulo: "Período customizado" },
];
const MESES = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];
const SEMANA = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sab"];

const somar = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const diaSemana = (d: string) => new Date(`${d}T12:00:00Z`).getUTCDay();
const ultimoDia = (mes: string) => somar(`${proximoMes(mes)}-01`, -1);
function proximoMes(mes: string, n = 1) {
  const [a, m] = mes.split("-").map(Number);
  const t = a * 12 + (m - 1) + n;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, "0")}`;
}
function noMeio(quadro: HTMLDivElement | null) {
  if (!quadro) return;
  // Não passa da borda direita da tela.
  const sobra = quadro.getBoundingClientRect().right + 12 - document.documentElement.clientWidth;
  if (sobra > 0) quadro.style.marginLeft = `${-sobra}px`;
  quadro.scrollIntoView({ block: "center", inline: "nearest" });
}
const br = (d: string) => d.split("-").reverse().join("/");

/** Período de cada atalho (semana de domingo a sábado, como no Bling). */
function periodoDoAtalho(modo: string, hoje: string): { de: string; ate: string } | null {
  switch (modo) {
    case "hoje": return { de: hoje, ate: hoje };
    case "semana": { const de = somar(hoje, -diaSemana(hoje)); return { de, ate: somar(de, 6) }; }
    case "semana_ant": { const de = somar(hoje, -diaSemana(hoje) - 7); return { de, ate: somar(de, 6) }; }
    case "mes": return { de: `${hoje.slice(0, 7)}-01`, ate: ultimoDia(hoje.slice(0, 7)) };
    case "mes_ant": { const m = proximoMes(hoje.slice(0, 7), -1); return { de: `${m}-01`, ate: ultimoDia(m) }; }
    default: return null;
  }
}

export type PeriodoEscolhido = { per: string; de: string; ate: string };
export default function PeriodoEntrada({ per, de, ate, hoje, rotulo, onFiltrar }: PeriodoEscolhido & { hoje: string; rotulo: string; onFiltrar: (p: PeriodoEscolhido) => void }) {
  const [aberto, setAberto] = useState(false);
  const caixa = useRef<HTMLSpanElement>(null);
  const inicial = (): { modo: Modo; de: string; ate: string } => {
    if (per) { const r = periodoDoAtalho(per, hoje); if (r) return { modo: per as Modo, ...r }; }
    if (de) return { modo: de === ate || !ate ? "dia" : "custom", de, ate: ate || de };
    return { modo: "", de: "", ate: "" };
  };
  const [sel, setSel] = useState(inicial);
  const [mes, setMes] = useState((sel.de || hoje).slice(0, 7));
  // Período customizado: qual campo (De ou Até) o próximo clique no calendário preenche.
  const [alvo, setAlvo] = useState<"de" | "ate">("de");

  useEffect(() => {
    if (!aberto) return;
    const fora = (e: MouseEvent) => { if (caixa.current && !caixa.current.contains(e.target as Node)) setAberto(false); };
    const tecla = (e: KeyboardEvent) => { if (e.key === "Escape") setAberto(false); };
    document.addEventListener("mousedown", fora);
    window.addEventListener("keydown", tecla);
    return () => { document.removeEventListener("mousedown", fora); window.removeEventListener("keydown", tecla); };
  }, [aberto]);

  const abrir = () => {
    const s = inicial();
    setSel(s);
    setMes((s.de || hoje).slice(0, 7));
    setAlvo("de");
    setAberto((a) => !a);
  };
  const atalho = (modo: Modo) => {
    setAlvo("de");
    if (modo === "custom") { setSel({ modo, de: "", ate: "" }); return; }
    if (modo === "mes_sel") { setSel({ modo, de: `${mes}-01`, ate: ultimoDia(mes) }); return; }
    const r = periodoDoAtalho(modo, hoje)!;
    setSel({ modo, ...r });
    setMes(r.de.slice(0, 7));
  };
  const clicarDia = (d: string) => {
    if (sel.modo === "custom") {
      if (alvo === "de" || !sel.de) {
        // Novo "De": se passar do "Até", o "Até" é apagado para escolher de novo.
        setSel({ modo: "custom", de: d, ate: sel.ate && sel.ate >= d ? sel.ate : "" });
        setAlvo("ate");
        return;
      }
      setSel(d < sel.de ? { modo: "custom", de: d, ate: sel.de } : { modo: "custom", de: sel.de, ate: d });
      return;
    }
    setSel({ modo: "dia", de: d, ate: d });
  };
  const escolherMes = (m: string) => { setMes(m); setSel({ modo: "mes_sel", de: `${m}-01`, ate: ultimoDia(m) }); };

  const filtrar = () => {
    const relativo = ["hoje", "semana", "semana_ant", "mes", "mes_ant"].includes(sel.modo);
    setAberto(false);
    onFiltrar(relativo ? { per: sel.modo, de: "", ate: "" } : { per: "", de: sel.de, ate: sel.de ? sel.ate || sel.de : "" });
  };
  const limpar = () => { setSel({ modo: "", de: "", ate: "" }); };
  const limparCampo = (c: "de" | "ate") => {
    setSel((x) => (c === "de" ? { modo: "custom", de: "", ate: "" } : { modo: "custom", de: x.de, ate: "" }));
    setAlvo(c);
  };

  // Dias do mês mostrado (6 linhas, começando no domingo).
  const inicio = somar(`${mes}-01`, -diaSemana(`${mes}-01`));
  const dias = Array.from({ length: 42 }, (_, i) => somar(inicio, i));
  const dentro = (d: string) => Boolean(sel.de && d >= sel.de && d <= (sel.ate || sel.de));
  const ponta = (d: string) => d === sel.de || d === sel.ate;
  const ano = Number(mes.slice(0, 4));

  return (
    <span className="periodo" ref={caixa}>
      <button type="button" className={`secundario botao-periodo${rotulo ? " ativo" : ""}`} onClick={abrir} title="Filtrar pela data de entrada" data-teste="botao-periodo" aria-expanded={aberto}>
        📅 {rotulo || "Período"}
      </button>
      {aberto && (
        // O quadro abre inteiro à vista, mesmo com os filtros no pé da tela.
        <div ref={noMeio} className="periodo-quadro" role="dialog" aria-label="Período da data de entrada" data-teste="quadro-periodo">
          <div className="periodo-titulo">Período <span className="suave pequeno">(data de entrada da OS)</span></div>
          <div className="periodo-corpo">
            <div className="periodo-calendario">
              {sel.modo === "custom" ? (
                <div className="periodo-de-ate" data-teste="periodo-de-ate">
                  {(["de", "ate"] as const).map((c) => (
                    <div key={c} className={`periodo-campo${alvo === c ? " ativo" : ""}`} onClick={() => setAlvo(c)} data-teste={`campo-${c}`}>
                      <span className="suave pequeno">{c === "de" ? "De" : "Até"}</span>
                      <strong>{sel[c] ? br(sel[c]) : alvo === c ? "clique no dia" : "—"}</strong>
                      {sel[c] && (
                        <button type="button" className="limpar-campo" title={`Apagar a data ${c === "de" ? "De" : "Até"}`} aria-label={`Apagar ${c === "de" ? "De" : "Até"}`}
                          onClick={(e) => { e.stopPropagation(); limparCampo(c); }} data-teste={`limpar-${c}`}>✕</button>
                      )}
                    </div>
                  ))}
                  <button type="button" className="botao-link pequeno" onClick={() => limparCampo("de")} data-teste="limpar-periodo">Limpar</button>
                </div>
              ) : (
                <>
                  <span className="suave pequeno">{sel.modo === "mes_sel" ? "Mês" : "Início do período"}</span>
                  <div className="periodo-data" data-teste="periodo-escolhido">
                    {sel.de ? (sel.ate && sel.ate !== sel.de ? `${br(sel.de)} a ${br(sel.ate)}` : br(sel.de)) : "Qualquer data"}
                  </div>
                </>
              )}
              <div className="periodo-mes">
                <button type="button" onClick={() => setMes(sel.modo === "mes_sel" ? `${ano - 1}${mes.slice(4)}` : proximoMes(mes, -1))} aria-label="Anterior">«</button>
                <strong>{sel.modo === "mes_sel" ? ano : `${MESES[Number(mes.slice(5)) - 1]} ${ano}`}</strong>
                <button type="button" onClick={() => setMes(sel.modo === "mes_sel" ? `${ano + 1}${mes.slice(4)}` : proximoMes(mes, 1))} aria-label="Próximo">»</button>
              </div>
              {sel.modo === "mes_sel" ? (
                <div className="periodo-meses">
                  {MESES.map((nome, i) => {
                    const m = `${ano}-${String(i + 1).padStart(2, "0")}`;
                    return (
                      <button type="button" key={m} className={sel.de.startsWith(m) ? "marcado" : ""} onClick={() => escolherMes(m)}>{nome.slice(0, 3)}</button>
                    );
                  })}
                </div>
              ) : (
                <div className="periodo-dias">
                  {SEMANA.map((s) => <span key={s} className="cab">{s}</span>)}
                  {dias.map((d) => (
                    <button
                      type="button"
                      key={d}
                      onClick={() => clicarDia(d)}
                      data-dia={d}
                      className={[d.slice(0, 7) !== mes ? "fora" : "", dentro(d) ? "faixa" : "", ponta(d) ? "marcado" : "", d === hoje ? "hoje" : ""].join(" ").trim()}
                    >
                      {Number(d.slice(8))}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <ul className="periodo-atalhos">
              {ATALHOS.map((a) => (
                <li key={a.modo}>
                  <button type="button" className={sel.modo === a.modo ? "marcado" : ""} onClick={() => atalho(a.modo)} data-teste={`atalho-${a.modo}`}>{a.rotulo}</button>
                </li>
              ))}
              <li><button type="button" className="limpar" onClick={limpar} data-teste="atalho-limpar">Qualquer data</button></li>
            </ul>
          </div>
          <div className="periodo-botoes">
            <button type="button" className="secundario" onClick={() => setAberto(false)}>Cancelar</button>
            <button type="button" onClick={filtrar} disabled={sel.modo === "custom" && !sel.de} data-teste="periodo-filtrar">Filtrar</button>
          </div>
        </div>
      )}
    </span>
  );
}
