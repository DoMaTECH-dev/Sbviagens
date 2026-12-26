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

async function renderHome(msg) {
  const { trips } = await Api.listTrips();
  app.innerHTML = `
    <div class="home-intro">
    <div class="coaster-mini" aria-hidden="true">
      <svg viewBox="0 -26 880 88" preserveAspectRatio="xMidYMin meet" role="img" aria-label="Montanha-russa em miniatura">
        <path id="miniTrack" d="M 5.17647, 40 C 46.5882, 40, 72.4706, 8, 134.588, 8 C 160.471, 8, 181.176, 30, 212.235, 42 C 238.118, 50, 264, 48, 289.882, 40 C 315.765, 33, 336.471, 28, 367.529, 28 C 388.235, 28, 396, 36, 411.529, 36 C 427.059, 36, 434.824, 26, 455.529, 26 C 476.235, 26, 486.588, 36, 512.471, 36 C 548.706, 36, 564.235, 26, 600.471, 26 C 636.706, 26, 652.235, 36, 688.471, 36 C 724.706, 36, 740.235, 16, 776.471, 16 C 807.529, 16, 833.412, 22, 854.118, 30 C 867.059, 36, 872.235, 40, 874.824, 44" fill="none" stroke="#0a2e37" stroke-width="3" stroke-linecap="round"/>
        <path d="M 5.17647, 43.5 C 46.5882, 43.5, 72.4706, 11.5, 134.588, 11.5 C 160.471, 11.5, 181.176, 33.5, 212.235, 45.5 C 238.118, 53.5, 264, 51.5, 289.882, 43.5 C 315.765, 36.5, 336.471, 31.5, 367.529, 31.5 C 388.235, 31.5, 396, 39.5, 411.529, 39.5 C 427.059, 39.5, 434.824, 29.5, 455.529, 29.5 C 476.235, 29.5, 486.588, 39.5, 512.471, 39.5 C 548.706, 39.5, 564.235, 29.5, 600.471, 29.5 C 636.706, 29.5, 652.235, 39.5, 688.471, 39.5 C 724.706, 39.5, 740.235, 19.5, 776.471, 19.5 C 807.529, 19.5, 833.412, 25.5, 854.118, 33.5 C 867.059, 39.5, 872.235, 43.5, 874.824, 47.5" fill="none" stroke="#0a2e37" stroke-width="2" stroke-linecap="round" opacity=".7"/>
        <g stroke="#0a2e37" stroke-width="1.5" stroke-linecap="round" opacity=".8">
          <line x1="15" y1="37.3995" x2="15" y2="44.3995"/>
          <line x1="55" y1="24.9622" x2="55" y2="31.9622"/>
          <line x1="95" y1="10.7456" x2="95" y2="17.7456"/>
          <line x1="135" y1="6.00186" x2="135" y2="13.0019"/>
          <line x1="175" y1="20.5359" x2="175" y2="27.5359"/>
          <line x1="215" y1="40.8167" x2="215" y2="47.8167"/>
          <line x1="255" y1="44.7864" x2="255" y2="51.7864"/>
          <line x1="295" y1="36.6261" x2="295" y2="43.6261"/>
          <line x1="335" y1="28.1027" x2="335" y2="35.1027"/>
          <line x1="375" y1="26.3711" x2="375" y2="33.3711"/>
          <line x1="415" y1="33.8301" x2="415" y2="40.8301"/>
          <line x1="455" y1="24.0022" x2="455" y2="31.0022"/>
          <line x1="495" y1="32.3281" x2="495" y2="39.3281"/>
          <line x1="535" y1="32.6182" x2="535" y2="39.6182"/>
          <line x1="575" y1="25.77" x2="575" y2="32.77"/>
          <line x1="615" y1="24.5655" x2="615" y2="31.5655"/>
          <line x1="655" y1="30.9662" x2="655" y2="37.9662"/>
          <line x1="695" y1="33.7776" x2="695" y2="40.7776"/>
          <line x1="735" y1="23.0247" x2="735" y2="30.0247"/>
          <line x1="775" y1="14.0111" x2="775" y2="21.0111"/>
          <line x1="815" y1="17.2363" x2="815" y2="24.2363"/>
          <line x1="855" y1="28.4116" x2="855" y2="35.4116"/>
        </g>
        <g stroke="#0a2e37" stroke-width="1.5" stroke-linecap="round" opacity=".55">
          <line x1="45" y1="31.0515" x2="45" y2="40"/>
          <line x1="125" y1="8.26064" x2="125" y2="40"/>
          <line x1="365" y1="28.0112" x2="365" y2="40"/>
          <line x1="445" y1="26.9433" x2="445" y2="40"/>
          <line x1="525" y1="35.5819" x2="525" y2="40"/>
          <line x1="605" y1="26.0531" x2="605" y2="40"/>
          <line x1="685" y1="35.969" x2="685" y2="40"/>
          <line x1="765" y1="16.6985" x2="765" y2="40"/>
          <line x1="845" y1="26.7298" x2="845" y2="40"/>
          <line x1="45" y1="40" x2="125" y2="8.26064"/>
          <line x1="365" y1="40" x2="445" y2="26.9433"/>
          <line x1="445" y1="40" x2="525" y2="35.5819"/>
          <line x1="525" y1="40" x2="605" y2="26.0531"/>
          <line x1="605" y1="40" x2="685" y2="35.969"/>
          <line x1="685" y1="40" x2="765" y2="16.6985"/>
          <line x1="765" y1="40" x2="845" y2="26.7298"/>
        </g>
        <line x1="10" y1="40" x2="205" y2="40" stroke="#0a2e37" stroke-width="2" stroke-linecap="round"/>
        <line x1="290" y1="40" x2="870" y2="40" stroke="#0a2e37" stroke-width="2" stroke-linecap="round"/>
<g>
          <animateMotion dur="6s" repeatCount="indefinite" rotate="auto"><mpath href="#miniTrack"/></animateMotion>
          <g transform="scale(1.8)">
          <rect x="-11" y="-9" width="22" height="9" rx="3" fill="#e11d2e"/>
          <rect x="-11" y="-6" width="22" height="3" fill="#ffd400"/>
          <circle cx="11" cy="-4" r="1.5" fill="#ffd400"/>
          <circle cx="-6" cy="2" r="2.5" fill="#222"/><circle cx="6" cy="2" r="2.5" fill="#222"/>
          <line x1="-10" y1="-10" x2="10" y2="-10" stroke="#666" stroke-width="1.5" stroke-linecap="round"/>
          <rect x="-8" y="-12" width="6" height="7" rx="2" fill="#2b6cb0"/>
          <rect x="2" y="-12" width="6" height="7" rx="2" fill="#38a169"/>
          <circle cx="-5" cy="-14" r="3" fill="#ffd9b3"/><circle cx="5" cy="-14" r="3" fill="#ffd9b3"/>
          <path d="M-8 -14 A3 3 0 0 1 -2 -14 Z" fill="#3a2a1a"/>
          <path d="M2 -14 A3 3 0 0 1 8 -14 Z" fill="#3a2a1a"/>
          <g stroke="#222" stroke-width="1.5" stroke-linecap="round">
            <line x1="-7" y1="-11" x2="-10" y2="-18"/><line x1="-3" y1="-11" x2="0" y2="-18"/>
            <line x1="3" y1="-11" x2="0" y2="-18"/><line x1="7" y1="-11" x2="10" y2="-18"/>
          </g>
          <circle cx="-10" cy="-18" r="1.2" fill="#ffd9b3"/><circle cx="0" cy="-18" r="1.2" fill="#ffd9b3"/><circle cx="10" cy="-18" r="1.2" fill="#ffd9b3"/>
          </g>
        </g>
<g>
          <animateMotion dur="6s" begin="-0.22s" repeatCount="indefinite" rotate="auto"><mpath href="#miniTrack"/></animateMotion>
          <g transform="scale(1.8)">
          <rect x="-11" y="-9" width="22" height="9" rx="3" fill="#e11d2e"/>
          <rect x="-11" y="-6" width="22" height="3" fill="#ffd400"/>
          <circle cx="11" cy="-4" r="1.5" fill="#ffd400"/>
          <circle cx="-6" cy="2" r="2.5" fill="#222"/><circle cx="6" cy="2" r="2.5" fill="#222"/>
          <line x1="-10" y1="-10" x2="10" y2="-10" stroke="#666" stroke-width="1.5" stroke-linecap="round"/>
          <rect x="-8" y="-12" width="6" height="7" rx="2" fill="#2b6cb0"/>
          <rect x="2" y="-12" width="6" height="7" rx="2" fill="#38a169"/>
          <circle cx="-5" cy="-14" r="3" fill="#ffd9b3"/><circle cx="5" cy="-14" r="3" fill="#ffd9b3"/>
          <path d="M-8 -14 A3 3 0 0 1 -2 -14 Z" fill="#3a2a1a"/>
          <path d="M2 -14 A3 3 0 0 1 8 -14 Z" fill="#3a2a1a"/>
          <g stroke="#222" stroke-width="1.5" stroke-linecap="round">
            <line x1="-7" y1="-11" x2="-10" y2="-18"/><line x1="-3" y1="-11" x2="0" y2="-18"/>
            <line x1="3" y1="-11" x2="0" y2="-18"/><line x1="7" y1="-11" x2="10" y2="-18"/>
          </g>
          <circle cx="-10" cy="-18" r="1.2" fill="#ffd9b3"/><circle cx="0" cy="-18" r="1.2" fill="#ffd9b3"/><circle cx="10" cy="-18" r="1.2" fill="#ffd9b3"/>
          </g>
        </g>
<g>
          <animateMotion dur="6s" begin="-0.44s" repeatCount="indefinite" rotate="auto"><mpath href="#miniTrack"/></animateMotion>
          <g transform="scale(1.8)">
          <rect x="-11" y="-9" width="22" height="9" rx="3" fill="#e11d2e"/>
          <rect x="-11" y="-6" width="22" height="3" fill="#ffd400"/>
          <circle cx="11" cy="-4" r="1.5" fill="#ffd400"/>
          <circle cx="-6" cy="2" r="2.5" fill="#222"/><circle cx="6" cy="2" r="2.5" fill="#222"/>
          <line x1="-10" y1="-10" x2="10" y2="-10" stroke="#666" stroke-width="1.5" stroke-linecap="round"/>
          <rect x="-8" y="-12" width="6" height="7" rx="2" fill="#2b6cb0"/>
          <rect x="2" y="-12" width="6" height="7" rx="2" fill="#38a169"/>
          <circle cx="-5" cy="-14" r="3" fill="#ffd9b3"/><circle cx="5" cy="-14" r="3" fill="#ffd9b3"/>
          <path d="M-8 -14 A3 3 0 0 1 -2 -14 Z" fill="#3a2a1a"/>
          <path d="M2 -14 A3 3 0 0 1 8 -14 Z" fill="#3a2a1a"/>
          <g stroke="#222" stroke-width="1.5" stroke-linecap="round">
            <line x1="-7" y1="-11" x2="-10" y2="-18"/><line x1="-3" y1="-11" x2="0" y2="-18"/>
            <line x1="3" y1="-11" x2="0" y2="-18"/><line x1="7" y1="-11" x2="10" y2="-18"/>
          </g>
          <circle cx="-10" cy="-18" r="1.2" fill="#ffd9b3"/><circle cx="0" cy="-18" r="1.2" fill="#ffd9b3"/><circle cx="10" cy="-18" r="1.2" fill="#ffd9b3"/>
          </g>
        </g>
      </svg>
    </div>
    <h1>Escolha sua próxima <span class="hl">aventura!</span></h1>
    <p class="lead">Todas as viagens saem de <strong>Santa Cecília (SC)</strong>: são viagens únicas, cada uma com sua data, e a saída acontece quando o grupo fecha o número mínimo de pessoas. Reserve sua vaga, pague por Pix e acompanhe o grupo fechar.</p>
    </div>
    ${alertHtml(msg, "ok")}
    ${trips.length === 0 ? `
      <div class="card"><h2>Nenhuma viagem cadastrada ainda</h2>
      <p>Nenhuma viagem disponível no momento. Volte em breve para ver as próximas viagens.</p></div>`
      : `<h2 class="section-title">Próximas viagens</h2>
      <div class="trip-list">${trips.map(tripCard).join("")}</div>`}
    `;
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
  const bus = document.querySelector(".cartoon-bus");
  const form = document.querySelector("#authForm");
  if (!bus) return next();
  bus.classList.add("departing");
  if (form) form.classList.add("leaving");
  setTimeout(next, 1250);
}

function renderAuth(mode, msg) {
  const isLogin = mode !== "register";
  app.innerHTML = `
    ${isLogin ? "" : '<h1 class="register-title">Criar sua conta</h1>'}
    ${alertHtml(msg, "info")}
    <div id="authMsg"></div>
    <div class="cartoon-bus" aria-hidden="true">
      <svg viewBox="0 -14 672 212" role="img" aria-label="Ônibus de turismo SB Turismo com passageiros em movimento">
      <defs>
        <linearGradient id="bodyG" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffa45e"/><stop offset=".22" stop-color="#f26d12"/><stop offset=".7" stop-color="#d9540a"/><stop offset="1" stop-color="#9c3a06"/></linearGradient>
        <linearGradient id="roofG" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffdcb8"/><stop offset="1" stop-color="#ff9a52" stop-opacity="0"/></linearGradient>
        <linearGradient id="sheen" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#000" stop-opacity=".3"/><stop offset=".12" stop-color="#fff" stop-opacity="0"/><stop offset=".45" stop-color="#fff" stop-opacity=".17"/><stop offset=".8" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".32"/></linearGradient>
        <linearGradient id="ao" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".4"/></linearGradient>
        <linearGradient id="tint" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#9bd8f5" stop-opacity=".45"/><stop offset=".55" stop-color="#1c3b52" stop-opacity=".2"/><stop offset="1" stop-color="#0a1a26" stop-opacity=".42"/></linearGradient>
        <linearGradient id="cabin" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#46606f"/><stop offset="1" stop-color="#16232d"/></linearGradient>
        <linearGradient id="ws" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#b4e0f7"/><stop offset=".5" stop-color="#4f87a8"/><stop offset="1" stop-color="#1d3a4e"/></linearGradient>
        <linearGradient id="curt" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#5c1f2c"/><stop offset=".5" stop-color="#8f3345"/><stop offset="1" stop-color="#5c1f2c"/></linearGradient>
        <radialGradient id="tire"><stop offset=".7" stop-color="#262f35"/><stop offset="1" stop-color="#05080a"/></radialGradient>
        <radialGradient id="alloy"><stop offset="0" stop-color="#fff"/><stop offset=".6" stop-color="#b9c4cb"/><stop offset="1" stop-color="#6d7a83"/></radialGradient>
        <radialGradient id="lens" cx=".4" cy=".4"><stop offset="0" stop-color="#fff"/><stop offset=".5" stop-color="#fff2b0"/><stop offset="1" stop-color="#c9a227"/></radialGradient>
        <!-- iluminação dos rostos e corpos -->
        <radialGradient id="faceL" cx=".35" cy=".3" r=".7"><stop offset="0" stop-color="#fff" stop-opacity=".32"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>
        <linearGradient id="faceD" x1="0" y1="0" x2="1" y2="0"><stop offset=".45" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".3"/></linearGradient>
        <linearGradient id="chinD" x1="0" y1="0" x2="0" y2="1"><stop offset=".6" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".22"/></linearGradient>
        <linearGradient id="shade" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#fff" stop-opacity=".14"/><stop offset=".55" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".35"/></linearGradient>
        <linearGradient id="seatG" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#46698a"/><stop offset="1" stop-color="#1f3850"/></linearGradient>
        <clipPath id="w1"><rect x="44" y="46" width="88" height="86" rx="8"/></clipPath>
        <clipPath id="w2"><rect x="140" y="46" width="88" height="86" rx="8"/></clipPath>
        <clipPath id="w3"><rect x="236" y="46" width="88" height="86" rx="8"/></clipPath>
        <clipPath id="w4"><rect x="332" y="46" width="88" height="86" rx="8"/></clipPath>
        <clipPath id="ws-clip"><path d="M480 32 H532 Q556 38 562 70 L568 126 H480 Z"/></clipPath>
        <clipPath id="archclip"><rect x="0" y="0" width="620" height="170"/></clipPath>
      
        <!-- PASSAGEIRO REALISTA -->
        <g id="p"><g class="body">
          <path style="display:var(--lh,none);fill:var(--hair)" d="M-12 -40 C-15 -58 15 -58 12 -40 L15 -4 Q0 0 -15 -4Z"/>
          <path d="M-23 3 C-23 -12 -14 -19 -5 -21 L5 -21 C14 -19 23 -12 23 3Z" style="fill:var(--shirt)"/>
          <path d="M-23 3 C-23 -12 -14 -19 -5 -21 L5 -21 C14 -19 23 -12 23 3Z" fill="url(#shade)"/>
          <path d="M-13 -3 Q-9 -10 -11 -17 M11 -2 Q8 -9 12 -15 M-3 2 Q-1 -6 -4 -12" stroke="#000" stroke-opacity=".16" stroke-width="1.2" fill="none" stroke-linecap="round"/>
          <path d="M-5 -29 L5 -29 L5.4 -19.5 Q0 -14 -5.4 -19.5Z" style="fill:var(--skin)"/>
          <path d="M-5 -29 L5 -29 L5 -24 Q0 -21 -5 -24Z" fill="#000" opacity=".25"/>
          <path d="M-6.5 -20.5 L0 -13 L6.5 -20.5" stroke="#000" stroke-opacity=".25" stroke-width="1.2" fill="none"/>
          <path d="M-15 -18 L12 3" stroke="#1d242a" stroke-width="3.6" opacity=".88"/><rect x="-1" y="-8" width="5" height="4" rx="1" fill="#b8c2c9" transform="rotate(32 1 -6)"/>
          <g class="head">
            <ellipse cx="-9.4" cy="-37" rx="2" ry="3.3" style="fill:var(--skin)"/><ellipse cx="9.4" cy="-37" rx="2" ry="3.3" style="fill:var(--skin)"/>
            <path d="M-9.2 -39 C-9.6 -51 9.6 -51 9.2 -39 C9 -33 6.2 -27.5 0 -26.6 C-6.2 -27.5 -9 -33 -9.2 -39Z" style="fill:var(--skin)"/>
            <path d="M-9.2 -39 C-9.6 -51 9.6 -51 9.2 -39 C9 -33 6.2 -27.5 0 -26.6 C-6.2 -27.5 -9 -33 -9.2 -39Z" fill="url(#faceD)"/>
            <path d="M-9.2 -39 C-9.6 -51 9.6 -51 9.2 -39 C9 -33 6.2 -27.5 0 -26.6 C-6.2 -27.5 -9 -33 -9.2 -39Z" fill="url(#chinD)"/>
            <ellipse cx="-3" cy="-40" rx="7" ry="8" fill="url(#faceL)"/>
            <g style="transform:translateX(var(--fx,0px)) scaleX(var(--fs,1))"><circle cx="-5.6" cy="-33" r="2.6" fill="#ff7b7b" opacity=".16"/><circle cx="5.6" cy="-33" r="2.6" fill="#ff7b7b" opacity=".16"/>
            <ellipse cx="-3.9" cy="-38" rx="2.5" ry="1.6" fill="#f3efe8"/><ellipse cx="3.9" cy="-38" rx="2.5" ry="1.6" fill="#f3efe8"/>
            <g class="pupil"><circle cx="-3.9" cy="-38" r="1.25" fill="#3a2415"/><circle cx="3.9" cy="-38" r="1.25" fill="#3a2415"/><circle cx="-3.9" cy="-38" r=".55" fill="#000"/><circle cx="3.9" cy="-38" r=".55" fill="#000"/><circle cx="-3.4" cy="-38.5" r=".35" fill="#fff"/><circle cx="4.4" cy="-38.5" r=".35" fill="#fff"/></g>
            <g class="lid" stroke="#1b100a" stroke-width=".8" fill="none" stroke-linecap="round"><path d="M-6.5 -38.6 Q-3.9 -40.4 -1.4 -38.6"/><path d="M1.4 -38.6 Q3.9 -40.4 6.5 -38.6"/></g>
            <path d="M-7 -41.6 q3 -1.6 5.6 -.2 M1.4 -41.8 q3 -1.4 5.6 .2" stroke-width="1.1" fill="none" stroke-linecap="round" style="stroke:var(--hair)"/>
            <path d="M.2 -38 q-1.8 4 -.8 5 q1.2 1 2.2 0" stroke="#000" stroke-opacity=".3" fill="none" stroke-width=".9" stroke-linecap="round"/>
            <path d="M-3.2 -30.4 Q0 -31.6 3.2 -30.4 Q0 -29.4 -3.2 -30.4Z" fill="#9c4137"/><path d="M-3 -30.2 Q0 -27.4 3 -30.2 Q0 -29.8 -3 -30.2Z" fill="#b95749"/></g>
            <path d="M-10.2 -40 C-12.6 -57 12.6 -57 10.2 -40 C9.6 -45 6.5 -48.5 0 -48.6 C-6.5 -48.5 -9.6 -45 -10.2 -40Z" style="fill:var(--hair)"/>
            <path d="M-10.2 -40 C-12.6 -57 12.6 -57 10.2 -40 C9.6 -45 6.5 -48.5 0 -48.6 C-6.5 -48.5 -9.6 -45 -10.2 -40Z" fill="url(#faceD)"/>
            <path d="M-6 -51 Q0 -54.4 6 -50.4 M-8 -47 Q-3 -51 2 -50" stroke="#fff" stroke-opacity=".26" fill="none" stroke-width="1.2" stroke-linecap="round"/>
            <g style="display:var(--gl,none);transform:translateX(var(--fx,0px)) scaleX(var(--fs,1))" fill="#bfe6ff" fill-opacity=".14" stroke="#111" stroke-width=".9"><circle cx="-3.9" cy="-38" r="3.7"/><circle cx="3.9" cy="-38" r="3.7"/><path d="M-0.2 -38.4 H0.2 M-7.6 -38 L-10 -39 M7.6 -38 L10 -39" fill="none"/></g>
            <g style="display:var(--cap,none)"><path d="M-10.8 -44 C-10 -58 10 -58 10.8 -44Z" style="fill:var(--capc)"/><path d="M-10.8 -44 C-10 -58 10 -58 10.8 -44Z" fill="url(#faceD)"/><path d="M-11.5 -44 H13 Q17 -43 13 -41.2 H-11.5Z" fill="#000" opacity=".5"/></g>
          </g>
        </g></g>
        <!-- passageiro acenando -->
        <g id="pw"><use href="#p"/>
          <g class="body"><g>
            <g class="fore">
              <path d="M20.4 -3 L19.6 -30 Q22 -32.4 24.6 -30 L27.6 -3 Q24 1.5 20.4 -3Z" style="fill:var(--skin)"/>
              <path d="M20.4 -3 L19.6 -30 Q22 -32.4 24.6 -30 L27.6 -3 Q24 1.5 20.4 -3Z" fill="url(#faceD)"/>
              <path d="M22 -9 L22.2 -24" stroke="#000" stroke-opacity=".1" stroke-width="1.2" stroke-linecap="round"/>
              <g class="hand">
                <path d="M18.2 -34 Q18 -40.6 22 -41 Q26 -40.6 25.8 -34 Q25.2 -31 22 -30.6 Q18.8 -31 18.2 -34Z" style="fill:var(--skin)"/>
                <path d="M18.2 -34 Q18 -40.6 22 -41 Q26 -40.6 25.8 -34 Q25.2 -31 22 -30.6 Q18.8 -31 18.2 -34Z" fill="url(#faceD)"/>
                <g class="fing" stroke-linecap="round" fill="none" style="stroke:var(--skin)">
                  <path d="M19.4 -39.6 L18.2 -47" stroke-width="1.9"/><path d="M21.2 -40.6 L21 -48.6" stroke-width="2"/><path d="M23 -40.6 L23.7 -47.8" stroke-width="1.9"/><path d="M24.8 -39.4 L26.5 -45.4" stroke-width="1.6"/><path d="M18.6 -35 L15.2 -39.8" stroke-width="2.3"/>
                </g>
                <path d="M19 -38 H25 M19.6 -36 H24.8" stroke="#000" stroke-opacity=".1" stroke-width=".7"/>
              </g>
            </g>
            <path d="M17 -15 L24 -3" stroke-width="8.4" stroke-linecap="round" style="stroke:var(--shirt)"/>
            <path d="M17 -15 L24 -3" stroke-width="8.4" stroke-linecap="round" stroke="#000" stroke-opacity=".16"/>
            <path d="M15.5 -17 L22.6 -4.6" stroke="#fff" stroke-opacity=".12" stroke-width="2" stroke-linecap="round"/>
          </g></g>
        </g>
        <!-- PASSAGEIROS DE PERFIL (sentados virados pra frente) -->
        <g id="ptorso">
          <path d="M-12 3 C-13 -8 -11 -17 -5 -21 L4 -21.5 C9.6 -19 11.6 -10 10.6 3Z" style="fill:var(--shirt)"/>
          <path d="M-12 3 C-13 -8 -11 -17 -5 -21 L4 -21.5 C9.6 -19 11.6 -10 10.6 3Z" fill="url(#shade)"/>
          <path d="M-6 -19 C0 -23 6.4 -20 7.4 -12 L7 3 H-6.6 C-8 -6 -8 -14 -6 -19Z" fill="#000" opacity=".12"/>
          <path d="M-3 -2 Q-1 -8 -4 -14 M4 -4 Q3 -9 5 -13" stroke="#000" stroke-opacity=".16" stroke-width="1.1" fill="none" stroke-linecap="round"/>
          <path d="M-5.4 -29 L2.6 -29 L5 -19.5 L-4.4 -19.5Z" style="fill:var(--skin)"/><path d="M-5.4 -29 L2.6 -29 L3 -24 L-5 -24Z" fill="#000" opacity=".22"/>
          <path d="M-5 -21 Q0 -17 5.4 -20.6" stroke="#000" stroke-opacity=".25" fill="none" stroke-width="1.1"/>
          <path d="M-6 -20 L9 1" stroke="#1d242a" stroke-width="3.4" opacity=".88"/>
          <path style="display:var(--lh,none);fill:var(--hair)" d="M-10 -42 C-13.4 -33 -12 -15 -7 -6 L1 -9 C-2 -17 -2.6 -30 -3 -39Z"/>
        </g>
        <g id="pp"><g class="body"><use href="#ptorso"/>
          <g class="headp">
            <path d="M-8 -40 C-9 -50 4 -52.5 8 -46.5 C9.4 -44.4 9.4 -42.4 9.6 -40.6 L10.2 -38.8 L12.8 -34.6 L10.6 -33.4 L10.9 -32.2 L10.1 -31 L10.5 -29.6 L9.2 -28 Q9.6 -25.4 6.4 -24.8 Q0.6 -24 -3.4 -26.4 Q-8.2 -30.4 -8.6 -36 Z" style="fill:var(--skin)"/>
            <path d="M-8 -40 C-9 -50 4 -52.5 8 -46.5 C9.4 -44.4 9.4 -42.4 9.6 -40.6 L10.2 -38.8 L12.8 -34.6 L10.6 -33.4 L10.9 -32.2 L10.1 -31 L10.5 -29.6 L9.2 -28 Q9.6 -25.4 6.4 -24.8 Q0.6 -24 -3.4 -26.4 Q-8.2 -30.4 -8.6 -36 Z" fill="url(#chinD)"/>
            <ellipse cx="-8" cy="-38" rx="7" ry="9" fill="url(#faceL)"/>
            <ellipse cx="-1.6" cy="-35.6" rx="2.2" ry="3.4" style="fill:var(--skin)"/><path d="M-2.4 -37.4 Q-.6 -36.4 -1.8 -33.6" stroke="#000" stroke-opacity=".3" fill="none" stroke-width=".8"/>
            <circle cx="5" cy="-32.6" r="2.4" fill="#ff7b7b" opacity=".16"/>
            <g class="lid"><ellipse cx="5.8" cy="-39.4" rx="1.9" ry="1.15" fill="#f3efe8"/><circle cx="6.6" cy="-39.4" r="1" fill="#3a2415"/><circle cx="6.8" cy="-39.4" r=".45" fill="#000"/><path d="M3.6 -40.3 Q5.8 -41.5 8 -40" stroke="#1b100a" stroke-width=".8" fill="none" stroke-linecap="round"/></g>
            <path d="M3.2 -42.2 Q6.2 -43.6 9 -42.2" stroke-width="1.1" fill="none" stroke-linecap="round" style="stroke:var(--hair)"/>
            <path d="M10 -38 L12 -34.8 L10.4 -34" stroke="#000" stroke-opacity=".22" fill="none" stroke-width=".7"/>
            <path d="M10.6 -31.4 L8.4 -30.4 L10.3 -29.7Z" fill="#a84a3f"/><path d="M9.8 -30.4 L7.6 -30.2" stroke="#7a2f27" stroke-width=".8" stroke-linecap="round"/>
            <path d="M9.4 -46.2 C6 -53.6 -9 -53 -9.4 -40 C-9.6 -36 -8.8 -33.6 -7.6 -32.6 L-5.6 -36 C-4.8 -41 -1 -44.4 3.2 -45.6 C5.6 -46 7.6 -46.2 9.4 -46.2Z" style="fill:var(--hair)"/>
            <path d="M-5 -50.4 Q1 -53.4 6.6 -50.4" stroke="#fff" stroke-opacity=".26" fill="none" stroke-width="1.2" stroke-linecap="round"/>
            <g style="display:var(--gl,none)" fill="#bfe6ff" fill-opacity=".14" stroke="#111" stroke-width=".9"><ellipse cx="6" cy="-39.2" rx="3" ry="3.2"/><path d="M3 -39.4 L-1.8 -38.6" fill="none"/></g>
            <g style="display:var(--cap,none)"><path d="M-9.8 -45 C-9.4 -58 7 -59.6 9.8 -47.6 L9.8 -44.8Z" style="fill:var(--capc)"/><path d="M8 -48 L17 -45.6 Q18.4 -44.4 16.6 -43.8 L8.6 -44.4Z" style="fill:var(--capc)"/><path d="M8 -48 L17 -45.6 Q18.4 -44.4 16.6 -43.8 L8.6 -44.4Z" fill="#000" opacity=".28"/></g>
          </g>
        </g></g>
        <g id="pwv"><g class="body"><use href="#ptorso"/>
          <g transform="translate(1 0)"><g class="head">
            <ellipse cx="-9.4" cy="-37" rx="2" ry="3.3" style="fill:var(--skin)"/><ellipse cx="9.4" cy="-37" rx="2" ry="3.3" style="fill:var(--skin)"/>
            <path d="M-9.2 -39 C-9.6 -51 9.6 -51 9.2 -39 C9 -33 6.2 -27.5 0 -26.6 C-6.2 -27.5 -9 -33 -9.2 -39Z" style="fill:var(--skin)"/>
            <path d="M-9.2 -39 C-9.6 -51 9.6 -51 9.2 -39 C9 -33 6.2 -27.5 0 -26.6 C-6.2 -27.5 -9 -33 -9.2 -39Z" fill="url(#faceD)"/>
            <path d="M-9.2 -39 C-9.6 -51 9.6 -51 9.2 -39 C9 -33 6.2 -27.5 0 -26.6 C-6.2 -27.5 -9 -33 -9.2 -39Z" fill="url(#chinD)"/>
            <ellipse cx="-3" cy="-40" rx="7" ry="8" fill="url(#faceL)"/>
            <g style="transform:translateX(var(--fx,0px)) scaleX(var(--fs,1))"><circle cx="-5.6" cy="-33" r="2.6" fill="#ff7b7b" opacity=".16"/><circle cx="5.6" cy="-33" r="2.6" fill="#ff7b7b" opacity=".16"/>
            <ellipse cx="-3.9" cy="-38" rx="2.5" ry="1.6" fill="#f3efe8"/><ellipse cx="3.9" cy="-38" rx="2.5" ry="1.6" fill="#f3efe8"/>
            <g class="pupil"><circle cx="-3.9" cy="-38" r="1.25" fill="#3a2415"/><circle cx="3.9" cy="-38" r="1.25" fill="#3a2415"/><circle cx="-3.9" cy="-38" r=".55" fill="#000"/><circle cx="3.9" cy="-38" r=".55" fill="#000"/><circle cx="-3.4" cy="-38.5" r=".35" fill="#fff"/><circle cx="4.4" cy="-38.5" r=".35" fill="#fff"/></g>
            <g class="lid" stroke="#1b100a" stroke-width=".8" fill="none" stroke-linecap="round"><path d="M-6.5 -38.6 Q-3.9 -40.4 -1.4 -38.6"/><path d="M1.4 -38.6 Q3.9 -40.4 6.5 -38.6"/></g>
            <path d="M-7 -41.6 q3 -1.6 5.6 -.2 M1.4 -41.8 q3 -1.4 5.6 .2" stroke-width="1.1" fill="none" stroke-linecap="round" style="stroke:var(--hair)"/>
            <path d="M.2 -38 q-1.8 4 -.8 5 q1.2 1 2.2 0" stroke="#000" stroke-opacity=".3" fill="none" stroke-width=".9" stroke-linecap="round"/>
            <path d="M-3.2 -30.4 Q0 -31.6 3.2 -30.4 Q0 -29.4 -3.2 -30.4Z" fill="#9c4137"/><path d="M-3 -30.2 Q0 -27.4 3 -30.2 Q0 -29.8 -3 -30.2Z" fill="#b95749"/></g>
            <path d="M-10.2 -40 C-12.6 -57 12.6 -57 10.2 -40 C9.6 -45 6.5 -48.5 0 -48.6 C-6.5 -48.5 -9.6 -45 -10.2 -40Z" style="fill:var(--hair)"/>
            <path d="M-10.2 -40 C-12.6 -57 12.6 -57 10.2 -40 C9.6 -45 6.5 -48.5 0 -48.6 C-6.5 -48.5 -9.6 -45 -10.2 -40Z" fill="url(#faceD)"/>
            <path d="M-6 -51 Q0 -54.4 6 -50.4 M-8 -47 Q-3 -51 2 -50" stroke="#fff" stroke-opacity=".26" fill="none" stroke-width="1.2" stroke-linecap="round"/>
            <g style="display:var(--gl,none);transform:translateX(var(--fx,0px)) scaleX(var(--fs,1))" fill="#bfe6ff" fill-opacity=".14" stroke="#111" stroke-width=".9"><circle cx="-3.9" cy="-38" r="3.7"/><circle cx="3.9" cy="-38" r="3.7"/><path d="M-0.2 -38.4 H0.2 M-7.6 -38 L-10 -39 M7.6 -38 L10 -39" fill="none"/></g>
            <g style="display:var(--cap,none)"><path d="M-10.8 -44 C-10 -58 10 -58 10.8 -44Z" style="fill:var(--capc)"/><path d="M-10.8 -44 C-10 -58 10 -58 10.8 -44Z" fill="url(#faceD)"/><path d="M-11.5 -44 H13 Q17 -43 13 -41.2 H-11.5Z" fill="#000" opacity=".5"/></g>
          </g></g>
          <g transform="translate(-6 0)"><g class="fore">
              <path d="M20.4 -3 L19.6 -30 Q22 -32.4 24.6 -30 L27.6 -3 Q24 1.5 20.4 -3Z" style="fill:var(--skin)"/>
              <path d="M20.4 -3 L19.6 -30 Q22 -32.4 24.6 -30 L27.6 -3 Q24 1.5 20.4 -3Z" fill="url(#faceD)"/>
              <path d="M22 -9 L22.2 -24" stroke="#000" stroke-opacity=".1" stroke-width="1.2" stroke-linecap="round"/>
              <g class="hand">
                <path d="M18.2 -34 Q18 -40.6 22 -41 Q26 -40.6 25.8 -34 Q25.2 -31 22 -30.6 Q18.8 -31 18.2 -34Z" style="fill:var(--skin)"/>
                <path d="M18.2 -34 Q18 -40.6 22 -41 Q26 -40.6 25.8 -34 Q25.2 -31 22 -30.6 Q18.8 -31 18.2 -34Z" fill="url(#faceD)"/>
                <g class="fing" stroke-linecap="round" fill="none" style="stroke:var(--skin)">
                  <path d="M19.4 -39.6 L18.2 -47" stroke-width="1.9"/><path d="M21.2 -40.6 L21 -48.6" stroke-width="2"/><path d="M23 -40.6 L23.7 -47.8" stroke-width="1.9"/><path d="M24.8 -39.4 L26.5 -45.4" stroke-width="1.6"/><path d="M18.6 -35 L15.2 -39.8" stroke-width="2.3"/>
                </g>
                <path d="M19 -38 H25 M19.6 -36 H24.8" stroke="#000" stroke-opacity=".1" stroke-width=".7"/>
              </g>
            </g>
            <path d="M8 -16 L24 -3" stroke-width="8.4" stroke-linecap="round" style="stroke:var(--shirt)"/>
            <path d="M8 -16 L24 -3" stroke-width="8.4" stroke-linecap="round" stroke="#000" stroke-opacity=".16"/>
            <path d="M6.5 -18 L22 -5" stroke="#fff" stroke-opacity=".12" stroke-width="2" stroke-linecap="round"/></g>
        </g></g>
        <g id="seatb">
          <rect x="-21" y="-20" width="10" height="40" rx="5" fill="url(#seatG)"/>
          <rect x="-22" y="-36" width="11" height="17" rx="5.5" fill="url(#seatG)"/>
          <rect x="-21.2" y="-34.5" width="3" height="13" rx="1.5" fill="#fff" opacity=".2"/>
        </g>
        <g id="seatf">
          <rect x="-20" y="-1" width="38" height="22" rx="4" fill="#1b3147"/>
          <rect x="17" y="-16" width="14" height="42" rx="6" fill="url(#seatG)"/>
          <rect x="17.8" y="-15" width="5" height="12" rx="2.5" fill="#f2f4f6" opacity=".92"/>
          <rect x="26" y="-14" width="3" height="36" rx="1.5" fill="#000" opacity=".22"/>
        </g>
        <g id="seat">
          <rect x="-16" y="-14" width="32" height="32" rx="9" fill="url(#seatG)"/>
          <rect x="-16" y="-14" width="32" height="7" rx="3.5" fill="#6d93b5" opacity=".7"/>
          <rect x="-13" y="-13" width="26" height="12" rx="3" fill="#f2f4f6" opacity=".92"/>
          <path d="M-13 -1 H13" stroke="#000" stroke-opacity=".2"/>
          <path d="M-10 8 H10" stroke="#0e1d2b" stroke-width=".9" stroke-dasharray="2 2" opacity=".7"/>
        </g>
        <g id="shine"><g class="shine" fill="#fff"><path d="M18 0 L38 0 L8 86 L-12 86Z" opacity=".35"/><path d="M48 0 L56 0 L24 86 L16 86Z" opacity=".25"/></g></g>
        <g id="win">
          <rect width="88" height="86" fill="url(#cabin)"/>
          <rect width="88" height="6" fill="#0d1a22"/><rect x="8" y="2" width="72" height="1.6" rx=".8" fill="#fff8d6" opacity=".7"/>
          <rect x="6" y="6" width="76" height="3" fill="#d6dde2" opacity=".18"/><g fill="#27384a"><rect x="9" y="10" width="24" height="11" rx="4"/><rect x="40" y="11" width="15" height="10" rx="3.5"/><rect x="62" y="10" width="19" height="11" rx="4"/></g><rect y="22" width="88" height="2.5" fill="#d6dde2" opacity=".22"/>
          <g fill="#1a2c3a"><rect x="12" y="62" width="14" height="24" rx="6"/><rect x="62" y="62" width="14" height="24" rx="6"/></g>
          <path d="M0 6 H15 Q19 46 13 86 H0Z" fill="url(#curt)" opacity=".92"/><path d="M88 6 H78 Q75 46 80 86 H88Z" fill="url(#curt)" opacity=".92"/>
        </g>
      
        <linearGradient id="tint2" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8fd0f0" stop-opacity=".42"/><stop offset=".5" stop-color="#14283a" stop-opacity=".42"/><stop offset="1" stop-color="#02080d" stop-opacity=".62"/></linearGradient>
        <linearGradient id="wedge" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#6c9cba"/><stop offset=".5" stop-color="#1e3646"/><stop offset="1" stop-color="#0a141b"/></linearGradient>
        <clipPath id="c1"><rect x="40" y="36" width="76" height="68" rx="7"/></clipPath><clipPath id="c2"><rect x="122" y="36" width="76" height="68" rx="7"/></clipPath><clipPath id="c3"><rect x="204" y="36" width="76" height="68" rx="7"/></clipPath><clipPath id="c4"><rect x="286" y="36" width="76" height="68" rx="7"/></clipPath><clipPath id="c5"><rect x="368" y="36" width="76" height="68" rx="7"/></clipPath>
        <clipPath id="dr"><path d="M526 36 H588 Q606 38 612 64 L626 114 H526Z"/></clipPath>
        <clipPath id="arch2"><rect x="0" y="0" width="700" height="172"/></clipPath>
        <g id="win2"><rect width="76" height="68" fill="url(#cabin)"/><rect width="76" height="5" fill="#0d1a22"/><rect x="8" y="1.5" width="60" height="1.4" rx=".7" fill="#fff8d6" opacity=".7"/>
          <g fill="#27384a"><rect x="6" y="7" width="20" height="9" rx="3.5"/><rect x="33" y="8" width="13" height="8" rx="3"/><rect x="52" y="7" width="17" height="9" rx="3.5"/></g><rect y="17" width="76" height="2" fill="#d6dde2" opacity=".22"/>
          <path d="M0 5 H11 Q15 34 10 68 H0Z" fill="url(#curt)" opacity=".92"/><path d="M76 5 H66 Q63 34 68 68 H76Z" fill="url(#curt)" opacity=".92"/></g>
        <g id="shine2"><g class="shine" fill="#fff"><path d="M16 0 L34 0 L8 68 L-10 68Z" opacity=".32"/><path d="M44 0 L50 0 L24 68 L18 68Z" opacity=".22"/></g></g>
      </defs>
      <ellipse cx="334" cy="191" rx="330" ry="6" fill="#000" opacity=".42"/>
      <g fill="#d8dde0"><circle class="puff" cx="14" cy="172" r="6" style="--d:0s"/><circle class="puff" cx="14" cy="172" r="5" style="--d:.8s"/><circle class="puff" cx="14" cy="172" r="7" style="--d:1.6s"/></g>
      <g class="sway"><g class="chassis">
        <path d="M14 172 L14 30 Q14 12 38 12 H596 Q626 12 634 46 L646 118 Q652 150 640 172 Z" fill="url(#bodyG)" stroke="#8a3406" stroke-width="2"/>
        <path d="M38 13 H596 Q624 13 632 46 L636 70 Q320 38 16 44 L16 30 Q16 13 38 13Z" fill="url(#roofG)" opacity=".7"/>
        <path d="M14 172 L14 30 Q14 12 38 12 H596 Q626 12 634 46 L646 118 Q652 150 640 172 Z" fill="url(#sheen)"/><rect x="14" y="146" width="630" height="26" fill="url(#ao)"/>
        <!-- teto -->
        <rect x="210" y="2" width="190" height="11" rx="5" fill="#e9eef1" stroke="#9aa6ad"/><rect x="222" y="5" width="166" height="2" fill="#b8c3c9"/><rect x="420" y="4" width="34" height="9" rx="3" fill="#dfe5e8" stroke="#9aa6ad"/>
        <path d="M100 12 L92 -8" stroke="#333" stroke-width="1.6"/><circle cx="92" cy="-8" r="1.8" fill="#333"/>
        <g fill="#ffb347" stroke="#8a3406" stroke-width=".6"><circle cx="60" cy="20" r="2"/><circle cx="150" cy="20" r="2"/><circle cx="250" cy="20" r="2"/><circle cx="350" cy="20" r="2"/><circle cx="450" cy="20" r="2"/><circle cx="560" cy="20" r="2"/></g>
        <rect x="540" y="17" width="52" height="11" rx="2" fill="#0c1319" stroke="#444"/><text x="566" y="25.4" text-anchor="middle" font-family="system-ui,Arial,sans-serif" font-weight="800" font-size="6.4" letter-spacing=".8" fill="#ffb347">SB TURISMO</text>
      
        <!-- faixa do nome -->
        <rect x="14" y="109" width="630" height="2" fill="#fff" opacity=".85"/>
        <path d="M14 112 H644 L648 134 H14Z" fill="#0b3a45"/><rect x="14" y="134" width="634" height="2" fill="#fff" opacity=".7"/>
        <g stroke="#fff" stroke-width="2" stroke-linecap="round" opacity=".9"><path d="M168 118 H232"/><path d="M156 123 H232"/><path d="M168 128 H232"/></g>
        <text x="340" y="129.5" text-anchor="middle" font-family="system-ui,Arial,sans-serif" font-style="italic" font-weight="900" font-size="18" letter-spacing="3" fill="#fff">SB TURISMO</text>
      
        <!-- janelas contínuas -->
        <rect x="36" y="32" width="414" height="76" rx="9" fill="#0b1318"/>
        <g clip-path="url(#c1)"><g transform="translate(40 36)"><use href="#win2"/></g><g transform="translate(60 98) scale(.9)" style="--skin:#e9b48b;--shirt:#4f8bd6;--hair:#3b2314;--d:0s;--t:1.9s;--lt:4.2s"><use href="#seatb"/><use href="#pwv"/><use href="#seatf"/></g><g transform="translate(98 98) scale(.9)" style="--skin:#b9784f;--shirt:#c0392b;--hair:#1a0f08;--lh:inline;--d:0.5s;--t:2.2s;--lt:3.6s"><use href="#seatb"/><use href="#pp"/><use href="#seatf"/></g><rect x="40" y="36" width="76" height="68" fill="url(#tint2)"/><use href="#shine2" transform="translate(40 36)"/></g>
        <g clip-path="url(#c2)"><g transform="translate(122 36)"><use href="#win2"/></g><g transform="translate(144 98) scale(.9)" style="--skin:#f1c6a0;--shirt:#e0b000;--hair:#7a4a22;--gl:inline;--d:0.9s;--t:2s;--lt:3.9s"><use href="#seatb"/><use href="#pp"/><use href="#seatf"/></g><g transform="translate(182 98) scale(.9)" style="--skin:#8d5a3b;--shirt:#2f9e44;--hair:#0e0805;--d:0.3s;--t:1.8s;--lt:4.6s"><use href="#seatb"/><use href="#pp"/><use href="#seatf"/></g><rect x="122" y="36" width="76" height="68" fill="url(#tint2)"/><use href="#shine2" transform="translate(122 36)"/></g>
        <g clip-path="url(#c3)"><g transform="translate(204 36)"><use href="#win2"/></g><g transform="translate(222 98) scale(.9)" style="--skin:#d39a72;--shirt:#e67e22;--hair:#2a1a10;--cap:inline;--capc:#1f4e8c;--d:0.2s;--t:2s;--lt:3.8s"><use href="#seatb"/><use href="#pp"/><use href="#seatf"/></g><g transform="translate(250 98) scale(.9)" style="--skin:#e6ad84;--shirt:#8e44ad;--hair:#5a3820;--lh:inline;--d:0.7s;--t:2.1s;--lt:3.3s"><use href="#seatb"/><use href="#pwv"/><use href="#seatf"/></g><rect x="204" y="36" width="76" height="68" fill="url(#tint2)"/><use href="#shine2" transform="translate(204 36)"/></g>
        <g clip-path="url(#c4)"><g transform="translate(286 36)"><use href="#win2"/></g><g transform="translate(308 98) scale(.9)" style="--skin:#c98a5e;--shirt:#16a085;--hair:#111;--d:1.1s;--t:2.1s;--lt:4.1s"><use href="#seatb"/><use href="#pp"/><use href="#seatf"/></g><rect x="286" y="36" width="76" height="68" fill="url(#tint2)"/><use href="#shine2" transform="translate(286 36)"/></g>
        <g clip-path="url(#c5)"><g transform="translate(368 36)"><use href="#win2"/></g><g transform="translate(392 98) scale(.9)" style="--skin:#f0c9a4;--shirt:#34495e;--hair:#8a5a2b;--lh:inline;--d:0.6s;--t:1.9s;--lt:3.7s"><use href="#seatb"/><use href="#pp"/><use href="#seatf"/></g><g transform="translate(430 98) scale(.9)" style="--skin:#9c6a48;--shirt:#d35400;--hair:#0d0d0d;--gl:inline;--d:0.4s;--t:2.2s;--lt:4.4s"><use href="#seatb"/><use href="#pp"/><use href="#seatf"/></g><rect x="368" y="36" width="76" height="68" fill="url(#tint2)"/><use href="#shine2" transform="translate(368 36)"/></g>
        <rect x="36" y="32" width="414" height="76" rx="9" fill="none" stroke="#c9d2d8" stroke-width="2"/>
      
        <!-- porta -->
        <rect x="452" y="30" width="62" height="98" rx="5" fill="#e0600e" stroke="#8a3406" stroke-width="1.5"/>
        <rect x="458" y="36" width="24" height="84" rx="3" fill="#0f1b23"/><rect x="484" y="36" width="24" height="84" rx="3" fill="#0f1b23"/>
        <rect x="458" y="36" width="24" height="84" rx="3" fill="url(#tint2)"/><rect x="484" y="36" width="24" height="84" rx="3" fill="url(#tint2)"/>
        <path d="M468 36 L476 36 L460 120 L458 120 L458 100Z" fill="#fff" opacity=".26"/><path d="M494 36 L502 36 L486 120 L484 120 L484 100Z" fill="#fff" opacity=".2"/>
        <rect x="480" y="76" width="2.4" height="16" rx="1" fill="#c9d2d8"/><rect x="484" y="76" width="2.4" height="16" rx="1" fill="#c9d2d8"/><rect x="458" y="122" width="50" height="4" fill="#222"/>
      
        <!-- para-brisa e motorista -->
        <path d="M526 36 H588 Q606 38 612 64 L626 114 H526Z" fill="url(#wedge)"/>
        <g clip-path="url(#dr)"><rect x="526" y="30" width="110" height="90" fill="#0a141b" opacity=".4"/>
          <g transform="translate(568 110) scale(.95)" style="--skin:#e0a67a;--shirt:#14323f;--hair:#222;--d:.4s;--t:2.4s;--lt:5s"><use href="#pp"/></g>
          <ellipse cx="594" cy="100" rx="10" ry="3.2" fill="#0a0a0a" opacity=".9" transform="rotate(-28 594 100)"/>
          <path d="M540 36 L560 36 L536 114 L526 114Z" fill="#fff" opacity=".26"/></g>
        <path d="M526 36 H588 Q606 38 612 64 L626 114 H526Z" fill="none" stroke="#1d2226" stroke-width="3"/>
        <rect x="516" y="56" width="3" height="16" fill="#333"/><rect x="518" y="50" width="10" height="28" rx="4" fill="#1b1f22"/><rect x="519.5" y="52" width="7" height="24" rx="3" fill="#6d8fa6" opacity=".55"/>
      
        <!-- frente -->
        <path d="M644 118 L668 108 L668 152 L644 144Z" fill="#fff3b0" class="beam" opacity=".4"/>
        <rect x="626" y="122" width="22" height="26" rx="8" fill="#15191c" stroke="#9aa6ad" stroke-width="1.2"/>
        <circle cx="637" cy="132" r="7" fill="url(#lens)"/><circle cx="637" cy="132" r="4.2" fill="none" stroke="#a07a00" stroke-width=".8"/><circle cx="635" cy="130" r="1.4" fill="#fff"/>
        <rect x="629" y="142" width="16" height="2.6" rx="1.3" fill="#fff"/><circle cx="634" cy="156" r="3" fill="#ffe9a0" stroke="#7a5a00" stroke-width=".8"/>
        <g stroke="#222" stroke-width="1.1"><path d="M612 150 H624 M612 154 H624 M612 158 H624"/></g>
        <rect x="590" y="162" width="56" height="10" rx="4" fill="#2b3237"/><rect x="14" y="162" width="40" height="10" rx="4" fill="#2b3237"/>
        <rect x="14" y="98" width="6" height="30" rx="2" fill="#c1121f"/><rect x="14" y="112" width="6" height="6" rx="2" fill="#ffd1d1" opacity=".7"/>
      
        <!-- traseira: venezianas do motor + bagageiros -->
        <rect x="26" y="126" width="58" height="42" rx="4" fill="#150e0a"/><g stroke="#e8590c" stroke-opacity=".85" stroke-width="1.6"><path d="M30 128 V166"/><path d="M34 128 V166"/><path d="M38 128 V166"/><path d="M42 128 V166"/><path d="M46 128 V166"/><path d="M50 128 V166"/><path d="M54 128 V166"/><path d="M58 128 V166"/><path d="M62 128 V166"/><path d="M66 128 V166"/><path d="M70 128 V166"/><path d="M74 128 V166"/><path d="M78 128 V166"/><path d="M82 128 V166"/></g>
        <g fill="none" stroke="#7a2c05" stroke-width="1.4"><rect x="246" y="140" width="94" height="28" rx="3"/><rect x="346" y="140" width="94" height="28" rx="3"/></g>
        <g fill="#c9d2d8" stroke="#6e7a82" stroke-width=".6"><rect x="256" y="152" width="12" height="3" rx="1.4"/><rect x="418" y="152" width="12" height="3" rx="1.4"/></g>
        <path d="M14 170 H640" stroke="#6e2905" stroke-width="3"/>
      </g>
      
      <!-- rodas: eixo dianteiro e dois eixos traseiros -->
      <g clip-path="url(#arch2)"><circle cx="138" cy="166" r="30" fill="#0a0e11"/><circle cx="200" cy="166" r="30" fill="#0a0e11"/><circle cx="530" cy="166" r="30" fill="#0a0e11"/></g>
      <g fill="none" stroke="#1a1d20" stroke-width="3"><path d="M108 169 A30 30 0 0 1 168 169"/><path d="M170 169 A30 30 0 0 1 230 169"/><path d="M500 169 A30 30 0 0 1 560 169"/></g>
      <g fill="none" stroke="#e4eaee" stroke-opacity=".45" stroke-width="1"><path d="M106 167 A32 32 0 0 1 170 167"/><path d="M168 167 A32 32 0 0 1 232 167"/><path d="M498 167 A32 32 0 0 1 562 167"/></g>
      <g transform="translate(138 166) scale(.78)"><g class="wheel"><circle r="31" fill="url(#tire)"/><circle r="30" fill="none" stroke="#000" stroke-width="2.4" stroke-dasharray="3 4" opacity=".5"/><circle r="22.5" fill="#11181d"/><circle r="22" fill="none" stroke="#fff" stroke-opacity=".1"/><circle r="17" fill="url(#alloy)"/>
        <g stroke="#6d7a83" stroke-width="2.6"><line x1="-16" y1="0" x2="16" y2="0"/><line x1="0" y1="-16" x2="0" y2="16"/><line x1="-11" y1="-11" x2="11" y2="11"/><line x1="-11" y1="11" x2="11" y2="-11"/></g>
        <circle r="7" fill="#303940"/><g fill="#cfd8de"><circle cx="0" cy="-4.8" r="1.1"/><circle cx="4.2" cy="-2.4" r="1.1"/><circle cx="4.2" cy="2.4" r="1.1"/><circle cx="0" cy="4.8" r="1.1"/><circle cx="-4.2" cy="2.4" r="1.1"/><circle cx="-4.2" cy="-2.4" r="1.1"/></g></g></g>
      <g transform="translate(200 166) scale(.78)"><g class="wheel"><circle r="31" fill="url(#tire)"/><circle r="30" fill="none" stroke="#000" stroke-width="2.4" stroke-dasharray="3 4" opacity=".5"/><circle r="22.5" fill="#11181d"/><circle r="22" fill="none" stroke="#fff" stroke-opacity=".1"/><circle r="17" fill="url(#alloy)"/>
        <g stroke="#6d7a83" stroke-width="2.6"><line x1="-16" y1="0" x2="16" y2="0"/><line x1="0" y1="-16" x2="0" y2="16"/><line x1="-11" y1="-11" x2="11" y2="11"/><line x1="-11" y1="11" x2="11" y2="-11"/></g>
        <circle r="7" fill="#303940"/><g fill="#cfd8de"><circle cx="0" cy="-4.8" r="1.1"/><circle cx="4.2" cy="-2.4" r="1.1"/><circle cx="4.2" cy="2.4" r="1.1"/><circle cx="0" cy="4.8" r="1.1"/><circle cx="-4.2" cy="2.4" r="1.1"/><circle cx="-4.2" cy="-2.4" r="1.1"/></g></g></g>
      <g transform="translate(530 166) scale(.78)"><g class="wheel"><circle r="31" fill="url(#tire)"/><circle r="30" fill="none" stroke="#000" stroke-width="2.4" stroke-dasharray="3 4" opacity=".5"/><circle r="22.5" fill="#11181d"/><circle r="22" fill="none" stroke="#fff" stroke-opacity=".1"/><circle r="17" fill="url(#alloy)"/>
        <g stroke="#6d7a83" stroke-width="2.6"><line x1="-16" y1="0" x2="16" y2="0"/><line x1="0" y1="-16" x2="0" y2="16"/><line x1="-11" y1="-11" x2="11" y2="11"/><line x1="-11" y1="11" x2="11" y2="-11"/></g>
        <circle r="7" fill="#303940"/><g fill="#cfd8de"><circle cx="0" cy="-4.8" r="1.1"/><circle cx="4.2" cy="-2.4" r="1.1"/><circle cx="4.2" cy="2.4" r="1.1"/><circle cx="0" cy="4.8" r="1.1"/><circle cx="-4.2" cy="2.4" r="1.1"/><circle cx="-4.2" cy="-2.4" r="1.1"/></g></g></g>
      </g>
      <g fill="#c4bba9"><circle class="puff" cx="108" cy="188" r="8" style="--d:.2s"/><circle class="puff" cx="108" cy="188" r="6" style="--d:1.1s"/><circle class="puff" cx="496" cy="188" r="8" style="--d:.6s"/></g>
      </svg>
    </div>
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
