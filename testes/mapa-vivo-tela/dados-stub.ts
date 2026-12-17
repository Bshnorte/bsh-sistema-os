// O teste de tela usa dados fictícios no lugar do banco.
import { dadosFalsos } from "./dados-falsos.ts";
export const JANELAS = { "24h": { dias: 1, rotulo: "últimas 24 horas" }, "3d": { dias: 3, rotulo: "últimos 3 dias" }, "7d": { dias: 7, rotulo: "últimos 7 dias" } };
export const carregarMapaVivo = async () => dadosFalsos;
