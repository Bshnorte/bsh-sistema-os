# Robô do estoque

Quando o Henrique toca em **Entregar à oficina** no PCP, este programa abre a OS no Bling e toca em "Lançar estoque", porque o Bling não deixa um sistema fazer isso de outro jeito. Quando o gestor autoriza a devolução, ele toca em "Estornar estoque". Ele não faz mais nada: não muda situação, preço, peça nem cliente, e não repete sozinho.

## O que precisa
- Um computador da loja ligado no expediente, com Windows, Google Chrome e internet.
- Node.js 22 ou mais novo (nodejs.org, versão LTS).
- Um usuário do Bling só para o robô, com acesso apenas a Ordens de Serviço e à permissão "Lançar estoque em Ordens de Serviço".

## Instalar (uma vez)
1. Copie a pasta `robo-estoque` para o computador e abra o Prompt de Comando dentro dela.
2. `npm install`
3. `npm run chave` e cole no SQL Editor do Supabase a linha que aparecer. Ela não é a chave, é só um resumo dela. A chave fica neste computador, em `robo-estoque-bsh\chave.txt`, na pasta do usuário: não mande para ninguém.

## Ligar (todo dia)
1. `npm start`. Abre uma janela do Chrome só do robô.
2. Se ela pedir, **uma pessoa** entra no Bling ali. O robô nunca digita senha nem resolve verificação.
3. Deixe a janela aberta e não use para outra coisa. Pode ficar atrás das outras.

Para desligar, feche a janela. Com ele desligado, o PCP avisa na hora e nada muda no Bling.

## Se algo der errado
- O que ele fez fica em `robo-estoque-bsh\registro.txt`.
- "Não sei se a baixa aconteceu" no PCP: use "Conferir de novo no Bling" (o robô só olha) ou confira com os seus olhos e diga o que viu.
- Se o Bling mudar a tela, ele para e avisa, não adivinha.
