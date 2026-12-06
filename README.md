# SB Viagens — código completo

Código-fonte completo e funcional do app **SB Viagens** (empresa Sandra Viagens), pronto para subir no GitHub e publicar no Firebase.

> **O que é isto:** uma recriação completa e funcional do app que rodava no Muse, escrita a partir da especificação verificada (`MODELO-DE-DADOS.md` do pacote anterior) e das 23 ações reais do app original. Não é o código original do Muse (ele não é exportável), e sim um código novo, limpo e completo, que reproduz todas as funcionalidades. Nenhuma credencial está neste repositório.

## O que o app faz

- **Viagens únicas de ônibus saindo de Santa Cecília (SC)** — ex.: Beto Carrero, Gramado, Rio de Janeiro. Cada viagem tem data específica e só acontece quando o grupo fecha o número mínimo de pessoas (barra de progresso, quantas confirmaram e quantas faltam).
- **Página inicial (fundo branco)** mostra **só as viagens cadastradas no painel** — sem catálogo automático e sem filtro de origem/destino/data.
- **Clicar numa viagem** abre a tela de detalhes: foto, data e horários, seção **"Como vai ser a viagem"** (descrição), o que o ônibus oferece, andamento do grupo, vagas restantes, preço e botão **"Reservar minha vaga"**.
- **Conta do viajante** com e-mail e senha (nome, CPF, telefone, data de nascimento). As reservas ficam ligadas à conta. Em **"Minhas viagens"** dá para ver e cancelar reservas.
- **Mapa de assentos** do ônibus para escolher o lugar.
- **Pagamento em modo de teste** (Pix ou cartão simulados — nenhum valor real é cobrado). O modo de teste está escrito em toda a tela de pagamento.
- **Assistente IA** dentro do app: ajuda a escolher a viagem, tira dúvidas e acompanha a reserva. Funciona com regras sobre o catálogo e as reservas (não precisa de chave de API externa; dá para trocar por um modelo real depois — ver `functions/index.js`).
- **Painel do viajante** — entrada discreta **"Área do viajante"** no rodapé: perfil e reservas, com o andamento do grupo de cada viagem.
- **Painel de administração** — entrada discreta **"Administração"** no rodapé. Acesso com **e-mail e senha criados pelo dono no primeiro acesso** (não existe senha de teste fixa). Tem:
  - **Resumo** com cartões clicáveis (Viagens ativas, Reservas confirmadas, Pessoas confirmadas, Viajantes cadastrados e Receita) — cada um abre a lista/detalhe correspondente.
  - **Viagens**: criar nova viagem única **com foto** (JPG/PNG/WebP até 6 MB, com prévia) e descrição de como vai ser; **editar** e **excluir** (com confirmação; se a viagem tiver reserva de viajante com conta, a exclusão é recusada e o caminho é cancelar a viagem).
  - **Viajantes**: lista de viajantes cadastrados.
  - **Clientes da viagem**: clicando numa viagem, abre uma tela própria com os clientes (nome, telefone, e-mail, assento, código da passagem, valor e **Pago/Pendente**, com botão para alternar) e o botão verde **"Chamar no WhatsApp"**, que abre a conversa no número de WhatsApp cadastrado do cliente.
- Rodapé: **"Desenvolvido por DoMa TECH"**.

## Estrutura do projeto

```
sb-viagens-code/
├── README.md                 ← este guia
├── firebase.json             ← Hosting + Firestore + Storage + Functions
├── firestore.rules           ← regras do Firestore
├── storage.rules             ← regras do Storage (fotos das viagens)
├── .gitignore
├── public/
│   ├── index.html            ← página do app
│   ├── styles.css            ← todo o visual (fundo branco)
│   ├── app.js                ← todo o app (telas, reservas, painel, IA)
│   └── firebase-config.js    ← configuração do Firebase (preencher ao publicar)
└── functions/
    ├── package.json
    └── index.js              ← Cloud Functions: as 23 ações do app no servidor
```

## Como rodar no computador (sem Firebase — modo local)

O app funciona sozinho, sem nenhuma conta, guardando os dados no navegador (`localStorage`). É o jeito mais rápido de testar:

```bash
# na pasta do projeto
cd public
python3 -m http.server 8000
# abrir http://localhost:8000
```

Ou, se tiver Node:

```bash
npx serve public
```

No modo local, crie o acesso do painel em **Administração** (primeiro acesso) e cadastre a primeira viagem em **Viagens → Nova viagem única**. A página inicial começa vazia de propósito: só aparecem as viagens que o dono cadastrar.

> Aviso: no modo local os dados ficam só naquele navegador. Para valer de verdade (vários aparelhos, dados salvos na nuvem), publique no Firebase — abaixo.

## Como publicar no Firebase

### 1. Criar o projeto

1. Em <https://console.firebase.google.com> crie um projeto (ex.: `sb-viagens`).
2. Ative **Authentication** (provedor **E-mail/senha**), **Firestore Database** (modo de produção) e **Storage**.
3. Ative o plano **Blaze** (pagamento por uso) — é necessário para as Cloud Functions. Sem ele, o deploy das funções é recusado.

### 2. Configurar o projeto local

```bash
npm install -g firebase-tools
firebase login
firebase init hosting firestore storage functions
# quando perguntar, use os arquivos que já existem neste repositório
```

No console do Firebase, em **Configurações do projeto → Seus apps → Web**, copie o objeto de configuração e cole em `public/firebase-config.js`, preenchendo `apiKey`, `authDomain`, `projectId`, `storageBucket`, `messagingSenderId` e `appId`. Deixe `functionsBaseUrl` vazio por enquanto.

### 3. Publicar

```bash
firebase deploy
```

Na primeira publicação, as funções sobem e o Firebase mostra a URL delas (algo como `https://us-central1-sb-viagens.cloudfunctions.net/api`). Copie essa URL para `functionsBaseUrl` em `public/firebase-config.js` e publique de novo:

```bash
firebase deploy --only hosting
```

A partir daí o app usa o servidor (Cloud Functions + Firestore) em vez do modo local.

## Como funcionam os dois modos

| | Modo local (padrão) | Modo Firebase |
|---|---|---|
| Onde ficam os dados | `localStorage` do navegador | Firestore (nuvem) |
| Contas e senhas | Hash SHA-256 no navegador | Hash bcrypt no servidor |
| Ações (login, reserva, painel) | `app.js` (funções locais) | `functions/index.js` (Cloud Functions) |
| Fotos das viagens | Compactadas no navegador e guardadas na viagem | Idem (data URL compactada) |
| Assistente IA | Regras locais sobre viagens e reservas | Mesmas regras, no servidor |

O código do navegador (`public/app.js`) chama as mesmas 23 ações nos dois modos — só muda onde elas executam. A lista de ações está em `functions/index.js` e segue a especificação original: `register`, `login`, `logout`, `me`, `listtrips`, `gettripseats`, `createbooking`, `listmybookings`, `listbookingsbycpf`, `cancelbooking`, `askassistant`, `adminsetup`, `adminstatus`, `adminlogin`, `adminoverview`, `admincreatetrip`, `adminupdatetrip`, `adminupdatetripdescription`, `admindeletetrip`, `admincanceltrip`, `admintrippassengers`, `adminsetpaymentstatus`, `clearseedcatalog`.

## Pagamento real

O app vem em **modo de teste**: Pix e cartão são simulados e nenhum valor real é cobrado. Para cobrar de verdade, crie a conta num provedor de pagamento (ex.: Mercado Pago, Stripe) e ligue a integração dentro de `createbooking` em `functions/index.js` — o ponto está marcado no código com `TODO: pagamento real`. Enquanto isso não existir, mantenha o aviso de teste e avise os viajantes.

## Segurança — leia antes de subir no GitHub

- **Nunca** suba senhas, chaves de API, tokens nem dados de clientes no GitHub. O `.gitignore` já bloqueia `.env`, chaves e `serviceAccountKey.json`.
- Não existe senha de teste fixa do painel: o dono cria o e-mail e a senha no primeiro acesso. Se alguém souber uma senha fixa, teria acesso aos dados dos viajantes.
- As senhas são guardadas com hash (SHA-256 no modo local, bcrypt no servidor) — nunca em texto claro.

## Diferenças em relação à versão do Muse

- O código é novo, escrito do zero a partir da especificação — não é o código original do Muse, que não é exportável.
- A ação `clearseedcatalog` existe por compatibilidade, mas não há catálogo automático para limpar: a página inicial já nasce vazia e só mostra viagens criadas no painel.
- O Assistente IA usa regras sobre o catálogo e as reservas, sem chamar um modelo externo — funciona offline e sem custo. Para usar um modelo real, troque a função `askAssistant` em `functions/index.js` por uma chamada à API do provedor, guardando a chave em segredo do Firebase (`firebase functions:secrets:set`).
- Os dados do Muse (viagens, contas, reservas e clientes) **não migram** para cá: precisam ser cadastrados de novo na versão nova. Mantenha o app do Muse no ar até a versão Firebase estar testada.

---

*SB Viagens — viagens únicas de ônibus, em datas específicas, que acontecem quando o grupo fecha. Desenvolvido por DoMa TECH.*
