"use client";

import { useEffect, useRef, useState } from "react";
import { maquinaDaTela } from "./LigacaoBiblioteca";
import { estimativaDoModelo } from "@/app/(sistema)/atendimentos/acoes-pulse";
import type { RespostaEstimativa } from "@/lib/estimativa-servidor";
import LinhaEstimativa from "./LinhaEstimativa";

/**
 * Estimativa de gasto do modelo (gestor, 16/12): uma linha só, ao lado da máquina.
 * Toque abre o detalhe (mediana, aprovação por faixa, problemas mais comuns).
 * Só leitura: números das OS do Bling já copiadas, recalculados 1x por dia.
 */
export default function EstimativaModelo() {
  const [r, setR] = useState<RespostaEstimativa | null>(null);
  const ultima = useRef("");

  useEffect(() => {
    let espera: ReturnType<typeof setTimeout> | undefined;
    let vivo = true;
    const conferir = () => {
      clearTimeout(espera);
      espera = setTimeout(async () => {
        const modelo = maquinaDaTela().modelo;
        if (modelo === ultima.current) return;
        ultima.current = modelo;
        if (modelo.replace(/[^0-9A-Za-z]/g, "").length < 3) { setR(null); return; }
        try {
          const resp = await estimativaDoModelo(modelo);
          if (vivo && ultima.current === modelo) setR(resp);
        } catch {
          if (vivo) setR(null);
        }
      }, 450);
    };
    conferir();
    document.addEventListener("input", conferir);
    document.addEventListener("change", conferir);
    const eventos = ["bsh:servico-da-maquina", "bsh:marca-da-maquina"];
    eventos.forEach((e) => window.addEventListener(e, conferir));
    const relogio = setInterval(conferir, 2000);
    return () => {
      vivo = false;
      clearTimeout(espera);
      clearInterval(relogio);
      document.removeEventListener("input", conferir);
      document.removeEventListener("change", conferir);
      eventos.forEach((e) => window.removeEventListener(e, conferir));
    };
  }, []);

  return <LinhaEstimativa r={r} />;
}
