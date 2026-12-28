// Pix copia e cola e quanto cobrar. Dados FICTÍCIOS. Uso: node --experimental-strip-types testes/pix.mts
import { cobranca, codigoPix, conferirChavePix, lerChavePix, textoDoPix } from "../src/lib/pix.ts";
let falhas = 0;
const ok = (c: boolean, t: string, d?: unknown) => { console.log((c ? "OK    " : "FALHA ") + t + (c || d === undefined ? "" : ` → ${JSON.stringify(d)}`)); if (!c) falhas++; };
// Exemplo do manual do Banco Central (2.6.3).
const manual = codigoPix({ chave: "123e4567-e12b-12d1-a456-426655440000", nome: "Fulano de Tal", cidade: "BRASILIA" }, null, "");
ok(manual === "00020126580014br.gov.bcb.pix0136123e4567-e12b-12d1-a456-4266554400005204000053039865802BR5913Fulano de Tal6008BRASILIA62070503***63041D3D", "igual ao exemplo do manual do Banco Central", manual);
const c = codigoPix({ chave: "loja@exemplo.com", nome: "LOJA TESTE", cidade: "MANAUS" }, 402.8, "OS96201");
ok(c.includes("5406402.80") && c.includes("0507OS96201"), "valor com duas casas e o número da OS", c);
ok(lerChavePix("11.222.333/0001-81") === "11222333000181" && lerChavePix("529.982.247-25") === "52998224725", "CNPJ e CPF só com os números");
ok(lerChavePix("11.222.333/0001-82") === null && lerChavePix("11111111111") === null, "CNPJ ou CPF com dígito errado não passa");
ok(lerChavePix("+55 92 99999-0000") === "+5592999990000" && lerChavePix("92999990000") === null, "celular só com +55");
ok(lerChavePix("Loja@Exemplo.com ") === "loja@exemplo.com" && lerChavePix("qualquer coisa") === null, "e-mail, e texto solto não passa");
const l = conferirChavePix({ chave: "loja@exemplo.com", nome: "Comércio de Peças São João Ltda Manaus", cidade: "Manaus" });
ok(l.ok && l.pix.nome === "Comercio de Pecas Sao Joa" && l.pix.nome.length === 25, "nome sem acento e com até 25 letras", l);
ok(!conferirChavePix({ chave: "loja@exemplo.com", nome: "", cidade: "Manaus" }).ok && !conferirChavePix(null).ok, "falta nome: não salva");
const v = (total: number, desconto: number, pago = 0) => JSON.stringify(cobranca({ total, desconto, pago }));
ok(v(424, 0) === '{"valor":402.8,"cheio":424}', "sem desconto na OS: 5% no Pix e cheio na retirada", v(424, 0));
ok(v(400, 50) === '{"valor":400,"cheio":450}', "com desconto na OS: ele vale no Pix, sem mais 5%", v(400, 50));
ok(v(424, 0, 100) === '{"valor":324,"cheio":null}' && v(424, 0, 424) === "null" && v(0, 0) === "null", "parte paga cobra o que falta; paga ou sem valor não cobra");
const agora = Date.parse("2026-12-28T14:30:00Z"), t = textoDoPix({ numero: "96201", maquina: "MARTELETE", valor: 402.8, cheio: 424, nome: "LOJA TESTE", agora });
ok(/No Pix: R\$ 402,80\*, válido até 29\/12 às 10:30\. Você economiza R\$ 21,20/.test(t) && /Pagando na retirada: R\$ 424,00/.test(t), "texto com os dois preços e o prazo de 24 horas no fuso de Manaus", t);
ok(!/retirada|economiza/.test(textoDoPix({ numero: "1", maquina: "", valor: 324, cheio: null, nome: "X", agora })), "saldo: só o valor");
console.log(falhas ? `\n${falhas} falha(s)` : "\nTudo certo."); process.exit(falhas ? 1 : 0);
