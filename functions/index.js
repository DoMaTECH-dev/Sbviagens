/* ============================================================================
   SB Viagens — Cloud Functions (servidor do app no Firebase)
   ----------------------------------------------------------------------------
   As 23 ações do app, como endpoints HTTP POST /<ação> com JSON.
   O navegador chama estas funções quando `functionsBaseUrl` está preenchido
   em `public/firebase-config.js`; sem isso, o app usa o modo local.
   Dados no Firestore:
     trips/{tripId}   — viagem única (id = origem-destino|data|hora)
     users/{uid}      — conta do viajante (senha com hash bcrypt)
     bookings/{id}    — reserva
     admin/config     — e-mail + hash bcrypt do painel (criado no 1º acesso)
     sessions/{token} — sessões de viajante e de administração
   Pagamento: MODO DE TESTE (simulado). Para cobrar de verdade, ligue o
   provedor de pagamento em createBooking — ver o TODO marcado lá.
   ============================================================================ */
const { onRequest } = require("firebase-functions/v2/https");
const admin = require("firebase-admin");
const express = require("express");
const bcrypt = require("bcryptjs");
const crypto = require("crypto");

admin.initializeApp();
const db = admin.firestore();
const ORIGIN = "Santa Cecília";
const ORIGIN_STATE = "SC";

const app = express();
app.use(express.json({ limit: "8mb" }));

/* ------------------------------ utilidades ------------------------------ */
function uid() { return "id_" + Date.now().toString(36) + crypto.randomBytes(4).toString("hex"); }
function newToken() { return crypto.randomBytes(16).toString("hex"); }
function bookingCode() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let out = "";
  for (let i = 0; i < 8; i++) out += chars[Math.floor(Math.random() * chars.length)];
  return out;
}
function money(cents) { return (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }); }
function fmtDate(iso) { if (!iso) return "—"; const [y, m, d] = iso.split("-"); return `${d}/${m}/${y}`; }
function digits(s) { return String(s || "").replace(/\D/g, ""); }
function isEmail(s) { return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(s || "").trim()); }
function err(res, status, message) { return res.status(status).json({ ok: false, error: message }); }
function tripIdFor(t) {
  const slug = (s) => String(s).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return `${slug(t.origin)}-${slug(t.destination)}|${t.date}|${t.departTime}`;
}
function tripStats(bookings, trip) {
  const confirmed = bookings.filter((b) => b.tripId === trip.id && !b.cancelled);
  const confirmedPeople = confirmed.length;
  return {
    confirmedPeople,
    peopleNeeded: Math.max(0, trip.minPeople - confirmedPeople),
    seatsLeft: Math.max(0, trip.totalSeats - confirmed.length),
    groupStatus: confirmedPeople >= trip.minPeople ? "confirmada" : "formando",
    progress: trip.minPeople > 0 ? Math.min(100, Math.round((confirmedPeople / trip.minPeople) * 100)) : 100,
  };
}
function publicTrip(trip, bookings) { return { ...trip, ...tripStats(bookings, trip) }; }
function publicAccount(a) { return { id: a.id, name: a.name, email: a.email, cpf: a.cpf, phone: a.phone, birthDate: a.birthDate }; }
function publicBooking(b, trips, bookings) {
  const trip = trips.find((t) => t.id === b.tripId);
  return {
    id: b.id, code: b.code, tripId: b.tripId, seat: b.seat,
    paymentMethod: b.paymentMethod, paymentStatus: b.paymentStatus,
    traveler: { ...b.traveler }, amountCents: b.amountCents,
    cancelled: b.cancelled, createdAt: b.createdAt,
    trip: trip ? { destination: trip.destination, destinationState: trip.destinationState, date: trip.date, departTime: trip.departTime, ...tripStats(bookings, trip) } : null,
  };
}
async function allTrips() { return (await db.collection("trips").get()).docs.map((d) => d.data()); }
async function allBookings() { return (await db.collection("bookings").get()).docs.map((d) => d.data()); }
async function getSessionDoc(token) {
  if (!token) return null;
  const snap = await db.collection("sessions").doc(token).get();
  return snap.exists ? snap.data() : null;
}
async function createSession(type, ref) {
  const tok = newToken();
  await db.collection("sessions").doc(tok).set({ type, ref, createdAt: new Date().toISOString() });
  return tok;
}
async function requireTraveler(req) {
  const session = await getSessionDoc(req.body.token);
  if (!session || session.type !== "traveler") throw Object.assign(new Error("Faça login para continuar."), { status: 401 });
  const snap = await db.collection("users").doc(session.ref).get();
  if (!snap.exists) throw Object.assign(new Error("Conta não encontrada."), { status: 401 });
  return snap.data();
}
async function requireAdmin(req) {
  const session = await getSessionDoc(req.body.token);
  if (!session || session.type !== "admin") throw Object.assign(new Error("Acesso de administração necessário."), { status: 403 });
  return true;
}
function validateTripInput(input) {
  const t = { ...input };
  t.origin = ORIGIN; t.originState = ORIGIN_STATE;
  t.destination = String(t.destination || "").trim();
  t.destinationState = String(t.destinationState || "").trim() || "SC";
  if (t.destination.length < 2 || t.destination.length > 60) throw new Error("Informe o destino da viagem.");
  if (!t.date || !/^\d{4}-\d{2}-\d{2}$/.test(t.date)) throw new Error("Informe a data da viagem.");
  if (!t.departTime || !/^\d{2}:\d{2}$/.test(t.departTime)) throw new Error("Informe o horário de saída.");
  t.durationMinutes = Number(t.durationMinutes);
  if (!t.durationMinutes || t.durationMinutes < 30 || t.durationMinutes > 2400) throw new Error("A duração precisa ser de 30 a 2400 minutos.");
  t.priceCents = Math.round(Number(t.priceCents));
  if (!t.priceCents || t.priceCents < 100) throw new Error("O preço precisa ser de pelo menos R$ 1,00.");
  t.busClass = String(t.busClass || "Executivo").trim().slice(0, 30) || "Executivo";
  t.totalSeats = Number(t.totalSeats);
  if (!t.totalSeats || t.totalSeats < 10 || t.totalSeats > 60) throw new Error("O ônibus precisa ter de 10 a 60 assentos.");
  t.minPeople = Number(t.minPeople);
  if (!t.minPeople || t.minPeople < 1 || t.minPeople > 60) throw new Error("O mínimo de pessoas precisa ser de 1 a 60.");
  t.description = String(t.description || "").slice(0, 2000);
  t.amenities = Array.isArray(t.amenities) ? t.amenities.filter(Boolean).slice(0, 8).map((a) => String(a).slice(0, 40)) : [];
  t.arriveTime = String(t.arriveTime || "").trim();
  t.arriveNextDay = !!t.arriveNextDay;
  t.imageUrl = t.imageUrl || null;
  if (!t.arriveTime) {
    const [h, m] = t.departTime.split(":").map(Number);
    const total = h * 60 + m + t.durationMinutes;
    t.arriveTime = String(Math.floor((total / 60) % 24)).padStart(2, "0") + ":" + String(total % 60).padStart(2, "0");
    t.arriveNextDay = total >= 24 * 60;
  }
  return t;
}

/* ------------------------------ Assistente IA (regras) ------------------------------ */
function assistantReply(message, trips, myBookings) {
  const norm = (s) => String(s).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  const nmsg = norm(message || "");
  const fmtTrip = (t) => `${t.origin} → ${t.destination} — ${fmtDate(t.date)} às ${t.departTime}, ${money(t.priceCents)}, ${t.confirmedPeople}/${t.minPeople} confirmados (${t.groupStatus === "confirmada" ? "viagem confirmada" : "faltam " + t.peopleNeeded + " pessoas"})`;
  if (/(minha reserva|meu codigo|codigo da passagem|acompanhar)/.test(nmsg)) {
    if (!myBookings.length) return "Você ainda não tem reservas ativas. Depois de reservar, é aqui que eu acompanho sua viagem: código da passagem, assento, data e o andamento do grupo.";
    return "Suas reservas ativas:\n" + myBookings.map((b) => `• ${b.trip ? b.trip.destination : ""} — ${b.trip ? fmtDate(b.trip.date) : ""} — assento ${b.seat} — código ${b.code} — ${b.paymentStatus === "pago" ? "Pago" : "Pendente"}`).join("\n");
  }
  if (/(mais barat|menor preco|barato)/.test(nmsg) && trips.length) {
    const t = [...trips].sort((a, b) => a.priceCents - b.priceCents)[0];
    return "A viagem mais barata agora é:\n" + fmtTrip(t) + "\nQuer que eu explique como ela vai ser? É só clicar nela na página inicial.";
  }
  const found = trips.find((t) => nmsg.includes(norm(t.destination)));
  if (found) return "Encontrei esta viagem para " + found.destination + ":\n" + fmtTrip(found) + (found.description ? "\n\nComo vai ser: " + found.description : "\n\nA descrição de como vai ser a viagem está na tela de detalhes dela.");
  if (/(quais|que viagens|lista|opcoes|destino)/.test(nmsg)) {
    if (!trips.length) return "No momento não há viagens cadastradas. Assim que o dono cadastrar uma viagem no painel, ela aparece aqui e na página inicial.";
    return "Estas são as viagens disponíveis, todas saindo de Santa Cecília (SC):\n" + trips.map((t) => "• " + fmtTrip(t)).join("\n");
  }
  if (/(como funciona|como reservo|reservar|pagar|pagamento|pix)/.test(nmsg)) {
    return "Funciona assim: você cria sua conta com e-mail e senha, escolhe a viagem, clica nela para ver como vai ser, escolhe o assento no mapa do ônibus e paga por Pix ou cartão dentro do app (modo de teste, nenhum valor real é cobrado). A viagem só acontece quando o grupo fecha o número mínimo de pessoas — você acompanha tudo em “Minhas viagens”.";
  }
  if (/(grupo|fecha|minimo|quando acontece|confirmada)/.test(nmsg)) {
    if (!trips.length) return "Cada viagem só acontece quando o grupo fecha o número mínimo de pessoas. No momento não há viagens cadastradas.";
    return "Cada viagem só acontece quando o grupo fecha o mínimo. Andamento agora:\n" + trips.map((t) => "• " + fmtTrip(t)).join("\n");
  }
  if (/(ola|oi|bom dia|boa tarde|boa noite)/.test(nmsg)) return "Olá! Eu sou o Assistente IA da SB Viagens. Posso ajudar você a escolher uma viagem, explicar como funciona a reserva e acompanhar sua viagem. Para onde você quer ir?";
  if (!trips.length) return "Posso ajudar com viagens, reservas e pagamentos. No momento não há viagens cadastradas — me pergunte de novo quando houver, ou pergunte como funciona a reserva.";
  return "Posso ajudar você a escolher uma viagem, explicar como funciona a reserva e o grupo, ou acompanhar sua reserva. Me diga um destino — por exemplo, Beto Carrero, Gramado ou Rio de Janeiro — ou pergunte “quais viagens tem?”.";
}

/* ------------------------------ rotas ------------------------------ */
app.get("/health", (req, res) => res.json({ ok: true, app: "sb-viagens" }));

// register — cria a conta do viajante e já devolve a sessão aberta
app.post("/register", async (req, res) => {
  try {
    const { name, email, password, cpf, phone, birthDate } = req.body;
    const cleanName = String(name || "").trim();
    const cleanEmail = String(email || "").trim().toLowerCase();
    if (cleanName.length < 3 || cleanName.length > 120) return err(res, 400, "Informe o nome completo.");
    if (!isEmail(cleanEmail)) return err(res, 400, "Informe um e-mail válido.");
    if (!password || password.length < 6) return err(res, 400, "A senha precisa ter pelo menos 6 caracteres.");
    if (digits(cpf).length < 11) return err(res, 400, "Informe um CPF válido.");
    if (digits(phone).length < 8) return err(res, 400, "Informe um telefone/WhatsApp válido.");
    if (!birthDate) return err(res, 400, "Informe a data de nascimento.");
    const existing = await db.collection("users").where("email", "==", cleanEmail).limit(1).get();
    if (!existing.empty) return err(res, 400, "Já existe uma conta com esse e-mail. Faça login.");
    const account = { id: uid(), name: cleanName, email: cleanEmail, passHash: await bcrypt.hash(password, 10), cpf: String(cpf).trim(), phone: String(phone).trim(), birthDate, createdAt: new Date().toISOString() };
    await db.collection("users").doc(account.id).set(account);
    const token = await createSession("traveler", account.id);
    return res.json({ ok: true, token, account: publicAccount(account) });
  } catch (e) { return err(res, 500, e.message); }
});

// login — entra na conta do viajante
app.post("/login", async (req, res) => {
  try {
    const email = String(req.body.email || "").trim().toLowerCase();
    const snap = await db.collection("users").where("email", "==", email).limit(1).get();
    if (snap.empty) return err(res, 401, "E-mail ou senha incorretos.");
    const account = snap.docs[0].data();
    if (!(await bcrypt.compare(req.body.password || "", account.passHash))) return err(res, 401, "E-mail ou senha incorretos.");
    const token = await createSession("traveler", account.id);
    return res.json({ ok: true, token, account: publicAccount(account) });
  } catch (e) { return err(res, 500, e.message); }
});

// logout — encerra a sessão informada
app.post("/logout", async (req, res) => {
  try {
    if (req.body.token) await db.collection("sessions").doc(req.body.token).delete().catch(() => {});
    return res.json({ ok: true });
  } catch (e) { return err(res, 500, e.message); }
});

// me — retorna a conta do viajante dono da sessão
app.post("/me", async (req, res) => {
  try {
    const session = await getSessionDoc(req.body.token);
    if (!session || session.type !== "traveler") return res.json({ ok: true, account: null });
    const snap = await db.collection("users").doc(session.ref).get();
    return res.json({ ok: true, account: snap.exists ? publicAccount(snap.data()) : null });
  } catch (e) { return err(res, 500, e.message); }
});

// listtrips — viagens únicas disponíveis, cadastradas no painel
app.post("/listtrips", async (req, res) => {
  try {
    const trips = await allTrips();
    const bookings = await allBookings();
    const list = trips.filter((t) => !t.cancelled).sort((a, b) => (a.date + a.departTime).localeCompare(b.date + b.departTime)).map((t) => publicTrip(t, bookings));
    return res.json({ ok: true, trips: list });
  } catch (e) { return err(res, 500, e.message); }
});

// gettripseats — assentos ocupados de uma viagem
app.post("/gettripseats", async (req, res) => {
  try {
    const bookings = await allBookings();
    const taken = bookings.filter((b) => b.tripId === req.body.tripId && !b.cancelled).map((b) => b.seat);
    return res.json({ ok: true, takenSeats: taken });
  } catch (e) { return err(res, 500, e.message); }
});

// createbooking — cria a reserva com assento e código da passagem
app.post("/createbooking", async (req, res) => {
  try {
    const account = await requireTraveler(req);
    const { tripId, seat, paymentMethod, traveler } = req.body;
    const tripSnap = await db.collection("trips").doc(tripId).get();
    if (!tripSnap.exists || tripSnap.data().cancelled) return err(res, 404, "Viagem não encontrada.");
    const trip = tripSnap.data();
    const seatNum = Number(seat);
    if (!seatNum || seatNum < 1 || seatNum > trip.totalSeats) return err(res, 400, "Escolha um assento válido.");
    const taken = await db.collection("bookings").where("tripId", "==", tripId).where("seat", "==", seatNum).where("cancelled", "==", false).limit(1).get();
    if (!taken.empty) return err(res, 400, "Esse assento já está ocupado.");
    if (!["pix", "cartao"].includes(paymentMethod)) return err(res, 400, "Escolha Pix ou cartão.");
    const t = traveler || {};
    if (!t.name || digits(t.cpf || "").length < 11) return err(res, 400, "Confira os dados do viajante (nome e CPF).");
    // TODO: pagamento real — o pagamento hoje é simulado (modo de teste).
    // Para cobrar de verdade, chame aqui o provedor de pagamento
    // (ex.: Mercado Pago, Stripe) e só crie a reserva como "pago"
    // após a confirmação do provedor; guarde o id do pagamento.
    await db.collection("users").doc(account.id).update({ name: t.name, cpf: t.cpf, phone: t.phone || account.phone, birthDate: t.birthDate || account.birthDate });
    const booking = {
      id: uid(), code: bookingCode(), tripId, accountId: account.id, seat: seatNum,
      paymentMethod, paymentStatus: "pago",
      traveler: { name: t.name, cpf: t.cpf, email: t.email || account.email, phone: t.phone || "", birthDate: t.birthDate || "" },
      amountCents: trip.priceCents, cancelled: false, createdAt: new Date().toISOString(),
    };
    await db.collection("bookings").doc(booking.id).set(booking);
    const trips = await allTrips(); const bookings = await allBookings();
    return res.json({ ok: true, booking: publicBooking(booking, trips, bookings), testMode: true });
  } catch (e) { return err(res, e.status || 500, e.message); }
});

// listmybookings — reservas da conta logada
app.post("/listmybookings", async (req, res) => {
  try {
    const account = await requireTraveler(req);
    const trips = await allTrips(); const bookings = await allBookings();
    const list = bookings.filter((b) => b.accountId === account.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map((b) => publicBooking(b, trips, bookings));
    return res.json({ ok: true, bookings: list });
  } catch (e) { return err(res, e.status || 500, e.message); }
});

// listbookingsbycpf — reservas antigas pelo CPF
app.post("/listbookingsbycpf", async (req, res) => {
  try {
    const trips = await allTrips(); const bookings = await allBookings();
    const d = digits(req.body.cpf);
    const list = bookings.filter((b) => digits(b.traveler.cpf) === d).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map((b) => publicBooking(b, trips, bookings));
    return res.json({ ok: true, bookings: list });
  } catch (e) { return err(res, 500, e.message); }
});

// cancelbooking — cancela uma reserva da conta logada, liberando o assento
app.post("/cancelbooking", async (req, res) => {
  try {
    const account = await requireTraveler(req);
    const code = String(req.body.code || "").trim().toUpperCase();
    const snap = await db.collection("bookings").where("code", "==", code).where("accountId", "==", account.id).limit(1).get();
    if (snap.empty) return err(res, 404, "Reserva não encontrada.");
    const doc = snap.docs[0];
    if (doc.data().cancelled) return err(res, 400, "Essa reserva já estava cancelada.");
    await doc.ref.update({ cancelled: true });
    return res.json({ ok: true });
  } catch (e) { return err(res, e.status || 500, e.message); }
});

// askassistant — Assistente IA do app (regras sobre o catálogo e as reservas)
app.post("/askassistant", async (req, res) => {
  try {
    const trips = await allTrips(); const bookings = await allBookings();
    const list = trips.filter((t) => !t.cancelled).map((t) => publicTrip(t, bookings));
    let myBookings = [];
    const session = await getSessionDoc(req.body.token);
    if (session && session.type === "traveler") {
      myBookings = bookings.filter((b) => b.accountId === session.ref && !b.cancelled).map((b) => publicBooking(b, trips, bookings));
    }
    return res.json({ ok: true, reply: assistantReply(req.body.message || "", list, myBookings) });
  } catch (e) { return err(res, 500, e.message); }
});

// adminstatus — diz se o acesso do painel já foi criado
app.post("/adminstatus", async (req, res) => {
  try {
    const snap = await db.collection("admin").doc("config").get();
    const session = await getSessionDoc(req.body.token);
    return res.json({ ok: true, configured: snap.exists, email: snap.exists ? snap.data().email : null, isAdmin: !!(session && session.type === "admin") });
  } catch (e) { return err(res, 500, e.message); }
});

// adminsetup — cria o e-mail e a senha do painel (só no primeiro acesso)
app.post("/adminsetup", async (req, res) => {
  try {
    const email = String(req.body.email || "").trim().toLowerCase();
    if (!isEmail(email)) return err(res, 400, "Informe um e-mail válido para o painel.");
    if (!req.body.password || req.body.password.length < 6) return err(res, 400, "A senha do painel precisa ter pelo menos 6 caracteres.");
    const ref = db.collection("admin").doc("config");
    const snap = await ref.get();
    if (snap.exists) return err(res, 400, "O acesso do painel já foi criado. Faça login.");
    await ref.set({ email, passHash: await bcrypt.hash(req.body.password, 10) });
    const token = await createSession("admin", "admin");
    return res.json({ ok: true, token, email });
  } catch (e) { return err(res, 500, e.message); }
});

// adminlogin — entra no painel de administração
app.post("/adminlogin", async (req, res) => {
  try {
    const email = String(req.body.email || "").trim().toLowerCase();
    const snap = await db.collection("admin").doc("config").get();
    if (!snap.exists) return err(res, 400, "O acesso do painel ainda não foi criado. Crie-o no primeiro acesso.");
    const adminCfg = snap.data();
    if (adminCfg.email !== email || !(await bcrypt.compare(req.body.password || "", adminCfg.passHash))) return err(res, 401, "E-mail ou senha do painel incorretos.");
    const token = await createSession("admin", "admin");
    return res.json({ ok: true, token, email });
  } catch (e) { return err(res, 500, e.message); }
});

// adminoverview — dados do painel: totais, viagens, reservas e viajantes
app.post("/adminoverview", async (req, res) => {
  try {
    await requireAdmin(req);
    const trips = await allTrips(); const bookings = await allBookings();
    const users = (await db.collection("users").get()).docs.map((d) => d.data());
    const list = trips.filter((t) => !t.cancelled).map((t) => publicTrip(t, bookings));
    const all = bookings.slice().sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map((b) => publicBooking(b, trips, bookings));
    const confirmed = all.filter((b) => !b.cancelled);
    const paidCents = confirmed.filter((b) => b.paymentStatus === "pago").reduce((n, b) => n + b.amountCents, 0);
    const pendingCents = confirmed.filter((b) => b.paymentStatus === "pendente").reduce((n, b) => n + b.amountCents, 0);
    return res.json({
      ok: true,
      stats: { activeTrips: list.length, confirmedBookings: confirmed.length, confirmedPeople: confirmed.length, travelers: users.length, revenueCents: paidCents, paidCents, pendingCents, totalCents: paidCents + pendingCents },
      trips: list, bookings: all, travelers: users.map(publicAccount),
    });
  } catch (e) { return err(res, e.status || 500, e.message); }
});

// admincreatetrip — cria uma nova viagem única (com foto e descrição)
app.post("/admincreatetrip", async (req, res) => {
  try {
    await requireAdmin(req);
    const t = validateTripInput(req.body.trip || {});
    t.id = tripIdFor(t);
    const existing = await db.collection("trips").doc(t.id).get();
    if (existing.exists && !existing.data().cancelled) return err(res, 400, "Já existe uma viagem nessa data e horário para esse destino.");
    t.cancelled = false; t.createdAt = new Date().toISOString();
    await db.collection("trips").doc(t.id).set(t);
    const bookings = await allBookings();
    return res.json({ ok: true, trip: publicTrip(t, bookings) });
  } catch (e) { return err(res, e.status || 500, e.message); }
});

// adminupdatetrip — edita os dados de uma viagem única
app.post("/adminupdatetrip", async (req, res) => {
  try {
    await requireAdmin(req);
    const ref = db.collection("trips").doc(req.body.tripId);
    const snap = await ref.get();
    if (!snap.exists) return err(res, 404, "Viagem não encontrada.");
    const t = validateTripInput({ ...snap.data(), ...(req.body.trip || {}) });
    t.id = snap.data().id; t.cancelled = snap.data().cancelled; t.createdAt = snap.data().createdAt;
    await ref.set(t);
    const bookings = await allBookings();
    return res.json({ ok: true, trip: publicTrip(t, bookings) });
  } catch (e) { return err(res, e.status || 500, e.message); }
});

// adminupdatetripdescription — atualiza só a descrição da viagem
app.post("/adminupdatetripdescription", async (req, res) => {
  try {
    await requireAdmin(req);
    const ref = db.collection("trips").doc(req.body.tripId);
    const snap = await ref.get();
    if (!snap.exists) return err(res, 404, "Viagem não encontrada.");
    await ref.update({ description: String(req.body.description || "").slice(0, 2000) });
    const bookings = await allBookings();
    return res.json({ ok: true, trip: publicTrip((await ref.get()).data(), bookings) });
  } catch (e) { return err(res, e.status || 500, e.message); }
});

// admindeletetrip — exclui uma viagem (recusada se tiver reserva com conta)
app.post("/admindeletetrip", async (req, res) => {
  try {
    await requireAdmin(req);
    const tripSnap = await db.collection("trips").doc(req.body.tripId).get();
    if (!tripSnap.exists) return err(res, 404, "Viagem não encontrada.");
    const hasAccountBooking = await db.collection("bookings").where("tripId", "==", req.body.tripId).where("cancelled", "==", false).limit(1).get();
    if (!hasAccountBooking.empty) return err(res, 400, "Essa viagem tem reserva de viajante com conta. Cancele a viagem em vez de excluir, para não apagar o registro do viajante.");
    const old = await db.collection("bookings").where("tripId", "==", req.body.tripId).get();
    const batch = db.batch();
    old.docs.forEach((d) => batch.delete(d.ref));
    batch.delete(tripSnap.ref);
    await batch.commit();
    return res.json({ ok: true });
  } catch (e) { return err(res, e.status || 500, e.message); }
});

// admincanceltrip — cancela uma viagem (sai do catálogo, reservas preservadas)
app.post("/admincanceltrip", async (req, res) => {
  try {
    await requireAdmin(req);
    const ref = db.collection("trips").doc(req.body.tripId);
    const snap = await ref.get();
    if (!snap.exists) return err(res, 404, "Viagem não encontrada.");
    await ref.update({ cancelled: true });
    return res.json({ ok: true });
  } catch (e) { return err(res, e.status || 500, e.message); }
});

// admintrippassengers — clientes de uma viagem marcada
app.post("/admintrippassengers", async (req, res) => {
  try {
    await requireAdmin(req);
    const trips = await allTrips(); const bookings = await allBookings();
    const trip = trips.find((t) => t.id === req.body.tripId);
    if (!trip) return err(res, 404, "Viagem não encontrada.");
    const passengers = bookings.filter((b) => b.tripId === req.body.tripId).sort((a, b) => a.seat - b.seat).map((b) => publicBooking(b, trips, bookings));
    return res.json({ ok: true, trip: publicTrip(trip, bookings), passengers });
  } catch (e) { return err(res, e.status || 500, e.message); }
});

// adminsetpaymentstatus — marca o pagamento como pago ou pendente
app.post("/adminsetpaymentstatus", async (req, res) => {
  try {
    await requireAdmin(req);
    if (!["pago", "pendente"].includes(req.body.paymentStatus)) return err(res, 400, "Status inválido.");
    const ref = db.collection("bookings").doc(req.body.bookingId);
    const snap = await ref.get();
    if (!snap.exists) return err(res, 404, "Reserva não encontrada.");
    await ref.update({ paymentStatus: req.body.paymentStatus });
    const trips = await allTrips(); const bookings = await allBookings();
    return res.json({ ok: true, booking: publicBooking((await ref.get()).data(), trips, bookings) });
  } catch (e) { return err(res, e.status || 500, e.message); }
});

// clearseedcatalog — compatibilidade: não há catálogo automático neste código
app.post("/clearseedcatalog", async (req, res) => {
  try {
    await requireAdmin(req);
    return res.json({ ok: true, removed: 0, note: "Não há catálogo automático para limpar." });
  } catch (e) { return err(res, e.status || 500, e.message); }
});

exports.api = onRequest({ region: "us-central1" }, app);
