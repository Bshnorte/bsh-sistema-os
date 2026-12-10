// Regras do vínculo com o Kommo (sem chamar o Kommo; dados fictícios).
// Uso: node --experimental-strip-types testes/kommo.mts
import { celularParaKommo, contatosComMesmoCelular, finalCelular, linkKommoDoCliente } from "../src/lib/kommo.ts";

let falhas = 0;
function igual(nome: string, obtido: unknown, esperado: unknown) {
  const ok = JSON.stringify(obtido) === JSON.stringify(esperado);
  if (!ok) falhas++;
  console.log(`${ok ? "ok  " : "FALHA"} ${nome}${ok ? "" : ` → ${JSON.stringify(obtido)} (esperado ${JSON.stringify(esperado)})`}`);
}

igual("final do celular", finalCelular("92991234567"), "91234567");
igual("celular curto", finalCelular("1234"), null);
igual("formato Kommo 11 dígitos", celularParaKommo("92991234567"), "+5592991234567");
igual("formato Kommo já com 55", celularParaKommo("5592991234567"), "+5592991234567");

const contatos = [
  { id: 1, nome: "Fulano", telefones: ["+55 92 99123-4567"] },
  { id: 2, nome: "Beltrano", telefones: ["(92) 9123-4567"] },
  { id: 3, nome: "Outro", telefones: ["+55 92 98888-0000"] },
  { id: 4, nome: "Sem fone", telefones: [] },
];
igual("filtra pelos 8 dígitos finais", contatosComMesmoCelular(contatos, "92991234567").map((c) => c.id), [1, 2]);
igual("nenhum igual", contatosComMesmoCelular(contatos, "92977776666"), []);

igual("link direto quando ligado", linkKommoDoCliente({ kommo_contato_id: 123, celular: "92991234567" }), "https://olympio.kommo.com/contacts/detail/123");
igual("link de busca sem vínculo (sem id)", linkKommoDoCliente({ kommo_contato_id: null, celular: "92991234567" }), "https://olympio.kommo.com/contacts/list/contacts/?term=91234567");
igual("sem vínculo com id passa pelo sistema", linkKommoDoCliente({ id: "abc", kommo_contato_id: null, celular: "92991234567" }), "/kommo/abc");
igual("sem celular, sem link", linkKommoDoCliente({ celular: "" }), null);
igual("cliente ligado passa pelo sistema (lead mais recente)", linkKommoDoCliente({ id: "abc", kommo_contato_id: 123, celular: "92991234567" }), "/kommo/abc");

if (falhas) { console.log(`${falhas} falha(s)`); process.exit(1); }
console.log("todos ok");
