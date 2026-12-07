# SB Turismo — código completo

Código-fonte completo e funcional do app **SB Turismo** (empresa Sandra Viagens), pronto para subir no GitHub e publicar no Firebase.

> **O que é isto:** uma recriação completa e funcional do app que rodava no Muse, escrita a partir da especificação verificada (`MODELO-DE-DADOS.md` do pacote anterior) e das 22 ações reais do app original. Não é o código original do Muse (ele não é exportável), e sim um código novo, limpo e completo, que reproduz todas as funcionalidades. Atenção: no modo local existem dois logins de teste — o do painel (e-mail "Teste", senha "123") e o do viajante (e-mail "teste@sbviagens.com", senha "123") — senhas fracas, só para testar; crie o acesso próprio do dono e remova/troque os testes antes de usar com viajantes reais.

## O que o app faz

- **Viagens únicas de ônibus saindo de Santa Cecília (SC)** — ex.: Beto Carrero, Gramado, Rio de Janeiro. Cada viagem tem data específica e só acontece quando o grupo fecha o número mínimo de pessoas (barra de progresso, quantas confirmaram e quantas faltam).
- **Página inicial (mosaico de turismo ao fundo)** mostra as viagens de teste semeadas na primeira abertura (Beto Carrero, Gramado e Rio de Janeiro, todas saindo de Santa Cecília/SC) e depois só as viagens cadastradas no painel — sem filtro de origem/destino/data. O fundo é um mosaico denso de fotos de turismo (Rio de Janeiro, Lençóis Maranhenses, Beto Carrero, Gramado, Foz do Iguaçu, Salvador, Florianópolis, Jericoacoara, Chapada dos Veadeiros, São Paulo (Av. Paulista/MASP), Fernando de Noronha, Bonito (MS), Ouro Preto, Chapada Diamantina, Paraty, Curitiba (Jardim Botânico), Porto de Galinhas e Campos do Jordão — 18 fotos diferentes em `public/images/mosaic/`, cada uma aparecendo no máximo 2 vezes no mosaico), bem visível e colorido, com o cabeçalho, o título e os cartões brancos por cima; o azul bem clarinho #eef6fb fica como fundo caso as fotos não carreguem.
- **Clicar numa viagem** abre a tela de detalhes: foto, data e horários, seção **"Como vai ser a viagem"** (descrição), o que o ônibus oferece, andamento do grupo, vagas restantes, preço e botão **"Reservar minha vaga"**.
- **Conta do viajante** com e-mail e senha (nome, CPF, telefone, data de nascimento). As reservas ficam ligadas à conta. Em **"Minhas viagens"** dá para ver e cancelar reservas. A página inicial já abre com as viagens, sem pedir login — o login só é pedido ao reservar ou ao abrir "Minhas viagens" / "Área do viajante". Conta de teste do viajante: e-mail **teste@sbviagens.com**, senha **123** (há um botão "Entrar como viajante de teste" na tela de login; o campo de e-mail exige o e-mail completo com "@").
- **Mapa de assentos** do ônibus para escolher o lugar.
- **Pagamento em modo de teste** (Pix ou cartão simulados — nenhum valor real é cobrado). O modo de teste está escrito em toda a tela de pagamento.
- **Painel do viajante** — entrada discreta **"Área do viajante"** no rodapé: perfil e reservas, com o andamento do grupo de cada viagem.
- **Painel de administração** — entrada discreta **"Administração"** no rodapé. Acesso com **e-mail e senha criados pelo dono no primeiro acesso**, ou com o login de teste do modo local (e-mail **Teste**, senha **123** — senha fraca, só para testar; troque depois do teste). Tem:
  - **Resumo** com cartões clicáveis (Viagens ativas, Reservas confirmadas, Pessoas confirmadas, Viajantes cadastrados e Receita) — cada um abre a lista/detalhe correspondente.
  - **Viagens**: criar nova viagem única **com foto** (JPG/PNG/WebP até 6 MB, com prévia) e descrição de como vai ser; **editar** e **excluir** (com confirmação; se a viagem tiver reserva de viajante com conta, a exclusão é recusada e o caminho é cancelar a viagem).
  - **Viajantes**: lista de viajantes cadastrados.
  - **Clientes da viagem**: clicando numa viagem, abre uma tela própria com os clientes (nome, telefone, e-mail, assento, código da passagem, valor e **Pago/Pendente**, com botão para alternar) e o botão verde **"Chamar no WhatsApp"**, que abre a conversa no número de WhatsApp cadastrado do cliente.
- Rodapé completo: links **"Política de Privacidade | Política de Cookies | Perguntas Frequentes – LGPD"** (cada um abre uma tela no próprio site com o texto resumido), **"Visite a nossa página"** com ícones do Facebook e do Instagram, e **"Copyright 2026 Todos os direitos reservados — Desenvolvido por DoMa TECH"**. Os links das redes sociais são placeholders — https://www.facebook.com/sbviagens e https://www.instagram.com/sbviagens — e a dona pode trocar os endereços em `public/index.html` quando tiver as páginas oficiais.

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
│   ├── styles.css            ← todo o visual (mosaico de turismo ao fundo)
│   ├── app.js                ← todo o app (telas, reservas, painel)
│   ├── images/
│   │   ├── rio-de-janeiro.jpg, beto-carrero.jpg, gramado.jpg  ← fotos das viagens de teste
│   │   └── mosaic/           ← 18 fotos do mosaico de fundo (as 9 acima + São Paulo, Fernando de Noronha, Bonito, Ouro Preto, Chapada Diamantina, Paraty, Curitiba, Porto de Galinhas, Campos do Jordão)
│   └── firebase-config.js    ← configuração do Firebase (preencher ao publicar)
└── functions/
    ├── package.json
    └── index.js              ← Cloud Functions: as 22 ações do app no servidor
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

No modo local, a página inicial já abre com 3 viagens de teste (Beto Carrero, Gramado e Rio de Janeiro, saindo de Santa Cecília/SC), semeadas uma única vez na primeira abertura. Se o navegador já tinha aberto o site antes das viagens de teste existirem e ficou com o banco vazio guardado, o app semeia as viagens ao abrir de novo (basta recarregar a página com a versão nova do código). **TEMPORÁRIO (06/12/2026): o login do painel está desativado para teste** — clicar em **Administração** abre o painel direto, sem e-mail/senha, porque o dono não estava conseguindo entrar com o login de teste. O código de login do dono continua intacto em `public/app.js` (`adminSetup` / `adminLogin`); para reativar o login, ponha `ADMIN_LOGIN_DISABLED_FOR_TESTING = false` no início da seção da API. Reative antes do uso real: sem login, qualquer pessoa que abrir o site entra no painel e vê os dados dos viajantes. Quando o login voltar, entre no painel criando o acesso em **Administração** (primeiro acesso) ou com o login de teste (e-mail **Teste**, senha **123**); para entrar como viajante, use **teste@sbviagens.com** / **123** ou o botão "Entrar como viajante de teste" na tela de login. Cadastre novas viagens em **Viagens → Nova viagem única**. As viagens de teste podem ser editadas ou excluídas no painel — depois de excluídas, não voltam.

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

O código do navegador (`public/app.js`) chama as mesmas 22 ações nos dois modos — só muda onde elas executam. A lista de ações está em `functions/index.js` e segue a especificação original: `register`, `login`, `logout`, `me`, `listtrips`, `gettripseats`, `createbooking`, `listmybookings`, `listbookingsbycpf`, `cancelbooking`, `adminsetup`, `adminstatus`, `adminlogin`, `adminoverview`, `admincreatetrip`, `adminupdatetrip`, `adminupdatetripdescription`, `admindeletetrip`, `admincanceltrip`, `admintrippassengers`, `adminsetpaymentstatus`, `clearseedcatalog`.

## Pagamento real

O app vem em **modo de teste**: Pix e cartão são simulados e nenhum valor real é cobrado. Para cobrar de verdade, crie a conta num provedor de pagamento (ex.: Mercado Pago, Stripe) e ligue a integração dentro de `createbooking` em `functions/index.js` — o ponto está marcado no código com `TODO: pagamento real`. Enquanto isso não existir, mantenha o aviso de teste e avise os viajantes.

## Segurança — leia antes de subir no GitHub

- **Nunca** suba senhas, chaves de API, tokens nem dados de clientes no GitHub. O `.gitignore` já bloqueia `.env`, chaves e `serviceAccountKey.json`.
- Existe um login de teste do painel **só no modo local**: e-mail **Teste** (ou teste@sbviagens.com), senha **123**. É uma senha fraca e fica visível no código — use só para testar, crie o acesso próprio do dono e remova o login de teste antes de usar o site com viajantes reais, porque quem souber essa senha entra no painel e vê os dados dos viajantes.
- Existe também uma conta de teste do viajante **só no modo local**: e-mail **teste@sbviagens.com**, senha **123** (nome "Teste"). Também é senha fraca e fica visível no código (só o hash SHA-256 dela); use só para testar reservas e pagamentos em modo de teste.
- As senhas são guardadas com hash (SHA-256 no modo local, bcrypt no servidor) — nunca em texto claro.

## Diferenças em relação à versão do Muse

- O código é novo, escrito do zero a partir da especificação — não é o código original do Muse, que não é exportável.
- A ação `clearseedcatalog` existe por compatibilidade, mas não há catálogo automático para limpar: a página inicial já nasce com 3 viagens de teste (semeadas uma única vez) e depois só mostra viagens criadas no painel.
- Os dados do Muse (viagens, contas, reservas e clientes) **não migram** para cá: precisam ser cadastrados de novo na versão nova. Mantenha o app do Muse no ar até a versão Firebase estar testada.

---

*SB Turismo — viagens únicas de ônibus, em datas específicas, que acontecem quando o grupo fecha. Desenvolvido por DoMa TECH.*
