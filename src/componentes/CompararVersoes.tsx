"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { chaveModelo, type PecaComparada, type VersaoResumo } from "@/lib/biblioteca";
import { compararBiblioteca, listarVersoesBiblioteca, type ResultadoComparacao } from "@/app/(sistema)/biblioteca/acoes";

const rotulo = (v: VersaoResumo) => `${v.modelo} ${v.tensao.replace(/V$/, " V")} (${v.codigo_formatado || v.codigo_produto})`;
const pos = (p: PecaComparada) => p.posicoes.join(", ");

/**
 * Comparar esta versão com outra (gestor, 15/12): o sistema cruza os códigos
 * das duas listas, sem IA e sem preço. Fica embaixo do desenho.
 */
export default function CompararVersoes({ versao }: { versao: VersaoResumo }) {
  const [versoes, setVersoes] = useState<VersaoResumo[] | null>(null);
  const [outra, setOutra] = useState("");
  const [resultado, setResultado] = useState<ResultadoComparacao | null>(null);
  const [comparando, iniciar] = useTransition();

  useEffect(() => {
    let vivo = true;
    listarVersoesBiblioteca().then((v) => { if (vivo) setVersoes(v); }).catch(() => { if (vivo) setVersoes([]); });
    return () => { vivo = false; };
  }, []);

  // Mesmo modelo (outra tensão/versão) primeiro; depois o resto em ordem.
  const opcoes = useMemo(() => {
    const chave = chaveModelo(versao.modelo);
    const lista = (versoes ?? []).filter((v) => v.id !== versao.id);
    const mesmo = lista.filter((v) => chaveModelo(v.modelo) === chave || v.apelidos.some((a) => versao.apelidos.includes(a)));
    return { mesmo, outros: lista.filter((v) => !mesmo.includes(v)) };
  }, [versoes, versao]);

  const comparar = (id: string) => {
    setOutra(id);
    setResultado(null);
    if (!id) return;
    iniciar(async () => setResultado(await compararBiblioteca(versao.id, id)));
  };

  return (
    <div className="biblio-comparar" data-teste="comparar-versoes">
      <label className="biblio-comparar-escolha">
        <strong>⇄ Comparar com</strong>
        <select value={outra} onChange={(e) => comparar(e.target.value)} disabled={!versoes} aria-label="Comparar com outra máquina">
          <option value="">{versoes ? "escolha outra máquina ou versão…" : "carregando…"}</option>
          {opcoes.mesmo.length > 0 && (
            <optgroup label="Mesmo modelo">
              {opcoes.mesmo.map((v) => <option key={v.id} value={v.id}>{rotulo(v)}</option>)}
            </optgroup>
          )}
          <optgroup label="Outras máquinas">
            {opcoes.outros.map((v) => <option key={v.id} value={v.id}>{rotulo(v)}</option>)}
          </optgroup>
        </select>
      </label>
      {comparando && <p className="pequeno suave">Comparando…</p>}
      {resultado && "erro" in resultado && <p className="mensagem aviso pequeno">{resultado.erro}</p>}
      {resultado && "comparacao" in resultado && <Quadro r={resultado} />}
    </div>
  );
}

function Quadro({ r }: { r: Extract<ResultadoComparacao, { comparacao: unknown }> }) {
  const { iguais, mudam, soA, soB } = r.comparacao;
  const nomeA = `${r.a.modelo} ${r.a.tensao}`;
  const nomeB = `${r.b.modelo} ${r.b.tensao}`;
  return (
    <div className="biblio-comparacao">
      <p className="pequeno">
        <strong>{iguais.length}</strong> iguais · <strong>{mudam.length}</strong> mudam de código ·{" "}
        <strong>{soA.length}</strong> só na {nomeA} · <strong>{soB.length}</strong> só na {nomeB}
      </p>
      <details open={mudam.length > 0} data-teste="comparar-mudam">
        <summary>Mesma peça, código diferente ({mudam.length})</summary>
        <table>
          <thead><tr><th>Peça</th><th>{nomeA}</th><th>{nomeB}</th></tr></thead>
          <tbody>
            {mudam.map((m) => (
              <tr key={`${m.a.codigo}-${m.b.codigo}`}>
                <td>{m.nome}</td>
                <td className="nowrap">{m.a.codigoFormatado}<span className="suave pequeno"> · pos. {pos(m.a)}</span></td>
                <td className="nowrap">{m.b.codigoFormatado}<span className="suave pequeno"> · pos. {pos(m.b)}</span></td>
              </tr>
            ))}
            {mudam.length === 0 && <tr><td colSpan={3} className="suave">Nenhuma.</td></tr>}
          </tbody>
        </table>
      </details>
      <ListaSo titulo={`Só na ${nomeA}`} pecas={soA} teste="comparar-so-a" />
      <ListaSo titulo={`Só na ${nomeB}`} pecas={soB} teste="comparar-so-b" />
      <details data-teste="comparar-iguais">
        <summary>Peças iguais nas duas ({iguais.length})</summary>
        <table>
          <thead><tr><th>Código</th><th>Peça</th><th>Pos. {nomeA}</th><th>Pos. {nomeB}</th></tr></thead>
          <tbody>
            {iguais.map((x) => (
              <tr key={x.a.codigo}>
                <td className="nowrap">{x.a.codigoFormatado}</td>
                <td>{x.a.nome}</td>
                <td>{pos(x.a)}</td>
                <td>{pos(x.b)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
      <p className="pequeno suave">Comparação pelos códigos da Bosch (quando há código novo, vale o novo). &quot;Mudam&quot; = mesmo nome de peça com código diferente.</p>
    </div>
  );
}

function ListaSo({ titulo, pecas, teste }: { titulo: string; pecas: PecaComparada[]; teste: string }) {
  return (
    <details data-teste={teste}>
      <summary>{titulo} ({pecas.length})</summary>
      <table>
        <thead><tr><th>Pos.</th><th>Código</th><th>Peça</th></tr></thead>
        <tbody>
          {pecas.map((p) => (
            <tr key={p.codigo}><td>{pos(p)}</td><td className="nowrap">{p.codigoFormatado}</td><td>{p.nome}</td></tr>
          ))}
          {pecas.length === 0 && <tr><td colSpan={3} className="suave">Nenhuma.</td></tr>}
        </tbody>
      </table>
    </details>
  );
}
