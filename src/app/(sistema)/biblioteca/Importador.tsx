"use client";

import { useEffect, useRef, useState } from "react";
import { ORIGEM_BOSCH, TIPO_MENSAGEM_BOSCH, lerDiagramaBosch, type VersaoLida } from "@/lib/biblioteca";
import { gravarVersaoBosch } from "./acoes";

type Recebido = {
  bruto: unknown;
  origemUrl: string;
  imagens: { pagina: number; url: string; arquivo: Blob }[];
  lida: VersaoLida | null;
  erro: string;
  apelidos: string;
  marcado: boolean;
  resultado?: string;
};

const PAGINA_BOSCH = `${ORIGEM_BOSCH}/br/pt/bosch-pt/spareparts`;

/**
 * Recebe as versões copiadas do site da Bosch. O site não deixa outro site
 * ler os dados dele direto; então a página da Bosch é aberta a partir desta
 * tela e o coletor (scripts/coletor-bosch.js), rodando lá, manda os dados para
 * cá. Aqui só se aceita mensagem vinda do endereço da Bosch.
 */
export default function Importador() {
  const [recebidos, setRecebidos] = useState<Recebido[]>([]);
  const [gravando, setGravando] = useState(false);
  const janela = useRef<Window | null>(null);

  useEffect(() => {
    function aoReceber(e: MessageEvent) {
      if (e.origin !== ORIGEM_BOSCH) return;
      const m = e.data as { tipo?: string; itens?: unknown[] } | null;
      if (!m || m.tipo !== TIPO_MENSAGEM_BOSCH || !Array.isArray(m.itens)) return;
      const novos: Recebido[] = m.itens.slice(0, 50).map((bruto) => {
        const it = bruto as { diagrama?: unknown; origemUrl?: string; imagens?: { pagina: number; url: string; arquivo: Blob }[]; apelidos?: string };
        let lida: VersaoLida | null = null;
        let erro = "";
        try {
          lida = lerDiagramaBosch(it.diagrama);
        } catch (x) {
          erro = x instanceof Error ? x.message : "Dados ilegíveis.";
        }
        const imagens = (it.imagens ?? []).filter((i) => i && i.arquivo instanceof Blob);
        return {
          bruto: it.diagrama,
          origemUrl: String(it.origemUrl ?? ""),
          imagens,
          lida,
          erro,
          apelidos: String(it.apelidos ?? lida?.modelo ?? ""),
          marcado: !erro,
        };
      });
      setRecebidos((r) => [...r, ...novos]);
      (e.source as Window | null)?.postMessage({ tipo: "bsh-biblioteca-recebido", quantidade: novos.length }, ORIGEM_BOSCH);
    }
    window.addEventListener("message", aoReceber);
    return () => window.removeEventListener("message", aoReceber);
  }, []);

  async function gravar() {
    setGravando(true);
    const lista = [...recebidos];
    for (let i = 0; i < lista.length; i++) {
      const r = lista[i];
      if (!r.marcado || !r.lida || r.resultado?.startsWith("✓")) continue;
      try {
        const fd = new FormData();
        fd.set("dados", JSON.stringify(r.bruto));
        fd.set("origem_url", r.origemUrl);
        fd.set("apelidos", r.apelidos);
        for (const im of r.imagens) {
          const bm = await createImageBitmap(im.arquivo);
          fd.set(`imagem_${im.pagina}`, im.arquivo, im.url.split("/").pop() || `p${im.pagina}`);
          fd.set(`largura_${im.pagina}`, String(bm.width));
          fd.set(`altura_${im.pagina}`, String(bm.height));
          bm.close();
        }
        const res = await gravarVersaoBosch(fd);
        lista[i] = { ...r, resultado: res.ok ? `✓ ${res.ok}` : `✗ ${res.erro}` };
      } catch (x) {
        lista[i] = { ...r, resultado: `✗ ${x instanceof Error ? x.message : "falhou"}` };
      }
      setRecebidos([...lista]);
    }
    setGravando(false);
  }

  const mudar = (i: number, m: Partial<Recebido>) => setRecebidos((r) => r.map((x, j) => (j === i ? { ...x, ...m } : x)));

  return (
    <section className="cartao" data-teste="importador-biblioteca">
      <h2><span className="n">⇩</span>Receber do site da Bosch</h2>
      <p className="pequeno">
        1. <button type="button" className="secundario" onClick={() => { janela.current = window.open(PAGINA_BOSCH, "bosch-coleta"); }} data-teste="abrir-bosch">
          Abrir o site da Bosch
        </button>{" "}
        2. Na página da Bosch o coletor copia as versões escolhidas e manda para esta tela. 3. Confira e grave.
      </p>
      {recebidos.length === 0 ? (
        <p className="suave pequeno">Nada recebido ainda.</p>
      ) : (
        <>
          <table className="tabela-simples">
            <thead><tr><th></th><th>Versão</th><th>Desenhos</th><th>Peças</th><th>Como aparece no cadastro (separe por vírgula)</th><th>Resultado</th></tr></thead>
            <tbody>
              {recebidos.map((r, i) => (
                <tr key={i}>
                  <td><input type="checkbox" checked={r.marcado} disabled={!r.lida} onChange={(e) => mudar(i, { marcado: e.target.checked })} aria-label="Gravar esta versão" /></td>
                  <td>{r.lida ? <><strong>{r.lida.modelo}</strong> {r.lida.tensao} · {r.lida.codigoFormatado} · {r.lida.pais}</> : <span className="erro-texto">{r.erro}</span>}</td>
                  <td>{r.imagens.length}/{r.lida?.paginas.length ?? "?"}</td>
                  <td>{r.lida?.paginas.reduce((s, p) => s + p.pecas.length, 0) ?? ""}</td>
                  <td><input value={r.apelidos} onChange={(e) => mudar(i, { apelidos: e.target.value })} aria-label="Como o modelo aparece no cadastro" /></td>
                  <td className="pequeno" data-teste="resultado-importacao">{r.resultado ?? ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="acoes">
            <button type="button" onClick={gravar} disabled={gravando || !recebidos.some((r) => r.marcado && r.lida)} data-teste="gravar-biblioteca">
              {gravando ? "Gravando…" : "Gravar na biblioteca"}
            </button>
            <button type="button" className="secundario" onClick={() => setRecebidos([])} disabled={gravando}>Limpar</button>
          </div>
        </>
      )}
    </section>
  );
}
