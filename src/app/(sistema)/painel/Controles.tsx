"use client";

import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";

/** Lista suspensa que já filtra ao escolher (envia o formulário dos filtros). */
export function AutoSelect(props: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      {...props}
      onChange={(e) => {
        const f = e.currentTarget.form;
        if (f) f.requestSubmit();
      }}
    />
  );
}

/**
 * Campo de texto dos filtros: apagar o texto já vale como filtro novo
 * (envia na hora); ao sair do campo ou apertar Enter com texto mudado, também envia.
 */
export function AutoTexto(props: React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      {...props}
      onInput={(e) => {
        const c = e.currentTarget;
        if (c.value.trim() === "" && c.defaultValue.trim() !== "") c.form?.requestSubmit();
      }}
      onBlur={(e) => {
        const c = e.currentTarget;
        if (c.value.trim() !== c.defaultValue.trim()) c.form?.requestSubmit();
      }}
    />
  );
}

/** Escolher uma visão salva abre o painel com os filtros dela. */
export function EscolhaVisao({ visoes, atual }: { visoes: { id: string; nome: string; filtros: string }[]; atual: string }) {
  const router = useRouter();
  return (
    <select
      aria-label="Visões salvas"
      value={visoes.find((v) => v.filtros === atual)?.id ?? ""}
      onChange={(e) => {
        const v = visoes.find((x) => x.id === e.target.value);
        router.push(v ? `/painel?${v.filtros}` : "/painel");
      }}
      data-teste="visoes"
    >
      <option value="">⭐ Visões salvas{visoes.length ? ` (${visoes.length})` : ""}…</option>
      {visoes.map((v) => (
        <option key={v.id} value={v.id}>{v.nome}</option>
      ))}
    </select>
  );
}

/**
 * Aviso "Atualizando…" enquanto um filtro, cartão ou ordem está sendo aplicado.
 * Some sozinho quando a lista nova chega (a busca da página muda).
 */
export function Atualizando() {
  const busca = useSearchParams().toString();
  const [pendente, setPendente] = useState<string | null>(null);
  useEffect(() => {
    let relogio: ReturnType<typeof setTimeout> | undefined;
    const ligar = () => { setPendente(busca); clearTimeout(relogio); relogio = setTimeout(() => setPendente(null), 15000); };
    const marcar = (e: Event) => {
      const alvo = e.target as HTMLElement | null;
      if (e.type === "submit" && (alvo as HTMLFormElement | null)?.id === "filtros") ligar();
      if (e.type === "click") {
        const a = alvo?.closest?.("a[href^='/painel']") as HTMLAnchorElement | null;
        if (a && !(e as MouseEvent).ctrlKey && !(e as MouseEvent).metaKey && a.href !== location.href) ligar();
      }
    };
    document.addEventListener("submit", marcar, true);
    document.addEventListener("click", marcar, true);
    return () => {
      document.removeEventListener("submit", marcar, true);
      document.removeEventListener("click", marcar, true);
      clearTimeout(relogio);
    };
  }, [busca]);
  if (pendente === null || pendente !== busca) return null;
  return <div className="atualizando-painel" role="status" data-teste="atualizando">Atualizando a lista…</div>;
}

/**
 * Filtro pela data de entrada da OS (gestor, 13/12/2026): atalhos ou um dia/período.
 * Escolher um atalho limpa as datas; mexer numa data limpa o atalho. Só "De" = aquele dia.
 */
export function DataEntrada({ per, de, ate }: { per: string; de: string; ate: string }) {
  const enviar = (f: HTMLFormElement | null) => f?.requestSubmit();
  return (
    <span className="filtro-data" data-teste="filtro-data">
      <label>Entrada
        <select
          name="per"
          defaultValue={per}
          data-teste="filtro-periodo"
          onChange={(e) => {
            const f = e.currentTarget.form;
            f?.querySelectorAll<HTMLInputElement>(".filtro-data input[type=date]").forEach((i) => { i.value = ""; });
            enviar(f);
          }}
        >
          <option value="">Qualquer data</option>
          <option value="hoje">Hoje</option>
          <option value="ontem">Ontem</option>
          <option value="7d">Últimos 7 dias</option>
          <option value="mes">Este mês</option>
          <option value="mes_ant">Mês passado</option>
        </select>
      </label>
      {(["de", "ate"] as const).map((n) => (
        <label key={n} className="pequeno">{n === "de" ? "de" : "até"}
          <input
            type="date"
            name={n}
            defaultValue={n === "de" ? de : ate}
            data-teste={`filtro-${n}`}
            onChange={(e) => {
              const c = e.currentTarget;
              if (c.value && !/^\d{4}-\d{2}-\d{2}$/.test(c.value)) return;
              const s = c.form?.querySelector<HTMLSelectElement>("select[name=per]");
              if (s) s.value = "";
              enviar(c.form);
            }}
          />
        </label>
      ))}
    </span>
  );
}
