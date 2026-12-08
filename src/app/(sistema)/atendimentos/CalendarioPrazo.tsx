"use client";

/**
 * Prazo que o cliente precisa (gestor, 08/12): calendário já aberto, de hoje até
 * 1 mês à frente. Um clique no dia e pronto; clicar de novo no mesmo dia limpa.
 * Dias fora dessa janela ficam desabilitados.
 */
const SEMANA = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

function somar(base: string, dias: number): string {
  const d = new Date(base + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

function umMesDepois(hoje: string): string {
  const d = new Date(hoje + "T12:00:00Z");
  const dia = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + 1);
  const ultimo = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(dia, ultimo));
  return d.toISOString().slice(0, 10);
}

export default function CalendarioPrazo({ valor, aoEscolher, hoje }: { valor: string; aoEscolher: (v: string) => void; hoje: string }) {
  const fim = umMesDepois(hoje);
  const diaSemana = new Date(hoje + "T12:00:00Z").getUTCDay();
  const inicio = somar(hoje, -diaSemana); // começa no domingo da semana de hoje
  const dias: string[] = [];
  for (let d = inicio; d <= fim; d = somar(d, 1)) dias.push(d);
  while (dias.length % 7) dias.push(somar(dias[dias.length - 1], 1));
  const foraDaJanela = valor && (valor < hoje || valor > fim);

  return (
    <div className="calendario-prazo" data-teste="calendario-prazo">
      <input type="hidden" name="prazo_cliente" value={valor} />
      <div className="cal-grade" role="grid" aria-label="Prazo que o cliente precisa">
        {SEMANA.map((s) => <span key={s} className="cal-semana">{s}</span>)}
        {dias.map((d) => {
          const fora = d < hoje || d > fim;
          const [, m, dia] = d.split("-");
          const novoMes = dia === "01" || d === inicio;
          return (
            <button key={d} type="button" disabled={fora} data-dia={d}
              className={`cal-dia${d === valor ? " escolhido" : ""}${d === hoje ? " hoje" : ""}`}
              aria-pressed={d === valor} aria-label={d.split("-").reverse().join("/")}
              onClick={() => aoEscolher(d === valor ? "" : d)}>
              {Number(dia)}
              {novoMes && <small>{MESES[Number(m) - 1]}</small>}
            </button>
          );
        })}
      </div>
      <p className="pequeno suave" style={{ margin: "4px 0 0" }}>
        {valor
          ? <>Escolhido: <strong>{valor.split("-").reverse().join("/")}</strong>{foraDaJanela ? " (fora do calendário)" : ""} · clique de novo no dia para limpar</>
          : "Opcional: clique no dia que o cliente precisa."}
      </p>
    </div>
  );
}
