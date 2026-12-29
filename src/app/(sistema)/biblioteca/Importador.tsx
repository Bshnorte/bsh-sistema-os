"use client";

import { useEffect, useRef, useState } from "react";
import { ORIGEM_BOSCH, TIPO_MENSAGEM_BOSCH, lerDiagramaBosch, marcaDoSiteBosch, type VersaoLida } from "@/lib/biblioteca";
import { ORIGEM_MAKITA, TIPO_MENSAGEM_MAKITA, lerColetaMakita } from "@/lib/biblioteca-makita";
import { enviarDesenhoBiblioteca, gravarVersaoBosch, gravarVersaoMakita, modelosBoschFrequentes, modelosMakitaFrequentes, type ModeloFrequente } from "./acoes";

type Recebido = {
  fabricante: "Bosch" | "Makita" | "Skil";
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
/** A Skil fica no mesmo site da Bosch, em outra seção: mesma coleta, fabricante Skil. */
const PAGINA_SKIL = `${ORIGEM_BOSCH}/br/pt/skil/spareparts`;
const PAGINA_MAKITA = `${ORIGEM_MAKITA}/diagram-parts-where-used-search`;
/** Acima disto (soma dos desenhos) os desenhos vão um por vez antes de gravar: a Vercel recusa envios de ~4,5 MB. */
const LIMITE_ENVIO_JUNTO = 3_000_000;

type ItemMakita = { modelo?: string; imagens?: { pagina: number; url: string; arquivo: Blob }[]; origemUrl?: string } & Record<string, unknown>;

/** Um modelo Makita vira uma linha por versão (127V / 220V, ou uma só). */
function recebidosMakita(bruto: ItemMakita): Recebido[] {
  const { imagens: brutas, ...coleta } = bruto;
  const imagens = (brutas ?? []).filter((i) => i && i.arquivo instanceof Blob);
  try {
    return lerColetaMakita(coleta).map((lida) => ({
      fabricante: "Makita" as const,
      bruto: coleta,
      origemUrl: String(bruto.origemUrl ?? ""),
      imagens,
      lida,
      erro: "",
      apelidos: lida.modelo,
      marcado: true,
    }));
  } catch (x) {
    return [{ fabricante: "Makita", bruto: coleta, origemUrl: "", imagens, lida: null, erro: x instanceof Error ? x.message : "Dados ilegíveis.", apelidos: "", marcado: false }];
  }
}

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
  const [frequentes, setFrequentes] = useState<{ marca?: "Bosch" | "Makita"; modelos?: ModeloFrequente[]; totalOs?: number; erro?: string } | null>(null);
  const [contando, setContando] = useState(false);
  // Abre a vista do modelo na MESMA aba do site da Makita (fica ligada a esta tela).
  const abrirMakita = (modelo?: string) => {
    janela.current = window.open(modelo ? `${ORIGEM_MAKITA}/diagram-parts-list/${encodeURIComponent(modelo)}/BR?discriminationCodes=` : PAGINA_MAKITA, "makita-coleta");
  };

  useEffect(() => {
    function aoReceber(e: MessageEvent) {
      if (e.origin === ORIGEM_MAKITA) {
        const m = e.data as { tipo?: string; itens?: unknown[] } | null;
        if (!m || m.tipo !== TIPO_MENSAGEM_MAKITA || !Array.isArray(m.itens)) return;
        const novos = m.itens.slice(0, 20).flatMap((b) => recebidosMakita(b as ItemMakita));
        setRecebidos((r) => [...r, ...novos]);
        (e.source as Window | null)?.postMessage({ tipo: "bsh-biblioteca-recebido", quantidade: novos.length }, ORIGEM_MAKITA);
        return;
      }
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
          fabricante: marcaDoSiteBosch(String(it.origemUrl ?? "")),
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
        if (r.fabricante === "Makita") fd.set("codigo", r.lida.codigo);
        fd.set("origem_url", r.origemUrl);
        fd.set("apelidos", r.apelidos);
        // Muitos desenhos juntos passam do limite de envio (~4,5 MB): manda um por vez antes.
        const emPartes = r.imagens.reduce((t, im) => t + im.arquivo.size, 0) > LIMITE_ENVIO_JUNTO;
        for (const im of r.imagens) {
          const bm = await createImageBitmap(im.arquivo);
          const [w, h] = [String(bm.width), String(bm.height)];
          bm.close();
          const nome = im.url.split("/").pop() || `p${im.pagina}`;
          if (emPartes) {
            const parte = new FormData();
            parte.set("fabricante", r.fabricante);
            parte.set("codigo", r.lida.codigo);
            parte.set("pagina", String(im.pagina));
            parte.set("imagem", im.arquivo, nome);
            parte.set("largura", w);
            parte.set("altura", h);
            const env = await enviarDesenhoBiblioteca(parte);
            if (!env.ref) throw new Error(`Desenho ${im.pagina}: ${env.erro ?? "falhou"}`);
            fd.set(`ref_${im.pagina}`, env.ref);
          } else {
            fd.set(`imagem_${im.pagina}`, im.arquivo, nome);
            fd.set(`largura_${im.pagina}`, w);
            fd.set(`altura_${im.pagina}`, h);
          }
        }
        const res = r.fabricante === "Makita" ? await gravarVersaoMakita(fd) : await gravarVersaoBosch(fd);
        lista[i] = { ...r, resultado: res.ok ? `✓ ${res.ok}` : `✗ ${res.erro}` };
      } catch (x) {
        lista[i] = { ...r, resultado: `✗ ${x instanceof Error ? x.message : "falhou"}` };
      }
      // Troca só esta linha: o que chegou do site durante a gravação continua na lista.
      const feito = lista[i];
      setRecebidos((atual) => atual.map((x) => (x === r ? feito : x)));
    }
    setGravando(false);
  }

  const mudar = (i: number, m: Partial<Recebido>) => setRecebidos((r) => r.map((x, j) => (j === i ? { ...x, ...m } : x)));

  return (
    <section className="cartao" data-teste="importador-biblioteca">
      <h2><span className="n">⇩</span>Receber do site da Bosch, da Skil ou da Makita</h2>
      <p className="pequeno">
        1. <button type="button" className="secundario" onClick={() => { janela.current = window.open(PAGINA_BOSCH, "bosch-coleta"); }} data-teste="abrir-bosch">
          Abrir o site da Bosch
        </button>{" "}
        <button type="button" className="secundario" onClick={() => { janela.current = window.open(PAGINA_SKIL, "bosch-coleta"); }} data-teste="abrir-skil">
          Abrir o site da Skil
        </button>{" "}
        <button type="button" className="secundario" onClick={() => abrirMakita()} data-teste="abrir-makita">
          Abrir o site da Makita
        </button>{" "}
        2. Na página do fabricante o coletor copia as vistas escolhidas e manda para esta tela (Makita: com o login do site). 3. Confira e grave.
      </p>
      <div className="pequeno">
        <button type="button" className="secundario" disabled={contando} data-teste="makita-frequentes"
          onClick={async () => { setContando(true); setFrequentes({ marca: "Makita", ...(await modelosMakitaFrequentes()) }); setContando(false); }}>
          {contando ? "Contando…" : "Makita mais frequentes nas OS"}
        </button>{" "}
        <button type="button" className="secundario" disabled={contando} data-teste="bosch-frequentes"
          onClick={async () => { setContando(true); setFrequentes({ marca: "Bosch", ...(await modelosBoschFrequentes()) }); setContando(false); }}>
          {contando ? "Contando…" : "Bosch mais frequentes nas OS"}
        </button>
        {frequentes?.erro && <span className="erro-texto"> {frequentes.erro}</span>}
        {frequentes?.modelos && (
          <table className="tabela-simples" data-teste="tabela-makita-frequentes">
            <thead><tr><th>#</th><th>Modelo</th><th>OS</th><th>127V</th><th>220V</th><th>Na biblioteca</th><th></th></tr></thead>
            <tbody>
              {frequentes.modelos.map((m, i) => (
                <tr key={m.modelo}>
                  <td>{i + 1}</td><td><strong>{m.modelo}</strong></td><td>{m.total}</td><td>{m.v127 || ""}</td><td>{m.v220 || ""}</td>
                  <td>{m.naBiblioteca.length ? `✓ ${m.naBiblioteca.join(", ")}` : ""}</td>
                  <td>{frequentes.marca === "Makita" && <button type="button" className="secundario" onClick={() => abrirMakita(m.modelo)}>Abrir no site</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {frequentes?.totalOs !== undefined && <span className="suave"> {frequentes.marca === "Bosch" ? `${frequentes.totalOs} OS com modelo Bosch reconhecido` : `${frequentes.totalOs} OS com Makita no equipamento`} (histórico do Bling no sistema).</span>}
      </div>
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
                  <td>{r.lida ? <><span className="suave">{r.fabricante}</span> <strong>{r.lida.modelo}</strong> {r.lida.tensao} · {r.lida.codigoFormatado} · {r.lida.pais}</> : <span className="erro-texto">{r.erro}</span>}</td>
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
