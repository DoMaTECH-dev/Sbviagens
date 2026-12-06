# SB Viagens — Deploy no Firebase (passo a passo)

Guia em pt-BR para o Doni subir o SB Viagens no Firebase. Leia o `README.md` primeiro: o código-fonte original **não está neste pacote** (não é exportável do Muse), então o Firebase aqui é o destino da **recriação** do app — e não um lugar onde basta subir arquivos e o app original aparece pronto.

## 1. O que o Firebase vai hospedar

- **Hosting:** a parte visual (as telas: lista de viagens, detalhes, login, painel do viajante, painel de admin).
- **Authentication (e-mail/senha):** o login dos viajantes e o acesso do painel de administração.
- **Firestore Database:** os dados — viagens, contas, reservas, clientes (coleções descritas em `MODELO-DE-DADOS.md`).
- **Cloud Functions:** a lógica — criar reserva, marcar pago/pendente, andamento do grupo, Assistente IA e pagamento. Sem isso, o site no Hosting seria só uma página parada.
- **Storage:** as fotos das viagens enviadas no painel.

Ou seja: Hosting sozinho **não basta**. É preciso um desenvolvedor (ou o próprio Doni, seguindo o `MODELO-DE-DADOS.md`) para recriar as 24 ações do app como Cloud Functions.

## 2. Criar o projeto

1. Acesse <https://console.firebase.google.com> e entre com a conta Google do Doni.
2. Clique em **Adicionar projeto** e dê o nome `sb-viagens`.
3. Dentro do projeto, ative:
   - **Authentication** → Método de login → **E-mail/senha** → Ativar.
   - **Firestore Database** → Criar banco de dados → modo de produção → escolha a região (ex.: `southamerica-east1`, São Paulo).
   - **Hosting** → Começar.
   - **Storage** → Começar (para as fotos das viagens).
4. Em **Configurações do projeto → Contas de serviço**, guarde as credenciais com cuidado — **nunca** suba chaves no GitHub.

## 3. No computador: instalar o Firebase CLI

Precisa do Node.js instalado. Depois, no terminal:

```bash
npm install -g firebase-tools
firebase login
```

Entre com a mesma conta Google do projeto.

## 4. Preparar a pasta do projeto

```bash
mkdir sb-viagens-firebase
cd sb-viagens-firebase
firebase init hosting firestore
```

Quando perguntar, escolha o projeto `sb-viagens` e a pasta pública `public`.

Depois copie para essa pasta os arquivos deste pacote:

- `firebase.json`
- `firestore.rules`
- `.gitignore`

## 5. Regras do Firestore

O arquivo `firestore.rules` deste pacote é um **modelo**:

- qualquer pessoa pode **ler** as viagens (`trips`);
- só a conta logada lê/escreve as **próprias** reservas;
- só o **admin** escreve viagens e muda status de pagamento.

Antes de publicar, adapte as regras ao jeito que o app recriado identifica o admin (por exemplo, um campo `role: "admin"` no usuário, ou um e-mail de admin fixo nas regras). **Nunca deixe escrita aberta para qualquer pessoa.**

Publique as regras com:

```bash
firebase deploy --only firestore:rules
```

## 6. Publicar o site (Hosting)

Depois que a parte visual estiver pronta na pasta `public/` (arquivo `index.html` e demais arquivos do site recriado):

```bash
firebase deploy --only hosting
```

O Firebase vai mostrar o endereço do site, parecido com `https://sb-viagens.web.app`. Esse é o endereço que os viajantes vão abrir.

## 7. Pagamento de verdade (Pix/cartão)

Hoje o app usa **pagamento em modo de teste** — nenhum valor real é cobrado. Para cobrar de verdade:

1. Crie a conta da empresa num provedor de pagamento (ex.: Mercado Pago, Stripe ou outro).
2. Pegue as chaves do provedor e guarde como **segredos** no Firebase (nunca no GitHub e nunca no código da tela).
3. Crie a cobrança dentro de uma **Cloud Function** (o navegador do viajante nunca deve ver a chave secreta).
4. Só depois de testar com valores pequenos, avise aos viajantes que o pagamento real está ativo.

Enquanto isso não existir, mantenha o pagamento em modo de teste e deixe isso escrito no site.

## 8. O que fazer com os dados do Muse

Os dados atuais (viagens, contas, reservas) ficam no Muse e **não migram sozinhos** para o Firebase. Na estreia da versão Firebase:

1. Cadastre de novo as viagens no painel de administração (com foto e descrição).
2. Peça aos viajantes que criem a conta de novo no site novo.
3. Crie um novo e-mail e senha de admin no primeiro acesso ao painel.
4. Mantenha o app do Muse no ar até a versão Firebase estar testada, para não perder reservas.

## Checklist final

- [ ] Projeto `sb-viagens` criado no Firebase
- [ ] Auth (e-mail/senha), Firestore, Hosting e Storage ativados
- [ ] Parte visual recriada na pasta `public/` e publicada no Hosting
- [ ] Cloud Functions recriando as ações de `MODELO-DE-DADOS.md`
- [ ] Regras do Firestore publicadas e testadas (viajante não consegue editar viagem; admin consegue)
- [ ] Fotos das viagens subindo para o Storage
- [ ] Pagamento: teste mantido, ou provedor real ligado
- [ ] Novo e-mail/senha de admin criado e guardado em local seguro
- [ ] Site testado no celular antes de divulgar o endereço
