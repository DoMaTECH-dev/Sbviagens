# SB Turismo — código completo

Código-fonte completo e funcional do app **SB Turismo** (empresa Sandra Viagens), pronto para subir no GitHub e publicar no Firebase.

> **O que é isto:** uma recriação completa e funcional do app que rodava no Muse, escrita a partir da especificação verificada (`MODELO-DE-DADOS.md` do pacote anterior) e das 22 ações reais do app original. Não é o código original do Muse (ele não é exportável), e sim um código novo, limpo e completo, que reproduz todas as funcionalidades. Atenção: o login de teste do viajante foi removido do código — não há mais conta de teste. **No modo Firebase não existe conta de teste**: o viajante cria a própria conta em "Criar conta" (o Auth exige senha de pelo menos 6 caracteres) e nenhuma senha fixa é criada pelo navegador. Não há administração neste site: o painel mora num site separado (SB Turismo Admin).

## O que o app faz

- **Viagens únicas de ônibus saindo de Santa Cecília (SC)** — ex.: Beto Carrero, Gramado, Rio de Janeiro. Cada viagem tem data específica e só acontece quando o grupo fecha o número mínimo de pessoas (barra de progresso, quantas confirmaram e quantas faltam).
- **Página inicial (mosaico de turismo ao fundo)** mostra as viagens de teste semeadas na primeira abertura (Beto Carrero, Gramado e Rio de Janeiro, todas saindo de Santa Cecília/SC) e depois só as viagens cadastradas pela dona — sem filtro de origem/destino/data. O fundo é um mosaico denso de fotos de turismo (Rio de Janeiro, Lençóis Maranhenses, Beto Carrero, Gramado, Foz do Iguaçu, Salvador, Florianópolis, Jericoacoara, Chapada dos Veadeiros, São Paulo (Av. Paulista/MASP), Fernando de Noronha, Bonito (MS), Ouro Preto, Chapada Diamantina, Paraty, Curitiba (Jardim Botânico), Porto de Galinhas e Campos do Jordão — 18 fotos diferentes em `public/images/mosaic/`, cada uma aparecendo no máximo 2 vezes no mosaico), bem visível e colorido, com o cabeçalho, o título e os cartões brancos por cima; o azul bem clarinho #eef6fb fica como fundo caso as fotos não carreguem.
- **Clicar numa viagem** abre a tela de detalhes: foto, data e horários, seção **"Como vai ser a viagem"** (descrição), o que o ônibus oferece, andamento do grupo, vagas restantes, preço e botão **"Reservar minha vaga"**.
- **Conta do viajante** com e-mail e senha (nome, CPF, telefone, data de nascimento). As reservas ficam ligadas à conta. Em **"Minhas viagens"** dá para ver e cancelar reservas. A página inicial já abre com as viagens, sem pedir login — o login só é pedido ao reservar ou ao abrir "Minhas viagens" / "Área do viajante".
- **Mapa de assentos** do ônibus para escolher o lugar.
- **Pagamento em modo de teste** (Pix ou cartão simulados — nenhum valor real é cobrado). O modo de teste está escrito em toda a tela de pagamento.
- **Painel do viajante** — entrada discreta **"Área do viajante"** no rodapé: perfil e reservas, com o andamento do grupo de cada viagem.
- **Sem administração neste site** — este é só o site do cliente. O painel de administração (Resumo, Viagens, Viajantes, clientes da viagem com Pago/Pendente e WhatsApp) mora num site separado, o **SB Turismo Admin** (`~/workspace/sb-turismo-admin/`), que lê as mesmas coleções do Firestore (`trips`, `travelers`, `bookings`).
- Rodapé completo: links **"Política de Privacidade | Política de Cookies | Perguntas Frequentes – LGPD"** (cada um abre uma tela no próprio site com o texto resumido), **"Visite a nossa página"** com ícones do Facebook e do Instagram, e **"Copyright 2026 Todos os direitos reservados — Desenvolvido por MaDo-Tech"**. Os links das redes sociais são os reais — https://www.facebook.com/sandra.alexandre.1422 e https://www.instagram.com/sandrabelli2026/ — e ficam em `public/index.html`.

## Estrutura do projeto

```
sb-viagens-code/
├── README.md                 ← este guia
├── firebase.json             ← Hosting + Firestore + Storage + Functions
├── firestore.rules           ← regras do Firestore
├── storage.rules             ← regras do Storage (fotos das viagens)
├── .gitignore
├── public/
│   ├── index.html            ← página do app (SDK do Firebase + app.js)
│   ├── styles.css            ← todo o visual (mosaico de turismo ao fundo)
│   ├── app.js                ← todo o app (telas, reservas, painel)
│   ├── images/
│   │   ├── rio-de-janeiro.jpg, beto-carrero.jpg, gramado.jpg  ← fotos das viagens de teste
│   │   └── mosaic/           ← 18 fotos do mosaico de fundo (as 9 acima + São Paulo, Fernando de Noronha, Bonito, Ouro Preto, Chapada Diamantina, Paraty, Curitiba, Porto de Galinhas, Campos do Jordão)
│   └── firebase-config.js    ← configuração do app Web (projeto "sb-turismo", já preenchida)
└── functions/
    ├── package.json
    └── index.js              ← Cloud Functions antigas (10 do cliente + 12 da administração) — o site do cliente NÃO as chama mais (usa Auth + Firestore direto); o diretório permanece no repositório e não é usado no plano Spark.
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

No modo local, a página inicial já abre com 3 viagens de teste (Beto Carrero, Gramado e Rio de Janeiro, saindo de Santa Cecília/SC), semeadas uma única vez na primeira abertura. Se o navegador já tinha aberto o site antes das viagens de teste existirem e ficou com o banco vazio guardado, o app semeia as viagens ao abrir de novo (basta recarregar a página com a versão nova do código). Para entrar, crie a própria conta em "Criar conta". Novas viagens são cadastradas no site separado do painel — depois de excluídas, as viagens de teste não voltam.

> Aviso: no modo local os dados ficam só naquele navegador. Para valer de verdade (vários aparelhos, dados salvos na nuvem), publique no Firebase — abaixo.

## Como publicar no Firebase

O site do cliente usa **Auth + Firestore direto, sem Cloud Functions** — funciona no plano **Spark** (gratuito), sem precisar do Blaze. Não há servidor: o navegador fala com o Firebase pelo SDK Web.

### 1. Criar o projeto

1. Em <https://console.firebase.google.com> crie um projeto (ex.: `sb-turismo`).
2. Ative **Authentication** (provedor **E-mail/senha**) e **Firestore Database** (modo de produção, região `southamerica-east1`).
3. Em **Configurações do projeto → Seus apps → Web**, registre o app e copie o objeto de configuração para `public/firebase-config.js` (no projeto `sb-turismo` ele já está preenchido).

### 2. Publicar as regras do Firestore

As regras em `firestore.rules` são o que protege os dados — **publique-as antes de usar o site com viajantes reais**. No console: **Firestore Database → Regras** → cole o conteúdo de `firestore.rules` → **Publicar**. Ou, com o Firebase CLI:

```bash
firebase deploy --only firestore:rules
```

### 3. Publicar o site

```bash
firebase deploy --only hosting
```

A partir daí o app usa o Firebase (Auth + Firestore) em vez do modo local — o modo é decidido pela `apiKey` em `public/firebase-config.js`: preenchida = Firebase, vazia = local.

> Não rode `firebase deploy` sem filtro neste projeto: o `firebase.json` ainda lista `functions/`, e o deploy das funções é recusado no plano Spark. Use sempre `--only hosting` (e `--only firestore:rules` para as regras).

## Como funcionam os dois modos

| | Modo local (padrão) | Modo Firebase |
|---|---|---|
| Onde ficam os dados | `localStorage` do navegador | Firestore (nuvem) |
| Contas e senhas | Hash SHA-256 no navegador | Firebase Auth (e-mail/senha) |
| Ações (login, reserva, painel) | `app.js` (funções locais) | `app.js` direto no Firestore, sem servidor |
| Fotos das viagens | Arquivos em `public/images/` | Idem (URLs/caminhos guardados na viagem; o cliente nunca envia fotos) |

O código do navegador (`public/app.js`) chama só as 10 ações do cliente nos dois modos — só muda onde elas executam: `register`, `login`, `logout`, `me`, `listtrips`, `gettripseats`, `createbooking`, `listmybookings`, `listbookingsbycpf`, `cancelbooking`. Não há mais nenhuma chamada a Cloud Functions no site do cliente.

## Coleções do Firestore (modo Firebase)

| Coleção | Doc | Conteúdo |
|---|---|---|
| `trips` | id determinístico `santa-cecilia-<destino>\|<data>\|<hora>` | Viagem no mesmo formato do modo local: `origin`, `originState`, `destination`, `destinationState`, `date`, `departTime`, `arriveTime`, `arriveNextDay`, `durationMinutes`, `priceCents`, `busClass`, `totalSeats`, `minPeople`, `description`, `amenities`, `photos`, `imageUrl`, `cancelled`, `createdAt` — mais `takenSeats` (assentos ocupados) e `confirmedCount` (quantas pessoas confirmaram), que o cliente atualiza ao reservar/cancelar e que alimentam o andamento do grupo e as vagas sem expor as reservas dos outros viajantes. |
| `travelers` | id = uid do Auth | Perfil do viajante: `name`, `email`, `cpf`, `phone`, `birthDate`, `createdAt`. |
| `bookings` | id automático | Reserva: `tripId`, `travelerId` (= uid), `accountId` (= uid), `name`, `email`, `phone`, `cpf`, `cpfDigits`, `seat`, `code`, `amountCents`, `paymentMethod` (`pix`/`cartao`), `paymentStatus` (`pendente` — a dona marca `pago` no painel), `status` (`ativa`/`cancelled`), `cancelled`, `traveler` (nome, CPF, e-mail, telefone, nascimento) e `createdAt` (serverTimestamp). |

### Como as 3 viagens de teste vão para o Firestore

Na primeira abertura em modo Firebase, o app lê a coleção `trips`: se ela estiver **vazia**, grava as 3 viagens de teste (Rio de Janeiro R$ 270,00 em 2026-12-18, Beto Carrero R$ 129,90 em 2026-12-19 e Gramado R$ 189,90 em 2026-12-20 — todas saindo de Santa Cecília/SC, mínimo de 20 pessoas, 46 assentos) com os mesmos dados do modo local. Se já houver qualquer viagem (a dona cadastrou as dela), nada é semeado e nada é sobrescrito — as viagens de teste nunca voltam depois que a dona exclui todas as viagens, do mesmo jeito que no modo local. As regras do `firestore.rules` só permitem criar esses 3 documentos de teste (ids fixos, por usuário autenticado); se a criação for bloqueada, a página segue com as viagens que já existem e a dona cria as viagens no painel ou pelo console. O cliente nunca envia fotos: as fotos das viagens de teste são os arquivos em `public/images/` e as viagens da dona guardam URLs ou caminhos em `photos`/`imageUrl`.

## Pagamento real

O app vem em **modo de teste**: Pix e cartão são simulados e nenhum valor real é cobrado. Para cobrar de verdade, crie a conta num provedor de pagamento (ex.: Mercado Pago, Stripe) e ligue a integração dentro de `createBooking` em `public/app.js` — o ponto está marcado no código com `TODO: pagamento real`. Enquanto isso não existir, mantenha o aviso de teste e avise os viajantes.

## Segurança — leia antes de subir no GitHub

- **Nunca** suba senhas, chaves de API, tokens nem dados de clientes no GitHub. O `.gitignore` já bloqueia `.env`, chaves e `serviceAccountKey.json`. A `apiKey` em `public/firebase-config.js` é o identificador público do app Web (não é segredo): o que protege os dados são as regras do Firestore — publique-as (ver acima) e não deixe o banco em modo de teste.
- Não há login de painel neste site: a administração mora num site separado (SB Turismo Admin). O login de teste do painel (Teste / 123) foi removido daqui junto com o painel.
- O login de teste do viajante foi removido do código: não há mais conta de teste. O viajante cria a própria conta, com senha de pelo menos 6 caracteres (guardada pelo Firebase Auth no modo Firebase; com hash SHA-256 no modo local).
- As senhas são guardadas com hash (SHA-256 no modo local, Firebase Auth no modo Firebase) — nunca em texto claro.
- As regras do Firestore (`firestore.rules`) permitem que qualquer pessoa **leia** as viagens (o catálogo aparece sem login) e que cada viajante leia/escreva **só** o próprio perfil e as próprias reservas; ninguém escreve em `trips` pelo navegador, exceto criar os 3 documentos das viagens de teste e atualizar os contadores de ocupação (`takenSeats`/`confirmedCount`). O mapa de assentos e o andamento do grupo usam esses contadores públicos justamente para não expor nome, CPF e telefone das reservas de outros viajantes.

## Diferenças em relação à versão do Muse

- O código é novo, escrito do zero a partir da especificação — não é o código original do Muse, que não é exportável.
- A ação `clearseedcatalog` existe por compatibilidade, mas não há catálogo automático para limpar: a página inicial já nasce com 3 viagens de teste (semeadas uma única vez) e depois só mostra viagens criadas no painel.
- Os dados do Muse (viagens, contas, reservas e clientes) **não migram** para cá: precisam ser cadastrados de novo na versão nova. Mantenha o app do Muse no ar até a versão Firebase estar testada.

---

*SB Turismo — viagens únicas de ônibus, em datas específicas, que acontecem quando o grupo fecha. Desenvolvido por MaDo-Tech.*


<!-- MaDo-Tech -->
