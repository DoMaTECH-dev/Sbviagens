/* ============================================================================
   SB Turismo — app completo (modo local + modo Firebase)
   ----------------------------------------------------------------------------
   MODO LOCAL (padrão): os dados ficam no navegador (localStorage). Funciona
   sem nenhuma conta. É o modo usado ao abrir o site com `python3 -m
   http.server` ou ao publicar só o Hosting. A página inicial já abre com
   as viagens (nunca com uma tela de login): o login só é pedido ao
   reservar ou ao abrir "Minhas viagens" / "Área do viajante". No modo
   local, na primeira abertura, são semeadas 3 viagens de teste saindo
   de Santa Cecília (SC). Não há conta de teste: o viajante cria a
   própria conta em "Criar conta" (o login de teste foi removido).
   ESTE SITE É SÓ DO CLIENTE: não há administração aqui — nenhuma rota,
   tela, botão ou chamada de administração. O painel de administração
   mora num site separado (SB Turismo Admin).
   MODO FIREBASE: preencha `public/firebase-config.js` com a apiKey do app
   Web do projeto "sb-turismo". Aí cada ação abaixo usa o SDK Web do
   Firebase DIRETO — Auth (e-mail/senha) e Firestore — sem nenhuma
   Cloud Function e sem fetch para servidor (o projeto está no plano
   Spark, que não permite deploy de funções). Coleções usadas: "trips"
   (viagens), "travelers" (perfil do viajante, doc = uid do Auth) e
   "bookings" (reservas). O cliente nunca envia fotos: a viagem só
   guarda URLs/caminhos em `photos`/`imageUrl`.
   As 10 ações do cliente seguem a especificação original do app
   (MODELO-DE-DADOS.md): register, login, logout, me, listtrips,
   gettripseats, createbooking, listmybookings, listbookingsbycpf e
   cancelbooking.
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
const WPP_ICON = `<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413Z"/></svg>`;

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
/* Pix real — QR Code / copia e cola (BR Code, padrão do Banco Central).
   A chave Pix é a da dona (CPF). O QR é gerado no navegador do viajante
   e o pagamento cai direto na conta dela; a reserva fica "Pendente" até
   ela confirmar o recebimento no painel do admin. */
const PIX_KEY = "10033888922"; // chave Pix da dona (CPF)
const PIX_NAME = "SB TURISMO";
const PIX_CITY = "SANTA CECILIA";
function pixCrc16(str) {
  let crc = 0xffff;
  for (let i = 0; i < str.length; i++) {
    crc ^= str.charCodeAt(i) << 8;
    for (let j = 0; j < 8; j++) {
      crc = (crc & 0x8000) ? ((crc << 1) ^ 0x1021) : (crc << 1);
      crc &= 0xffff;
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, "0");
}
function pixEmv(id, val) {
  val = String(val);
  return id + String(val.length).padStart(2, "0") + val;
}
function pixPayload({ key, amountCents, name, city, txid }) {
  const gui = pixEmv("00", "br.gov.bcb.pix") + pixEmv("01", key);
  let p = "";
  p += pixEmv("00", "01");
  p += pixEmv("26", gui);
  p += pixEmv("52", "0000");
  p += pixEmv("53", "986");
  if (amountCents > 0) p += pixEmv("54", (amountCents / 100).toFixed(2));
  p += pixEmv("58", "BR");
  p += pixEmv("59", String(name || "").slice(0, 25));
  p += pixEmv("60", String(city || "").slice(0, 15));
  if (txid) p += pixEmv("62", pixEmv("05", String(txid).replace(/[^A-Za-z0-9]/g, "").slice(0, 25)));
  p += "6304" + pixCrc16(p + "6304");
  return p;
}
function pixQrSvg(payload) {
  try {
    if (typeof qrcode !== "function") return "";
    const qr = qrcode(0, "M");
    qr.addData(payload);
    qr.make();
    return qr.createSvgTag({ cellSize: 4, margin: 8, scalable: true });
  } catch (e) { return ""; }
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
async function sha256(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
}
function bookingCode() {
  /* Código da passagem: 4 dígitos apenas (ex.: 4827). */
  return String(Math.floor(1000 + Math.random() * 9000));
}
function tripIdFor(t) {
  const slug = (s) => String(s).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return `${slug(t.origin)}-${slug(t.destination)}|${t.date}|${t.departTime}`;
}

/* ------------------------------ banco local ------------------------------ */
function emptyDb() {
  return { trips: [], accounts: [], bookings: [], seededTestTrips: false };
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
/* Banco vazio de verdade (sem viagens, sem contas e sem reservas)
   = primeira abertura: semeia as viagens de teste mesmo
   que a marcação antiga diga que já foram semeadas. Isso repara celulares
   que abriram o site antes de as viagens de teste existirem e ficaram com
   o banco vazio guardado. Se o dono já tem acesso, contas ou reservas, as
   viagens de teste nunca voltam sozinhas. */
function needsSeed(db) {
  if (db.trips.length) return false;
  if (!db.seededTestTrips) return true;
  return !db.accounts.length && !db.bookings.length;
}
function loadDb() {
  try {
    const raw = localStorage.getItem(DB_KEY);
    if (!raw) {
      const db = emptyDb();
      seedTestTrips(db);
      saveDb(db);
      return db;
    }
    const db = JSON.parse(raw);
    const out = { trips: db.trips || [], accounts: db.accounts || [], bookings: db.bookings || [], seededTestTrips: !!db.seededTestTrips };
    if (out.trips.length && !out.seededTestTrips) out.seededTestTrips = true;
    backfillTestTripPhotos(out);
    if (needsSeed(out)) seedTestTrips(out);
    saveDb(out);
    return out;
  } catch {
    const db = emptyDb();
    seedTestTrips(db);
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
function statsFromCount(trip, confirmedPeople) {
  const peopleNeeded = Math.max(0, trip.minPeople - confirmedPeople);
  /* A viagem tem 2 ônibus; cada ônibus tem trip.totalSeats lugares. */
  const busCount = Math.max(1, Number(trip.totalBuses) || 2);
  const seatsLeft = Math.max(0, (Number(trip.totalSeats) || 0) * busCount - confirmedPeople);
  const groupStatus = confirmedPeople >= trip.minPeople ? "confirmada" : "formando";
  const progress = trip.minPeople > 0 ? Math.min(100, Math.round((confirmedPeople / trip.minPeople) * 100)) : 100;
  return { confirmedPeople, peopleNeeded, seatsLeft, groupStatus, progress };
}
function tripStats(db, trip) {
  const confirmed = db.bookings.filter((b) => b.tripId === trip.id && !b.cancelled);
  return statsFromCount(trip, confirmed.length);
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

/* ------------------------------ Firebase (Auth + Firestore direto) ------------------------------ */
/* MODO FIREBASE: ativo quando `public/firebase-config.js` tem apiKey e o SDK
   Web carregou (tags em index.html). Usa Auth + Firestore direto, sem
   Cloud Functions e sem fetch para servidor. Sem apiKey (ou sem SDK), o
   app cai no modo local (localStorage) e nada abaixo é usado. */
const FB_CONFIG = window.SB_FIREBASE || {};
let FIREBASE = false;
let fbAuth = null, fbDb = null, fbAuthReady = null;
try {
  if (FB_CONFIG.apiKey && typeof firebase !== "undefined") {
    if (!firebase.apps.length) firebase.initializeApp(FB_CONFIG);
    fbAuth = firebase.auth();
    fbDb = firebase.firestore();
    /* A sessão do Auth é restaurada de forma assíncrona: as ações do
       Firebase esperam o primeiro onAuthStateChanged antes de rodar. */
    fbAuthReady = new Promise((resolve) => {
      const unsub = fbAuth.onAuthStateChanged(() => { unsub(); resolve(); });
    });
    FIREBASE = true;
  }
} catch (e) {
  console.warn("Firebase indisponível, usando modo local:", e);
  FIREBASE = false; fbAuth = null; fbDb = null; fbAuthReady = null;
}
async function fbReady() { if (fbAuthReady) await fbAuthReady; }
function fbUid() { const u = fbAuth && fbAuth.currentUser; return u ? u.uid : null; }
function shortPassengerName(fullName) {
  const parts = String(fullName || "").trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "";
  return parts.length > 1 ? `${parts[0]} ${parts[parts.length - 1]}` : parts[0];
}
function seatKey(busNumber, seatNumber) {
  return `${Number(busNumber) || 1}:${Number(seatNumber)}`;
}
function fbTsToIso(v) {
  if (!v) return "";
  if (typeof v === "string") return v;
  if (typeof v.toDate === "function") { try { return v.toDate().toISOString(); } catch { return ""; } }
  return "";
}
/* Mensagens amigáveis para os erros do Auth (o código original do
   Firebase — auth/email-already-in-use etc. — nunca aparece na tela). */
function fbAuthErrorMessage(err) {
  const code = (err && err.code) || "";
  if (code === "auth/email-already-in-use") return "Já existe uma conta com esse e-mail. Faça login.";
  if (code === "auth/invalid-email") return "Informe um e-mail válido.";
  if (code === "auth/weak-password") return "A senha precisa ter pelo menos 6 caracteres.";
  if (code === "auth/user-not-found" || code === "auth/wrong-password" || code === "auth/invalid-credential") return "E-mail ou senha incorretos.";
  if (code === "auth/network-request-failed") return "Sem conexão com a internet. Verifique a conexão e tente de novo.";
  if (code === "auth/too-many-requests") return "Muitas tentativas. Aguarde um pouco e tente de novo.";
  return (err && err.message) || "Não foi possível falar com o servidor. Tente de novo.";
}
/* Doc do Firestore → viagem no formato que a UI já espera (o mesmo do
   modo local: departTime, durationMinutes, priceCents, totalSeats,
   minPeople, photos/imageUrl, arriveTime...). Os contadores takenSeats /
   confirmedCount são mantidos pelo cliente ao reservar/cancelar e são a
   fonte do andamento do grupo e das vagas — assim a página inicial mostra
   o progresso mesmo sem login, sem precisar ler as reservas dos outros
   viajantes (que têm CPF e telefone). */
function fbTripFromDoc(doc) {
  const d = doc.data() || {};
  const photos = Array.isArray(d.photos) ? d.photos.filter((p) => typeof p === "string" && p.trim()) : [];
  return {
    id: doc.id,
    origin: d.origin || ORIGIN, originState: d.originState || ORIGIN_STATE,
    destination: d.destination || "", destinationState: d.destinationState || "SC",
    date: d.date || "", departTime: d.departTime || "",
    arriveTime: d.arriveTime || "", arriveNextDay: !!d.arriveNextDay,
    durationMinutes: Number(d.durationMinutes) || 0,
    priceCents: Math.round(Number(d.priceCents) || 0),
    busClass: d.busClass || "Executivo",
    totalSeats: Number(d.totalSeats) || 46, totalBuses: Number(d.totalBuses) || 2, minPeople: Number(d.minPeople) || 1,
    description: d.description || "",
    amenities: Array.isArray(d.amenities) ? d.amenities : [],
    photos, imageUrl: photos[0] || d.imageUrl || null,
    cancelled: !!d.cancelled, createdAt: fbTsToIso(d.createdAt),
    takenSeats: Array.isArray(d.takenSeats) ? d.takenSeats : [],
    busTakenSeats: d.busTakenSeats && typeof d.busTakenSeats === "object" ? d.busTakenSeats : {},
    seatNames: d.seatNames && typeof d.seatNames === "object" ? d.seatNames : {},
    confirmedCount: Number(d.confirmedCount) || 0,
    whatsappGroupUrl: d.whatsappGroupUrl || null,
  };
}
function fbPublicTrip(t) {
  const withStats = { ...t, ...statsFromCount(t, t.confirmedCount) };
  const photos = tripPhotos(withStats);
  return { ...withStats, photos, imageUrl: photos[0] || null };
}
/* Doc do Firestore → reserva no formato que a UI já espera (o mesmo do
   modo local: code, seat, paymentMethod, paymentStatus, traveler,
   amountCents, cancelled, createdAt e trip com o andamento do grupo). */
function fbPublicBooking(doc, tripsById) {
  const d = doc.data() || {};
  const trip = tripsById[d.tripId];
  return {
    id: doc.id, code: d.code || "", tripId: d.tripId || "", seat: Number(d.seatNumber) || Number(d.seat) || 0,
    busNumber: Number(d.busNumber) || 1, seatNumber: Number(d.seatNumber) || Number(d.seat) || 0,
    paymentMethod: d.paymentMethod || "pix", paymentStatus: d.paymentStatus || "pendente",
    traveler: d.traveler || { name: d.name || "", cpf: d.cpf || "", email: d.email || "", phone: d.phone || "", birthDate: d.birthDate || "" },
    amountCents: Math.round(Number(d.amountCents) || 0),
    cancelled: d.status === "cancelled" || d.cancelled === true,
    createdAt: fbTsToIso(d.createdAt),
    trip: trip ? { destination: trip.destination, destinationState: trip.destinationState, date: trip.date, departTime: trip.departTime, minPeople: trip.minPeople, whatsappGroupUrl: trip.whatsappGroupUrl || null, ...statsFromCount(trip, trip.confirmedCount) } : null,
  };
}
async function fbTripsById() {
  const snap = await fbDb.collection("trips").get();
  const map = {};
  snap.docs.forEach((doc) => { map[doc.id] = fbTripFromDoc(doc); });
  return map;
}
/* Link do grupo de WhatsApp: mora no documento PRIVADO da viagem
   (trips/{tripId}/private/whatsapp), que as regras só deixam ler a dona
   e quem tem reserva naquela viagem. O documento público da viagem não
   guarda mais o link. O fallback é só a transição da migração: enquanto
   um link antigo ainda estiver no documento público, ele continua
   valendo; depois que a dona salva a viagem no painel, o link vai pro
   privado e some do público. Sem reserva, a leitura do privado é
   negada pelas regras e o botão simplesmente não aparece. */
async function fbWhatsappGroupUrl(tripId, fallback) {
  try {
    const doc = await fbDb.collection("trips").doc(tripId).collection("private").doc("whatsapp").get();
    const url = doc.exists ? String((doc.data() || {}).whatsappGroupUrl || "") : "";
    if (/^https:\/\/(chat\.whatsapp\.com|wa\.me)\//.test(url)) return url;
  } catch (e) { console.warn("Não foi possível ler o link do grupo da viagem:", e); }
  return fallback || null;
}
/* Lê o perfil do viajante (doc "travelers"/uid). Sem doc (conta criada
   fora do cadastro), devolve o mínimo a partir do usuário do Auth. */
async function fbReadTraveler(uid) {
  const user = fbAuth.currentUser;
  try {
    const doc = await fbDb.collection("travelers").doc(uid).get();
    if (doc.exists) {
      const d = doc.data() || {};
      return { id: uid, name: d.name || "", email: d.email || (user && user.email) || "", cpf: d.cpf || "", phone: d.phone || "", birthDate: d.birthDate || "" };
    }
  } catch (e) { console.warn("Não foi possível ler o perfil do viajante:", e); }
  return { id: uid, name: (user && user.displayName) || "", email: (user && user.email) || "", cpf: "", phone: "", birthDate: "" };
}
/* Semeia as 3 viagens de teste no Firestore SÓ quando a coleção "trips"
   está vazia (espelha o modo local: nunca sobrescreve viagens da dona).
   A escrita é feita em lote com os ids determinísticos das viagens; se
   as regras do Firestore bloquearem a criação (ver firestore.rules), o
   erro é engolido aqui e a página segue com as viagens que já existem —
   nesse caso a dona cria as viagens no painel ou pelo console. */
async function fbSeedTestTripsIfEmpty() {
  const snap = await fbDb.collection("trips").limit(1).get();
  if (!snap.empty) return false;
  const now = new Date().toISOString();
  const batch = fbDb.batch();
  for (const t of TEST_TRIPS) {
    const trip = validateTripInput({ origin: ORIGIN, originState: ORIGIN_STATE, ...t }, true);
    trip.id = tripIdFor(trip);
    trip.cancelled = false;
    trip.createdAt = now;
    trip.totalBuses = 2;
    trip.takenSeats = [];
    trip.busTakenSeats = { "1": [], "2": [] };
    trip.seatNames = {};
    trip.confirmedCount = 0;
    const { id, ...data } = trip;
    batch.set(fbDb.collection("trips").doc(id), data);
  }
  await batch.commit();
  return true;
}

/* ------------------------------ API (as 10 ações do cliente) ------------------------------ */
/* Cada ação tem dois caminhos: MODO FIREBASE (apiKey preenchida — Auth +
   Firestore direto) e MODO LOCAL (localStorage, quando a apiKey está
   vazia). A UI chama só estes métodos e não sabe qual modo está ativo. */
const Api = {
  /* --- conta do viajante --- */
  async register({ name, email, password, cpf, phone, birthDate }) {
    name = String(name || "").trim();
    email = String(email || "").trim().toLowerCase();
    cpf = String(cpf || "").trim(); phone = String(phone || "").trim();
    if (name.length < 3 || name.length > 120) throw new Error("Informe o nome completo.");
    if (!isEmail(email)) throw new Error("Informe um e-mail válido.");
    if (!password || password.length < 6) throw new Error("A senha precisa ter pelo menos 6 caracteres.");
    if (digits(cpf).length < 11) throw new Error("Informe um CPF válido.");
    if (digits(phone).length < 8) throw new Error("Informe um telefone/WhatsApp válido.");
    if (!birthDate) throw new Error("Informe a data de nascimento.");
    if (FIREBASE) {
      await fbReady();
      let cred;
      try {
        cred = await fbAuth.createUserWithEmailAndPassword(email, password);
      } catch (err) { throw new Error(fbAuthErrorMessage(err)); }
      const uid = cred.user.uid;
      /* Perfil do viajante em "travelers", com o doc = uid do Auth. */
      try {
        await fbDb.collection("travelers").doc(uid).set({
          name, email, cpf, phone, birthDate,
          createdAt: firebase.firestore.FieldValue.serverTimestamp(),
        });
      } catch (err) { throw new Error("Conta criada, mas não foi possível salvar o perfil. Tente entrar de novo."); }
      const s = getSession(); s.travelerToken = uid; s.travelerId = uid; setSession(s);
      return { ok: true, token: uid, account: { id: uid, name, email, cpf, phone, birthDate } };
    }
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
    if (FIREBASE) {
      await fbReady();
      email = String(email || "").trim().toLowerCase();
      let cred;
      try {
        cred = await fbAuth.signInWithEmailAndPassword(email, password || "");
      } catch (err) { throw new Error(fbAuthErrorMessage(err)); }
      const uid = cred.user.uid;
      const s = getSession(); s.travelerToken = uid; s.travelerId = uid; setSession(s);
      const account = await fbReadTraveler(uid);
      return { ok: true, token: uid, account };
    }
    email = String(email || "").trim().toLowerCase();
    const db = loadDb();
    const account = db.accounts.find((a) => a.email === email);
    if (!account || account.passHash !== (await sha256(password || ""))) throw new Error("E-mail ou senha incorretos.");
    const tok = token();
    const s = getSession(); s.travelerToken = tok; s.travelerId = account.id; setSession(s);
    return { ok: true, token: tok, account: publicAccount(account) };
  },
  async resetPassword({ email }) {
    email = String(email || "").trim().toLowerCase();
    if (!isEmail(email)) throw new Error("Informe o seu e-mail para receber o link de redefinição de senha.");
    if (FIREBASE) {
      await fbReady();
      try {
        await fbAuth.sendPasswordResetEmail(email);
      } catch (err) { throw new Error(fbAuthErrorMessage(err)); }
      return { ok: true };
    }
    throw new Error("A recuperação de senha por e-mail só funciona com o Firebase ativo.");
  },
  async logout({ token: tok }) {
    if (FIREBASE) {
      await fbReady();
      try { await fbAuth.signOut(); } catch {}
      const s = getSession();
      delete s.travelerToken; delete s.travelerId;
      setSession(s);
      return { ok: true };
    }
    const s = getSession();
    if (s.travelerToken === tok) { delete s.travelerToken; delete s.travelerId; }
    setSession(s);
    return { ok: true };
  },
  async me({ token: tok }) {
    if (FIREBASE) {
      await fbReady();
      const uid = fbUid();
      if (!uid) return { ok: true, account: null };
      return { ok: true, account: await fbReadTraveler(uid) };
    }
    const s = getSession();
    if (!tok || s.travelerToken !== tok || !s.travelerId) return { ok: true, account: null };
    const db = loadDb();
    const account = db.accounts.find((a) => a.id === s.travelerId);
    return { ok: true, account: account ? publicAccount(account) : null };
  },
  /* --- viagens e reservas --- */
  async listTrips() {
    if (FIREBASE) {
      await fbReady();
      try { await fbSeedTestTripsIfEmpty(); } catch (e) { console.warn("Não foi possível semear as viagens de teste:", e); }
      const snap = await fbDb.collection("trips").get();
      const trips = snap.docs.map(fbTripFromDoc).filter((t) => !t.cancelled)
        .sort((a, b) => (a.date + a.departTime).localeCompare(b.date + b.departTime))
        .map(fbPublicTrip);
      return { ok: true, trips };
    }
    const db = loadDb();
    const trips = db.trips.filter((t) => !t.cancelled).sort((a, b) => (a.date + a.departTime).localeCompare(b.date + b.departTime)).map((t) => publicTrip(db, t));
    return { ok: true, trips };
  },
  async getTripSeats({ tripId }) {
    if (FIREBASE) {
      await fbReady();
      const doc = await fbDb.collection("trips").doc(tripId).get();
      if (!doc.exists) return { ok: true, takenSeats: [], seatNames: {} };
      const trip = fbTripFromDoc(doc);
      const seatNames = { ...(trip.seatNames || {}) };
      const bus1 = Array.isArray(trip.busTakenSeats["1"]) ? trip.busTakenSeats["1"].map(Number).filter((n) => n > 0) : [];
      const bus2 = Array.isArray(trip.busTakenSeats["2"]) ? trip.busTakenSeats["2"].map(Number).filter((n) => n > 0) : [];
      const legacy = !bus1.length && !bus2.length
        ? trip.takenSeats.map((value) => typeof value === "number" ? value : Number(value)).filter((n) => n > 0)
        : [];
      return {
        ok: true,
        takenSeats: [
          ...bus1.map((n) => seatKey(1, n)),
          ...bus2.map((n) => seatKey(2, n)),
          ...legacy.map((n) => seatKey(1, n)),
        ],
        seatNames,
      };
    }
    const db = loadDb();
    const taken = [];
    const seatNames = {};
    db.bookings.filter((b) => b.tripId === tripId && !b.cancelled).forEach((b) => {
      const busNumber = Number(b.busNumber) || 1;
      const seatNumber = Number(b.seatNumber) || Number(b.seat);
      if (!seatNumber) return;
      const key = seatKey(busNumber, seatNumber);
      taken.push(key);
      seatNames[key] = shortPassengerName((b.traveler && b.traveler.name) || b.name || "");
    });
    return { ok: true, takenSeats: taken, seatNames };
  },
  async createBooking({ token: tok, tripId, busNumber: requestedBusNumber, seat, paymentMethod, traveler }) {
    /* Normaliza o ônibus escolhido UMA vez, fora da transação: o valor
       precisa continuar acessível depois dela para montar a resposta. */
    const busNumber = Number(requestedBusNumber) === 2 ? 2 : 1;
    if (FIREBASE) {
      await fbReady();
      const uid = fbUid();
      if (!uid) throw new Error("Faça login para reservar.");
      if (paymentMethod !== "pix") throw new Error("O pagamento é por Pix.");
      const t = traveler || {};
      const tName = String(t.name || "").trim();
      const tCpf = String(t.cpf || "").trim();
      const tPhone = String(t.phone || "").trim();
      const tEmail = String(t.email || "").trim().toLowerCase();
      const tBirth = String(t.birthDate || "");
      if (!tName || digits(tCpf).length < 11) throw new Error("Confira os dados do viajante (nome e CPF).");
      // Pagamento real por Pix: o QR / copia e cola é gerado na tela de
      // confirmação (pixPayload) e cai direto na conta da dona; a reserva
      // nasce "pendente" e só a dona marca "Pago" no painel ao receber.
      const tripRef = fbDb.collection("trips").doc(tripId);
      const bookingRef = fbDb.collection("bookings").doc();
      const code = bookingCode();
      let trip = null;
      /* Transação: confere o assento no documento da viagem, grava a
         reserva e atualiza os contadores da viagem (takenSeats /
         confirmedCount) de uma só vez — dois viajantes não pegam o mesmo
         assento ao mesmo tempo. */
      await fbDb.runTransaction(async (tx) => {
        const tripSnap = await tx.get(tripRef);
        if (!tripSnap.exists) throw new Error("Viagem não encontrada.");
        trip = fbTripFromDoc(tripSnap);
        if (trip.cancelled) throw new Error("Viagem não encontrada.");
        seat = Number(seat);
        if (!seat || seat < 1 || seat > trip.totalSeats) throw new Error("Escolha um assento válido.");
        const busTakenSeats = {
          "1": Array.isArray(trip.busTakenSeats["1"]) ? trip.busTakenSeats["1"].map(Number).filter((n) => n > 0) : [],
          "2": Array.isArray(trip.busTakenSeats["2"]) ? trip.busTakenSeats["2"].map(Number).filter((n) => n > 0) : [],
        };
        if (!busTakenSeats["1"].length && trip.takenSeats.length) {
          trip.takenSeats.forEach((value) => {
            if (typeof value === "number" || /^\d+$/.test(String(value))) busTakenSeats["1"].push(Number(value));
          });
        }
        if (busTakenSeats[String(busNumber)].includes(seat)) throw new Error("Esse assento já está ocupado.");
        busTakenSeats[String(busNumber)].push(seat);
        busTakenSeats["1"] = [...new Set(busTakenSeats["1"])].sort((a, b) => a - b);
        busTakenSeats["2"] = [...new Set(busTakenSeats["2"])].sort((a, b) => a - b);
        const takenKeys = [
          ...busTakenSeats["1"].map((n) => seatKey(1, n)),
          ...busTakenSeats["2"].map((n) => seatKey(2, n)),
        ];
        const seatNames = { ...(trip.seatNames || {}) };
        seatNames[seatKey(busNumber, seat)] = shortPassengerName(tName);
        tx.set(bookingRef, {
          tripId, travelerId: uid, accountId: uid,
          name: tName, busNumber, seatNumber: seat, email: tEmail, phone: tPhone, cpf: tCpf, cpfDigits: digits(tCpf),
          seat, code, amountCents: trip.priceCents,
          paymentMethod, paymentStatus: "pendente", status: "ativa", cancelled: false,
          traveler: { name: tName, cpf: tCpf, email: tEmail, phone: tPhone, birthDate: tBirth },
          createdAt: firebase.firestore.FieldValue.serverTimestamp(),
        });
        /* A lista passengerUids da viagem marca quem tem reserva: é ela
           que as regras do Firestore usam para liberar o rastreio ao
           vivo só para os viajantes dessa viagem (ver firestore.rules). */
        tx.update(tripRef, {
          takenSeats: takenKeys,
          busTakenSeats,
          seatNames,
          confirmedCount: takenKeys.length,
          passengerUids: firebase.firestore.FieldValue.arrayUnion(uid),
        });
      });
      /* Atualiza o perfil do viajante com os dados da reserva. */
      await fbDb.collection("travelers").doc(uid).set(
        { name: tName, cpf: tCpf, phone: tPhone, birthDate: tBirth }, { merge: true }
      ).catch(() => {});
      const booking = {
        id: bookingRef.id, code, tripId, busNumber, seatNumber: seat, seat,
        paymentMethod, paymentStatus: "pendente",
        traveler: { name: tName, cpf: tCpf, email: tEmail, phone: tPhone, birthDate: tBirth },
        amountCents: trip.priceCents, cancelled: false, createdAt: new Date().toISOString(),
        trip: { destination: trip.destination, destinationState: trip.destinationState, date: trip.date, departTime: trip.departTime, ...statsFromCount(trip, trip.confirmedCount + 1) },
      };
      return { ok: true, booking, testMode: true };
    }
    const s = getSession();
    if (!tok || s.travelerToken !== tok || !s.travelerId) throw new Error("Faça login para reservar.");
    const db = loadDb();
    const trip = db.trips.find((t) => t.id === tripId && !t.cancelled);
    if (!trip) throw new Error("Viagem não encontrada.");
    seat = Number(seat);
    if (!seat || seat < 1 || seat > trip.totalSeats) throw new Error("Escolha um assento válido.");
    if (db.bookings.some((b) => b.tripId === tripId && (Number(b.busNumber) || 1) === busNumber && (Number(b.seatNumber) || Number(b.seat)) === seat && !b.cancelled)) throw new Error("Esse assento já está ocupado.");
    if (paymentMethod !== "pix") throw new Error("O pagamento é por Pix.");
    const t = traveler || {};
    if (!t.name || digits(t.cpf || "").length < 11) throw new Error("Confira os dados do viajante (nome e CPF).");
    // Pagamento real por Pix: o QR / copia e cola é gerado na tela de
    // confirmação (pixPayload) e cai direto na conta da dona; a reserva
    // nasce "pendente" e só a dona marca "Pago" no painel ao receber.
    const account = db.accounts.find((a) => a.id === s.travelerId);
    if (account) {
      account.name = t.name; account.cpf = t.cpf; account.phone = t.phone || account.phone; account.birthDate = t.birthDate || account.birthDate;
    }
    const booking = {
      id: uid(), code: bookingCode(), tripId, accountId: s.travelerId, busNumber, seatNumber: seat, seat,
      paymentMethod, paymentStatus: "pendente",
      traveler: { name: t.name, cpf: t.cpf, email: t.email || (account && account.email) || "", phone: t.phone || "", birthDate: t.birthDate || "" },
      amountCents: trip.priceCents, cancelled: false, createdAt: new Date().toISOString(),
    };
    db.bookings.push(booking);
    saveDb(db);
    return { ok: true, booking: publicBooking(db, booking), testMode: true };
  },
  async listMyBookings({ token: tok }) {
    if (FIREBASE) {
      await fbReady();
      const uid = fbUid();
      if (!uid) throw new Error("Faça login para ver suas viagens.");
      const snap = await fbDb.collection("bookings").where("travelerId", "==", uid).get();
      const tripsById = await fbTripsById();
      const bookings = snap.docs.map((d) => fbPublicBooking(d, tripsById))
        .sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
      /* Botão "Grupo do WhatsApp": o link vem do documento privado da
         viagem (só quem tem reserva lê). Uma leitura por viagem, não
         por reserva. */
      const groupTripIds = [...new Set(bookings.filter((b) => !b.cancelled && b.trip).map((b) => b.tripId))];
      await Promise.all(groupTripIds.map(async (tripId) => {
        const url = await fbWhatsappGroupUrl(tripId, (tripsById[tripId] || {}).whatsappGroupUrl);
        bookings.forEach((b) => { if (b.tripId === tripId && b.trip) b.trip.whatsappGroupUrl = url; });
      }));
      return { ok: true, bookings };
    }
    const s = getSession();
    if (!tok || s.travelerToken !== tok || !s.travelerId) throw new Error("Faça login para ver suas viagens.");
    const db = loadDb();
    const bookings = db.bookings.filter((b) => b.accountId === s.travelerId).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map((b) => publicBooking(db, b));
    return { ok: true, bookings };
  },
  async listBookingsByCpf({ cpf }) {
    if (FIREBASE) {
      // Sem busca por CPF no modo Firebase: as regras do Firestore só
      // deixam cada viajante ler as PRÓPRIAS reservas (listMyBookings).
      // Consultar pelo CPF abriria a reserva de outra pessoa.
      return { ok: true, bookings: [] };
    }
    const db = loadDb();
    const d = digits(cpf);
    const bookings = db.bookings.filter((b) => digits(b.traveler.cpf) === d).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map((b) => publicBooking(db, b));
    return { ok: true, bookings };
  },
  async cancelBooking({ token: tok, code }) {
    if (FIREBASE) {
      await fbReady();
      const uid = fbUid();
      if (!uid) throw new Error("Faça login para cancelar.");
      const wanted = String(code || "").trim().toUpperCase();
      const snap = await fbDb.collection("bookings").where("travelerId", "==", uid).get();
      const doc = snap.docs.find((d) => String(d.data().code || "").toUpperCase() === wanted);
      if (!doc) throw new Error("Reserva não encontrada.");
      const data = doc.data() || {};
      if (data.status === "cancelled" || data.cancelled) throw new Error("Essa reserva já estava cancelada.");
      /* Libera o assento nos contadores da viagem junto com o cancelamento. */
      await fbDb.runTransaction(async (tx) => {
        const tripRef = fbDb.collection("trips").doc(data.tripId);
        const tripSnap = await tx.get(tripRef);
        tx.update(doc.ref, { status: "cancelled", cancelled: true });
        if (tripSnap.exists) {
          const trip = fbTripFromDoc(tripSnap);
          const busNumber = Number(data.busNumber) || 1;
          const seatNumber = Number(data.seatNumber) || Number(data.seat);
          const busTakenSeats = {
            "1": Array.isArray(trip.busTakenSeats["1"]) ? trip.busTakenSeats["1"].map(Number).filter((n) => n > 0) : [],
            "2": Array.isArray(trip.busTakenSeats["2"]) ? trip.busTakenSeats["2"].map(Number).filter((n) => n > 0) : [],
          };
          if (!busTakenSeats["1"].length && trip.takenSeats.length) {
            trip.takenSeats.forEach((value) => {
              if (typeof value === "number" || /^\d+$/.test(String(value))) busTakenSeats["1"].push(Number(value));
            });
          }
          busTakenSeats[String(busNumber)] = busTakenSeats[String(busNumber)].filter((n) => n !== seatNumber);
          busTakenSeats["1"] = [...new Set(busTakenSeats["1"])];
          busTakenSeats["2"] = [...new Set(busTakenSeats["2"])];
          const takenKeys = [
            ...busTakenSeats["1"].map((n) => seatKey(1, n)),
            ...busTakenSeats["2"].map((n) => seatKey(2, n)),
          ];
          const seatNames = { ...(trip.seatNames || {}) };
          delete seatNames[seatKey(busNumber, seatNumber)];
          /* Sai da lista de passageiros: perde o acesso ao rastreio. */
          tx.update(tripRef, { takenSeats: takenKeys, busTakenSeats, seatNames, confirmedCount: takenKeys.length, passengerUids: firebase.firestore.FieldValue.arrayRemove(uid) });
        }
      });
      return { ok: true };
    }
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
};

function publicAccount(a) {
  return { id: a.id, name: a.name, email: a.email, cpf: a.cpf, phone: a.phone, birthDate: a.birthDate };
}
function publicBooking(db, b) {
  const trip = db.trips.find((t) => t.id === b.tripId);
  return {
    id: b.id, code: b.code, tripId: b.tripId, seat: b.seat,
    busNumber: Number(b.busNumber) || 1, seatNumber: Number(b.seatNumber) || Number(b.seat) || 0,
    paymentMethod: b.paymentMethod, paymentStatus: b.paymentStatus,
    traveler: { ...b.traveler }, amountCents: b.amountCents,
    cancelled: b.cancelled, createdAt: b.createdAt,
    trip: trip ? { destination: trip.destination, destinationState: trip.destinationState, date: trip.date, departTime: trip.departTime, minPeople: trip.minPeople, whatsappGroupUrl: trip.whatsappGroupUrl || null, ...tripStats(db, trip) } : null,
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
  t.totalBuses = Math.max(1, Number(t.totalBuses) || 2);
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

/* ------------------------------ rastreio ao vivo do ônibus ------------------------------
   "Ônibus ao vivo": quando a dona inicia o rastreio no painel, o celular
   dela envia a posição do ônibus para o Firestore
   (trips/{tripId}/tracking/live) e o viajante com reserva nessa viagem vê
   o ônibus se movendo no mapa em Minhas viagens (área logada). A
   localização NUNCA aparece
   para quem não tem reserva na viagem: as regras do Firestore só deixam
   ler quem está na lista passengerUids da viagem (ver firestore.rules).
   Mapa: Leaflet + OpenStreetMap (CDN, sem chave de API). A rota desenhada
   é a linha reta de Santa Cecília (SC) até o destino — não é a rota
   rodoviária. */
const ORIGIN_COORDS = [-26.9576, -50.4267]; // Santa Cecília, SC
const DEST_COORDS = {
  "sao-francisco-do-sul": [-26.2433, -48.6378],
  "penha": [-26.7744, -48.6475],
  "pomerode": [-26.7411, -49.1758],
  "passeio-de-trem-serra-do-mar": [-25.4742, -48.8347], // Morretes (Serra do Mar)
  "ametista-do-sul": [-27.3578, -53.1836],
  "beto-carrero": [-26.8014, -48.6139],
  "piratuba": [-27.4222, -51.7739],
  "aparecida": [-22.8464, -45.2328],
  "rio-de-janeiro": [-22.9068, -43.1729],
  "foz-do-iguacu": [-25.5469, -54.5882],
  "caldas-novas": [-17.7414, -48.6253],
  "gramado": [-29.3747, -50.8764],
};
function slugText(s) {
  return String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}
function destCoordsFor(trip) {
  if (!trip) return null;
  return DEST_COORDS[slugText(trip.destination)] || null;
}
/* Distância em linha reta (km) entre dois pontos — fórmula de Haversine. */
function haversineKm(lat1, lng1, lat2, lng2) {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a = Math.sin(dLat / 2) * Math.sin(dLat / 2)
    + Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180)
    * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return 2 * R * Math.asin(Math.sqrt(a));
}
function fmtKm(km) {
  if (km == null || !isFinite(km)) return "—";
  if (km < 1) return Math.round(km * 1000) + " m";
  return km.toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + " km";
}
function fmtEta(min) {
  if (min == null || !isFinite(min) || min < 0) return null;
  if (min < 1) return "menos de 1 min";
  const m = Math.round(min);
  if (m < 60) return "≈ " + m + " min";
  return "≈ " + Math.floor(m / 60) + "h" + String(m % 60).padStart(2, "0");
}
function fmtStale(updatedAtMs) {
  if (!updatedAtMs) return "";
  const min = Math.max(0, Math.round((Date.now() - updatedAtMs) / 60000));
  if (min < 1) return "agora mesmo";
  if (min === 1) return "há 1 min";
  return "há " + min + " min";
}
function trackingUpdatedMs(data) {
  if (!data) return null;
  const v = data.updatedAt;
  if (v && typeof v.toDate === "function") { try { return v.toDate().getTime(); } catch { return null; } }
  if (typeof v === "number") return v;
  if (typeof v === "string") { const t = Date.parse(v); return isFinite(t) ? t : null; }
  return null;
}
/* Status do ônibus em pt-BR, a partir da posição ao vivo. */
function trackingStatusFor(trip, pos) {
  if (!pos || pos.active !== true) return { key: "waiting", text: "O rastreio começa quando o ônibus sair" };
  const dest = destCoordsFor(trip);
  const dDest = dest ? haversineKm(pos.lat, pos.lng, dest[0], dest[1]) : null;
  const dOrig = haversineKm(pos.lat, pos.lng, ORIGIN_COORDS[0], ORIGIN_COORDS[1]);
  if (dDest != null && dDest < 0.5) return { key: "arrived", text: "Chegou" };
  if (dDest != null && dDest < 3) return { key: "arriving", text: "Chegando" };
  if (dOrig < 1) return { key: "boarding", text: "Aguardando embarque" };
  return { key: "enroute", text: "A caminho" };
}
/* Marcador do ônibus: um ÔNIBUS laranja (identidade SB Turismo), não um
   alfinete — dá para reconhecer de relance no mapa. */
function busMarkerHtml() {
  return `<div class="bus-marker"><svg viewBox="0 0 64 64" width="46" height="46" role="img" aria-label="Ônibus"><rect x="8" y="10" width="48" height="34" rx="8" fill="#e8590c" stroke="#c94a08" stroke-width="2"/><rect x="13" y="16" width="12" height="10" rx="2" fill="#cfeefb"/><rect x="27" y="16" width="12" height="10" rx="2" fill="#cfeefb"/><rect x="41" y="16" width="10" height="10" rx="2" fill="#cfeefb"/><rect x="13" y="30" width="38" height="4" fill="#0f3d4a"/><circle cx="20" cy="46" r="6" fill="#16262e"/><circle cx="20" cy="46" r="2.5" fill="#d7dee2"/><circle cx="44" cy="46" r="6" fill="#16262e"/><circle cx="44" cy="46" r="2.5" fill="#d7dee2"/><circle cx="53" cy="34" r="2.5" fill="#ffe08a"/></svg><span class="bus-tag">Ônibus</span></div>`;
}
function mapPinHtml(label, color) {
  return `<div class="map-pin"><span class="map-pin-dot" style="background:${color}"></span><span class="map-pin-label">${esc(label)}</span></div>`;
}

/* Cada mapa ao vivo montado na tela (só em Minhas viagens, dentro da área
   logada). Ao trocar de tela, stopLiveTrackingAll() cancela as escutas do
   Firestore e remove os mapas — sem isso o Leaflet reclamaria de "map
   container is already initialized" e as escutas continuariam gastando
   leitura. */
let liveTrackControllers = [];
function stopLiveTrackingAll() {
  for (const c of liveTrackControllers) { try { c.destroy(); } catch {} }
  liveTrackControllers = [];
}
/* Monta a seção "Ônibus ao vivo" num slot já na página. Só deve ser
   chamada para viagens em que o viajante logado TEM reserva (quem chama
   confere isso antes) — quem não tem reserva nem vê a seção. */
function mountLiveTracking(slot, trip) {
  if (!slot || !trip || !slot.isConnected) return;
  if (!meAccount) return;
  slot.innerHTML = `<div class="live-track">
    <h2>Ônibus ao vivo</h2>
    <p class="live-status waiting" data-role="status">O rastreio começa quando o ônibus sair</p>
    <div data-role="mapwrap" hidden><div class="live-map" data-role="map"></div>
    <p class="live-info" data-role="info"></p></div>
    <p class="small muted" data-role="updated"></p>
  </div>`;
  const statusEl = slot.querySelector('[data-role="status"]');
  const mapWrap = slot.querySelector('[data-role="mapwrap"]');
  const mapEl = slot.querySelector('[data-role="map"]');
  const infoEl = slot.querySelector('[data-role="info"]');
  const updatedEl = slot.querySelector('[data-role="updated"]');
  const ctl = { map: null, busMarker: null, unsub: null, destroyed: false };
  ctl.destroy = function () {
    ctl.destroyed = true;
    if (ctl.unsub) { try { ctl.unsub(); } catch {} ctl.unsub = null; }
    if (ctl.map) { try { ctl.map.remove(); } catch {} ctl.map = null; ctl.busMarker = null; }
  };
  function setWaiting() {
    statusEl.className = "live-status waiting";
    statusEl.textContent = "O rastreio começa quando o ônibus sair";
    infoEl.textContent = ""; updatedEl.textContent = "";
    mapWrap.hidden = true;
    if (ctl.map) { ctl.map.remove(); ctl.map = null; ctl.busMarker = null; }
  }
  function ensureMap() {
    if (ctl.map) return true;
    if (typeof L === "undefined") {
      statusEl.textContent = "O mapa não carregou — verifique a conexão com a internet.";
      return false;
    }
    const map = L.map(mapEl, { zoomControl: true, scrollWheelZoom: false });
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "&copy; <a href=\"https://www.openstreetmap.org/copyright\">OpenStreetMap</a>" }).addTo(map);
    L.marker(ORIGIN_COORDS, { icon: L.divIcon({ className: "", html: mapPinHtml("Santa Cecília", "#0f3d4a"), iconSize: [120, 44], iconAnchor: [60, 11] }) }).addTo(map);
    const bounds = [ORIGIN_COORDS];
    const dest = destCoordsFor(trip);
    if (dest) {
      L.marker(dest, { icon: L.divIcon({ className: "", html: mapPinHtml(trip.destination, "#e8590c"), iconSize: [120, 44], iconAnchor: [60, 11] }) }).addTo(map);
      L.polyline([ORIGIN_COORDS, dest], { color: "#e8590c", weight: 4, opacity: 0.85, dashArray: "8 6" }).addTo(map);
      bounds.push(dest);
    }
    map.fitBounds(bounds, { padding: [30, 30] });
    ctl.map = map;
    setTimeout(() => { try { map.invalidateSize(); } catch {} }, 60);
    return true;
  }
  function updateFromData(data) {
    if (!data || data.active !== true || typeof data.lat !== "number" || typeof data.lng !== "number") { setWaiting(); return; }
    mapWrap.hidden = false;
    if (!ensureMap()) return;
    const pos = { lat: data.lat, lng: data.lng, active: true };
    const st = trackingStatusFor(trip, pos);
    statusEl.className = "live-status " + st.key;
    statusEl.textContent = st.text;
    const dest = destCoordsFor(trip);
    const dDest = dest ? haversineKm(data.lat, data.lng, dest[0], dest[1]) : null;
    let info = "";
    if (dDest != null) {
      info = "Faltam " + fmtKm(dDest) + " até " + trip.destination;
      const speed = (typeof data.speed === "number" ? data.speed : null);
      if (speed != null && speed >= 2) {
        const eta = fmtEta((dDest / (speed * 3.6)) * 60);
        if (eta) info += " · chegada prevista em " + eta;
      }
    }
    infoEl.textContent = info;
    const updMs = trackingUpdatedMs(data);
    updatedEl.textContent = updMs
      ? "Última posição " + fmtStale(updMs) + (Date.now() - updMs > 5 * 60 * 1000 ? " — o rastreio pode estar pausado" : "")
      : "";
    const ll = [data.lat, data.lng];
    if (!ctl.busMarker) {
      ctl.busMarker = L.marker(ll, { icon: L.divIcon({ className: "", html: busMarkerHtml(), iconSize: [56, 66], iconAnchor: [28, 37] }), zIndexOffset: 1000 }).addTo(ctl.map);
      ctl.map.panTo(ll, { animate: true });
    } else {
      ctl.busMarker.setLatLng(ll);
      // Mantém o ônibus visível: só move o mapa se ele saiu da tela.
      if (!ctl.map.getBounds().contains(ll)) ctl.map.panTo(ll, { animate: true });
    }
  }
  liveTrackControllers.push(ctl);
  if (!FIREBASE) { setWaiting(); return; }
  try {
    ctl.unsub = fbDb.collection("trips").doc(trip.id).collection("tracking").doc("live")
      .onSnapshot((snap) => { if (!ctl.destroyed) updateFromData(snap.exists ? snap.data() : null); },
        () => { if (!ctl.destroyed) setWaiting(); });
  } catch { setWaiting(); }
}

/* ------------------------------ telas (UI) ------------------------------ */
let route = { name: "home" };
let meAccount = null;
let selectedSeat = null;
let galleryIndex = 0;
let detailTrip = null;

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
}
let headerTab = 0;
let headerLensFrom = null;
const HEADER_ICONS = {
  user: '<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-6.5 8-6.5s8 2.5 8 6.5z"/></svg>',
  bag: '<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true"><path d="M9 7V6a3 3 0 0 1 3-3h0a3 3 0 0 1 3 3v1h4a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1zm2 0h2V6a1 1 0 0 0-1-1h0a1 1 0 0 0-1 1z"/></svg>',
  exit: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 21H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3"/><path d="M16 17l5-5-5-5"/><path d="M21 12H9"/></svg>',
  enter: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 3h3a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-3"/><path d="M10 17l5-5-5-5"/><path d="M15 12H3"/></svg>',
  plus: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><circle cx="10" cy="8" r="4" fill="currentColor" stroke="none"/><path d="M2 21c0-4 3.6-6.5 8-6.5 1.8 0 3.4.4 4.7 1.2"/><path d="M18 15v6M15 18h6"/></svg>'
};
function positionHeaderLens(animate) {
  const lens = nav.querySelector(".glass-lens");
  const on = nav.querySelector(".glass-tab.on");
  if (!lens || !on) return;
  const target = { left: on.offsetLeft - 8, width: on.offsetWidth + 16 };
  if (animate && headerLensFrom) {
    lens.style.transition = "none";
    lens.style.left = headerLensFrom.left + "px";
    lens.style.width = headerLensFrom.width + "px";
    requestAnimationFrame(() => requestAnimationFrame(() => {
      lens.style.transition = "";
      lens.style.left = target.left + "px";
      lens.style.width = target.width + "px";
    }));
  } else {
    lens.style.left = target.left + "px";
    lens.style.width = target.width + "px";
  }
  headerLensFrom = target;
}
function renderNav() {
  const s = getSession();
  const firstName = meAccount ? (String(meAccount.name || "").trim().split(/\s+/)[0] || "viajante") : "";
  if (route.name === "mine") headerTab = 1;
  else if (route.name === "traveler") headerTab = 0;
  else if (!meAccount && route.name === "auth") headerTab = route.mode === "register" ? 1 : 0;
  else if (headerTab > 2 || (!meAccount && headerTab > 1)) headerTab = 0;
  const tab = (i, icon, label, attrs) =>
    `<button type="button" class="glass-tab ${headerTab === i ? "on" : ""}" data-tab="${i}" aria-label="${label}" title="${label}" ${attrs || ""}><span class="glass-tab-icon">${icon}</span><span class="glass-tab-label">${label}</span></button>`;
  nav.innerHTML = meAccount
    ? `<div class="glass-tabs"><span class="glass-lens" aria-hidden="true"></span>
      ${tab(0, HEADER_ICONS.user, `Olá, ${esc(firstName)}`, 'data-go="traveler"')}
      ${tab(1, HEADER_ICONS.bag, "Minhas viagens", 'data-go="mine"')}
      ${tab(2, HEADER_ICONS.exit, "Sair", 'id="logoutBtn"')}
      </div><div class="glass-panel" id="logoutPanel" hidden><p>Quer sair da conta?</p><div><button type="button" class="btn small" id="logoutStay">Continuar aqui</button><button type="button" class="btn orange small" id="logoutConfirm">Sim, sair</button></div></div>`
    : `<div class="glass-tabs"><span class="glass-lens" aria-hidden="true"></span>
      ${tab(0, HEADER_ICONS.enter, "Entrar", 'data-go="auth"')}
      ${tab(1, HEADER_ICONS.plus, "Criar conta", 'id="createAccountBtn"')}
      </div>`;
  positionHeaderLens(true);
  if (!window.__sbGlassResize) {
    window.__sbGlassResize = true;
    window.addEventListener("resize", () => positionHeaderLens(false));
  }
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const activate = (btn, action) => {
    const i = Number(btn.dataset.tab);
    if (i === headerTab && !btn.id) { action(); return; }
    headerTab = i;
    nav.querySelectorAll(".glass-tab").forEach((b) => b.classList.toggle("on", b === btn));
    positionHeaderLens(false);
    setTimeout(action, reduced ? 0 : 380);
  };
  nav.querySelectorAll("[data-go]").forEach((b) => b.addEventListener("click", () => activate(b, () => go({ name: b.dataset.go }))));
  const ca = $("#createAccountBtn");
  if (ca) ca.addEventListener("click", () => activate(ca, () => go({ name: "auth", mode: "register" })));
  const lo = $("#logoutBtn");
  if (lo) lo.addEventListener("click", () => activate(lo, () => {
    const panel = $("#logoutPanel");
    if (panel) { panel.hidden = false; panel.classList.add("open"); }
  }));
  const stay = $("#logoutStay");
  if (stay) stay.addEventListener("click", () => {
    const panel = $("#logoutPanel");
    if (panel) { panel.hidden = true; panel.classList.remove("open"); }
    headerTab = route.name === "mine" ? 1 : 0;
    renderNav();
  });
  const confirm = $("#logoutConfirm");
  if (confirm) confirm.addEventListener("click", async () => {
    await Api.logout({ token: s.travelerToken }).catch(() => {});
    headerTab = 0;
    go({ name: "home" });
  });
}

async function render() {
  stopLiveTrackingAll();
  await refreshMe();
  renderNav();
  try {
    if (route.name === "home") await renderHome();
    else if (route.name === "trip") await renderTripDetail(route.tripId);
    else if (route.name === "auth") renderAuth(route.mode || "login", route.msg);
    else if (route.name === "booking") await renderBooking(route.tripId);
    else if (route.name === "mine") await renderMyTrips();
    else if (route.name === "seats") await renderTripSeats(route.tripId, route.bookingCode);
    else if (route.name === "traveler") await renderTravelerArea();
    else if (route.name === "legal") renderLegal(route.doc || "privacy");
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
    ${t.imageUrl ? `<img class="trip-photo" src="${esc(t.imageUrl)}" alt="Foto de ${esc(t.destination)}">`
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
    <p>${badge} ${t.priceCents > 0 ? `<span class="price">${money(t.priceCents)}</span>` : `<span class="price price-unset">Preço a definir</span>`}</p>
    <div class="trip-actions">
      <button type="button" class="btn small secondary">Ver a viagem</button>
      <button type="button" class="btn small orange" data-reserve="${t.id}">Reservar vaga</button>
    </div>
  </article>`;
}

/* Montanha-russa v3 aprovada (2027-01-01): mesmo trilho, carrinhos,
   física (acelera na descida, freia no topo) e velocidade da prévia,
   desenhada em canvas dentro do hero. Sem áudio, em loop de 8,5s. */
function startCoasterV3() {
  const canvas = app.querySelector("#coasterCanvas");
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  const W = 1600, H = 300, DUR = 8500;
  const SKIN = ["#ffcdab","#c6865c","#8c583a","#ffdcc0","#aa6e48","#e6aa82"];
  const HAIR = ["#2d1e14","#141210","#5a371e","#0f0f0f","#78502d","#3c2819"];
  const SHIRT = ["#166eb4","#28aa6e","#f0b41e","#dc465a","#7850c8","#14a0aa"];
  const CARCOL = [["#e12837","#a01223"],["#f5a514","#be6e05"],["#128cbe","#0a5a8c"]];
  const trackY = (x) => {
    const t = (x - 90) / 1420;
    let y = 205;
    y -= 118 * Math.exp(-(((t - 0.24) / 0.105) ** 2));
    y -= 72 * Math.exp(-(((t - 0.50) / 0.11) ** 2));
    y -= 122 * Math.exp(-(((t - 0.76) / 0.10) ** 2));
    y += 26 * Math.sin(t * Math.PI * 2.2 + 0.4) + 34 * t;
    return y;
  };
  const angle = (x) => Math.atan2(trackY(x + 4) - trackY(x - 4), 8);
  /* Física igual à prévia: v = sqrt(0.35 + 2.6*(hmax-h)/hmax) */
  const xs = [], vel = [];
  for (let x = 150; x <= 1500; x++) xs.push(x);
  const hmax = Math.max(...xs.map((x) => 260 - trackY(x)));
  for (const x of xs) vel.push(Math.sqrt(0.35 + 2.6 * (hmax - (260 - trackY(x))) / hmax));
  const vmax = Math.max(...vel), cum = [0];
  for (let i = 1; i < xs.length; i++) cum.push(cum[i - 1] + 1 / vel[i]);
  const total = cum[cum.length - 1];
  function posAt(t) {
    const tt = total * t;
    let lo = 0, hi = cum.length - 1;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (cum[mid] < tt) lo = mid + 1; else hi = mid; }
    return { x: xs[lo], v: vel[lo] / vmax };
  }
  function shade(hex, f) {
    const n = parseInt(hex.slice(1), 16);
    const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => Math.max(0, Math.min(255, Math.round(v * f))));
    return `rgb(${c[0]},${c[1]},${c[2]})`;
  }
  function drawStatic() {
    ctx.clearRect(0, 0, W, H);
    const baseY = 262;
    ctx.lineCap = "round";
    for (let sx = 150; sx < 1480; sx += 118) {
      const ty = trackY(sx);
      if (baseY - ty < 26) continue;
      ctx.strokeStyle = "rgba(70,95,108,.92)"; ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(sx - 13, ty + 8); ctx.lineTo(sx - 17, baseY);
      ctx.moveTo(sx + 13, ty + 8); ctx.lineTo(sx + 17, baseY);
      ctx.moveTo(sx - 26, baseY); ctx.lineTo(sx + 26, baseY);
      ctx.stroke();
      ctx.strokeStyle = "rgba(90,115,128,.55)"; ctx.lineWidth = 2;
      const steps = Math.max(1, Math.floor((baseY - ty) / 42));
      ctx.beginPath();
      for (let k = 0; k < steps; k++) {
        const y1 = ty + 14 + k * 42, y2 = Math.min(baseY, y1 + 42);
        ctx.moveTo(sx - 14, y1); ctx.lineTo(sx + 14, y2);
        ctx.moveTo(sx + 14, y1); ctx.lineTo(sx - 14, y2);
      }
      ctx.stroke();
    }
    for (let x = 96; x < 1506; x += 17) {
      const a = angle(x), nx = -Math.sin(a), ny = Math.cos(a);
      ctx.strokeStyle = "#78583c"; ctx.lineWidth = 5;
      ctx.beginPath(); ctx.moveTo(x + nx * 9, trackY(x) + ny * 9); ctx.lineTo(x - nx * 3, trackY(x) - ny * 3); ctx.stroke();
      ctx.strokeStyle = "#a57d55"; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(x + nx * 9, trackY(x) + ny * 9); ctx.lineTo(x - nx * 3, trackY(x) - ny * 3); ctx.stroke();
    }
    for (const [off, col, w] of [[7, "#233742", 5], [0, "#233742", 5], [-1, "#d2e6ee", 2], [6, "rgba(170,200,212,.8)", 1]]) {
      ctx.strokeStyle = col; ctx.lineWidth = w; ctx.beginPath();
      for (let x = 92; x < 1512; x += 4) {
        const a = angle(x), px = x - Math.sin(a) * off, py = trackY(x) + Math.cos(a) * off;
        if (x === 92) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.stroke();
    }
  }
  function poly(pts, fill, stroke, w) {
    ctx.beginPath();
    pts.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
    ctx.closePath();
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = w || 1; ctx.stroke(); }
  }
  function line(x1, y1, x2, y2, col, w) {
    ctx.strokeStyle = col; ctx.lineWidth = w; ctx.lineCap = "round";
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
  }
  function circ(x, y, r, fill, stroke, w) {
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2);
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = w || 1; ctx.stroke(); }
  }
  function rrect(x1, y1, x2, y2, r, fill, stroke, w) {
    ctx.beginPath(); ctx.roundRect(x1, y1, x2 - x1, y2 - y1, r);
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = w || 1; ctx.stroke(); }
  }
  function drawCar(cx, cy, a, idx, t) {
    ctx.save(); ctx.translate(cx, cy); ctx.rotate(a);
    const [top, bot] = CARCOL[idx % 3], dark = shade(bot, 0.72), light = shade(top, 1.22);
    poly([[-52, 5], [56, 5], [46, 12], [-42, 12]], "rgba(15,35,45,.31)");
    rrect(-46, -3, 48, 3, 3, "#262e36");
    for (const bx of [-32, 32]) {
      rrect(bx - 15, -2, bx + 15, 6, 3, "#343e48", "#192026", 1);
      for (const wx of [bx - 9, bx + 9]) {
        circ(wx, 7, 7.5, "#1c2025", "#0c0f12", 1);
        circ(wx, 7, 4.6, "#697884");
        for (const deg of [20, 80, 140]) {
          const rr = (deg + t * 160) * Math.PI / 180;
          line(wx - 4 * Math.cos(rr), 7 - 4 * Math.sin(rr), wx + 4 * Math.cos(rr), 7 + 4 * Math.sin(rr), "#c8d6e0", 1.6);
        }
        circ(wx, 7, 1.8, "#e1ebf2");
      }
      circ(bx, 13, 3.2, "#1c2025");
    }
    for (const px of [-30, -2, 26]) {
      rrect(px - 12, -34, px + 12, -12, 5, shade(bot, 0.85), "rgba(0,0,0,.24)", 1);
      rrect(px - 8, -40, px + 8, -31, 4, shade(bot, 0.68));
    }
    [-30, -2, 26].forEach((px, j) => {
      const k = (idx * 3 + j) % 6;
      const bob = Math.sin(t * 8 + idx * 2.1 + j * 1.9) * 1.8, hy = -42 + bob;
      const w1 = Math.sin(t * 10 + j * 2.2 + idx) * 6, w2 = Math.cos(t * 9 + j * 1.6 + idx) * 6;
      for (const [sgn, wv] of [[-1, w1], [1, w2]]) {
        line(px + sgn * 8, -27 + bob, px + sgn * 15, -38 + bob, SHIRT[k], 7);
        line(px + sgn * 15, -38 + bob, px + sgn * 17 + wv, -52 + bob, SKIN[k], 5);
        circ(px + sgn * 17 + wv, -52 + bob, 3.8, SKIN[k]);
      }
      poly([[px - 10, -13], [px + 10, -13], [px + 8, -30 + bob], [px - 8, -30 + bob]], SHIRT[k]);
      poly([[px - 8, -30 + bob], [px + 8, -30 + bob], [px + 7, -25 + bob], [px - 7, -25 + bob]], shade(SHIRT[k], 0.8));
      rrect(px - 3, hy + 6, px + 3, hy + 13, 2, shade(SKIN[k], 0.92));
      circ(px, hy, 9.5, SKIN[k]);
      circ(px - 9, hy + 1, 2.6, SKIN[k]); circ(px + 9, hy + 1, 2.6, SKIN[k]);
      ctx.beginPath(); ctx.ellipse(px, hy - 1, 9.8, 9.0, 0, Math.PI, Math.PI * 2); ctx.closePath();
      ctx.fillStyle = HAIR[k]; ctx.fill();
      if (k % 3 === 0) circ(px, hy - 11, 4.2, HAIR[k]);
      else if (k % 3 === 1) poly([[px - 10, hy - 4], [px + 10, hy - 9], [px + 10, hy - 3], [px - 10, hy + 2]], HAIR[k]);
      circ(px - 3.4, hy + 1.5, 1.25, "#1c1612"); circ(px + 3.4, hy + 1.5, 1.25, "#1c1612");
      line(px - 5, hy - 1.6, px - 1.8, hy - 2.2, "#3c2a1e", 1.4);
      line(px + 1.8, hy - 2.2, px + 5, hy - 1.6, "#3c2a1e", 1.4);
      ctx.beginPath(); ctx.ellipse(px, hy + 3.4, 3.6, 2.6, 0, 0, Math.PI); ctx.closePath();
      ctx.fillStyle = "#782d28"; ctx.fill();
      circ(px - 6.4, hy + 4.6, 2.0, "rgba(245,150,140,.43)");
      circ(px + 6.4, hy + 4.6, 2.0, "rgba(245,150,140,.43)");
    });
    poly([[-54, -20], [-50, -6], [-44, 1], [42, 1], [54, -4], [58, -13], [50, -21], [30, -24], [-38, -24]], top, dark, 2);
    poly([[-50, -9], [55, -9], [54, -4], [42, 1], [-44, 1], [-50, -6]], bot);
    poly([[-52, -20], [-38, -24], [30, -24], [50, -21], [52, -18], [-50, -17]], light);
    line(-46, -12, 50, -12, "rgba(255,255,255,.78)", 2.4);
    rrect(-40, -8, 34, -1, 3, shade(bot, 1.12), "rgba(255,255,255,.35)", 1);
    for (const rx of [-36, -14, 8, 30]) circ(rx, -4.5, 1.3, "rgba(255,255,255,.67)");
    if (idx === 0) {
      poly([[50, -21], [63, -14], [58, -6], [50, -8]], shade(top, 1.1), dark, 2);
      circ(60, -13, 4.4, "#ffec96", "#be9632", 1);
      circ(60, -13, 2.0, "#ffffeb");
      line(54, -7, 59, -7, "#283038", 2);
    }
    if (idx === 2) circ(-52, -13, 3.6, "#ff463c", "#961914", 1);
    for (const px of [-30, -2, 26]) {
      line(px - 12, -17, px + 12, -17, "#2d3741", 3.4);
      line(px - 12, -17, px - 12, -11, "#2d3741", 2.6);
      line(px + 12, -17, px + 12, -11, "#2d3741", 2.6);
      circ(px, -17, 2.4, "#96a5b2");
    }
    line(-54, -8, -64, -8, "#2d3741", 3.4); circ(-64, -8, 2.8, "#5a6976");
    line(56, -8, 64, -8, "#2d3741", 3.4); circ(64, -8, 2.8, "#5a6976");
    ctx.restore();
  }
  function drawFrame(t) {
    drawStatic();
    const { x, v } = posAt(t);
    let alpha = 1;
    if (t < 0.04) alpha = t / 0.04;
    if (t > 0.96) alpha = (1 - t) / 0.04;
    ctx.save(); ctx.globalAlpha = alpha;
    if (v > 0.72) {
      for (let k = 0; k < 4; k++) {
        const yy = trackY(x) - 18 - k * 11, ln = 26 + 30 * (v - 0.72) / 0.28;
        line(x - 70 - ln, yy, x - 70, yy, "rgba(255,255,255,.43)", 3);
      }
    }
    for (let i = 2; i >= 0; i--) {
      const cx = x - i * 122;
      if (cx < 70 || cx > 1530) continue;
      drawCar(cx, trackY(cx) - 6, angle(cx), i, t * 10);
    }
    ctx.restore();
  }
  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = canvas.clientWidth || W;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(w * (H / W) * dpr);
    ctx.setTransform(canvas.width / W, 0, 0, canvas.width / W, 0, 0);
  }
  resize();
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) { drawFrame(0.5); return; }
  let start = null, raf = 0;
  function tick(now) {
    if (!canvas.isConnected) return;
    if (start === null) start = now;
    if (!document.hidden) drawFrame(((now - start) % DUR) / DUR);
    raf = requestAnimationFrame(tick);
  }
  raf = requestAnimationFrame(tick);
  window.addEventListener("resize", resize, { passive: true });
}

async function renderHome(msg) {
  const { trips } = await Api.listTrips();
  app.innerHTML = `
    <div class="home-intro">
    <div class="coaster-mini" aria-hidden="true"><canvas id="coasterCanvas"></canvas></div>
    <h1>Escolha sua próxima <span class="hl">aventura!</span></h1>
    <p class="lead">Todas as viagens saem de <strong>Santa Cecília (SC)</strong>: são viagens únicas, cada uma com sua data, e a saída acontece quando o grupo fecha o número mínimo de pessoas. Reserve sua vaga, pague por Pix e acompanhe o grupo fechar.</p>
    </div>
    ${alertHtml(msg, "ok")}
    ${trips.length === 0 ? `
      <div class="card"><h2>Nenhuma viagem cadastrada ainda</h2>
      <p>Nenhuma viagem disponível no momento. Volte em breve para ver as próximas viagens.</p></div>`
      : `<div class="trip-list">${trips.map(tripCard).join("")}</div>`}
    `;
  startCoasterV3();
  app.querySelectorAll("[data-trip]").forEach((el) => el.addEventListener("click", () => go({ name: "trip", tripId: el.dataset.trip })));
  app.querySelectorAll("[data-reserve]").forEach((b) => b.addEventListener("click", (e) => {
    e.stopPropagation();
    const tripId = b.dataset.reserve;
    if (!meAccount) { go({ name: "auth", mode: "login" }); return; }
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
        <div class="gallery-stage">
          <img class="gallery-main" id="galleryMain" src="${esc(photos[0])}" alt="Foto de ${esc(t.destination)}">
          <button type="button" class="gallery-arrow prev" id="galleryPrev" aria-label="Foto anterior">‹</button>
          <button type="button" class="gallery-arrow next" id="galleryNext" aria-label="Próxima foto">›</button>
          <span class="gallery-count" id="galleryCount">1 / ${photos.length}</span>
        </div>
      </div>`
    : photos.length === 1
      ? `<img class="trip-photo large" src="${esc(photos[0])}" alt="Foto de ${esc(t.destination)}">`
      : `<div class="trip-banner large" role="img" aria-label="Foto de ${esc(t.destination)}"><span>${esc(t.destination)}</span></div>`;
  app.innerHTML = `
    <button type="button" class="btn back" data-go="home"><span class="back-arrow" aria-hidden="true">←</span> Voltar para as viagens</button>
    <h1 class="trip-title"><span class="trip-origin">${esc(t.origin)}</span> <span class="trip-arrow" aria-hidden="true">→</span> <span class="trip-dest">${esc(t.destination)}</span></h1>
    ${galleryHtml}
    <div class="trip-grid">
      <div class="trip-card">
        <h2>Data e hora</h2>
        <p><strong>${fmtWeekdayDate(t.date)}</strong></p>
        <p>Saída às ${esc(t.departTime)}${t.arriveTime ? " · chega " + esc(t.arriveTime) + (t.arriveNextDay ? " (+1 dia)" : "") : ""}</p>
      </div>
      <div class="trip-card">
        <h2>A viagem</h2>
        <p>Duração ${fmtDuration(t.durationMinutes)}</p>
        <p>${esc(t.busClass)} · ${t.totalSeats} lugares por ônibus</p>
      </div>
      <div class="trip-card">
        <h2>Grupo</h2>
        <p>${badge}</p>
        <div class="progress"><div style="width:${t.progress}%"></div></div>
        <p>${t.confirmedPeople} de ${t.minPeople} confirmadas · ${t.seatsLeft} vagas restantes</p>
      </div>
    </div>
    <div class="trip-grid trip-grid-2">
      <div class="trip-card">
        <h2>Como vai ser a viagem</h2>
        ${t.description ? `<p>${esc(t.description).replace(/\n/g, "<br>")}</p>` : `<p class="muted">A descrição de como vai ser a viagem ainda será adicionada.</p>`}
      </div>
      <div class="trip-card">
        <h2>O que o ônibus oferece</h2>
        ${t.amenities && t.amenities.length ? `<ul>${t.amenities.map((a) => `<li>${esc(a)}</li>`).join("")}</ul>` : `<p class="muted">Ar-condicionado e poltronas reclináveis.</p>`}
      </div>
    </div>
    <button type="button" class="btn" id="reserveBtn">Reservar minha vaga</button>`;
  app.querySelector("[data-go]").addEventListener("click", () => go({ name: "home" }));
  // Portfólio: setas trocam a foto grande.
  function showPhoto(i) {
    galleryIndex = (i + photos.length) % photos.length;
    const main = $("#galleryMain");
    if (main) main.src = photos[galleryIndex];
    const count = $("#galleryCount");
    if (count) count.textContent = (galleryIndex + 1) + " / " + photos.length;
  }
  const prevBtn = $("#galleryPrev");
  if (prevBtn) prevBtn.addEventListener("click", () => showPhoto(galleryIndex - 1));
  const nextBtn = $("#galleryNext");
  if (nextBtn) nextBtn.addEventListener("click", () => showPhoto(galleryIndex + 1));
  $("#reserveBtn").addEventListener("click", () => {
    if (!meAccount) { go({ name: "auth", mode: "login" }); return; }
    go({ name: "booking", tripId: t.id });
  });
}

/* ------------------------------ login / cadastro ------------------------------ */

/* Quando o acesso do login passa: fumaça atrás do ônibus, ele arranca
   para a frente e só então abre a tela seguinte. */
function busDepart(next) {
  // Saida ja pre-carregada e pausada atras da entrada: sem trocar src no
  // clique (era o delay/travada), so toca e faz crossfade curto.
  const entrada = document.querySelector("#busVideo");
  const saida = document.querySelector("#busVideoSaida");
  const form = document.querySelector("#authForm");
  if (form) form.classList.add("leaving");
  if (!saida) return next();
  let done = false;
  const finish = () => { if (!done) { done = true; next(); } };
  saida.loop = false;
  saida.onended = finish;
  saida.onerror = finish;
  const tocar = () => {
    saida.classList.add("bus-video-on");
    if (entrada) entrada.classList.add("bus-video-off");
    saida.play().catch(finish);
  };
  if (saida.readyState >= 3) tocar();
  else { saida.addEventListener("canplay", tocar, { once: true }); saida.load(); }
  setTimeout(finish, 5600);
}

function renderAuth(mode, msg) {
  const isLogin = mode !== "register";
  app.innerHTML = `
    ${isLogin ? "" : '<h1 class="register-title">Criar sua conta</h1>'}
    ${alertHtml(msg, "info")}
    <div id="authMsg"></div>
    <div class="cartoon-bus" aria-hidden="true"><video id="busVideo" src="onibus-entrada.webm?v=20261229e" autoplay muted playsinline preload="auto"></video><video id="busVideoSaida" class="bus-video-saida" src="onibus-saida.webm?v=20261229e" muted playsinline preload="auto"></video></div>
    <form id="authForm" class="card auth-anim">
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
      <input id="fEmail" type="email" required autocomplete="email" placeholder="voce@email.com">
      <label for="fPass">Senha</label>
      <input id="fPass" type="password" required minlength="6" autocomplete="${isLogin ? "current-password" : "new-password"}">
      <button type="submit" class="btn">${isLogin ? "Entrar" : "Criar conta e entrar"}</button>
      ${isLogin ? '<p class="small"><button type="button" class="linklike" id="forgotPass">Esqueci a senha</button></p>' : ""}
      <p class="small">${isLogin
        ? `Ainda não tem conta? <button type="button" class="linklike" id="switchAuth">Criar conta</button>`
        : `Já tem conta? <button type="button" class="linklike" id="switchAuth">Entrar</button>`}</p>
    </form>`;
  const busVideo = $("#busVideo");
  if (busVideo) {
    busVideo.loop = false;
    busVideo.addEventListener("ended", () => {
      if (busVideo.dataset.phase === "saida") return;
      busVideo.dataset.phase = "parado";
      busVideo.loop = false;
      busVideo.pause(); // ultimo frame fica, sem seek (seek travava)
    });
  }
  $("#switchAuth").addEventListener("click", () => renderAuth(isLogin ? "register" : "login"));
  if (isLogin) $("#forgotPass").addEventListener("click", async () => {
    const box = $("#authMsg");
    const email = $("#fEmail").value;
    if (!isEmail(email)) { box.innerHTML = alertHtml("Informe o seu e-mail para receber o link de redefinição de senha."); $("#fEmail").focus(); return; }
    try {
      await Api.resetPassword({ email });
      box.innerHTML = alertHtml("Enviamos um link para redefinir a senha para o seu e-mail. Confira a caixa de entrada e o spam.", "ok");
    } catch (err) { box.innerHTML = alertHtml(err.message); }
  });
  $("#authForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const box = $("#authMsg");
    try {
      const email = $("#fEmail").value, password = $("#fPass").value;
      if (isLogin) {
        await Api.login({ email, password });
        busDepart(() => go({ name: "home" }));
      } else {
        await Api.register({
          name: $("#fName").value, email, password,
          cpf: $("#fCpf").value, phone: $("#fPhone").value, birthDate: $("#fBirth").value,
        });
        busDepart(() => go({ name: "home" }));
      }
    } catch (err) { box.innerHTML = alertHtml(err.message); }
  });
}

/* ------------------------------ bonequinhos dos assentos ------------------------------ */
/* Bonequinhos 3D (masculino/feminino) e nome em relevo nos assentos ocupados.
   O sexo é deduzido pelo primeiro nome: lista de nomes conhecidos e, para
   nomes fora da lista, terminação em "a" = feminino. */
const SEAT_AVATAR_DEFS = `<svg width="0" height="0" style="position:absolute" aria-hidden="true" focusable="false"><defs>
  <radialGradient id="seatSkin" cx="38%" cy="30%" r="75%">
    <stop offset="0%" stop-color="#ffe0c2"/><stop offset="55%" stop-color="#f0b98d"/><stop offset="100%" stop-color="#c98455"/>
  </radialGradient>
  <linearGradient id="seatHairM" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0%" stop-color="#6b4a2b"/><stop offset="100%" stop-color="#2d1a0c"/>
  </linearGradient>
  <linearGradient id="seatHairF" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0%" stop-color="#5a3420"/><stop offset="100%" stop-color="#24120a"/>
  </linearGradient>
  <linearGradient id="seatShirtM" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0%" stop-color="#5aa7e8"/><stop offset="100%" stop-color="#1c5fa8"/>
  </linearGradient>
  <linearGradient id="seatShirtF" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0%" stop-color="#ff9fc0"/><stop offset="100%" stop-color="#c2457a"/>
  </linearGradient>
</defs></svg>`;
const SEAT_MALE_NAMES = new Set((
  "joao jose antonio carlos paulo pedro lucas luiz luis marcos gabriel rafael daniel marcelo bruno eduardo felipe fabio rodrigo manoel manuel mateus matheus miguel artur arthur gustavo guilherme leonardo henrique murilo otavio sergio thiago tiago andre fernando ricardo roberto alberto alfredo almir alvaro anderson augusto benjamin bernardo caio caua cesar claudio cristiano david diego diogo domingos donizete edson elias emanuel enzo eric erick estevao evandro everton ezequiel francisco geraldo gilberto giovane giovanni goncalo heitor hugo igor isaac israel ivan jair jeferson jefferson jeronimo joaquim jonas jorge juan juliano julio leandro levi lorenzo lourenco luciano mario martin mauricio mauro nelson nicolas nicolau noah oscar osvaldo oswaldo patrick renan renato robson roger rogerio ronaldo ruan rubens salomao samuel sebastiao silvio simao tadeu theo tomas valdir valter vanderlei vicente vitor victor wagner walter wellington wesley william yuri zeca abner ademir adriano agnaldo airton alan alessandro alex alexandre alexsandro allan amauri andrei angelo anisio apolo ariel arnaldo assis batista breno brian camilo cassio celso charles christian clovis cornelio cosme dagoberto dalton danilo dante davi denis denisson dionisio dirceu djalma douglas edgar edmundo ednaldo elton elvis emerson eneas enrico erivelton ernesto euclides eugenio eusebio fausto feliciano felippe filipe flavio franco frederico gaetano gastao genivaldo george germano gerson gil gilmar gilson glauber glauco"
).split(/\s+/));
const SEAT_FEMALE_NAMES = new Set((
  "maria ana francisca antonia adriana juliana marcia fernanda patricia aline camila amanda bruna jessica leticia julia luciana vanessa mariana gabriela larissa beatriz bianca carolina cristina daniela debora denise elaine eliane estela fabiana fatima flavia gabrielly giulia giovana helena heloisa ingrid isabel isabela isabella isadora joana joice joyce karen karina kelly lais laura leila lidia lorena luana lucia luiza luisa maite manuela marta michele michelle milena monica natalia nathalia nicole paula priscila rafaela raquel rebeca rebecca renata rita roberta rosana roseli sabrina samara sandra sara sarah silvia simone sofia sonia stefany stephanie sueli susana tatiana tania thais vera veronica vitoria viviane yasmin yara zelia adrieli alessandra alexandra alice alicia amelia andrea angela angelica antonela aparecida ariana aurora barbara benedita bernadete betina brenda carla carlota carmem carmen cassia cecilia celia clara clarice claudia cleide clementina consuelo creusa cristiane daiana daiane dalva damiana daniele danielli dayane deise delia dilma dina dolores dora doris dulce edna eduarda elena elen eliana elisa elisabete elizabete elizabeth ellen eloisa elza emilia enilda erica erika ermelinda ester esther eunice eva evelyn fabiola fanny filomena flor florinda gabriella genoveva geovana gilda gladys gloria grace graciela greice greta guilhermina gisele gisela gislaine gorete helga helia iara ida ieda ilma ines irene iris ivete ivone jacinta jacqueline jade janaina jandira jaqueline jennifer joelma jordana josefa josiane joselita jucara judite judith kassia katia keila leandra leda leia leonor lia liana lilian linda lisa livia louise lourdes lucimara luciene lucileide lucineia luzia madalena magali magda maiara maira malvina mara marcela marcelina margarete margarida marilia marina marisa marise marlene marli marluce marly maura maya mayara meire mel melina micaela mikaela mila mirela miriam mirian moema nadia naiara nair nara natali natasha neide neusa nilda nina noemi noemia nora norma odete olga olivia onelia paloma pamela paola paulina penha perla petra pilar poliana rafaella raimunda regiane regina rejane romilda rosa rosalia rosangela rose roseane rosemeire rosilene rosmari roxana rubia ruth sabina samanta samantha selma sheila shirley sidneia silvana solange sophia stella suellen suzana tais talita tamara tamires tatiane telma teresa tereza thalita thelma tina tonia valdirene valentina valeria vanda vanderleia vania vanusa veridiana vicky vilma vivian wanda wania wilma xenia yolanda yone zaira zara zeila zeni zilda zita zoe"
).split(/\s+/));
function seatNormalizeName(value) {
  return String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}
function guessSeatGender(fullName) {
  const first = seatNormalizeName(String(fullName || "").trim().split(/\s+/)[0]);
  if (!first) return "m";
  if (SEAT_MALE_NAMES.has(first)) return "m";
  if (SEAT_FEMALE_NAMES.has(first)) return "f";
  return first.endsWith("a") ? "f" : "m";
}
function seatDisplayName(fullName) {
  const parts = String(fullName || "").trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "";
  if (parts.length === 1) return parts[0];
  return `${parts[0]} ${parts[parts.length - 1].charAt(0).toUpperCase()}.`;
}
function seatAvatarSvg(gender) {
  if (gender === "f") {
    return `<svg viewBox="0 0 40 40" aria-hidden="true" focusable="false">
      <ellipse cx="20" cy="38" rx="13" ry="2.4" fill="#0f3d4a" opacity=".18"/>
      <path d="M10.5 16c0-7 4-11.5 9.5-11.5S29.5 9 29.5 16v11.5c0 2.2-1.6 3.8-3.6 3.8H26V19H14v12.3h-.4c-2 0-3.1-1.6-3.1-3.8z" fill="url(#seatHairF)"/>
      <path d="M5.5 40c.8-8.2 6.6-12.6 14.5-12.6S33.7 31.8 34.5 40z" fill="url(#seatShirtF)"/>
      <path d="M15 29.5c1.5 2.2 8.5 2.2 10 0" stroke="#fff" stroke-opacity=".4" stroke-width="1.4" fill="none" stroke-linecap="round"/>
      <path d="M16.8 23.5h6.4v6.2c0 2-1.4 3.4-3.2 3.4s-3.2-1.4-3.2-3.4z" fill="#e0a273"/>
      <circle cx="20" cy="15.8" r="8.3" fill="url(#seatSkin)"/>
      <circle cx="11.9" cy="16.4" r="1.7" fill="#eab183"/>
      <circle cx="28.1" cy="16.4" r="1.7" fill="#eab183"/>
      <circle cx="11.9" cy="18.7" r=".8" fill="#f2c94c"/>
      <circle cx="28.1" cy="18.7" r=".8" fill="#f2c94c"/>
      <path d="M11.8 15.6c-.3-6 3.5-9.6 8.2-9.6s8.5 3.6 8.2 9.6c-.9-2.6-2.5-4.2-4.4-4.8-1.7 1.5-6 1.6-8 .3-1.7.7-3.2 2.2-4 4.5z" fill="url(#seatHairF)"/>
      <ellipse cx="15.6" cy="13.9" rx="2.4" ry="1.3" fill="#fff" opacity=".22"/>
      <circle cx="16.9" cy="16.6" r="1.05" fill="#26201b"/>
      <circle cx="23.1" cy="16.6" r="1.05" fill="#26201b"/>
      <path d="M17.4 20.1c1.6 1.3 3.6 1.3 5.2 0" stroke="#a5623a" stroke-width="1" fill="none" stroke-linecap="round"/>
    </svg>`;
  }
  return `<svg viewBox="0 0 40 40" aria-hidden="true" focusable="false">
    <ellipse cx="20" cy="38" rx="13" ry="2.4" fill="#0f3d4a" opacity=".18"/>
    <path d="M5.5 40c.8-8.2 6.6-12.6 14.5-12.6S33.7 31.8 34.5 40z" fill="url(#seatShirtM)"/>
    <path d="M15 29.5c1.5 2.2 8.5 2.2 10 0" stroke="#fff" stroke-opacity=".35" stroke-width="1.4" fill="none" stroke-linecap="round"/>
    <path d="M16.8 23.5h6.4v6.2c0 2-1.4 3.4-3.2 3.4s-3.2-1.4-3.2-3.4z" fill="#e0a273"/>
    <circle cx="20" cy="15.8" r="8.3" fill="url(#seatSkin)"/>
    <circle cx="11.9" cy="16.4" r="1.7" fill="#eab183"/>
    <circle cx="28.1" cy="16.4" r="1.7" fill="#eab183"/>
    <path d="M11.8 15.6c-.3-6 3.5-9.6 8.2-9.6s8.5 3.6 8.2 9.6c-.9-2.4-2.4-3.9-4.2-4.5-1.9 1.3-5.9 1.3-7.8 0-1.9.6-3.5 2.1-4.4 4.5z" fill="url(#seatHairM)"/>
    <ellipse cx="15.6" cy="13.9" rx="2.4" ry="1.3" fill="#fff" opacity=".28"/>
    <circle cx="16.9" cy="16.6" r="1.05" fill="#26201b"/>
    <circle cx="23.1" cy="16.6" r="1.05" fill="#26201b"/>
    <path d="M17.4 20.1c1.6 1.3 3.6 1.3 5.2 0" stroke="#a5623a" stroke-width="1" fill="none" stroke-linecap="round"/>
  </svg>`;
}

/* ------------------------------ reserva ------------------------------ */
function seatMapsHtml(trip, takenSeats, seatNames, readOnly, highlightedSeat) {
  const taken = new Set(takenSeats);
  const seatsPerBus = Math.max(1, Number(trip.totalSeats) || 46);
  const busMaps = [];
  for (let busNumber = 1; busNumber <= 2; busNumber++) {
    const seatGrid = [];
    for (let row = 0; row < Math.ceil(seatsPerBus / 4); row++) {
      for (let col = 0; col < 4; col++) {
        const seat = row * 4 + col + 1;
        if (col === 2) seatGrid.push(`<span class="seat aisle" aria-hidden="true"></span>`);
        if (seat > seatsPerBus) break;
        const key = seatKey(busNumber, seat);
        const occupied = taken.has(key) || (taken.has(seat) && busNumber === 1);
        const passengerName = seatNames[key] || "";
        const gender = passengerName ? guessSeatGender(passengerName) : "";
        const occupiedLabel = passengerName
          ? `<span class="seat-avatar ${gender}" aria-hidden="true">${seatAvatarSvg(gender)}</span><span class="seat-name">${esc(seatDisplayName(passengerName))}</span>`
          : "";
        const selected = highlightedSeat && highlightedSeat.busNumber === busNumber && highlightedSeat.seatNumber === seat;
        if (readOnly) {
          const label = `Ônibus ${busNumber}, assento ${seat}, ${occupied ? `ocupado${passengerName ? ` por ${passengerName}` : ""}` : "livre"}`;
          seatGrid.push(`<div class="seat ${occupied ? "taken" : ""} ${selected ? "selected" : ""}" role="img" aria-label="${esc(label)}"${passengerName ? ` title="${esc(passengerName)}"` : ""}><span class="seat-number">${seat}</span>${occupiedLabel}</div>`);
        } else {
          seatGrid.push(`<button type="button" class="seat ${occupied ? "taken" : ""}" data-seat="${seat}" data-bus="${busNumber}" ${occupied ? "disabled" : ""}${passengerName ? ` title="${esc(passengerName)}"` : ""}><span class="seat-number">${seat}</span>${occupiedLabel}</button>`);
        }
      }
    }
    busMaps.push(`<section class="bus-seat-section" aria-label="Ônibus ${busNumber}"><h3><span>Ônibus ${busNumber}</span><span class="bus-count">${seatsPerBus} lugares</span></h3><div class="seatmap">${seatGrid.join("")}</div></section>`);
  }
  return busMaps.join("");
}

async function renderBooking(tripId) {
  const { trips } = await Api.listTrips();
  const t = trips.find((x) => x.id === tripId);
  if (!t) return go({ name: "home" });
  const { takenSeats, seatNames: seatNamesResponse } = await Api.getTripSeats({ tripId });
  const seatNames = seatNamesResponse || {};
  const me = meAccount || {};
  let payMethod = "pix";
  app.innerHTML = `
    <button type="button" class="btn back" data-back><span class="back-arrow" aria-hidden="true">←</span> Voltar para a viagem</button>
    <h1>Reservar: ${esc(t.origin)} → ${esc(t.destination)}</h1>
    ${t.description ? `<h2>Como vai ser a viagem</h2><p>${esc(t.description).replace(/\n/g, "<br>")}</p>` : ""}
    <div id="bookMsg"></div>
    <p class="muted">${fmtDate(t.date)} · ${esc(t.departTime)} · ${t.priceCents > 0 ? money(t.priceCents) : "Preço a definir"}</p>
    <form id="bookForm">
      ${SEAT_AVATAR_DEFS}
      <h2>Escolha seu assento</h2>
      <div class="seatmaps">${seatMapsHtml(t, takenSeats, seatNames, false)}</div>
      <p class="legend">Assento escuro = livre. Assento claro com bonequinho = ocupado. Laranja = o seu assento. <span id="seatChosen">Nenhum assento escolhido.</span></p>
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
      <h2>Pagamento por Pix</h2>
      <p>Pague com Pix — o pagamento cai direto na conta da SB Turismo. Sua reserva fica como pendente até a dona confirmar o recebimento.</p>
      <p class="price">Total: ${t.priceCents > 0 ? money(t.priceCents) : "Preço a definir"}</p>
      <button type="submit" class="btn">Confirmar reserva</button>
    </form>`;
  app.querySelector("[data-back]").addEventListener("click", () => go({ name: "trip", tripId: t.id }));
  app.querySelectorAll(".seat[data-seat]").forEach((b) => b.addEventListener("click", () => {
    app.querySelectorAll(".seat.selected").forEach((x) => x.classList.remove("selected"));
    b.classList.add("selected");
    selectedSeat = { busNumber: Number(b.dataset.bus), seatNumber: Number(b.dataset.seat) };
    $("#seatChosen").textContent = `Ônibus ${selectedSeat.busNumber}, assento ${selectedSeat.seatNumber} escolhido.`;
  }));
  $("#bookForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const box = $("#bookMsg");
    if (!selectedSeat) { box.innerHTML = alertHtml("Escolha um assento no mapa do ônibus."); return; }
    payMethod = "pix";
    try {
      const s = getSession();
      const r = await Api.createBooking({
        token: s.travelerToken, tripId: t.id, busNumber: selectedSeat.busNumber, seat: selectedSeat.seatNumber, paymentMethod: payMethod,
        traveler: { name: $("#bName").value, cpf: $("#bCpf").value, email: $("#bEmail").value, phone: $("#bPhone").value, birthDate: $("#bBirth").value },
      });
      const amountCents = r.booking.amountCents || 0;
      let pixHtml = "";
      if (amountCents > 0) {
        const payload = pixPayload({ key: PIX_KEY, amountCents, name: PIX_NAME, city: PIX_CITY, txid: "SB" + r.booking.code });
        const qrSvg = pixQrSvg(payload);
        pixHtml = `
        <div class="card pix-card">
          <h2>Pague com Pix — ${money(amountCents)}</h2>
          <p>Escaneie o QR Code com o app do seu banco, ou copie o código Pix abaixo e cole no app:</p>
          ${qrSvg ? `<div class="pix-qr">${qrSvg}</div>` : ""}
          <label for="pixCode">Código Pix (copia e cola)</label>
          <textarea id="pixCode" readonly rows="3">${esc(payload)}</textarea>
          <button type="button" class="btn" id="copyPix">Copiar código Pix</button>
          <p class="muted">O pagamento cai direto na conta da SB Turismo. Depois de pagar, toque em "Já paguei" abaixo — a dona confirma o recebimento e sua reserva fica como paga.</p>
          <button type="button" class="btn orange" id="paidPix">Já paguei</button>
          <p id="paidMsg"></p>
        </div>`;
      } else {
        pixHtml = `
        <div class="card pix-card">
          <h2>Preço a definir</h2>
          <p>O valor desta viagem ainda será definido pela dona. Assim que ela confirmar o preço, você recebe o Pix para pagar. Sua vaga já está reservada.</p>
        </div>`;
      }
      app.innerHTML = `
        <h1>Reserva confirmada!</h1>
        <div class="card">
          <p><strong>Código da passagem:</strong> ${esc(r.booking.code)}</p>
          <p><strong>Viagem:</strong> ${esc(t.origin)} → ${esc(t.destination)} — ${fmtDate(t.date)} às ${esc(t.departTime)}</p>
          <p><strong>Ônibus:</strong> ${r.booking.busNumber || 1} · <strong>Assento:</strong> ${r.booking.seatNumber || r.booking.seat}</p>
          <p><strong>Pagamento:</strong> Pix — ${r.booking.paymentStatus === "pago" ? "Pago" : "Pendente"}</p>
          <p><strong>Valor:</strong> ${amountCents > 0 ? money(amountCents) : "Preço a definir"}</p>
        </div>
        ${pixHtml}
        <p class="muted">Acompanhe o grupo e sua reserva em “Minhas viagens”.</p>
        <div class="confirm-actions">
          <button type="button" class="btn" id="goMine">Ver minhas viagens</button>
          <button type="button" class="btn back" id="goHome"><span class="back-arrow" aria-hidden="true">←</span> Voltar para as viagens</button>
        </div>`;
      const copyBtn = $("#copyPix");
      if (copyBtn) copyBtn.addEventListener("click", async () => {
        const ta = $("#pixCode");
        try { await navigator.clipboard.writeText(ta.value); copyBtn.textContent = "Código copiado!"; }
        catch (e) { ta.select(); document.execCommand("copy"); copyBtn.textContent = "Código copiado!"; }
        setTimeout(() => { copyBtn.textContent = "Copiar código Pix"; }, 2500);
      });
      const paidBtn = $("#paidPix");
      if (paidBtn) paidBtn.addEventListener("click", () => {
        const m = $("#paidMsg");
        if (m) m.innerHTML = `<span class="badge confirmada">Pagamento Pix registrado</span> Obrigado! A dona vai confirmar o recebimento do Pix.`;
        paidBtn.disabled = true;
      });
      $("#goMine").addEventListener("click", () => go({ name: "mine" }));
      $("#goHome").addEventListener("click", () => go({ name: "home" }));
    } catch (err) { box.innerHTML = alertHtml(err.message); }
  });
}

async function renderTripSeats(tripId, bookingCodeValue) {
  if (!meAccount) return go({ name: "auth", mode: "login", msg: "Faça login para ver os passageiros e assentos." });
  const s = getSession();
  const { bookings } = await Api.listMyBookings({ token: s.travelerToken });
  const cpfBookings = bookings.length ? [] : (await Api.listBookingsByCpf({ cpf: meAccount.cpf }).catch(() => ({ bookings: [] }))).bookings;
  const ownBooking = (bookings.length ? bookings : cpfBookings).find((b) => b.tripId === tripId && b.code === bookingCodeValue);
  if (!ownBooking) {
    app.innerHTML = `<button type="button" class="btn back" data-back><span class="back-arrow" aria-hidden="true">←</span> Voltar para minhas viagens</button>
      <h1>Passageiros e assentos</h1>${alertHtml("Não foi encontrada uma reserva sua para esta viagem.")}`;
    app.querySelector("[data-back]").addEventListener("click", () => go({ name: "mine" }));
    return;
  }
  const { trips } = await Api.listTrips();
  const trip = trips.find((item) => item.id === tripId);
  if (!trip) {
    app.innerHTML = `<button type="button" class="btn back" data-back><span class="back-arrow" aria-hidden="true">←</span> Voltar para minhas viagens</button>
      <h1>Passageiros e assentos</h1>${alertHtml("Esta viagem não está mais disponível.")}`;
    app.querySelector("[data-back]").addEventListener("click", () => go({ name: "mine" }));
    return;
  }
  const { takenSeats, seatNames } = await Api.getTripSeats({ tripId });
  const highlightedSeat = ownBooking.cancelled
    ? null
    : { busNumber: ownBooking.busNumber || 1, seatNumber: ownBooking.seatNumber || ownBooking.seat };
  app.innerHTML = `
    <button type="button" class="btn back" data-back><span class="back-arrow" aria-hidden="true">←</span> Voltar para minhas viagens</button>
    <h1>Passageiros e assentos</h1>
    <p class="muted">${esc(trip.origin)} → ${esc(trip.destination)} · ${fmtDate(trip.date)} · ${esc(trip.departTime)}</p>
    <div class="card seat-view-booking">
      <strong>Sua reserva:</strong> Ônibus ${ownBooking.busNumber || 1}, assento ${ownBooking.seatNumber || ownBooking.seat}
      ${ownBooking.cancelled ? `<span class="badge cancelada">Cancelada</span>` : ""}
    </div>
    ${SEAT_AVATAR_DEFS}
    <div class="seatmaps">${seatMapsHtml(trip, takenSeats, seatNames || {}, true, highlightedSeat)}</div>
    <p class="legend">Assentos verdes estão livres; assentos cinza estão ocupados. O nome aparece nos assentos ocupados.</p>`;
  app.querySelector("[data-back]").addEventListener("click", () => go({ name: "mine" }));
}

async function renderMyTrips() {
  if (!meAccount) return go({ name: "auth", mode: "login", msg: "Faça login para ver suas viagens." });
  const s = getSession();
  const { bookings } = await Api.listMyBookings({ token: s.travelerToken });
  /* Sem reservas na conta, tenta achar reservas pelo CPF. No Firebase as
     regras de segurança negam essa consulta (ninguém lê reserva de outro
     viajante), então a negação vira "nenhuma reserva" em vez de tela de
     erro — conta nova sem reservas vê a mensagem normal. */
  const cpfBookings = bookings.length ? [] : (await Api.listBookingsByCpf({ cpf: meAccount.cpf }).catch(() => ({ bookings: [] }))).bookings;
  const all = bookings.length ? bookings : cpfBookings;
  app.innerHTML = `
    <h1>Minhas viagens</h1>
    <p class="muted">${esc(meAccount.name)}</p>
    <div id="mineMsg"></div>
    ${all.length === 0 ? `<div class="card"><p>Você ainda não tem reservas. Escolha uma viagem na página inicial.</p></div>` : all.map((b) => `
      <article class="card">
        <div class="booking-card-heading">
          <div class="route">${esc(b.trip ? b.trip.destination : "")} — ${b.trip ? fmtDate(b.trip.date) : ""}</div>
          <button type="button" class="btn secondary booking-seat-link" data-seat-trip="${esc(b.tripId)}" data-seat-booking="${esc(b.code)}">Passageiros e assentos</button>
        </div>
        <p>Código da passagem: <strong>${esc(b.code)}</strong> · Ônibus ${b.busNumber || 1} · Assento ${b.seatNumber || b.seat} · ${b.paymentMethod === "pix" ? "Pix" : "Cartão"}</p>
        <p><span class="badge ${b.paymentStatus === "pago" ? "pago" : "pendente"}">${b.paymentStatus === "pago" ? "Pago" : "Pendente"}</span>
        ${b.cancelled ? `<span class="badge cancelada">Cancelada</span>` : ""}</p>
        ${b.trip ? `<div class="progress"><div style="width:${b.trip.progress}%"></div></div>
        <p class="small">${b.trip.confirmedPeople} de ${b.trip.minPeople} confirmados · ${b.trip.groupStatus === "confirmada" ? "viagem confirmada!" : "faltam " + b.trip.peopleNeeded + " pessoas"}</p>` : ""}
        <p class="price">${money(b.amountCents)}</p>
        <div class="live-track-slot" data-booking="${esc(b.id)}"></div>
        ${!b.cancelled ? `<div class="booking-actions">${b.trip && /^https:\/\/(chat\.whatsapp\.com|wa\.me)\//.test(b.trip.whatsappGroupUrl || "") ? `<a class="btn wpp-group" href="${esc(b.trip.whatsappGroupUrl)}" target="_blank" rel="noopener">${WPP_ICON}Grupo do WhatsApp</a>` : ""}<button type="button" class="btn danger" data-cancel="${esc(b.code)}">Cancelar reserva</button></div>` : ""}
      </article>`).join("")}
    <button type="button" class="btn secondary" data-go="home">Ver viagens</button>`;
  app.querySelector("[data-go]").addEventListener("click", () => go({ name: "home" }));
  app.querySelectorAll("[data-seat-trip]").forEach((btn) => btn.addEventListener("click", () => {
    go({ name: "seats", tripId: btn.dataset.seatTrip, bookingCode: btn.dataset.seatBooking });
  }));
  // Ônibus ao vivo em cada reserva (só quem tem a reserva vê o mapa).
  app.querySelectorAll(".live-track-slot").forEach((slotEl) => {
    const b = all.find((x) => x.id === slotEl.dataset.booking);
    if (b && b.trip && !b.cancelled) mountLiveTracking(slotEl, { id: b.tripId, destination: b.trip.destination, destinationState: b.trip.destinationState });
  });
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

/* ------------------------------ início ------------------------------ */
document.addEventListener("DOMContentLoaded", () => {
  $("#logoHome").addEventListener("click", (e) => { e.preventDefault(); go({ name: "home" }); });
  $("#footerPrivacyBtn").addEventListener("click", () => go({ name: "legal", doc: "privacy" }));
  $("#footerCookiesBtn").addEventListener("click", () => go({ name: "legal", doc: "cookies" }));
  $("#footerLgpdBtn").addEventListener("click", () => go({ name: "legal", doc: "lgpd" }));
  render();
});
