"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { nomePadrao, SITUACOES_NA_LOJA, type Confianca } from "@/lib/padronizacao";
import type { LinhaPadrao } from "./dados";
import { aplicarPadroes } from "./acoes";
import { MARCAS_PRINCIPAIS } from "@/lib/formatos";
import { CORRIGIDO_PELO_GESTOR } from "@/lib/modelo-da-os";

type Valor = { funcao: string; modelo: string; tensao: string; marca: string };
type Filtro = "pendentes" | "modelo" | Confianca | "aplicadas" | "todas";

const FILTROS: { chave: Filtro; rotulo: string }[] = [
  { chave: "pendentes", rotulo: "A conferir" },
  { chave: "modelo", rotulo: "Modelo diferente do escrito na OS" },
  { chave: "alta", rotulo: "Certeza alta" },
  { chave: "media", rotulo: "Pelo código" },
  { chave: "baixa", rotulo: "Lido do texto" },
  { chave: "nenhuma", rotulo: "Sem modelo" },
  { chave: "aplicadas", rotulo: "Já aplicadas" },
  { chave: "todas", rotulo: "Todas" },
];
const SELO: Record<Confianca, { rotulo: string; classe: string }> = {
  alta: { rotulo: "alta", classe: "s-aprov" },
  media: { rotulo: "código", classe: "s-aberto" },
  baixa: { rotulo: "conferir", classe: "s-aberto" },
  nenhuma: { rotulo: "sem modelo", classe: "s-recus" },
};
const TENSOES = [
  { valor: "127V", rotulo: "127" },
  { valor: "220V", rotulo: "220" },
  { valor: "bateria", rotulo: "Bat." },
  { valor: "bivolt", rotulo: "Biv." },
];
const nomeSituacao = (p: number) => SITUACOES_NA_LOJA.find((s) => s.prioridade === p)?.rotulo ?? "";

const pelaOs = (l: LinhaPadrao) => ({ funcao: l.acerto!.funcao, modelo: l.acerto!.modelo, marca: l.acerto!.marca });

export default function Padronizar({ linhas }: { linhas: LinhaPadrao[] }) {
  const router = useRouter();
  const [editado, setEditado] = useState<Record<number, Valor>>({});
  const [filtro, setFiltro] = useState<Filtro>("pendentes");
  const [situacao, setSituacao] = useState<number | null>(null);
  const [msg, setMsg] = useState<{ ok?: string; erro?: string }>({});
  const [enviando, iniciar] = useTransition();

  const valor = (l: LinhaPadrao): Valor => editado[l.os] ?? (l.aplicado && l.acerto ? { ...l.aplicado, ...pelaOs(l) } : l.aplicado) ?? { funcao: l.sugestao.funcao, modelo: l.sugestao.modelo, tensao: l.sugestao.tensao, marca: l.sugestao.marca };
  const mudar = (l: LinhaPadrao, campo: keyof Valor, v: string) => setEditado((e) => ({ ...e, [l.os]: { ...valor(l), [campo]: v } }));

  const passa = (l: LinhaPadrao, f: Filtro) =>
    f === "todas" ? true : f === "modelo" ? Boolean(l.acerto) : f === "aplicadas" ? Boolean(l.aplicado) : f === "pendentes" ? !l.aplicado : !l.aplicado && l.sugestao.confianca === f;
  const contagem = useMemo(() => Object.fromEntries(FILTROS.map((f) => [f.chave, linhas.filter((l) => passa(l, f.chave)).length])), [linhas]);
  const visiveis = linhas.filter((l) => passa(l, filtro) && (situacao == null || l.prioridade === situacao));
  const prontas = visiveis.filter((l) => valor(l).funcao.trim() && valor(l).modelo.trim());

  function aplicar() {
    setMsg({});
    iniciar(async () => {
      const r = await aplicarPadroes(prontas.map((l) => ({
        os: l.os, ...valor(l), servico: editado[l.os] || l.aplicado ? null : l.sugestao.servicoId,
        origem: editado[l.os] || l.acerto ? CORRIGIDO_PELO_GESTOR : l.aplicado ? l.aplicado.origem : l.sugestao.origem,
      })));
      setMsg(r);
      if (r.ok) { setEditado({}); router.refresh(); }
    });
  }

  return (
    <div className="cartao padronizar" data-teste="padronizar">
      <div className="opcoes" role="group" aria-label="Filtro">
        {FILTROS.map((f) => (
          <label key={f.chave}>
            <input type="radio" name="filtro" checked={filtro === f.chave} onChange={() => setFiltro(f.chave)} /> {f.rotulo} ({contagem[f.chave]})
          </label>
        ))}
      </div>
      <div className="opcoes" role="group" aria-label="Situação">
        <label><input type="radio" name="situacao" checked={situacao == null} onChange={() => setSituacao(null)} /> Todas as situações</label>
        {SITUACOES_NA_LOJA.map((s) => (
          <label key={s.prioridade}>
            <input type="radio" name="situacao" checked={situacao === s.prioridade} onChange={() => setSituacao(s.prioridade)} /> {s.rotulo} ({linhas.filter((l) => l.prioridade === s.prioridade).length})
          </label>
        ))}
      </div>

      <div className="barra-aplicar">
        <button type="button" onClick={aplicar} disabled={enviando || prontas.length === 0} data-teste="aplicar-todas">
          {enviando ? "Aplicando…" : `Aplicar ${prontas.length} de uma vez`}
        </button>
        <span className="suave pequeno">
          Aplica as {prontas.length} da lista abaixo que têm função e modelo{visiveis.length > prontas.length ? `; ${visiveis.length - prontas.length} sem função ou modelo ficam para depois (complete na linha)` : ""}.
        </span>
        {msg.ok && <span className="mensagem ok pequeno" role="status">{msg.ok}</span>}
        {msg.erro && <span className="mensagem erro pequeno" role="alert">{msg.erro}</span>}
      </div>

      {visiveis.length === 0 ? (
        <p className="suave">Nada nesta lista.</p>
      ) : (
        <table className="tabela-padrao">
          <thead>
            <tr><th>OS</th><th>Escrito na OS</th><th>Função</th><th>Modelo</th><th>Tensão</th><th>Marca</th><th>Nome padrão</th></tr>
          </thead>
          <tbody>
            {visiveis.map((l) => {
              const v = valor(l);
              const selo = SELO[l.sugestao.confianca];
              return (
                <tr key={l.os} data-os={l.numero}>
                  <td>
                    <strong>{l.numero}</strong>
                    <div className="suave pequeno">{nomeSituacao(l.prioridade)}</div>
                  </td>
                  <td className="texto-os" title={l.sugestao.origem}>
                    {l.texto || <span className="suave">(vazio)</span>}
                    <div>
                      {l.aplicado ? <span className="selo s-final">aplicado</span> : <span className={`selo ${selo.classe}`}>{selo.rotulo}</span>}
                      {l.acerto && l.aplicado && (
                        <span className="opcoes mini" data-teste="acerto">
                          <span className={`selo ${l.acerto.certo ? "s-aprov" : "s-aberto"}`}>{l.acerto.certo ? "quase certo" : "só provável"}</span>
                          <label><input type="radio" name={`acerto-${l.os}`} checked={!editado[l.os] || editado[l.os].modelo === l.acerto.modelo} onChange={() => setEditado((e) => ({ ...e, [l.os]: { ...l.aplicado!, ...pelaOs(l) } }))} /> da OS: {l.acerto.modelo || "sem modelo"}</label>
                          <label><input type="radio" name={`acerto-${l.os}`} checked={editado[l.os]?.modelo === l.aplicado.modelo} onChange={() => setEditado((e) => ({ ...e, [l.os]: { funcao: l.aplicado!.funcao, modelo: l.aplicado!.modelo, tensao: l.aplicado!.tensao, marca: l.aplicado!.marca } }))} /> gravado: {l.aplicado.modelo}</label>
                        </span>
                      )}
                      {editado[l.os] && <span className="selo s-aberto">corrigido</span>}
                    </div>
                  </td>
                  <td><input aria-label="Função" value={v.funcao} onChange={(e) => mudar(l, "funcao", e.target.value)} maxLength={80} /></td>
                  <td><input aria-label="Modelo" value={v.modelo} onChange={(e) => mudar(l, "modelo", e.target.value.toUpperCase())} maxLength={80} /></td>
                  <td>
                    <div className="opcoes mini">
                      {TENSOES.map((t) => (
                        <label key={t.valor}>
                          <input type="radio" name={`tensao-${l.os}`} value={t.valor} checked={v.tensao === t.valor}
                            onChange={() => mudar(l, "tensao", t.valor)} onClick={() => v.tensao === t.valor && mudar(l, "tensao", "")} /> {t.rotulo}
                        </label>
                      ))}
                    </div>
                  </td>
                  <td>
                    <div className="opcoes mini">
                      {MARCAS_PRINCIPAIS.map((m) => (
                        <label key={m}>
                          <input type="radio" name={`marca-${l.os}`} value={m} checked={v.marca === m}
                            onChange={() => mudar(l, "marca", m)} onClick={() => v.marca === m && mudar(l, "marca", "")} /> {m}
                        </label>
                      ))}
                      {v.marca && !MARCAS_PRINCIPAIS.includes(v.marca) && <span className="pequeno">{v.marca}</span>}
                    </div>
                  </td>
                  <td className="nome-padrao">{nomePadrao(v) || <span className="suave">—</span>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </div>
  );
}
