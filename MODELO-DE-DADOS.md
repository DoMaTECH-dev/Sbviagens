# SB Viagens — Modelo de dados e ações do app

Especificação levantada em 06/12/2026 a partir do app real (Space `app-de-viagens`, versão v9, nome "SB Viagens"). Serve para recriar o app fora do Muse (ex.: Firebase: Auth + Firestore + Cloud Functions + Hosting).

> Atenção: isto é a **especificação** do comportamento real, não o código original. Os campos abaixo foram verificados nas ações publicadas do app. Nada aqui foi inventado.

## Visão geral

- Origem fixa das viagens: **Santa Cecília (SC)**.
- Cada viagem é **única**: uma data específica + um número mínimo de pessoas. A viagem só acontece quando o grupo fecha o mínimo.
- Pagamento hoje: **modo de teste** (Pix ou cartão simulados, nenhum valor real cobrado).
- Fundo branco; marca **SB Viagens**; rodapé "Desenvolvido por DoMa TECH".

## Entidades (coleções sugeridas no Firestore)

### `trips` — viagem única
| Campo | Tipo | Observação |
|---|---|---|
| `id` | string | Ex.: `santa-cecilia-rio-janeiro\|2026-12-18\|00:58` |
| `origin` / `originState` | string | Ex.: Santa Cecília / SC |
| `destination` / `destinationState` | string | Ex.: Rio de Janeiro |
| `date` | string `YYYY-MM-DD` | Data específica da viagem |
| `departTime` | string `HH:MM` | Horário de saída |
| `arriveTime` / `arriveNextDay` | string / boolean | Horário de chegada; se chega no dia seguinte |
| `durationMinutes` | number | 30 a 2400 |
| `priceCents` | number | Preço em centavos (mín. 100). Ex.: 27000 = R$ 270,00 |
| `busClass` | string | Ex.: Executivo (2 a 30 caracteres) |
| `totalSeats` | number | 10 a 60 |
| `minPeople` | number | Mínimo de pessoas para a viagem acontecer (1 a 60) |
| `confirmedPeople` / `peopleNeeded` / `seatsLeft` | number | Derivados das reservas confirmadas |
| `groupStatus` | string | Ex.: `formando` (grupo formando); vira "viagem confirmada" quando fecha o mínimo |
| `description` | string | "Como vai ser a viagem" — texto que o viajante lê ao clicar na viagem (até 2000 caracteres; pode começar vazio) |
| `amenities` | string[] | Comodidades do ônibus (até 8, até 40 caracteres cada) |
| `imageUrl` | string \| null | Foto do destino (JPG, PNG ou WebP, até 6 MB), enviada no painel |

### `accounts` / `travelers` — conta do viajante
| Campo | Tipo | Observação |
|---|---|---|
| `name` | string | 3 a 120 caracteres |
| `email` | string | E-mail (único); é o login |
| `password` | string | Guardada **com hash** — nunca em texto claro |
| `cpf` | string | 11 a 18 caracteres |
| `phone` | string | Telefone/WhatsApp cadastrado (8 a 20 caracteres) — é o número usado pelo botão "Chamar no WhatsApp" (com DDI 55 quando falta) |
| `birthDate` | string `YYYY-MM-DD` | Data de nascimento |

### `bookings` — reserva
| Campo | Tipo | Observação |
|---|---|---|
| `tripId` | string | Viagem reservada |
| `seat` | number | Assento escolhido no mapa do ônibus (1 a 60) |
| `paymentMethod` | string | `pix` ou `cartao` |
| `paymentStatus` | string | `pago` ou `pendente` (o admin pode alternar; reserva de quem vai pagar depois fica pendente) |
| `code` | string | Código da passagem |
| `traveler` | objeto | Nome, CPF, e-mail, telefone e nascimento do viajante |
| `cancelled` | boolean | Reserva cancelada libera o assento |

### `admin` — acesso do painel de administração
| Campo | Tipo | Observação |
|---|---|---|
| `email` | string | E-mail do painel, criado pelo dono no **primeiro acesso** |
| `password` | string | Senha do painel, guardada com hash. Não existe senha de teste fixa. |

## As 24 ações do app (comportamento verificado)

### Viajante — conta e reservas
1. **`register`** — cria a conta do viajante (nome, e-mail, senha, CPF, telefone, nascimento) e já devolve a sessão aberta.
2. **`login`** — entra na conta do viajante com e-mail e senha e devolve a sessão.
3. **`logout`** — encerra a sessão informada (viajante ou administração).
4. **`me`** — retorna a conta do viajante dono da sessão, ou null se a sessão não vale mais.
5. **`listtrips`** — lista as viagens únicas disponíveis (data específica) cadastradas no painel, com foto, pessoas confirmadas, mínimo e status do grupo.
6. **`gettripseats`** — retorna os assentos já ocupados de uma viagem para montar o mapa do ônibus.
7. **`createbooking`** — com a sessão do viajante, atualiza o cadastro dele, confirma o pagamento de teste e cria a reserva com assento e código da passagem. Campos: `token` (sessão), `tripId`, `seat`, `paymentMethod` (`pix` ou `cartao`), `traveler` (nome, CPF, e-mail, telefone, nascimento).
8. **`listmybookings`** — lista as reservas da conta logada, mais recentes primeiro, com o status do grupo de cada viagem.
9. **`listbookingsbycpf`** — lista reservas antigas de um viajante pelo CPF (reservas feitas antes das contas existirem), mais recentes primeiro.
10. **`cancelbooking`** — cancela uma reserva da conta logada pelo código da passagem, liberando o assento.
11. **`askassistant`** — Assistente de IA do app: responde dúvidas, ajuda a escolher uma viagem única do catálogo e acompanha as reservas da conta logada. Recebe `message` e `history` (até 10 mensagens) e, opcionalmente, o `token` da sessão.

### Administração — acesso
12. **`adminsetup`** — cria o e-mail e a senha do painel de administração. Só funciona no primeiro acesso, antes de existir um acesso.
13. **`adminstatus`** — diz se o acesso do painel já foi criado, qual é o e-mail do painel e se o token é de administração.
14. **`adminlogin`** — entra no painel de administração com o e-mail e a senha do painel e devolve a sessão de administração.

### Administração — painel
15. **`adminoverview`** — dados do painel: totais, todas as viagens com o andamento do grupo, reservas recentes e viajantes cadastrados. Os cartões do Resumo são clicáveis: Viagens ativas abre a aba Viagens; Viajantes cadastrados abre a aba Viajantes; Reservas confirmadas, Pessoas confirmadas e Receita abrem telas de detalhe com a lista correspondente.
16. **`admincreatetrip`** — cria uma nova viagem única (data específica) no painel, com foto opcional do destino e descrição de como vai ser a viagem. Campos obrigatórios: `token`, `origin`, `originState`, `destination`, `destinationState`, `date`, `departTime`, `durationMinutes`, `priceCents`, `busClass`, `totalSeats`, `minPeople`. Opcionais: `description`, `amenities`, `photo` (base64 + `mimeType` JPG/PNG/WebP).
17. **`adminupdatetrip`** — edita os dados de uma viagem única (rota, data, horário, duração, preço, classe, comodidades, descrição, assentos, mínimo de pessoas e foto). O código da viagem não muda, então as reservas já feitas continuam valendo.
18. **`adminupdatetripdescription`** — atualiza só a descrição de como vai ser uma viagem (o texto que o viajante lê ao clicar na viagem).
19. **`admindeletetrip`** — exclui de vez uma viagem única, junto com as reservas de teste/antigas ligadas a ela. Se a viagem tiver reserva de viajante com conta, a exclusão é recusada para não apagar o registro do viajante — nesse caso o caminho é cancelar a viagem.
20. **`admincanceltrip`** — cancela uma viagem única no painel; ela sai do catálogo dos viajantes.
21. **`admintrippassengers`** — lista os clientes de uma viagem marcada (nome, contato, assento, código da passagem e se o pagamento está pago ou pendente). A lista só aparece quando se clica na viagem, numa tela própria — não embaixo do cartão da viagem.
22. **`adminsetpaymentstatus`** — marca o pagamento de uma reserva como pago ou pendente no painel (ex.: cliente que reservou e vai pagar depois).
23. **`clearseedcatalog`** — limpeza única pedida pelo dono: remove as viagens do catálogo inicial automático (e as reservas e clientes de teste ligados a elas) para o site mostrar só as viagens criadas no painel. Viagens com reserva de uma conta real não são apagadas: são canceladas, preservando o registro. **Já foi executada no app do Muse; não rodar de novo sem querer.**

### Telas do app (fluxo)
- **Página inicial (fundo branco):** lista só as viagens cadastradas no painel (sem filtros de origem/destino/data). Clicar na foto, no nome da rota ou no botão "Ver a viagem" abre a tela de detalhes: foto, data e horários, seção "Como vai ser a viagem", o que o ônibus oferece, andamento do grupo, vagas restantes, preço e botão "Reservar minha vaga".
- **Assistente IA:** ajuda a escolher a viagem, tira dúvidas e acompanha a reserva.
- **Área do viajante (rodapé):** perfil e reservas, com o andamento do grupo de cada viagem.
- **Administração (rodapé):** Resumo, Viagens e Viajantes. Na tela de clientes de cada viagem, ao lado do selo Pago/Pendente e do botão de marcar como pago/pendente, há o botão verde "Chamar no WhatsApp" (abre `https://wa.me/55…` com o telefone cadastrado do cliente).

## Exemplo real verificado (06/12/2026)

Uma viagem ativa no catálogo: Santa Cecília (SC) → Rio de Janeiro, 18/12/2026, saída 00:58, chegada 03:58, duração 180 min, Executivo, R$ 270,00, 46 assentos, mínimo de 20 pessoas, 0 confirmadas, grupo "formando", com foto do destino e descrição vazia (a descrever no painel).
