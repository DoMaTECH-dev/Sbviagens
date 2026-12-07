/* ============================================================================
   SB Turismo — app completo (modo local + modo Firebase)
   ----------------------------------------------------------------------------
   MODO LOCAL (padrão): os dados ficam no navegador (localStorage). Funciona
   sem nenhuma conta. É o modo usado ao abrir o site com `python3 -m
   http.server` ou ao publicar só o Hosting. A página inicial já abre com
   as viagens (nunca com uma tela de login): o login só é pedido ao
   reservar ou ao abrir "Minhas viagens" / "Área do viajante". No modo
   local, na primeira abertura, são semeadas 3 viagens de teste saindo
   de Santa Cecília (SC) e existe um login de teste do painel (e-mail
   "Teste" ou "teste@sbviagens.com", senha "123") e uma conta de teste
   do viajante (e-mail "teste@sbviagens.com", senha "123") — senhas
   fracas, só para testar.
   MODO FIREBASE: preencha `public/firebase-config.js` com `functionsBaseUrl`
   (URL das Cloud Functions, ex.:
   https://us-central1-sb-viagens.cloudfunctions.net/api). Aí cada ação
   abaixo é enviada para o servidor, que guarda tudo no Firestore.
   As 22 ações seguem a especificação original do app (MODELO-DE-DADOS.md).
   ============================================================================ */
"use strict";

/* ------------------------------ utilidades ------------------------------ */
const $ = (sel) => document.querySelector(sel);
const app = $("#app");
const nav = $("#topNav");

const DB_KEY = "sbviagens_db_v1";
const SESSION_KEY = "sbviagens_session_v1";
const ORIGIN = "Santa Cecília";
const ORIGIN_STATE = "SC";

function uid() {
  return "id_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
}
function token() {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}
function money(cents) {
  return (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}
function fmtDate(iso) {
  if (!iso) return "—";
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y}`;
}
/* "SEX., 18 DE DEZ." — dia da semana + dia/mês, como no app do Muse. */
function fmtWeekdayDate(iso) {
  if (!iso) return "—";
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(y, m - 1, d);
  const wd = dt.toLocaleDateString("pt-BR", { weekday: "short" }).replace(".", "").toUpperCase();
  const mon = dt.toLocaleDateString("pt-BR", { month: "short" }).replace(".", "").toUpperCase();
  return `${wd}., ${String(d).padStart(2, "0")} DE ${mon}`;
}
/* 180 min → "3h" · 150 min → "2h30" · 840 min → "14h" */
function fmtDuration(min) {
  const n = Number(min) || 0;
  const h = Math.floor(n / 60), m = n % 60;
  return m ? `${h}h${String(m).padStart(2, "0")}` : `${h}h`;
}
function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
function digits(s) { return String(s || "").replace(/\D/g, ""); }
function isEmail(s) { return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(s || "").trim()); }
function waLink(phone) {
  let d = digits(phone);
  if (d.length >= 10 && d.length <= 11 && !d.startsWith("55")) d = "55" + d;
  return "https://wa.me/" + d;
}
async function sha256(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
}
function bookingCode() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let out = "";
  for (let i = 0; i < 8; i++) out += chars[Math.floor(Math.random() * chars.length)];
  return out;
}
function tripIdFor(t) {
  const slug = (s) => String(s).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return `${slug(t.origin)}-${slug(t.destination)}|${t.date}|${t.departTime}`;
}

/* ------------------------------ banco local ------------------------------ */
function emptyDb() {
  return { trips: [], accounts: [], bookings: [], admin: null, seededTestTrips: false };
}

/* Viagens de teste (modo local): semeadas uma única vez, só quando ainda
   não há nenhuma viagem guardada. Depois disso o dono é quem manda: criar,
   editar ou excluir viagens nunca traz as de teste de volta. */
const TEST_TRIPS = [
  {
    destination: "Beto Carrero", destinationState: "SC", date: "2026-12-19", departTime: "06:00",
    durationMinutes: 180, priceCents: 12990, busClass: "Executivo", totalSeats: 46, minPeople: 20,
    description: "Saída de Santa Cecília (SC) com destino ao Beto Carrero, em Penha (SC). Dia de parque com ônibus executivo, embarque no ponto combinado e paradas programadas no caminho. A viagem só acontece quando o grupo fecha o número mínimo de pessoas — garanta sua vaga e acompanhe o grupo aqui no site.",
    amenities: ["Ar-condicionado", "Poltronas reclináveis", "Wi-Fi", "Banheiro a bordo"],
    photos: ["images/beto-carrero.jpg"],
  },
  {
    destination: "Gramado", destinationState: "RS", date: "2026-12-20", departTime: "07:00",
    durationMinutes: 360, priceCents: 18990, busClass: "Executivo", totalSeats: 46, minPeople: 20,
    description: "Saída de Santa Cecília (SC) com destino a Gramado (RS). Viagem de ônibus executivo, com paradas programadas, para curtir a cidade, a gastronomia e os pontos turísticos. A viagem só acontece quando o grupo fecha o número mínimo de pessoas — garanta sua vaga e acompanhe o grupo aqui no site.",
    amenities: ["Ar-condicionado", "Poltronas reclináveis", "Wi-Fi", "Banheiro a bordo"],
    photos: ["images/gramado.jpg"],
  },
  {
    destination: "Rio de Janeiro", destinationState: "RJ", date: "2026-12-18", departTime: "00:58",
    durationMinutes: 840, priceCents: 27000, busClass: "Executivo", totalSeats: 46, minPeople: 20,
    description: "Saída de Santa Cecília (SC) com destino ao Rio de Janeiro. Viagem de ônibus executivo, com paradas programadas no caminho. O embarque é no ponto combinado e o grupo só viaja quando fecha o número mínimo de pessoas — garanta sua vaga e acompanhe o grupo aqui no site.",
    amenities: ["Ar-condicionado", "Poltronas reclináveis", "Wi-Fi", "Banheiro a bordo"],
    photos: ["images/rio-de-janeiro.jpg"],
  },
];
function seedTestTrips(db) {
  // Só não semeia se já houver viagens; quem decide se pode semear é
  // needsSeed() em loadDb() (é ele que impede as de teste de voltarem
  // depois que o dono exclui todas as viagens).
  if (db.trips.length) return;
  const now = new Date().toISOString();
  db.trips = TEST_TRIPS.map((t) => {
    const trip = validateTripInput({ origin: ORIGIN, originState: ORIGIN_STATE, ...t }, true);
    trip.id = tripIdFor(trip);
    trip.cancelled = false;
    trip.createdAt = now;
    return trip;
  });
  db.seededTestTrips = true;
}
/* Foto de cada viagem de teste, pelo id determinístico da viagem.
   Telefones que já semearam as viagens de teste antes de as fotos
   existirem ficaram com o banco guardado sem foto e o cartão vazio:
   ao abrir o site, a foto real é completada nessas viagens (só nelas,
   só quando ainda não têm nenhuma foto — foto que a dona colocou ou
   editou nunca é trocada). */
const TEST_TRIP_PHOTOS = Object.fromEntries(
  TEST_TRIPS.map((t) => [tripIdFor({ origin: ORIGIN, ...t }), t.photos[0]])
);
function backfillTestTripPhotos(db) {
  let changed = false;
  for (const trip of db.trips || []) {
    const photo = TEST_TRIP_PHOTOS[trip.id];
    if (!photo) continue;
    if (tripPhotos(trip).length) continue;
    trip.photos = [photo];
    trip.imageUrl = photo;
    changed = true;
  }
  return changed;
}
/* Conta de teste do viajante (modo local): e-mail teste@sbviagens.com,
   senha "123" (nome "Teste"). A senha é guardada só como hash SHA-256
   (sha256("123") = a665a459...7a27ae3). O viajante de teste serve para
   entrar, reservar e pagar em modo de teste — e aparece no painel, na
   aba Viajantes. É uma senha fraca, só para testar: no cadastro normal
   a senha precisa ter pelo menos 6 caracteres. */
const TEST_TRAVELER = {
  name: "Teste", email: "teste@sbviagens.com",
  passHash: "a665a45920422f9d417e4867efdc4fb8a04a1f3fff1fa07e998e86f7f7a27ae3",
  cpf: "123.456.789-09", phone: "(49) 99999-9999", birthDate: "1990-01-01",
};
function seedTestTraveler(db) {
  if (db.accounts.some((a) => a.email === TEST_TRAVELER.email)) return;
  db.accounts.push({ id: "test_traveler", ...TEST_TRAVELER, createdAt: new Date().toISOString() });
}
/* Banco vazio de verdade (sem viagens, sem contas, sem reservas e sem
   acesso do dono) = primeira abertura: semeia as viagens de teste mesmo
   que a marcação antiga diga que já foram semeadas. Isso repara celulares
   que abriram o site antes de as viagens de teste existirem e ficaram com
   o banco vazio guardado. Se o dono já tem acesso, contas ou reservas, as
   viagens de teste nunca voltam sozinhas. */
function needsSeed(db) {
  if (db.trips.length) return false;
  if (!db.seededTestTrips) return true;
  return !db.admin && !db.accounts.length && !db.bookings.length;
}
function loadDb() {
  try {
    const raw = localStorage.getItem(DB_KEY);
    if (!raw) {
      const db = emptyDb();
      seedTestTrips(db);
      seedTestTraveler(db);
      saveDb(db);
      return db;
    }
    const db = JSON.parse(raw);
    const out = { trips: db.trips || [], accounts: db.accounts || [], bookings: db.bookings || [], admin: db.admin || null, seededTestTrips: !!db.seededTestTrips };
    if (out.trips.length && !out.seededTestTrips) out.seededTestTrips = true;
    backfillTestTripPhotos(out);
    if (needsSeed(out)) seedTestTrips(out);
    seedTestTraveler(out);
    saveDb(out);
    return out;
  } catch {
    const db = emptyDb();
    seedTestTrips(db);
    seedTestTraveler(db);
    try { saveDb(db); } catch {}
    return db;
  }
}
function saveDb(db) { localStorage.setItem(DB_KEY, JSON.stringify(db)); }
function getSession() {
  try { return JSON.parse(localStorage.getItem(SESSION_KEY) || "{}"); } catch { return {}; }
}
function setSession(s) { localStorage.setItem(SESSION_KEY, JSON.stringify(s)); }

/* Derivados de uma viagem a partir das reservas confirmadas (não canceladas). */
function tripStats(db, trip) {
  const confirmed = db.bookings.filter((b) => b.tripId === trip.id && !b.cancelled);
  const confirmedPeople = confirmed.length;
  const peopleNeeded = Math.max(0, trip.minPeople - confirmedPeople);
  const seatsLeft = Math.max(0, trip.totalSeats - confirmed.length);
  const groupStatus = confirmedPeople >= trip.minPeople ? "confirmada" : "formando";
  const progress = trip.minPeople > 0 ? Math.min(100, Math.round((confirmedPeople / trip.minPeople) * 100)) : 100;
  return { confirmedPeople, peopleNeeded, seatsLeft, groupStatus, progress };
}
function tripWithStats(db, trip) {
  return { ...trip, ...tripStats(db, trip) };
}
/* Portfólio de fotos da viagem: lista de fotos; a foto única antiga
   (imageUrl) vira a primeira foto do portfólio. Sem foto, lista vazia
   e o cartão mostra o banner em gradiente com o destino. */
function tripPhotos(t) {
  const list = Array.isArray(t.photos) ? t.photos.filter((p) => typeof p === "string" && p.trim()) : [];
  if (list.length) return list;
  return t.imageUrl ? [t.imageUrl] : [];
}
function publicTrip(db, trip) {
  const t = tripWithStats(db, trip);
  const photos = tripPhotos(t);
  return { ...t, photos, imageUrl: photos[0] || null };
}

/* ------------------------------ API (mesmas 22 ações) ------------------------------ */
/* TEMPORÁRIO — login do painel DESATIVADO para teste (a pedido do dono, 06/12/2026):
   clicar em "Administração" abre o painel direto, sem e-mail/senha, porque ele
   não estava conseguindo entrar com o login de teste. O código de login do dono
   (adminSetup / adminLogin) continua intacto abaixo, só está desviado por enquanto.
   REATIVAR ANTES DO USO REAL: ponha ADMIN_LOGIN_DISABLED_FOR_TESTING = false.
   Sem login, qualquer pessoa que abrir o site entra no painel e vê os dados dos
   viajantes (nome, e-mail, telefone, CPF) e as reservas. Vale só no modo local;
   no modo Firebase o servidor continua exigindo login. */
const ADMIN_LOGIN_DISABLED_FOR_TESTING = true;
const REMOTE = (window.SB_FIREBASE && window.SB_FIREBASE.functionsBaseUrl) || "";
async function callRemote(action, body) {
  const res = await fetch(REMOTE.replace(/\/$/, "") + "/" + action, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body || {}),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ok === false) throw new Error(data.error || ("Falha na ação " + action));
  return data;
}

const Api = {
  /* --- conta do viajante --- */
  async register({ name, email, password, cpf, phone, birthDate }) {
    if (REMOTE) return callRemote("register", { name, email, password, cpf, phone, birthDate });
    name = String(name || "").trim();
    email = String(email || "").trim().toLowerCase();
    cpf = String(cpf || "").trim(); phone = String(phone || "").trim();
    if (name.length < 3 || name.length > 120) throw new Error("Informe o nome completo.");
    if (!isEmail(email)) throw new Error("Informe um e-mail válido.");
    if (!password || password.length < 6) throw new Error("A senha precisa ter pelo menos 6 caracteres.");
    if (digits(cpf).length < 11) throw new Error("Informe um CPF válido.");
    if (digits(phone).length < 8) throw new Error("Informe um telefone/WhatsApp válido.");
    if (!birthDate) throw new Error("Informe a data de nascimento.");
    const db = loadDb();
    if (db.accounts.some((a) => a.email === email)) throw new Error("Já existe uma conta com esse e-mail. Faça login.");
    const account = { id: uid(), name, email, passHash: await sha256(password), cpf, phone, birthDate, createdAt: new Date().toISOString() };
    db.accounts.push(account);
    saveDb(db);
    const tok = token();
    const s = getSession(); s.travelerToken = tok; s.travelerId = account.id; setSession(s);
    return { ok: true, token: tok, account: publicAccount(account) };
  },
  async login({ email, password }) {
    if (REMOTE) return callRemote("login", { email, password });
    email = String(email || "").trim().toLowerCase();
    const db = loadDb();
    const account = db.accounts.find((a) => a.email === email);
    if (!account || account.passHash !== (await sha256(password || ""))) throw new Error("E-mail ou senha incorretos.");
    const tok = token();
    const s = getSession(); s.travelerToken = tok; s.travelerId = account.id; setSession(s);
    return { ok: true, token: tok, account: publicAccount(account) };
  },
  async logout({ token: tok }) {
    if (REMOTE) return callRemote("logout", { token: tok });
    const s = getSession();
    if (s.travelerToken === tok) { delete s.travelerToken; delete s.travelerId; }
    if (s.adminToken === tok) { delete s.adminToken; delete s.adminTest; }
    setSession(s);
    return { ok: true };
  },
  async me({ token: tok }) {
    if (REMOTE) return callRemote("me", { token: tok });
    const s = getSession();
    if (!tok || s.travelerToken !== tok || !s.travelerId) return { ok: true, account: null };
    const db = loadDb();
    const account = db.accounts.find((a) => a.id === s.travelerId);
    return { ok: true, account: account ? publicAccount(account) : null };
  },
  /* --- viagens e reservas --- */
  async listTrips() {
    if (REMOTE) return callRemote("listtrips", {});
    const db = loadDb();
    const trips = db.trips.filter((t) => !t.cancelled).sort((a, b) => (a.date + a.departTime).localeCompare(b.date + b.departTime)).map((t) => publicTrip(db, t));
    return { ok: true, trips };
  },
  async getTripSeats({ tripId }) {
    if (REMOTE) return callRemote("gettripseats", { tripId });
    const db = loadDb();
    const taken = db.bookings.filter((b) => b.tripId === tripId && !b.cancelled).map((b) => b.seat);
    return { ok: true, takenSeats: taken };
  },
  async createBooking({ token: tok, tripId, seat, paymentMethod, traveler }) {
    if (REMOTE) return callRemote("createbooking", { token: tok, tripId, seat, paymentMethod, traveler });
    const s = getSession();
    if (!tok || s.travelerToken !== tok || !s.travelerId) throw new Error("Faça login para reservar.");
    const db = loadDb();
    const trip = db.trips.find((t) => t.id === tripId && !t.cancelled);
    if (!trip) throw new Error("Viagem não encontrada.");
    seat = Number(seat);
    if (!seat || seat < 1 || seat > trip.totalSeats) throw new Error("Escolha um assento válido.");
    if (db.bookings.some((b) => b.tripId === tripId && b.seat === seat && !b.cancelled)) throw new Error("Esse assento já está ocupado.");
    if (!["pix", "cartao"].includes(paymentMethod)) throw new Error("Escolha Pix ou cartão.");
    const t = traveler || {};
    if (!t.name || digits(t.cpf || "").length < 11) throw new Error("Confira os dados do viajante (nome e CPF).");
    // TODO: pagamento real — aqui o pagamento é simulado (modo de teste).
    // Para cobrar de verdade, ligue o provedor de pagamento neste ponto
    // e só crie a reserva como "pago" após a confirmação do provedor.
    const account = db.accounts.find((a) => a.id === s.travelerId);
    if (account) {
      account.name = t.name; account.cpf = t.cpf; account.phone = t.phone || account.phone; account.birthDate = t.birthDate || account.birthDate;
    }
    const booking = {
      id: uid(), code: bookingCode(), tripId, accountId: s.travelerId, seat,
      paymentMethod, paymentStatus: "pago",
      traveler: { name: t.name, cpf: t.cpf, email: t.email || (account && account.email) || "", phone: t.phone || "", birthDate: t.birthDate || "" },
      amountCents: trip.priceCents, cancelled: false, createdAt: new Date().toISOString(),
    };
    db.bookings.push(booking);
    saveDb(db);
    return { ok: true, booking: publicBooking(db, booking), testMode: true };
  },
  async listMyBookings({ token: tok }) {
    if (REMOTE) return callRemote("listmybookings", { token: tok });
    const s = getSession();
    if (!tok || s.travelerToken !== tok || !s.travelerId) throw new Error("Faça login para ver suas viagens.");
    const db = loadDb();
    const bookings = db.bookings.filter((b) => b.accountId === s.travelerId).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map((b) => publicBooking(db, b));
    return { ok: true, bookings };
  },
  async listBookingsByCpf({ cpf }) {
    if (REMOTE) return callRemote("listbookingsbycpf", { cpf });
    const db = loadDb();
    const d = digits(cpf);
    const bookings = db.bookings.filter((b) => digits(b.traveler.cpf) === d).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map((b) => publicBooking(db, b));
    return { ok: true, bookings };
  },
  async cancelBooking({ token: tok, code }) {
    if (REMOTE) return callRemote("cancelbooking", { token: tok, code });
    const s = getSession();
    if (!tok || s.travelerToken !== tok || !s.travelerId) throw new Error("Faça login para cancelar.");
    const db = loadDb();
    const booking = db.bookings.find((b) => b.code === String(code || "").trim().toUpperCase() && b.accountId === s.travelerId);
    if (!booking) throw new Error("Reserva não encontrada.");
    if (booking.cancelled) throw new Error("Essa reserva já estava cancelada.");
    booking.cancelled = true;
    saveDb(db);
    return { ok: true };
  },
  /* --- administração: acesso --- */
  async adminStatus({ token: tok }) {
    if (REMOTE) return callRemote("adminstatus", { token: tok });
    const db = loadDb();
    const s = getSession();
    const email = db.admin ? db.admin.email : (s.adminTest ? "teste@sbviagens.com" : null);
    return { ok: true, configured: !!db.admin, email, isAdmin: !!(tok && s.adminToken === tok) };
  },
  async adminSetup({ email, password }) {
    if (REMOTE) return callRemote("adminsetup", { email, password });
    email = String(email || "").trim().toLowerCase();
    if (!isEmail(email)) throw new Error("Informe um e-mail válido para o painel.");
    if (!password || password.length < 6) throw new Error("A senha do painel precisa ter pelo menos 6 caracteres.");
    const db = loadDb();
    if (db.admin) throw new Error("O acesso do painel já foi criado. Faça login.");
    db.admin = { email, passHash: await sha256(password) };
    saveDb(db);
    const tok = token();
    const s = getSession(); s.adminToken = tok; delete s.adminTest; setSession(s);
    return { ok: true, token: tok, email };
  },
  async adminLogin({ email, password }) {
    if (REMOTE) return callRemote("adminlogin", { email, password });
    email = String(email || "").trim().toLowerCase();
    // Login de teste (só no modo local, nunca no Firebase): e-mail "Teste"
    // (ou "teste@sbviagens.com") e senha "123". Senha fraca, só para testar
    // — o dono deve criar o acesso próprio e trocar depois do teste.
    if ((email === "teste" || email === "teste@sbviagens.com") && String(password || "") === "123") {
      const tok = token();
      const s = getSession(); s.adminToken = tok; s.adminTest = true; setSession(s);
      return { ok: true, token: tok, email: "teste@sbviagens.com", testLogin: true };
    }
    if (email === "teste" || email === "teste@sbviagens.com") throw new Error("E-mail ou senha do painel incorretos.");
    const db = loadDb();
    if (!db.admin) throw new Error("O acesso do painel ainda não foi criado. Crie-o no primeiro acesso.");
    if (db.admin.email !== email || db.admin.passHash !== (await sha256(password || ""))) throw new Error("E-mail ou senha do painel incorretos.");
    const tok = token();
    const s = getSession(); s.adminToken = tok; delete s.adminTest; setSession(s);
    return { ok: true, token: tok, email };
  },
  /* --- administração: painel --- */
  async adminOverview({ token: tok }) {
    if (REMOTE) return callRemote("adminoverview", { token: tok });
    const db = requireAdmin(dbOrThrow(tok));
    const trips = db.trips.filter((t) => !t.cancelled).map((t) => publicTrip(db, t));
    const bookings = db.bookings.slice().sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map((b) => publicBooking(db, b));
    const confirmed = bookings.filter((b) => !b.cancelled);
    const paidCents = confirmed.filter((b) => b.paymentStatus === "pago").reduce((n, b) => n + b.amountCents, 0);
    const pendingCents = confirmed.filter((b) => b.paymentStatus === "pendente").reduce((n, b) => n + b.amountCents, 0);
    const travelers = db.accounts.map((a) => publicAccount(a));
    return {
      ok: true,
      stats: {
        activeTrips: trips.length,
        confirmedBookings: confirmed.length,
        confirmedPeople: confirmed.length,
        travelers: travelers.length,
        revenueCents: paidCents, paidCents, pendingCents,
        totalCents: paidCents + pendingCents,
      },
      trips, bookings, travelers,
    };
  },
  async adminCreateTrip({ token: tok, trip }) {
    if (REMOTE) return callRemote("admincreatetrip", { token: tok, trip });
    const db = requireAdmin(dbOrThrow(tok));
    const t = validateTripInput(trip, true);
    t.id = tripIdFor(t);
    if (db.trips.some((x) => x.id === t.id && !x.cancelled)) throw new Error("Já existe uma viagem nessa data e horário para esse destino.");
    t.cancelled = false; t.createdAt = new Date().toISOString();
    db.trips.push(t);
    saveDb(db);
    return { ok: true, trip: publicTrip(db, t) };
  },
  async adminUpdateTrip({ token: tok, tripId, trip }) {
    if (REMOTE) return callRemote("adminupdatetrip", { token: tok, tripId, trip });
    const db = requireAdmin(dbOrThrow(tok));
    const existing = db.trips.find((t) => t.id === tripId);
    if (!existing) throw new Error("Viagem não encontrada.");
    const t = validateTripInput({ ...existing, ...trip }, false);
    t.id = existing.id; t.cancelled = existing.cancelled; t.createdAt = existing.createdAt;
    Object.assign(existing, t);
    saveDb(db);
    return { ok: true, trip: publicTrip(db, existing) };
  },
  async adminDeleteTrip({ token: tok, tripId }) {
    if (REMOTE) return callRemote("admindeletetrip", { token: tok, tripId });
    const db = requireAdmin(dbOrThrow(tok));
    const trip = db.trips.find((t) => t.id === tripId);
    if (!trip) throw new Error("Viagem não encontrada.");
    const hasAccountBooking = db.bookings.some((b) => b.tripId === tripId && b.accountId && !b.cancelled);
    if (hasAccountBooking) throw new Error("Essa viagem tem reserva de viajante com conta. Cancele a viagem em vez de excluir, para não apagar o registro do viajante.");
    db.bookings = db.bookings.filter((b) => b.tripId !== tripId);
    db.trips = db.trips.filter((t) => t.id !== tripId);
    saveDb(db);
    return { ok: true };
  },
  async adminCancelTrip({ token: tok, tripId }) {
    if (REMOTE) return callRemote("admincanceltrip", { token: tok, tripId });
    const db = requireAdmin(dbOrThrow(tok));
    const trip = db.trips.find((t) => t.id === tripId);
    if (!trip) throw new Error("Viagem não encontrada.");
    trip.cancelled = true;
    saveDb(db);
    return { ok: true };
  },
  async adminTripPassengers({ token: tok, tripId }) {
    if (REMOTE) return callRemote("admintrippassengers", { token: tok, tripId });
    const db = requireAdmin(dbOrThrow(tok));
    const trip = db.trips.find((t) => t.id === tripId);
    if (!trip) throw new Error("Viagem não encontrada.");
    const passengers = db.bookings.filter((b) => b.tripId === tripId).sort((a, b) => a.seat - b.seat).map((b) => publicBooking(db, b));
    return { ok: true, trip: publicTrip(db, trip), passengers };
  },
  async adminSetPaymentStatus({ token: tok, bookingId, paymentStatus }) {
    if (REMOTE) return callRemote("adminsetpaymentstatus", { token: tok, bookingId, paymentStatus });
    const db = requireAdmin(dbOrThrow(tok));
    if (!["pago", "pendente"].includes(paymentStatus)) throw new Error("Status inválido.");
    const booking = db.bookings.find((b) => b.id === bookingId);
    if (!booking) throw new Error("Reserva não encontrada.");
    booking.paymentStatus = paymentStatus;
    saveDb(db);
    return { ok: true, booking: publicBooking(db, booking) };
  },
  async clearSeedCatalog({ token: tok }) {
    if (REMOTE) return callRemote("clearseedcatalog", { token: tok });
    // Compatibilidade com o app original: não há catálogo automático aqui —
    // a página inicial já mostra só as viagens criadas no painel.
    requireAdmin(dbOrThrow(tok));
    return { ok: true, removed: 0, note: "Não há catálogo automático para limpar." };
  },
};

function dbOrThrow(tok) {
  const s = getSession();
  // TEMPORÁRIO: com o login do painel desativado para teste, as ações do
  // painel funcionam sem token no modo local. Ver ADMIN_LOGIN_DISABLED_FOR_TESTING.
  if (ADMIN_LOGIN_DISABLED_FOR_TESTING && !REMOTE) return loadDb();
  if (!tok) throw new Error("Acesso de administração necessário.");
  return loadDb();
}
function requireAdmin(db) {
  const s = getSession();
  // TEMPORÁRIO: idem acima — login do painel desativado para teste (modo local).
  if (ADMIN_LOGIN_DISABLED_FOR_TESTING && !REMOTE) return db;
  if (!s.adminToken) throw new Error("Acesso de administração necessário.");
  return db;
}
function publicAccount(a) {
  return { id: a.id, name: a.name, email: a.email, cpf: a.cpf, phone: a.phone, birthDate: a.birthDate };
}
function publicBooking(db, b) {
  const trip = db.trips.find((t) => t.id === b.tripId);
  return {
    id: b.id, code: b.code, tripId: b.tripId, seat: b.seat,
    paymentMethod: b.paymentMethod, paymentStatus: b.paymentStatus,
    traveler: { ...b.traveler }, amountCents: b.amountCents,
    cancelled: b.cancelled, createdAt: b.createdAt,
    trip: trip ? { destination: trip.destination, destinationState: trip.destinationState, date: trip.date, departTime: trip.departTime, ...tripStats(db, trip) } : null,
  };
}
function validateTripInput(input, isNew) {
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
  t.photos = Array.isArray(t.photos) ? t.photos.filter((p) => typeof p === "string" && p.trim()).slice(0, 12) : [];
  t.imageUrl = t.photos[0] || t.imageUrl || null;
  if (t.photos.length === 0 && t.imageUrl) t.photos = [t.imageUrl];
  // A chegada é sempre recalculada a partir da saída + duração, para a
  // edição (mudar a saída ou a duração) nunca deixar uma chegada velha.
  {
    const [h, m] = t.departTime.split(":").map(Number);
    const total = h * 60 + m + t.durationMinutes;
    t.arriveTime = String(Math.floor((total / 60) % 24)).padStart(2, "0") + ":" + String(total % 60).padStart(2, "0");
    t.arriveNextDay = total >= 24 * 60;
  }
  return t;
}

/* Foto da viagem: compacta no navegador (máx. 1200px, JPEG 0,8) para caber no banco. */
function processPhoto(file) {
  return new Promise((resolve, reject) => {
    if (!file) return resolve(null);
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) return reject(new Error("A foto precisa ser JPG, PNG ou WebP."));
    if (file.size > 6 * 1024 * 1024) return reject(new Error("A foto precisa ter no máximo 6 MB."));
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Não consegui ler essa foto."));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("Não consegui abrir essa foto."));
      img.onload = () => {
        const max = 1200;
        const scale = Math.min(1, max / Math.max(img.width, img.height));
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL("image/jpeg", 0.8));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

/* ------------------------------ telas (UI) ------------------------------ */
let route = { name: "home" };
let meAccount = null;
let adminAuthed = false;
let adminEmail = null;
let selectedSeat = null;
let galleryIndex = 0;
let detailTrip = null;
let adminTab = "resumo";
let adminDetail = null; // {kind:'trips'|'bookings'|'people'|'revenue'|'passengers', tripId?}
let adminShowTestLogin = false; // mostra o login (com o login de teste) antes de o dono criar o acesso
let tripFormPhotos = []; // portfólio de fotos do formulário (a 1ª é a capa)

function go(r) { route = r; selectedSeat = null; render(); window.scrollTo(0, 0); }
function alertHtml(msg, kind) {
  return msg ? `<div class="alert ${kind || "error"}" role="alert">${esc(msg)}</div>` : "";
}
async function refreshMe() {
  const s = getSession();
  meAccount = null;
  if (s.travelerToken) {
    try { const r = await Api.me({ token: s.travelerToken }); meAccount = r.account; } catch { meAccount = null; }
  }
  const st = await Api.adminStatus({ token: getSession().adminToken || null }).catch(() => ({ configured: false, isAdmin: false }));
  adminAuthed = !!st.isAdmin;
  adminEmail = st.email || null;
}
function renderNav() {
  const s = getSession();
  // Cabeçalho exatamente como no app do Muse: só logo à esquerda e,
  // deslogado, "Entrar" (texto) + "Criar conta" (laranja) à direita.
  // Sem botões "Viagens" / "Minhas viagens" no cabeçalho.
  nav.innerHTML = meAccount
    ? `<button type="button" class="nav-link" data-go="mine">Minhas viagens</button>
      <span class="small nav-name">Olá, ${esc(meAccount.name.split(" ")[0])}</span>
      <button type="button" class="nav-link" id="logoutBtn">Sair</button>`
    : `<button type="button" class="nav-link ${route.name === "auth" ? "active" : ""}" data-go="auth">Entrar</button>
      <button type="button" class="btn orange small" id="createAccountBtn" style="margin:0">Criar conta</button>`;
  nav.querySelectorAll("[data-go]").forEach((b) => b.addEventListener("click", () => go({ name: b.dataset.go })));
  const ca = $("#createAccountBtn");
  if (ca) ca.addEventListener("click", () => go({ name: "auth", mode: "register" }));
  const lo = $("#logoutBtn");
  if (lo) lo.addEventListener("click", async () => {
    await Api.logout({ token: s.travelerToken }).catch(() => {});
    go({ name: "home" });
  });
}

async function render() {
  await refreshMe();
  renderNav();
  try {
    if (route.name === "home") await renderHome();
    else if (route.name === "trip") await renderTripDetail(route.tripId);
    else if (route.name === "auth") renderAuth(route.mode || "login", route.msg);
    else if (route.name === "booking") await renderBooking(route.tripId);
    else if (route.name === "mine") await renderMyTrips();
    else if (route.name === "traveler") await renderTravelerArea();
    else if (route.name === "legal") renderLegal(route.doc || "privacy");
    else if (route.name === "admin") await renderAdmin();
    else await renderHome();
  } catch (e) {
    app.innerHTML = `<h1>Ops</h1>${alertHtml(e.message || "Algo deu errado.")}<button type="button" class="btn" onclick="location.reload()">Recarregar</button>`;
  }
}

function tripCard(t) {
  const badge = t.groupStatus === "confirmada"
    ? `<span class="badge confirmada">Viagem confirmada</span>`
    : `<span class="badge formando">Formando grupo</span>`;
  const arrive = t.arriveTime ? ` → ${esc(t.arriveTime)}${t.arriveNextDay ? " (+1 dia)" : ""}` : "";
  return `<article class="card trip clickable" data-trip="${t.id}">
    ${t.imageUrl ? `<img class="trip-photo" src="${t.imageUrl}" alt="Foto de ${esc(t.destination)}">`
      : `<div class="trip-banner" role="img" aria-label="Foto de ${esc(t.destination)}"><span>${esc(t.destination)}</span></div>`}
    <div class="trip-date">
      <span class="trip-date-day">${fmtWeekdayDate(t.date)}</span>
      <span class="trip-date-time">${esc(t.departTime)}${arrive}</span>
    </div>
    <p class="muted">Duração ${fmtDuration(t.durationMinutes)}</p>
    <p><span class="badge unique">Viagem única</span></p>
    <div class="route">${esc(t.origin)} → ${esc(t.destination)}</div>
    <p class="muted">${esc(t.busClass)}</p>
    <div class="progress" role="progressbar" aria-valuenow="${t.progress}" aria-valuemin="0" aria-valuemax="100"><div style="width:${t.progress}%"></div></div>
    <p class="small">${t.confirmedPeople} de ${t.minPeople} pessoas confirmadas · ${t.groupStatus === "confirmada" ? "grupo fechado!" : "faltam " + t.peopleNeeded + " pessoas"} · ${t.seatsLeft} vagas restantes</p>
    <p>${badge} <span class="price">${money(t.priceCents)}</span></p>
    <div class="trip-actions">
      <button type="button" class="btn small secondary">Ver a viagem</button>
      <button type="button" class="btn small orange" data-reserve="${t.id}">Reservar vaga</button>
    </div>
  </article>`;
}

async function renderHome(msg) {
  const { trips } = await Api.listTrips();
  app.innerHTML = `
    <div class="home-intro">
    <h1>Escolha sua próxima <span class="hl">aventura!</span></h1>
    <p class="lead">Todas as viagens saem de <strong>Santa Cecília (SC)</strong>: são viagens únicas, cada uma com sua data, e a saída acontece quando o grupo fecha o número mínimo de pessoas. Reserve sua vaga, pague por Pix ou cartão e acompanhe o grupo fechar.</p>
    </div>
    ${alertHtml(msg, "ok")}
    ${trips.length === 0 ? `
      <div class="card"><h2>Nenhuma viagem cadastrada ainda</h2>
      <p>As viagens aparecem aqui quando o dono cadastra no painel de administração. Se você é o dono, entre em <strong>Administração</strong> no rodapé e crie a primeira viagem única.</p></div>`
      : `<h2 class="section-title">Próximas viagens — ${trips.length} ${trips.length === 1 ? "viagem" : "viagens"}</h2>
      <div class="trip-list">${trips.map(tripCard).join("")}</div>`}
    `;
  app.querySelectorAll("[data-trip]").forEach((el) => el.addEventListener("click", () => go({ name: "trip", tripId: el.dataset.trip })));
  app.querySelectorAll("[data-reserve]").forEach((b) => b.addEventListener("click", (e) => {
    e.stopPropagation();
    const tripId = b.dataset.reserve;
    if (!meAccount) { go({ name: "auth", mode: "login", msg: "Faça login ou crie sua conta para reservar." }); return; }
    go({ name: "booking", tripId });
  }));
}

async function renderTripDetail(tripId) {
  const { trips } = await Api.listTrips();
  const t = trips.find((x) => x.id === tripId);
  if (!t) { app.innerHTML = `<h1>Viagem não encontrada</h1><button type="button" class="btn" data-go="home">Voltar</button>`; app.querySelector("[data-go]").addEventListener("click", () => go({ name: "home" })); return; }
  detailTrip = t;
  const badge = t.groupStatus === "confirmada"
    ? `<span class="badge confirmada">Viagem confirmada</span>`
    : `<span class="badge formando">Formando grupo — faltam ${t.peopleNeeded} pessoas</span>`;
  galleryIndex = 0;
  const photos = tripPhotos(t);
  const galleryHtml = photos.length > 1
    ? `<div class="gallery">
        <img class="gallery-main" id="galleryMain" src="${photos[0]}" alt="Foto de ${esc(t.destination)}">
        <div class="gallery-thumbs">${photos.map((p, i) => `<button type="button" class="gallery-thumb ${i === 0 ? "active" : ""}" data-photo="${i}" aria-label="Ver foto ${i + 1}"><img src="${p}" alt="Foto ${i + 1} de ${esc(t.destination)}"></button>`).join("")}</div>
      </div>`
    : photos.length === 1
      ? `<img class="trip-photo large" src="${photos[0]}" alt="Foto de ${esc(t.destination)}">`
      : `<div class="trip-banner large" role="img" aria-label="Foto de ${esc(t.destination)}"><span>${esc(t.destination)}</span></div>`;
  app.innerHTML = `
    <button type="button" class="btn back" data-go="home"><span class="back-arrow" aria-hidden="true">←</span> Voltar para as viagens</button>
    <h1>${esc(t.origin)} → ${esc(t.destination)}</h1>
    ${galleryHtml}
    <p class="muted">${fmtWeekdayDate(t.date)} · ${esc(t.departTime)}${t.arriveTime ? " → " + esc(t.arriveTime) + (t.arriveNextDay ? " (+1 dia)" : "") : ""} · Duração ${fmtDuration(t.durationMinutes)} · ${esc(t.busClass)} · ${t.totalSeats} assentos</p>
    <p>${badge}</p>
    <h2>Como vai ser a viagem</h2>
    ${t.description ? `<p>${esc(t.description).replace(/\n/g, "<br>")}</p>` : `<p class="muted">A descrição de como vai ser a viagem ainda será escrita pelo dono no painel.</p>`}
    <h2>O que o ônibus oferece</h2>
    ${t.amenities && t.amenities.length ? `<ul>${t.amenities.map((a) => `<li>${esc(a)}</li>`).join("")}</ul>` : `<p class="muted">Ar-condicionado e poltronas reclináveis.</p>`}
    <h2>Andamento do grupo</h2>
    <div class="progress"><div style="width:${t.progress}%"></div></div>
    <p>${t.confirmedPeople} de ${t.minPeople} pessoas confirmadas · ${t.groupStatus === "confirmada" ? "grupo fechado — a viagem vai acontecer!" : "faltam " + t.peopleNeeded + " pessoas para a viagem acontecer"} · ${t.seatsLeft} vagas restantes</p>
    <p class="price">${money(t.priceCents)}</p>
    <p class="muted">Pagamento em modo de teste (Pix ou cartão simulados).</p>
    <button type="button" class="btn" id="reserveBtn">Reservar minha vaga</button>`;
  app.querySelector("[data-go]").addEventListener("click", () => go({ name: "home" }));
  // Portfólio: tocar numa miniatura troca a foto grande.
  app.querySelectorAll("[data-photo]").forEach((thumb) => thumb.addEventListener("click", () => {
    galleryIndex = Number(thumb.dataset.photo);
    const main = $("#galleryMain");
    if (main) main.src = photos[galleryIndex];
    app.querySelectorAll("[data-photo]").forEach((x) => x.classList.toggle("active", x === thumb));
  }));
  $("#reserveBtn").addEventListener("click", () => {
    if (!meAccount) { go({ name: "auth", mode: "login", msg: "Faça login ou crie sua conta para reservar." }); return; }
    go({ name: "booking", tripId: t.id });
  });
}

/* ------------------------------ login / cadastro ------------------------------ */
function renderAuth(mode, msg) {
  const isLogin = mode !== "register";
  app.innerHTML = `
    <h1>${isLogin ? "Entrar" : "Criar sua conta"}</h1>
    ${alertHtml(msg, "info")}
    <div id="authMsg"></div>
    <form id="authForm" class="card">
      ${isLogin ? "" : `
        <label for="fName">Nome completo</label>
        <input id="fName" required minlength="3" maxlength="120" autocomplete="name">
        <div class="form-row">
          <div><label for="fCpf">CPF</label><input id="fCpf" required inputmode="numeric" placeholder="000.000.000-00"></div>
          <div><label for="fBirth">Data de nascimento</label><input id="fBirth" type="date" required></div>
        </div>
        <label for="fPhone">Telefone / WhatsApp</label>
        <input id="fPhone" required inputmode="tel" placeholder="(49) 99999-9999">`}
      <label for="fEmail">E-mail</label>
      <input id="fEmail" type="email" required autocomplete="email" placeholder="teste@sbviagens.com">
      <label for="fPass">Senha</label>
      <input id="fPass" type="password" required minlength="6" autocomplete="${isLogin ? "current-password" : "new-password"}">
      <button type="submit" class="btn">${isLogin ? "Entrar" : "Criar conta e entrar"}</button>
      <p class="small">${isLogin
        ? `Ainda não tem conta? <button type="button" class="linklike" id="switchAuth">Criar conta</button>`
        : `Já tem conta? <button type="button" class="linklike" id="switchAuth">Entrar</button>`}</p>
    </form>`;
  $("#switchAuth").addEventListener("click", () => renderAuth(isLogin ? "register" : "login"));
  if (isLogin) {
    // Login de teste do viajante: o campo de e-mail é type="email", então
    // "teste" sozinho é bloqueado pelo navegador ("inclua um @"). O botão
    // abaixo entra direto com o e-mail completo, sem precisar digitar.
    const hint = document.createElement("p");
    hint.className = "small";
    hint.innerHTML = `Para testar, use o e-mail completo <strong>teste@sbviagens.com</strong> e a senha <strong>123</strong>.`;
    $("#authForm").appendChild(hint);
    const testBtn = document.createElement("button");
    testBtn.type = "button";
    testBtn.className = "btn secondary";
    testBtn.textContent = "Entrar como viajante de teste";
    testBtn.addEventListener("click", async () => {
      const box = $("#authMsg");
      try { await Api.login({ email: "teste@sbviagens.com", password: "123" }); go({ name: "home" }); }
      catch (err) { box.innerHTML = alertHtml(err.message); }
    });
    $("#authForm").appendChild(testBtn);
  }
  $("#authForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const box = $("#authMsg");
    try {
      const email = $("#fEmail").value, password = $("#fPass").value;
      if (isLogin) {
        await Api.login({ email, password });
        go({ name: "home" });
      } else {
        await Api.register({
          name: $("#fName").value, email, password,
          cpf: $("#fCpf").value, phone: $("#fPhone").value, birthDate: $("#fBirth").value,
        });
        go({ name: "home" });
      }
    } catch (err) { box.innerHTML = alertHtml(err.message); }
  });
}

/* ------------------------------ reserva ------------------------------ */
async function renderBooking(tripId) {
  const { trips } = await Api.listTrips();
  const t = trips.find((x) => x.id === tripId);
  if (!t) return go({ name: "home" });
  const { takenSeats } = await Api.getTripSeats({ tripId });
  const taken = new Set(takenSeats);
  const me = meAccount || {};
  let payMethod = "pix";
  const seatGrid = [];
  for (let row = 0; row < Math.ceil(t.totalSeats / 4); row++) {
    for (let col = 0; col < 4; col++) {
      const seat = row * 4 + col + 1;
      if (seat > t.totalSeats) break;
      if (col === 2) seatGrid.push(`<span class="seat aisle" aria-hidden="true"></span>`);
      seatGrid.push(`<button type="button" class="seat ${taken.has(seat) ? "taken" : ""}" data-seat="${seat}" ${taken.has(seat) ? "disabled" : ""}>${seat}</button>`);
    }
  }
  app.innerHTML = `
    <button type="button" class="btn back" data-back><span class="back-arrow" aria-hidden="true">←</span> Voltar para a viagem</button>
    <h1>Reservar: ${esc(t.origin)} → ${esc(t.destination)}</h1>
    <p class="muted">${fmtDate(t.date)} · ${esc(t.departTime)} · ${money(t.priceCents)}</p>
    ${t.description ? `<h2>Como vai ser a viagem</h2><p>${esc(t.description).replace(/\n/g, "<br>")}</p>` : ""}
    <div class="test-mode">Pagamento em modo de teste — Pix ou cartão simulados, nenhum valor real é cobrado.</div>
    <div id="bookMsg"></div>
    <form id="bookForm">
      <h2>Escolha seu assento</h2>
      <div class="seatmap">${seatGrid.join("")}</div>
      <p class="legend">Cinza riscado = ocupado. Toque num assento livre para escolher. <span id="seatChosen">Nenhum assento escolhido.</span></p>
      <h2>Seus dados</h2>
      <label for="bName">Nome completo</label>
      <input id="bName" required value="${esc(me.name || "")}">
      <div class="form-row">
        <div><label for="bCpf">CPF</label><input id="bCpf" required value="${esc(me.cpf || "")}"></div>
        <div><label for="bBirth">Data de nascimento</label><input id="bBirth" type="date" required value="${esc(me.birthDate || "")}"></div>
      </div>
      <label for="bPhone">Telefone / WhatsApp</label>
      <input id="bPhone" required value="${esc(me.phone || "")}">
      <label for="bEmail">E-mail</label>
      <input id="bEmail" type="email" required value="${esc(me.email || "")}">
      <h2>Pagamento (teste)</h2>
      <label><input type="radio" name="pay" value="pix" checked style="width:auto"> Pix (teste)</label>
      <label><input type="radio" name="pay" value="cartao" style="width:auto"> Cartão (teste)</label>
      <p class="price">Total: ${money(t.priceCents)}</p>
      <button type="submit" class="btn">Confirmar reserva e pagar (teste)</button>
    </form>`;
  app.querySelector("[data-back]").addEventListener("click", () => go({ name: "trip", tripId: t.id }));
  app.querySelectorAll(".seat[data-seat]").forEach((b) => b.addEventListener("click", () => {
    app.querySelectorAll(".seat.selected").forEach((x) => x.classList.remove("selected"));
    b.classList.add("selected");
    selectedSeat = Number(b.dataset.seat);
    $("#seatChosen").textContent = "Assento escolhido: " + selectedSeat + ".";
  }));
  $("#bookForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const box = $("#bookMsg");
    if (!selectedSeat) { box.innerHTML = alertHtml("Escolha um assento no mapa do ônibus."); return; }
    payMethod = (document.querySelector('input[name="pay"]:checked') || {}).value || "pix";
    try {
      const s = getSession();
      const r = await Api.createBooking({
        token: s.travelerToken, tripId: t.id, seat: selectedSeat, paymentMethod: payMethod,
        traveler: { name: $("#bName").value, cpf: $("#bCpf").value, email: $("#bEmail").value, phone: $("#bPhone").value, birthDate: $("#bBirth").value },
      });
      app.innerHTML = `
        <h1>Reserva confirmada!</h1>
        <div class="card">
          <p><strong>Código da passagem:</strong> ${esc(r.booking.code)}</p>
          <p><strong>Viagem:</strong> ${esc(t.origin)} → ${esc(t.destination)} — ${fmtDate(t.date)} às ${esc(t.departTime)}</p>
          <p><strong>Assento:</strong> ${r.booking.seat}</p>
          <p><strong>Pagamento:</strong> ${r.booking.paymentMethod === "pix" ? "Pix" : "Cartão"} (teste) — ${r.booking.paymentStatus === "pago" ? "Pago" : "Pendente"}</p>
          <p><strong>Valor:</strong> ${money(r.booking.amountCents)}</p>
        </div>
        <p class="muted">Acompanhe o grupo e sua reserva em “Minhas viagens”.</p>
        <button type="button" class="btn" id="goMine">Ver minhas viagens</button>
        <button type="button" class="btn back" id="goHome"><span class="back-arrow" aria-hidden="true">←</span> Voltar para as viagens</button>`;
      $("#goMine").addEventListener("click", () => go({ name: "mine" }));
      $("#goHome").addEventListener("click", () => go({ name: "home" }));
    } catch (err) { box.innerHTML = alertHtml(err.message); }
  });
}

async function renderMyTrips() {
  if (!meAccount) return go({ name: "auth", mode: "login", msg: "Faça login para ver suas viagens." });
  const s = getSession();
  const { bookings } = await Api.listMyBookings({ token: s.travelerToken });
  const cpfBookings = bookings.length ? [] : (await Api.listBookingsByCpf({ cpf: meAccount.cpf })).bookings;
  const all = bookings.length ? bookings : cpfBookings;
  app.innerHTML = `
    <h1>Minhas viagens</h1>
    <p class="muted">${esc(meAccount.name)} · ${esc(meAccount.email)}</p>
    <div id="mineMsg"></div>
    ${all.length === 0 ? `<div class="card"><p>Você ainda não tem reservas. Escolha uma viagem na página inicial.</p></div>` : all.map((b) => `
      <article class="card">
        <div class="route">${esc(b.trip ? b.trip.destination : "")} — ${b.trip ? fmtDate(b.trip.date) : ""}</div>
        <p>Código da passagem: <strong>${esc(b.code)}</strong> · Assento ${b.seat} · ${b.paymentMethod === "pix" ? "Pix" : "Cartão"} (teste)</p>
        <p><span class="badge ${b.paymentStatus}">${b.paymentStatus === "pago" ? "Pago" : "Pendente"}</span>
        ${b.cancelled ? `<span class="badge cancelada">Cancelada</span>` : ""}</p>
        ${b.trip ? `<div class="progress"><div style="width:${b.trip.progress}%"></div></div>
        <p class="small">${b.trip.confirmedPeople} de ${b.trip.minPeople} confirmados · ${b.trip.groupStatus === "confirmada" ? "viagem confirmada!" : "faltam " + b.trip.peopleNeeded + " pessoas"}</p>` : ""}
        <p class="price">${money(b.amountCents)}</p>
        ${!b.cancelled ? `<button type="button" class="btn danger small" data-cancel="${esc(b.code)}">Cancelar reserva</button>` : ""}
      </article>`).join("")}
    <button type="button" class="btn secondary" data-go="home">Ver viagens</button>`;
  app.querySelector("[data-go]").addEventListener("click", () => go({ name: "home" }));
  app.querySelectorAll("[data-cancel]").forEach((btn) => btn.addEventListener("click", async () => {
    if (!confirm("Cancelar esta reserva? O assento será liberado.")) return;
    try {
      await Api.cancelBooking({ token: s.travelerToken, code: btn.dataset.cancel });
      renderMyTrips();
    } catch (err) { $("#mineMsg").innerHTML = alertHtml(err.message); }
  }));
}

async function renderTravelerArea() {
  if (!meAccount) return go({ name: "auth", mode: "login", msg: "Faça login para entrar na Área do viajante." });
  app.innerHTML = `
    <h1>Área do viajante</h1>
    <div class="card">
      <h2>Seu perfil</h2>
      <p><strong>${esc(meAccount.name)}</strong><br>${esc(meAccount.email)}<br>CPF: ${esc(meAccount.cpf)}<br>Telefone/WhatsApp: ${esc(meAccount.phone)}<br>Nascimento: ${fmtDate(meAccount.birthDate)}</p>
    </div>
    <button type="button" class="btn" id="toMine">Minhas viagens</button>
    <button type="button" class="btn secondary" data-go="home">Ver viagens</button>`;
  $("#toMine").addEventListener("click", () => go({ name: "mine" }));
  app.querySelector("[data-go]").addEventListener("click", () => go({ name: "home" }));
}

/* ------------------------------ painel de administração ------------------------------ */
/* ------------------------------ páginas do rodapé ------------------------------ */
/* Textos curtos de Política de Privacidade, Política de Cookies e FAQ – LGPD,
   abertos pelos links do rodapé. */
const LEGAL_DOCS = {
  privacy: {
    title: "Política de Privacidade",
    body: `
      <p>A SB Turismo coleta apenas os dados necessários para a sua reserva: nome, CPF, telefone, e-mail e data de nascimento.</p>
      <p>Esses dados são usados somente para identificar você, confirmar a sua vaga na viagem, organizar o grupo e entrar em contato sobre a viagem.</p>
      <p>Não vendemos nem compartilhamos os seus dados com terceiros para propaganda. Os dados ficam guardados apenas enquanto forem necessários para a viagem e para o atendimento depois dela.</p>`,
  },
  cookies: {
    title: "Política de Cookies",
    body: `
      <p>Este site usa apenas recursos essenciais para funcionar: o armazenamento local do navegador guarda a sua sessão (login) e os dados da sua reserva enquanto você navega.</p>
      <p>Não usamos cookies de publicidade nem de rastreamento de terceiros.</p>
      <p>Se você limpar os dados do navegador, precisará entrar novamente na sua conta — as suas reservas continuam salvas no sistema.</p>`,
  },
  lgpd: {
    title: "Perguntas Frequentes – LGPD",
    body: `
      <h2>O que é a LGPD?</h2>
      <p>A Lei Geral de Proteção de Dados (Lei nº 13.709/2018) protege os seus dados pessoais e garante os seus direitos sobre eles.</p>
      <h2>Quais direitos eu tenho sobre os meus dados?</h2>
      <ul>
        <li><strong>Acesso:</strong> saber quais dados seus estão guardados.</li>
        <li><strong>Correção:</strong> pedir a correção de dados errados ou desatualizados.</li>
        <li><strong>Exclusão:</strong> pedir a exclusão dos seus dados, quando não houver mais motivo para guardá-los.</li>
        <li><strong>Revogação:</strong> retirar o consentimento dado para o uso dos seus dados.</li>
      </ul>
      <h2>Como faço um pedido sobre os meus dados?</h2>
      <p>Fale com a SB Turismo pelas nossas redes sociais ou diretamente com a equipe da viagem. Atendemos pedidos de acesso, correção e exclusão de dados pessoais.</p>`,
  },
};
function renderLegal(doc) {
  const d = LEGAL_DOCS[doc] || LEGAL_DOCS.privacy;
  app.innerHTML = `<div class="legal"><button type="button" class="btn back" id="legalBack"><span class="back-arrow">←</span> Voltar para as viagens</button>
    <h1>${d.title}</h1>${d.body}
    <p class="muted">SB Turismo — viagens únicas de ônibus saindo de Santa Cecília (SC).</p></div>`;
  $("#legalBack").addEventListener("click", () => go({ name: "home" }));
}

async function renderAdmin() {
  const s = getSession();
  // TEMPORÁRIO — login do painel desativado para teste (ver
  // ADMIN_LOGIN_DISABLED_FOR_TESTING): abre o painel direto, sem a tela de
  // primeiro acesso e sem a tela de login. O código dessas telas continua
  // intacto (renderAdminSetup / renderAdminLogin) e volta a valer quando a
  // flag for posta em false.
  if (ADMIN_LOGIN_DISABLED_FOR_TESTING && !REMOTE) {
    if (!s.adminToken) { s.adminToken = token(); setSession(s); }
    adminAuthed = true;
    adminEmail = "Acesso livre — login desativado temporariamente para teste";
  } else {
    const st = await Api.adminStatus({ token: s.adminToken || null });
    if (st.configured) adminShowTestLogin = false;
    if (!st.configured && !adminShowTestLogin) return renderAdminSetup();
    if (!adminAuthed) return renderAdminLogin();
  }
  const ov = await Api.adminOverview({ token: s.adminToken });
  const stats = ov.stats;
  const trips = ov.trips, bookings = ov.bookings, travelers = ov.travelers;
  const paid = bookings.filter((b) => !b.cancelled && b.paymentStatus === "pago");
  const pending = bookings.filter((b) => !b.cancelled && b.paymentStatus === "pendente");

  let body = "";
  if (adminDetail) {
    body = renderAdminDetail(adminDetail, { trips, bookings, travelers, stats });
  } else if (adminTab === "resumo") {
    body = `
      <div class="stat-grid">
        <button type="button" class="stat" data-detail="trips"><span class="num">${stats.activeTrips}</span><br><span class="lbl">Viagens ativas</span></button>
        <button type="button" class="stat" data-detail="bookings"><span class="num">${stats.confirmedBookings}</span><br><span class="lbl">Reservas confirmadas</span></button>
        <button type="button" class="stat" data-detail="people"><span class="num">${stats.confirmedPeople}</span><br><span class="lbl">Pessoas confirmadas</span></button>
        <button type="button" class="stat" data-detail="travelers"><span class="num">${stats.travelers}</span><br><span class="lbl">Viajantes cadastrados</span></button>
      </div>
      <button type="button" class="stat revenue-stat" data-detail="revenue"><span class="lbl">Receita (teste)</span><span class="num">${money(stats.revenueCents)}</span></button>
      <p class="muted">Cada viagem só acontece quando o grupo fecha o mínimo de pessoas. Acompanhe o andamento de cada grupo na aba Viagens. Toque num cartão para abrir as informações.</p>`;
  } else if (adminTab === "viagens") {
    body = `
      <button type="button" class="btn" id="newTripBtn">+ Nova viagem única</button>
      <button type="button" class="btn secondary" id="exampleTripBtn">Criar viagem de exemplo</button>
      <div id="tripFormSlot"></div>
      <div id="adminMsg"></div>
      ${trips.length === 0 ? `<div class="card"><p>Nenhuma viagem cadastrada. Crie a primeira viagem única — ela aparece na página inicial para os viajantes.</p></div>` : trips.map((t) => `
        <article class="card">
          ${t.imageUrl ? `<img class="trip-photo" src="${t.imageUrl}" alt="Foto de ${esc(t.destination)}">` : ""}
          <div class="route">${esc(t.origin)} → ${esc(t.destination)}</div>
          <p class="muted">${fmtDate(t.date)} · ${esc(t.departTime)} · ${money(t.priceCents)} · ${t.confirmedPeople}/${t.minPeople} confirmados · ${t.seatsLeft} vagas</p>
          <div class="progress"><div style="width:${t.progress}%"></div></div>
          ${t.description ? "" : `<p class="small" style="color:var(--amber)">Sem descrição — escreva como vai ser a viagem.</p>`}
          <div class="row-actions">
            <button type="button" class="btn small" data-passengers="${t.id}">Ver clientes da viagem</button>
            <button type="button" class="btn small secondary" data-edit="${t.id}">Editar viagem</button>
            <button type="button" class="btn small danger" data-delete="${t.id}">Excluir viagem</button>
            <button type="button" class="btn small secondary" data-cancel-trip="${t.id}">Cancelar viagem</button>
          </div>
        </article>`).join("")}`;
  } else if (adminTab === "viajantes") {
    body = travelers.length === 0 ? `<div class="card"><p>Nenhum viajante cadastrado ainda.</p></div>` : `
      <div class="table-scroll"><table><thead><tr><th>Nome</th><th>E-mail</th><th>Telefone</th><th>CPF</th></tr></thead><tbody>
      ${travelers.map((a) => `<tr><td data-label="Nome">${esc(a.name)}</td><td data-label="E-mail">${esc(a.email)}</td><td data-label="Telefone">${esc(a.phone)}</td><td data-label="CPF">${esc(a.cpf)}</td></tr>`).join("")}
      </tbody></table></div>`;
  }

  app.innerHTML = `
    <h1>Painel de administração</h1>
    ${(ADMIN_LOGIN_DISABLED_FOR_TESTING && !REMOTE)
      ? `<p class="alert info">⚠️ Acesso livre para teste — o login do painel está desativado temporariamente. Qualquer pessoa que abrir o site entra aqui. Reative o login antes do uso real.</p>`
      : `<p class="muted">Logado como ${esc(adminEmail || "")}</p>`}
    ${adminDetail ? `<button type="button" class="btn back small" id="backAdminBtn"><span class="back-arrow" aria-hidden="true">←</span> Voltar</button>` : ""}
    <div class="tabs">
      <button type="button" class="tab ${adminTab === "resumo" && !adminDetail ? "active" : ""}" data-tab="resumo">Resumo</button>
      <button type="button" class="tab ${adminTab === "viagens" && !adminDetail ? "active" : ""}" data-tab="viagens">Viagens</button>
      <button type="button" class="tab ${adminTab === "viajantes" && !adminDetail ? "active" : ""}" data-tab="viajantes">Viajantes</button>
    </div>
    <div id="adminBody">${body}</div>
    <div class="admin-exit"><button type="button" class="btn back small" data-go="home"><span class="back-arrow" aria-hidden="true">←</span> Voltar ao site</button><button type="button" class="btn secondary small" id="adminLogoutBtn">Sair do painel</button></div>`;

  app.querySelector("[data-go]").addEventListener("click", () => go({ name: "home" }));
  $("#adminLogoutBtn").addEventListener("click", async () => {
    await Api.logout({ token: s.adminToken }).catch(() => {});
    adminTab = "resumo"; adminDetail = null;
    go({ name: "home" });
  });
  const back = $("#backAdminBtn");
  if (back) back.addEventListener("click", () => { adminDetail = null; render(); });
  app.querySelectorAll("[data-open-trip]").forEach((b) => b.addEventListener("click", () => { adminDetail = { kind: "passengers", tripId: b.dataset.openTrip }; render(); }));
  app.querySelectorAll("[data-tab]").forEach((b) => b.addEventListener("click", () => { adminTab = b.dataset.tab; adminDetail = null; render(); }));
  app.querySelectorAll("[data-detail]").forEach((b) => b.addEventListener("click", () => { adminDetail = { kind: b.dataset.detail }; render(); }));

  if (adminTab === "viagens" && !adminDetail) {
    // Abrir o formulário de edição: se algo falhar (ex.: não conseguir
    // carregar as viagens), mostra o erro em vez de não acontecer nada.
    const openTripForm = (editTripId) => renderTripForm(editTripId).catch((err) => {
      const m = $("#adminMsg");
      if (m) m.innerHTML = alertHtml(err.message);
    });
    $("#newTripBtn").addEventListener("click", () => openTripForm(null));
    $("#exampleTripBtn").addEventListener("click", async () => {
      try {
        await Api.adminCreateTrip({
          token: s.adminToken,
          trip: { origin: ORIGIN, originState: ORIGIN_STATE, destination: "Rio de Janeiro", destinationState: "RJ", date: "2026-12-18", departTime: "00:58", durationMinutes: 180, priceCents: 27000, busClass: "Executivo", totalSeats: 46, minPeople: 20, description: "Saída de Santa Cecília (SC) com destino ao Rio de Janeiro. Viagem de ônibus executivo, com paradas programadas. O embarque é no ponto combinado e o grupo só viaja quando fecha o número mínimo de pessoas.", amenities: ["Ar-condicionado", "Poltronas reclináveis", "Wi-Fi", "Banheiro a bordo"], photos: ["images/rio-de-janeiro.jpg"], imageUrl: "images/rio-de-janeiro.jpg" },
        });
        render();
      } catch (err) { $("#adminMsg").innerHTML = alertHtml(err.message); }
    });
    app.querySelectorAll("[data-passengers]").forEach((b) => b.addEventListener("click", () => { adminDetail = { kind: "passengers", tripId: b.dataset.passengers }; render(); }));
    app.querySelectorAll("[data-edit]").forEach((b) => b.addEventListener("click", () => openTripForm(b.dataset.edit)));
    app.querySelectorAll("[data-delete]").forEach((b) => b.addEventListener("click", async () => {
      if (!confirm("Excluir esta viagem de vez? Essa ação não pode ser desfeita.")) return;
      if (!confirm("Confirmar a exclusão da viagem?")) return;
      try { await Api.adminDeleteTrip({ token: s.adminToken, tripId: b.dataset.delete }); render(); }
      catch (err) { $("#adminMsg").innerHTML = alertHtml(err.message); }
    }));
    app.querySelectorAll("[data-cancel-trip]").forEach((b) => b.addEventListener("click", async () => {
      if (!confirm("Cancelar esta viagem? Ela sai do catálogo dos viajantes, mas as reservas são preservadas.")) return;
      try { await Api.adminCancelTrip({ token: s.adminToken, tripId: b.dataset.cancelTrip }); render(); }
      catch (err) { $("#adminMsg").innerHTML = alertHtml(err.message); }
    }));
  }
  if (adminDetail && adminDetail.kind === "passengers") bindPassengers(adminDetail.tripId);
}

function renderAdminDetail(detail, data) {
  const { trips, bookings, travelers } = data;
  if (detail.kind === "trips") {
    return `<h2>Viagens ativas (${trips.length})</h2>` + (trips.length ? trips.map((t) => `
      <article class="card clickable" data-open-trip="${t.id}">
        <div class="route">${esc(t.origin)} → ${esc(t.destination)}</div>
        <p class="muted">${fmtDate(t.date)} · ${esc(t.departTime)} · ${money(t.priceCents)} · ${t.confirmedPeople}/${t.minPeople} confirmados</p>
      </article>`).join("") : `<p class="muted">Nenhuma viagem ativa.</p>`);
  }
  if (detail.kind === "bookings") {
    const list = bookings.filter((b) => !b.cancelled);
    return `<h2>Reservas confirmadas (${list.length})</h2>` + bookingTable(list, true);
  }
  if (detail.kind === "people") {
    const byTrip = {};
    bookings.filter((b) => !b.cancelled).forEach((b) => { (byTrip[b.tripId] = byTrip[b.tripId] || []).push(b); });
    const keys = Object.keys(byTrip);
    if (!keys.length) return `<h2>Pessoas confirmadas por viagem</h2><p class="muted">Nenhuma pessoa confirmada.</p>`;
    return `<h2>Pessoas confirmadas por viagem</h2>` + keys.map((tripId) => {
      const t = trips.find((x) => x.id === tripId);
      return `<h3>${t ? esc(t.origin) + " → " + esc(t.destination) + " — " + fmtDate(t.date) : esc(tripId)} (${byTrip[tripId].length})</h3>` + bookingTable(byTrip[tripId], true);
    }).join("");
  }
  if (detail.kind === "travelers") {
    return `<h2>Viajantes cadastrados (${travelers.length})</h2>` + (travelers.length ? `
      <div class="table-scroll"><table><thead><tr><th>Nome</th><th>E-mail</th><th>Telefone</th><th>CPF</th></tr></thead><tbody>
      ${travelers.map((a) => `<tr><td data-label="Nome">${esc(a.name)}</td><td data-label="E-mail">${esc(a.email)}</td><td data-label="Telefone">${esc(a.phone)}</td><td data-label="CPF">${esc(a.cpf)}</td></tr>`).join("")}
      </tbody></table></div>` : `<p class="muted">Nenhum viajante cadastrado.</p>`);
  }
  if (detail.kind === "revenue") {
    const paid = bookings.filter((b) => !b.cancelled && b.paymentStatus === "pago");
    const pend = bookings.filter((b) => !b.cancelled && b.paymentStatus === "pendente");
    const sum = (l) => l.reduce((n, b) => n + b.amountCents, 0);
    return `<h2>Receita (teste)</h2>
      <p>Pago: <strong>${money(sum(paid))}</strong> (${paid.length} reservas)</p>
      <p>Pendente: <strong>${money(sum(pend))}</strong> (${pend.length} reservas)</p>
      <p>Total: <strong>${money(sum(paid) + sum(pend))}</strong></p>
      <p class="muted">Valores em modo de teste — nenhum valor real foi cobrado.</p>` + bookingTable(bookings.filter((b) => !b.cancelled), true);
  }
  if (detail.kind === "passengers") {
    return `<div id="passengerSlot"><p class="muted">Carregando clientes da viagem...</p></div>`;
  }
  return "";
}

function bookingTable(list, withTrip) {
  if (!list.length) return `<p class="muted">Nenhuma reserva.</p>`;
  return `<div class="table-scroll"><table><thead><tr><th>Cliente</th><th>Viagem</th><th>Assento</th><th>Código</th><th>Valor</th><th>Pagamento</th></tr></thead><tbody>
    ${list.map((b) => `<tr>
      <td data-label="Cliente">${esc(b.traveler.name)}<br><span class="small muted">${esc(b.traveler.phone)} · ${esc(b.traveler.email)}</span></td>
      <td data-label="Viagem">${b.trip ? esc(b.trip.destination) + " — " + fmtDate(b.trip.date) : "—"}</td>
      <td data-label="Assento">${b.seat}</td><td data-label="Código">${esc(b.code)}</td><td data-label="Valor">${money(b.amountCents)}</td>
      <td data-label="Pagamento"><span class="badge ${b.paymentStatus}">${b.paymentStatus === "pago" ? "Pago" : "Pendente"}</span></td>
    </tr>`).join("")}</tbody></table></div>`;
}

async function bindPassengers(tripId) {
  const slot = $("#passengerSlot");
  if (!slot) return;
  const s = getSession();
  try {
    const { trip, passengers } = await Api.adminTripPassengers({ token: s.adminToken, tripId });
    slot.innerHTML = `
      <h2>Clientes — ${esc(trip.origin)} → ${esc(trip.destination)}</h2>
      <p class="muted">${fmtDate(trip.date)} · ${esc(trip.departTime)} · ${trip.confirmedPeople}/${trip.minPeople} confirmados</p>
      <div id="passMsg"></div>
      ${passengers.length === 0 ? `<p class="muted">Nenhum cliente nesta viagem ainda.</p>` : passengers.map((b) => `
        <article class="card">
          <p><strong>${esc(b.traveler.name)}</strong> ${b.cancelled ? `<span class="badge cancelada">Cancelada</span>` : ""}<br>
          <span class="small muted">${esc(b.traveler.phone)} · ${esc(b.traveler.email)}</span></p>
          <p>Assento ${b.seat} · Código ${esc(b.code)} · ${money(b.amountCents)}</p>
          <p><span class="badge ${b.paymentStatus}">${b.paymentStatus === "pago" ? "Pago" : "Pendente"}</span></p>
          <div class="row-actions">
            <button type="button" class="btn small ${b.paymentStatus === "pago" ? "secondary" : "green"}" data-pay="${b.id}" data-status="${b.paymentStatus === "pago" ? "pendente" : "pago"}">
              Marcar como ${b.paymentStatus === "pago" ? "pendente" : "pago"}</button>
            ${b.traveler.phone ? `<a class="btn small green" href="${waLink(b.traveler.phone)}" target="_blank" rel="noopener">Chamar no WhatsApp</a>` : ""}
          </div>
        </article>`).join("")}`;
    slot.querySelectorAll("[data-pay]").forEach((btn) => btn.addEventListener("click", async () => {
      try {
        await Api.adminSetPaymentStatus({ token: s.adminToken, bookingId: btn.dataset.pay, paymentStatus: btn.dataset.status });
        bindPassengers(tripId);
      } catch (err) { const m = $("#passMsg"); if (m) m.innerHTML = alertHtml(err.message); }
    }));
  } catch (err) { slot.innerHTML = alertHtml(err.message); }
}

function renderAdminSetup() {
  app.innerHTML = `
    <h1>Administração — primeiro acesso</h1>
    <p class="lead">Crie o e-mail e a senha do painel de administração. Guarde bem esses dados: só o dono entra no painel.</p>
    <div id="setupMsg"></div>
    <form id="setupForm" class="card">
      <label for="aEmail">E-mail do painel</label>
      <input id="aEmail" type="text" required autocomplete="username" placeholder="ex.: dono@sbviagens.com">
      <label for="aPass">Senha do painel</label>
      <input id="aPass" type="password" required minlength="6" autocomplete="new-password">
      <button type="submit" class="btn">Criar acesso do painel</button>
    </form>
    <p><button type="button" class="btn orange" id="testLoginBtn">Entrar com login de teste (Teste / 123)</button></p>
    <p class="small muted">O acesso do dono precisa de um e-mail válido. Para só testar, use o botão laranja acima — ele entra direto, sem digitar.</p>`;
  $("#testLoginBtn").addEventListener("click", async () => {
    const box = $("#setupMsg");
    try { await Api.adminLogin({ email: "Teste", password: "123" }); render(); }
    catch (err) { box.innerHTML = alertHtml(err.message); }
  });
  $("#setupForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      await Api.adminSetup({ email: $("#aEmail").value, password: $("#aPass").value });
      render();
    } catch (err) { $("#setupMsg").innerHTML = alertHtml(err.message); }
  });
}

function renderAdminLogin() {
  app.innerHTML = `
    <h1>Administração</h1>
    <p class="lead">Entre com o e-mail e a senha do painel criados pelo dono no primeiro acesso. Para testar: e-mail <strong>Teste</strong>, senha <strong>123</strong>.</p>
    <div id="adminLoginMsg"></div>
    <form id="adminLoginForm" class="card">
      <label for="aEmail">E-mail do painel</label>
      <input id="aEmail" type="text" required autocomplete="username">
      <label for="aPass">Senha do painel</label>
      <input id="aPass" type="password" required autocomplete="current-password">
      <button type="submit" class="btn">Entrar no painel</button>
    </form>
    <p><button type="button" class="btn orange" id="adminTestLoginBtn">Entrar com login de teste (Teste / 123)</button></p>`;
  $("#adminTestLoginBtn").addEventListener("click", async () => {
    const box = $("#adminLoginMsg");
    try { await Api.adminLogin({ email: "Teste", password: "123" }); render(); }
    catch (err) { box.innerHTML = alertHtml(err.message); }
  });
  $("#adminLoginForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      await Api.adminLogin({ email: $("#aEmail").value, password: $("#aPass").value });
      render();
    } catch (err) { $("#adminLoginMsg").innerHTML = alertHtml(err.message); }
  });
}

async function renderTripForm(editTripId) {
  const s = getSession();
  const ov = await Api.adminOverview({ token: s.adminToken });
  const t = editTripId ? ov.trips.find((x) => x.id === editTripId) : null;
  tripFormPhotos = t ? tripPhotos(t) : [];
  const slot = $("#tripFormSlot");
  if (!slot) return;
  slot.innerHTML = `
    <form id="tripForm" class="card">
      <h2>${t ? "Editar viagem" : "Nova viagem única"}</h2>
      <p class="muted">Origem fixa: <strong>Santa Cecília (SC)</strong>. A viagem só aparece para os viajantes depois de salva.</p>
      <div id="tripFormMsg"></div>
      <div class="form-row">
        <div><label for="tDest">Destino</label><input id="tDest" required value="${esc(t ? t.destination : "")}" placeholder="Ex.: Beto Carrero"></div>
        <div><label for="tDestState">Estado do destino</label><input id="tDestState" value="${esc(t ? t.destinationState : "SC")}" maxlength="2"></div>
      </div>
      <div class="form-row">
        <div><label for="tDate">Data da viagem</label><input id="tDate" type="date" required value="${esc(t ? t.date : "")}"></div>
        <div><label for="tDepart">Horário de saída</label><input id="tDepart" type="time" required value="${esc(t ? t.departTime : "")}"></div>
      </div>
      <div class="form-row">
        <div><label for="tDuration">Duração (minutos)</label><input id="tDuration" type="number" min="30" max="2400" required value="${t ? t.durationMinutes : 180}"></div>
        <div><label for="tPrice">Preço (R$)</label><input id="tPrice" type="number" min="1" step="0.01" required value="${t ? (t.priceCents / 100).toFixed(2) : "270.00"}"></div>
      </div>
      <div class="form-row">
        <div><label for="tClass">Classe do ônibus</label><input id="tClass" value="${esc(t ? t.busClass : "Executivo")}" maxlength="30"></div>
        <div><label for="tSeats">Total de assentos</label><input id="tSeats" type="number" min="10" max="60" required value="${t ? t.totalSeats : 46}"></div>
      </div>
      <label for="tMin">Mínimo de pessoas para a viagem acontecer</label>
      <input id="tMin" type="number" min="1" max="60" required value="${t ? t.minPeople : 20}">
      <label for="tAmenities">O que o ônibus oferece (uma por linha, até 8)</label>
      <textarea id="tAmenities" rows="3" placeholder="Ar-condicionado&#10;Poltronas reclináveis&#10;Wi-Fi">${esc(t && t.amenities ? t.amenities.join("\n") : "")}</textarea>
      <label for="tDesc">Descrição e observações da viagem — como vai ser</label>
      <textarea id="tDesc" rows="4" maxlength="2000" placeholder="Conte como vai ser a viagem: embarque, paradas, o que está incluído...">${esc(t ? t.description || "" : "")}</textarea>
      <label for="tPhoto">Fotos da viagem (portfólio) — adicione várias fotos</label>
      <input id="tPhoto" type="file" accept="image/jpeg,image/png,image/webp" multiple>
      <p class="small muted">Fotos JPG, PNG ou WebP, até 6 MB cada. A primeira foto é a capa da viagem (a que aparece no cartão). Toque em “Remover” para tirar uma foto do portfólio.</p>
      <div id="photoList" class="photo-list"></div>
      <label for="tPhotoUrl">Ou adicione uma foto por link (URL)</label>
      <div style="display:flex;gap:8px"><input id="tPhotoUrl" type="url" placeholder="https://..."><button type="button" class="btn small secondary" id="addPhotoUrlBtn" style="margin:0;white-space:nowrap">Adicionar</button></div>
      <br><button type="submit" class="btn">${t ? "Salvar alterações" : "Criar viagem"}</button>
      <button type="button" class="btn secondary" id="cancelTripForm">Cancelar</button>
    </form>`;
  // O formulário nasce no topo da aba Viagens (#tripFormSlot), antes dos
  // cartões — sem rolar até ele, quem toca em "Editar viagem" estando
  // lá embaixo no cartão não vê nada mudar na tela. Rola até o formulário.
  if (typeof slot.scrollIntoView === "function") {
    try { slot.scrollIntoView({ behavior: "smooth", block: "start" }); } catch {}
  }
  $("#cancelTripForm").addEventListener("click", () => render());
  // Portfólio: mostra as fotos já adicionadas, com botão de remover.
  function updatePhotoList() {
    const list = $("#photoList");
    if (!list) return;
    list.innerHTML = tripFormPhotos.map((p, i) => `<div class="photo-item"><img src="${p}" alt="Foto ${i + 1} da viagem">${i === 0 ? `<span class="cover-tag">Capa</span>` : ""}<button type="button" class="btn small secondary" data-remove-photo="${i}">Remover</button></div>`).join("");
    list.querySelectorAll("[data-remove-photo]").forEach((b) => b.addEventListener("click", () => { tripFormPhotos.splice(Number(b.dataset.removePhoto), 1); updatePhotoList(); }));
  }
  updatePhotoList();
  $("#tPhoto").addEventListener("change", async (e) => {
    const files = Array.from(e.target.files || []);
    for (const file of files) {
      try { const data = await processPhoto(file); if (data) tripFormPhotos.push(data); }
      catch (err) { $("#tripFormMsg").innerHTML = alertHtml(err.message); }
    }
    e.target.value = "";
    updatePhotoList();
  });
  $("#addPhotoUrlBtn").addEventListener("click", () => {
    const url = $("#tPhotoUrl").value.trim();
    if (!/^https?:\/\/.+/.test(url)) { $("#tripFormMsg").innerHTML = alertHtml("Informe um link de imagem válido (https://...)."); return; }
    tripFormPhotos.push(url);
    $("#tPhotoUrl").value = "";
    updatePhotoList();
  });
  $("#tripForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const trip = {
      origin: ORIGIN, originState: ORIGIN_STATE,
      destination: $("#tDest").value, destinationState: $("#tDestState").value,
      date: $("#tDate").value, departTime: $("#tDepart").value,
      durationMinutes: $("#tDuration").value,
      priceCents: Math.round(Number($("#tPrice").value) * 100),
      busClass: $("#tClass").value, totalSeats: $("#tSeats").value, minPeople: $("#tMin").value,
      amenities: $("#tAmenities").value.split("\n").map((x) => x.trim()).filter(Boolean),
      description: $("#tDesc").value, photos: tripFormPhotos, imageUrl: tripFormPhotos[0] || null,
    };
    try {
      if (t) await Api.adminUpdateTrip({ token: s.adminToken, tripId: t.id, trip });
      else await Api.adminCreateTrip({ token: s.adminToken, trip });
      adminTab = "viagens";
      render();
    } catch (err) { $("#tripFormMsg").innerHTML = alertHtml(err.message); }
  });
}

/* ------------------------------ início ------------------------------ */
document.addEventListener("DOMContentLoaded", () => {
  $("#logoHome").addEventListener("click", (e) => { e.preventDefault(); go({ name: "home" }); });
  $("#footerTravelerBtn").addEventListener("click", () => go({ name: "traveler" }));
  $("#footerPrivacyBtn").addEventListener("click", () => go({ name: "legal", doc: "privacy" }));
  $("#footerCookiesBtn").addEventListener("click", () => go({ name: "legal", doc: "cookies" }));
  $("#footerLgpdBtn").addEventListener("click", () => go({ name: "legal", doc: "lgpd" }));
  $("#footerAdminBtn").addEventListener("click", () => { adminTab = "resumo"; adminDetail = null; go({ name: "admin" }); });
  render();
});
