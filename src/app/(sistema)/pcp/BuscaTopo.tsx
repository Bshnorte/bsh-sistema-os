"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import type { LinhaOs } from "@/lib/programacao";
import { fecharSeparacao, liberarSemPeca } from "./acoes";
import { useMudar } from "./Efeito";
import { ChaveGelo, JanelaGelo } from "./Gelo";
import { JanelaOs, JanelaSeparar, useMandar } from "./Partes";
import { Busca } from "./programacao/Busca";
import { dadosDaBusca, type DadosBusca } from "./programacao/acoes";
import { useAcao } from "./ui";

// A busca no topo de todas as abas do PCP (gestor, 01/01/2027, item 9). É a mesma da Programação, que tem a dela porque
// também filtra o quadro. Os dados só vêm quando alguém entra no campo, para não pesar nas outras abas.

const VALE = 60_000;
export function BuscaTopo() {
  const rota = usePathname();
  // A Programação já traz a busca ligada ao quadro dela.
  return rota === "/pcp/programacao" ? null : <Topo />;
}

function Topo() {
  const router = useRouter(), acao = useAcao(), mud = useMudar(acao), { rodar, ocupado } = acao, entrega = useMandar(acao);
  const [dados, setDados] = useState<DadosBusca | null>(null), [texto, setTexto] = useState(""), [erro, setErro] = useState("");
  const [aberta, setAberta] = useState<number | null>(null), [gelando, setGelando] = useState<number | null>(null), [separando, setSeparando] = useState<number[] | null>(null);
  const lido = useRef(0), lendo = useRef(false);
  const ler = useCallback(async () => {
    if (lendo.current) return;
    lendo.current = true;
    try { const r = await dadosDaBusca(); if (r.dados) { setDados(r.dados); setErro(""); lido.current = Date.now(); } else setErro(r.erro ?? ""); } catch { setErro("Sem resposta do sistema. Confira a internet e tente de novo."); } finally { lendo.current = false; }
  }, []);
  // Uma ação acabou: o que está na tela pode ter mudado.
  const antes = useRef(false);
  useEffect(() => { if (antes.current && !ocupado && lido.current) void ler(); antes.current = ocupado; }, [ocupado, ler]);
  const fazer = (l: LinhaOs) => {
    if (l.acao?.tipo === "mandar") entrega.mandar(l.n);
    else if (l.acao?.tipo === "separar") setSeparando([l.id]);
    else if (l.acao?.tipo === "liberar") rodar(() => liberarSemPeca(l.id));
    else if (l.acao?.tipo === "datas") router.push("/pcp/programacao?abrir=datas");
    else if (l.acao) mud.pedir({ tipo: "frente", id: l.id, sim: true });
  };
  const vistas = dados?.vistas ?? {}, vista = aberta != null ? vistas[aberta] : undefined, linhas = dados?.linhas ?? [];
  return (
    <>
      <Busca linhas={linhas} andamentos={dados?.andamentos ?? {}} carregando={!dados && !erro} erro={erro} texto={texto} mudar={setTexto} abrir={setAberta} fazer={fazer} ocupado={ocupado}
        aoEntrar={() => { if (Date.now() - lido.current > VALE) void ler(); }} liberar={(id) => rodar(() => liberarSemPeca(id))} mandar={(id) => { const l = linhas.find((x) => x.id === id); if (l) entrega.mandar(l.n); }}
        chave={(id) => vistas[id] && <ChaveGelo os={vistas[id]} congela={vistas[id].congela} acao={acao} abrir={() => setGelando(id)} />} />
      {gelando != null && vistas[gelando] && <JanelaGelo key={gelando} os={vistas[gelando]} acao={acao} fechar={() => setGelando(null)} />}
      {vista ? <JanelaOs key={vista.id} os={vista} acao={acao} mud={mud} fechar={() => setAberta(null)} mudar={vista.st !== "orcar"} impedir congelar={() => { setGelando(vista.id); setAberta(null); }} separar={() => { setSeparando([vista.id]); setAberta(null); }} /> : mud.janela}
      {separando && <JanelaSeparar ids={separando} acao={acao} fechar={() => { const ids = separando; setSeparando(null); router.refresh(); rodar(() => fecharSeparacao(ids)); }} />}
      {entrega.janela}
      {acao.balao}
    </>
  );
}
