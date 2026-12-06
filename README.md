# SB Viagens — Pacote para GitHub e Firebase

Pacote preparado em 06/12/2026 para o Doni (Donizete Weber) subir o app **SB Viagens** no GitHub e no Firebase, fazendo o upload ele mesmo.

> **Leia primeiro — ponto mais importante:** o código-fonte completo do app **não está neste pacote**, porque o app foi construído dentro do Muse como um app fullstack (a tela + o servidor + o banco de dados ficam juntos no Muse) e **não dá para exportar o código dele em arquivo**. Tentei a exportação oficial em 06/12/2026 e ela foi recusada com a mensagem: o app `app-de-viagens` não é um app estático, o comportamento dele vive fora da página, então não pode ser exportado para um único arquivo `.html`. Este pacote, portanto, é **honesto**: ele traz o guia de subida, o modelo de dados completo, a lista de todas as ações do app e os arquivos de configuração do Firebase — para que o Doni (ou um desenvolvedor) recrie/implante o app no Firebase a partir desta especificação. **Não há aqui nenhum arquivo fingindo ser o código original do app.**

O app continua funcionando normalmente dentro do Muse enquanto isso.

## O que é o SB Viagens

- Empresa de viagem: **Sandra Viagens**, marca **SB Viagens**.
- Desenvolvido por: **DoMaTECH** (rodapé: "Desenvolvido por DoMa TECH").
- Viagens de **ônibus**, saindo de **Santa Cecília (SC)** — exemplos: Beto Carrero, Gramado, Rio de Janeiro.
- Viagens **únicas**: cada uma acontece numa **data específica** e só acontece quando o grupo fecha um **número mínimo de pessoas**. Cada viagem mostra barra de progresso, quantas pessoas já confirmaram e quantas faltam.
- Fundo **branco** em todo o app.
- O viajante cria conta com **e-mail e senha** (nome, CPF, telefone, data de nascimento), escolhe a viagem, clica nela para ver a descrição de como vai ser a viagem, escolhe o assento no mapa do ônibus, paga **por Pix ou cartão dentro do app** e recebe o código da passagem. Em "Minhas viagens" ele vê e pode cancelar reservas.
- **Assistente IA** dentro do app: ajuda a escolher a viagem, tira dúvidas e acompanha a reserva.
- **Painel do viajante** ("Área do viajante", entrada discreta no rodapé): perfil e reservas, com o andamento do grupo de cada viagem.
- **Painel de administração** ("Administração", entrada discreta no rodapé): acesso com **e-mail e senha criados pelo dono no primeiro acesso**. Tem Resumo (cartões clicáveis: viagens ativas, reservas confirmadas, pessoas confirmadas, viajantes cadastrados e receita), Viagens (criar, editar e excluir viagem única, com foto e descrição) e Viajantes. Clicando numa viagem, o dono vê os clientes dela com nome, telefone, e-mail, assento, código da passagem, valor e status de pagamento (**Pago** ou **Pendente**), pode marcar pago/pendente e tem o botão verde **"Chamar no WhatsApp"**, que abre a conversa no número de WhatsApp cadastrado do cliente.

Estado verificado em 06/12/2026: o catálogo tinha **1 viagem ativa** — Santa Cecília → Rio de Janeiro, em 18/12/2026, R$ 270,00, ônibus Executivo, 46 assentos, mínimo de 20 pessoas, 0 confirmadas. O catálogo antigo automático já tinha sido removido: só aparecem as viagens cadastradas no painel.

## O que está neste pacote

| Arquivo | O que é |
|---|---|
| `README.md` | Este guia (o que é o app, o que não foi exportado e por quê, passos do GitHub e do Firebase). |
| `DEPLOY-FIREBASE.md` | Passo a passo do Firebase: Hosting + Firestore + Auth, com os comandos. |
| `MODELO-DE-DADOS.md` | Modelo de dados completo e a lista das 24 ações do app, com os campos de cada uma — é a especificação para recriar o app fora do Muse. |
| `firebase.json` | **Modelo** de configuração do Firebase Hosting (apontando para a pasta `public/`). Não é o deploy do app original. |
| `firestore.rules` | **Modelo** de regras do Firestore (leitura pública das viagens, escrita só de contas logadas/admin). Precisa ser adaptado ao projeto real. |
| `storage.rules` | **Modelo** de regras do Storage (fotos das viagens: leitura pública, upload só do admin). |
| `.gitignore` | Padrão para Node/Firebase (ignora `node_modules/`, `.firebase/`, chaves e arquivos locais). |

## O que NÃO veio junto (e por quê)

1. **Código-fonte do app:** não exportável. O app é fullstack no Muse; a exportação oficial foi tentada e recusada em 06/12/2026. Não inventei um código "igual" ao original — qualquer arquivo de código aqui seria falso.
2. **Dados reais (viagens, contas, reservas, clientes):** ficam no banco do Muse e **não são levados** para o GitHub/Firebase por este pacote. As viagens, contas de viajante e reservas terão que ser **cadastradas de novo** na versão do Firebase. Os cadastros de clientes, CPFs, telefones e pagamentos **não** vão junto.
3. **E-mail e senha do painel de administração:** **não estão neste pacote** (e não devem estar em nenhum repositório). O acesso do painel foi criado pelo dono no primeiro acesso dentro do Muse. Na versão nova, o dono terá que **criar um novo e-mail e senha de admin** no primeiro acesso. Não existe senha de teste fixa — uma senha conhecida por todos daria acesso aos dados dos viajantes.
4. **Pagamento real (Pix/cartão de verdade):** o app hoje usa **pagamento em modo de teste** (simulado, nenhum valor real é cobrado). Para cobrar de verdade no Firebase é preciso criar conta num provedor de pagamento (ex.: Mercado Pago, Stripe ou outro) e ligar a integração — isso não está neste pacote.

## Passo a passo — GitHub (o Doni faz o upload)

1. No GitHub, crie um repositório novo chamado `sb-viagens` (pode ser privado; para eu conseguir ler depois, precisa estar **público**).
2. Suba **todos os arquivos desta pasta** (`README.md`, `DEPLOY-FIREBASE.md`, `MODELO-DE-DADOS.md`, `firebase.json`, `firestore.rules`, `storage.rules`, `.gitignore`) para o repositório.
3. Me passe o link do repositório. Se ele estiver público, eu consigo abrir e ler. Se estiver privado, eu não consigo ler — só você e quem você convidar.
4. **Não suba** senhas, chaves de API, tokens nem dados de clientes no GitHub.

## Passo a passo — Firebase (resumo)

O passo a passo completo com comandos está em `DEPLOY-FIREBASE.md`. Resumo:

1. Em <https://console.firebase.google.com> crie um projeto (ex.: `sb-viagens`).
2. Ative **Authentication** (e-mail/senha), **Firestore Database** e **Hosting**.
3. No computador, instale o Firebase CLI (`npm install -g firebase-tools`) e entre com `firebase login`.
4. Na pasta do projeto, rode `firebase init hosting firestore` e use os arquivos `firebase.json` e `firestore.rules` deste pacote como base.
5. **Importante:** o Firebase Hosting sozinho só hospeda a parte visual. As funções do app (login, reservas, painel de admin, Assistente IA, pagamento) precisam ser recriadas com **Cloud Functions + Firestore + Auth**, seguindo a especificação em `MODELO-DE-DADOS.md`. Isso é trabalho de desenvolvimento — não é só subir arquivos.
6. Para pagamento real, crie a conta no provedor de pagamento e ligue a integração nas Cloud Functions. Enquanto isso não existir, mantenha o pagamento em modo de teste e avise isso aos viajantes.

## Próximos passos para o Doni

1. Subir esta pasta no GitHub (repositório `sb-viagens`) e me passar o link.
2. Criar o projeto no Firebase (ou me dizer se vai pedir para um desenvolvedor fazer a recriação do app lá).
3. Decidir: manter o app rodando no Muse por enquanto (ele continua funcionando) e usar o Firebase como destino futuro, ou contratar/desenvolver a recriação no Firebase seguindo o `MODELO-DE-DADOS.md`.

---

*SB Viagens — viagens únicas de ônibus, em datas específicas, que acontecem quando o grupo fecha. Desenvolvido por DoMa TECH.*
