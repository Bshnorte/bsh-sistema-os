// Orçamento em PDF (pedaço 1): regras do formato, nome do arquivo e geração do PDF.
// Uso: node --experimental-strip-types testes/orcamento.mts
import { writeFileSync, readFileSync } from "node:fs";
import { PDFDocument } from "pdf-lib";
import { serieLimpa, remessaDoTexto, formatoDoPdf, gerarPdfOrcamento, nomeDoArquivo, textoPdf, type DadosOrcamento, type Loja } from "../src/lib/orcamento.ts";

let falhas = 0;
const ok = (c: boolean, t: string) => { console.log((c ? "OK    " : "FALHA ") + t); if (!c) falhas++; };

const p = (total: number) => ({ codigo: "1619P07325", nome: "Induzido 220V", quantidade: 1, unitario: total, total });
const s = (total: number) => ({ codigo: "MO", nome: "Mão de obra", quantidade: 1, unitario: total, total });

// Formato: fora da lista é sempre padrão.
ok(formatoDoPdf({ excecao: false, pecas: [p(0)], servicos: [s(200)] }) === "padrao", "fora da lista: sempre padrão");
ok(formatoDoPdf({ excecao: true, pecas: [p(0)], servicos: [s(200)] }) === "so_servico", "lista: peças R$ 0 = só serviço");
ok(formatoDoPdf({ excecao: true, pecas: [p(0.01)], servicos: [s(200)] }) === "so_servico", "lista: peças R$ 0,01 = só serviço");
ok(formatoDoPdf({ excecao: true, pecas: [p(150)], servicos: [s(0)] }) === "so_pecas", "lista: serviço R$ 0 = só peças");
ok(formatoDoPdf({ excecao: true, pecas: [p(150)], servicos: [] }) === "so_pecas", "lista: sem serviço = só peças");
ok(formatoDoPdf({ excecao: true, pecas: [p(150)], servicos: [s(0.01)] }) === "so_pecas", "lista: serviço 0,01 = só peças");
ok(formatoDoPdf({ excecao: true, pecas: [p(150)], servicos: [s(80)] }) === "padrao", "lista: os dois com valor = padrão");
ok(formatoDoPdf({ excecao: true, pecas: [], servicos: [s(80)] }) === "padrao", "lista: sem peças = padrão");

// Nome do arquivo.
ok(nomeDoArquivo("94969", "NF 12.345") === "Orcamento_OS_94969_NF12345.pdf", "nome com remessa sem espaços");
ok(nomeDoArquivo("94969", "") === "Orcamento_OS_94969.pdf", "nome sem remessa");
ok(nomeDoArquivo("94969", "Remessa nº 7") === "Orcamento_OS_94969_Remessan7.pdf", "acentos e símbolos saem do nome");
ok(textoPdf("Ação → ok ✓") .startsWith("Ação"), "texto mantém acentos do português");

// Remessa escrita na OS do Bling.
ok(remessaDoTexto("cliente pediu urgência\nREMESSA 12345") === "12345", "REMESSA 12345");
ok(remessaDoTexto("Remessa nº 12.345.") === "12.345", "Remessa nº 12.345");
ok(remessaDoTexto("NF DE ENVIO: 987") === "987", "NF DE ENVIO: 987");
ok(remessaDoTexto("nf remessa 55/2026") === "55/2026", "nf remessa 55/2026");
ok(remessaDoTexto(null, "", "obs sem nada", "REMESSA: A1") === "", "precisa começar com número");
ok(remessaDoTexto(null, "x", "REMESSA 777") === "777", "procura em vários campos");
ok(remessaDoTexto("NF 123 da máquina") === "", "NF solta (da máquina) não é remessa");

// Exemplo real do Bling (Marcus, 13/12): remessa na 2ª linha do Equipamento e no campo série.
const eqReal = "ESMERILHADEIRA GWS 9-125 S 220V Nº 218 BOSCH\nREMESSA 8134";
const serieReal = "ESMERILHADEIRA GWS 9-125 S 220V Nº 218 BOSCH REMESSA 8134";
ok(remessaDoTexto(eqReal) === "8134", "remessa na 2ª linha do Equipamento");
ok(remessaDoTexto("", serieReal) === "8134", "remessa no campo Número de série");
ok(serieLimpa(serieReal, eqReal) === "", "série que repete a máquina + remessa não aparece como série");
ok(serieLimpa("218 REMESSA 8134", eqReal) === "218", "série tira a remessa");
ok(serieLimpa("123456789", eqReal) === "123456789", "série normal fica");
ok(nomeDoArquivo("94969", remessaDoTexto(eqReal)) === "Orcamento_OS_94969_8134.pdf", "nome do arquivo com a remessa 8134");

// Geração do PDF (dados fictícios).
const loja: Loja = { nome: "P P OLYMPIO (BSH Norte)", documento: "CNPJ 20.783.554/0001-10", endereco: "Rua Barão do Rio Branco, 1021, Loja 05, Flores, Manaus/AM, CEP 69058-581", contato: "(92) 3342-9945 · WhatsApp (92) 98273-3819 · comercial@bshnorte.com", validadeDias: 15, condicoes: ["Prazo: 4 dias úteis após a aprovação."] };
const base: DadosOrcamento = {
  blingId: 1, numero: "99999", situacao: "Orçada", emitidoEm: "2026-12-13",
  cliente: { nome: "EMPRESA FICTÍCIA LTDA", documento: "00.000.000/0001-00", tipo: "J", celular: "", email: "compras@exemplo.com" },
  equipamento: "Martelete GBH 2-24 D Bosch", serie: "123", defeito: "Não liga", remessa: "NF 4567",
  pecas: Array.from({ length: 40 }, (_, i) => ({ ...p(10 + i), nome: `Peça fictícia número ${i + 1} com nome comprido para quebrar a linha da tabela` })),
  servicos: [s(180)], desconto: 0, total: 0, excecao: false,
};
base.total = base.pecas.reduce((a, x) => a + x.total, 0) + 180;
const logo = readFileSync("public/logo-bshnorte.png");
for (const [nome, d] of [
  ["padrao", base],
  ["so_servico", { ...base, excecao: true, pecas: base.pecas.slice(0, 3).map((x) => ({ ...x, unitario: 0, total: 0 })), total: 180 }],
  ["so_pecas", { ...base, excecao: true, servicos: [s(0)], total: base.total - 180, remessa: "" }],
] as const) {
  const bytes = await gerarPdfOrcamento(d as DadosOrcamento, loja, logo);
  const doc = await PDFDocument.load(bytes);
  writeFileSync(`/tmp/orcamento-${nome}.pdf`, bytes);
  ok(bytes.length > 1000 && bytes.length < 400_000, `PDF ${nome}: ${Math.round(bytes.length / 1024)} KB, ${doc.getPageCount()} página(s)`);
  if (nome === "padrao") ok(doc.getPageCount() >= 2, "40 peças quebram em mais de uma página");
}

console.log(falhas ? `\n${falhas} falha(s)` : "\nTudo certo");
process.exit(falhas ? 1 : 0);
