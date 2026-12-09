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
  const seatsLeft = Math.max(0, trip.totalSeats - confirmedPeople);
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
    totalSeats: Number(d.totalSeats) || 46, minPeople: Number(d.minPeople) || 1,
    description: d.description || "",
    amenities: Array.isArray(d.amenities) ? d.amenities : [],
    photos, imageUrl: photos[0] || d.imageUrl || null,
    cancelled: !!d.cancelled, createdAt: fbTsToIso(d.createdAt),
    takenSeats: Array.isArray(d.takenSeats) ? d.takenSeats.map(Number).filter((n) => n > 0) : [],
    confirmedCount: Number(d.confirmedCount) || 0,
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
    id: doc.id, code: d.code || "", tripId: d.tripId || "", seat: Number(d.seat) || 0,
    paymentMethod: d.paymentMethod || "pix", paymentStatus: d.paymentStatus || "pendente",
    traveler: d.traveler || { name: d.name || "", cpf: d.cpf || "", email: d.email || "", phone: d.phone || "", birthDate: d.birthDate || "" },
    amountCents: Math.round(Number(d.amountCents) || 0),
    cancelled: d.status === "cancelled" || d.cancelled === true,
    createdAt: fbTsToIso(d.createdAt),
    trip: trip ? { destination: trip.destination, destinationState: trip.destinationState, date: trip.date, departTime: trip.departTime, ...statsFromCount(trip, trip.confirmedCount) } : null,
  };
}
async function fbTripsById() {
  const snap = await fbDb.collection("trips").get();
  const map = {};
  snap.docs.forEach((doc) => { map[doc.id] = fbTripFromDoc(doc); });
  return map;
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
    trip.takenSeats = [];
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
      try {
        /* Assentos ocupados a partir das reservas da viagem (não canceladas). */
        const snap = await fbDb.collection("bookings").where("tripId", "==", tripId).get();
        const taken = snap.docs.map((d) => d.data())
          .filter((b) => b.status !== "cancelled" && !b.cancelled)
          .map((b) => Number(b.seat)).filter((n) => n > 0);
        return { ok: true, takenSeats: taken };
      } catch (e) {
        /* As regras só deixam cada viajante ler as próprias reservas, então
           essa consulta pode ser negada — aí valem os contadores públicos
           da viagem (takenSeats), mantidos ao reservar/cancelar. */
        const doc = await fbDb.collection("trips").doc(tripId).get();
        const taken = doc.exists ? fbTripFromDoc(doc).takenSeats : [];
        return { ok: true, takenSeats: taken };
      }
    }
    const db = loadDb();
    const taken = db.bookings.filter((b) => b.tripId === tripId && !b.cancelled).map((b) => b.seat);
    return { ok: true, takenSeats: taken };
  },
  async createBooking({ token: tok, tripId, seat, paymentMethod, traveler }) {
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
        if (trip.takenSeats.includes(seat)) throw new Error("Esse assento já está ocupado.");
        const takenSeats = [...trip.takenSeats, seat].sort((a, b) => a - b);
        tx.set(bookingRef, {
          tripId, travelerId: uid, accountId: uid,
          name: tName, email: tEmail, phone: tPhone, cpf: tCpf, cpfDigits: digits(tCpf),
          seat, code, amountCents: trip.priceCents,
          paymentMethod, paymentStatus: "pendente", status: "ativa", cancelled: false,
          traveler: { name: tName, cpf: tCpf, email: tEmail, phone: tPhone, birthDate: tBirth },
          createdAt: firebase.firestore.FieldValue.serverTimestamp(),
        });
        /* A lista passengerUids da viagem marca quem tem reserva: é ela
           que as regras do Firestore usam para liberar o rastreio ao
           vivo só para os viajantes dessa viagem (ver firestore.rules). */
        tx.update(tripRef, { takenSeats, confirmedCount: takenSeats.length, passengerUids: firebase.firestore.FieldValue.arrayUnion(uid) });
      });
      /* Atualiza o perfil do viajante com os dados da reserva. */
      await fbDb.collection("travelers").doc(uid).set(
        { name: tName, cpf: tCpf, phone: tPhone, birthDate: tBirth }, { merge: true }
      ).catch(() => {});
      const booking = {
        id: bookingRef.id, code, tripId, seat,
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
    if (db.bookings.some((b) => b.tripId === tripId && b.seat === seat && !b.cancelled)) throw new Error("Esse assento já está ocupado.");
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
    if (FIREBASE) {
      await fbReady();
      const uid = fbUid();
      if (!uid) throw new Error("Faça login para ver suas viagens.");
      const snap = await fbDb.collection("bookings").where("travelerId", "==", uid).get();
      const tripsById = await fbTripsById();
      const bookings = snap.docs.map((d) => fbPublicBooking(d, tripsById))
        .sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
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
      await fbReady();
      const snap = await fbDb.collection("bookings").where("cpfDigits", "==", digits(cpf)).get();
      const tripsById = await fbTripsById();
      const bookings = snap.docs.map((d) => fbPublicBooking(d, tripsById))
        .sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
      return { ok: true, bookings };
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
          const takenSeats = trip.takenSeats.filter((s) => s !== Number(data.seat));
          /* Sai da lista de passageiros: perde o acesso ao rastreio. */
          tx.update(tripRef, { takenSeats, confirmedCount: takenSeats.length, passengerUids: firebase.firestore.FieldValue.arrayRemove(uid) });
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
  stopLiveTrackingAll();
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
      : `<h2 class="section-title">Próximas viagens — ${trips.length} ${trips.length === 1 ? "viagem" : "viagens"}</h2>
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
          <img class="gallery-main" id="galleryMain" src="${photos[0]}" alt="Foto de ${esc(t.destination)}">
          <button type="button" class="gallery-arrow prev" id="galleryPrev" aria-label="Foto anterior">‹</button>
          <button type="button" class="gallery-arrow next" id="galleryNext" aria-label="Próxima foto">›</button>
          <span class="gallery-count" id="galleryCount">1 / ${photos.length}</span>
        </div>
      </div>`
    : photos.length === 1
      ? `<img class="trip-photo large" src="${photos[0]}" alt="Foto de ${esc(t.destination)}">`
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
        <p>${esc(t.busClass)} · ${t.totalSeats} assentos</p>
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
    ${t.priceCents > 0 ? `<p class="price">${money(t.priceCents)}</p>` : `<p class="price price-unset">Preço a definir</p>`}
    <p class="muted">Pagamento por Pix.</p>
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
      <svg viewBox="-30 -5 370 150" role="img" aria-label="Ônibus da SB Turismo">
        <rect x="6" y="102" width="16" height="9" rx="4" fill="#3a3a3a"/>
        <g class="smoke" aria-hidden="true">
          <circle class="puff p1" cx="12" cy="106" r="13" fill="#ffffff" stroke="#dfe9ec" stroke-width="1.5"/>
          <circle class="puff p2" cx="10" cy="108" r="15" fill="#ffffff" stroke="#dfe9ec" stroke-width="1.5"/>
          <circle class="puff p3" cx="14" cy="105" r="12" fill="#ffffff" stroke="#dfe9ec" stroke-width="1.5"/>
          <circle class="puff p4" cx="11" cy="107" r="14" fill="#ffffff" stroke="#dfe9ec" stroke-width="1.5"/>
          <circle class="puff p5" cx="13" cy="107" r="11" fill="#ffffff" stroke="#dfe9ec" stroke-width="1.5"/>
        </g>

        <rect x="12" y="22" width="316" height="86" rx="20" fill="#e8590c" stroke="#c94a08" stroke-width="3"/>
        <rect x="30" y="36" width="62" height="32" rx="9" fill="#cfeefb"/>
        <rect x="108" y="36" width="62" height="32" rx="9" fill="#cfeefb"/>
        <rect x="186" y="36" width="62" height="32" rx="9" fill="#cfeefb"/>
        <rect x="264" y="36" width="44" height="32" rx="9" fill="#cfeefb"/>
        <g class="passenger">
          <circle cx="61" cy="56" r="11" fill="#ffcf9e"/>
          <path d="M50 56 a11 11 0 0 1 22 0 z" fill="#5b3a1e"/>
          <circle cx="57" cy="57" r="1.3" fill="#222"/><circle cx="65" cy="57" r="1.3" fill="#222"/>
          <path d="M57 61 q4 3 8 0" stroke="#7a3b12" stroke-width="1.2" fill="none" stroke-linecap="round"/>
          <g class="wave"><circle cx="84" cy="50" r="4.5" fill="#ffcf9e"/><path d="M80 45 l0 -6 M83 44 l0 -7 M86 45 l0 -6" stroke="#ffcf9e" stroke-width="2" stroke-linecap="round"/></g>
        </g>
        <g class="passenger p2">
          <circle cx="139" cy="56" r="11" fill="#f2b98a"/>
          <path d="M128 56 a11 11 0 0 1 22 0 z" fill="#2b2b2b"/>
          <circle cx="135" cy="57" r="1.3" fill="#222"/><circle cx="143" cy="57" r="1.3" fill="#222"/>
          <path d="M135 61 q4 3 8 0" stroke="#7a3b12" stroke-width="1.2" fill="none" stroke-linecap="round"/>
          <g class="wave"><circle cx="162" cy="50" r="4.5" fill="#f2b98a"/><path d="M158 45 l0 -6 M161 44 l0 -7 M164 45 l0 -6" stroke="#f2b98a" stroke-width="2" stroke-linecap="round"/></g>
        </g>
        <g class="passenger p3">
          <circle cx="217" cy="56" r="11" fill="#ffcf9e"/>
          <path d="M206 56 a11 11 0 0 1 22 0 z" fill="#8a5a2b"/>
          <circle cx="213" cy="57" r="1.3" fill="#222"/><circle cx="221" cy="57" r="1.3" fill="#222"/>
          <path d="M213 61 q4 3 8 0" stroke="#7a3b12" stroke-width="1.2" fill="none" stroke-linecap="round"/>
          <g class="wave"><circle cx="240" cy="50" r="4.5" fill="#ffcf9e"/><path d="M236 45 l0 -6 M239 44 l0 -7 M242 45 l0 -6" stroke="#ffcf9e" stroke-width="2" stroke-linecap="round"/></g>
        </g>
        <g class="passenger p4">
          <circle cx="286" cy="56" r="10" fill="#f2b98a"/>
          <path d="M276 56 a10 10 0 0 1 20 0 z" fill="#0f3d4a"/>
          <circle cx="282" cy="57" r="1.2" fill="#222"/><circle cx="290" cy="57" r="1.2" fill="#222"/>
          <path d="M282 61 q4 3 8 0" stroke="#7a3b12" stroke-width="1.2" fill="none" stroke-linecap="round"/>
          <g class="wave"><circle cx="303" cy="50" r="4" fill="#f2b98a"/><path d="M300 45 l0 -5 M302 44 l0 -6 M305 45 l0 -5" stroke="#f2b98a" stroke-width="2" stroke-linecap="round"/></g>
        </g>
        <rect x="12" y="76" width="316" height="12" fill="#0f3d4a"/>
        <text x="170" y="100" text-anchor="middle" font-size="15" font-weight="800" fill="#ffffff" font-family="system-ui, sans-serif">SB TURISMO</text>
        <circle cx="86" cy="112" r="17" fill="#16262e"/><circle cx="86" cy="112" r="8" fill="#d7dee2"/>
        <circle cx="254" cy="112" r="17" fill="#16262e"/><circle cx="254" cy="112" r="8" fill="#d7dee2"/>
        <circle cx="322" cy="66" r="6" fill="#ffe08a"/>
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
      <p class="small">${isLogin
        ? `Ainda não tem conta? <button type="button" class="linklike" id="switchAuth">Criar conta</button>`
        : `Já tem conta? <button type="button" class="linklike" id="switchAuth">Entrar</button>`}</p>
    </form>`;
  $("#switchAuth").addEventListener("click", () => renderAuth(isLogin ? "register" : "login"));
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
    <p class="muted">${fmtDate(t.date)} · ${esc(t.departTime)} · ${t.priceCents > 0 ? money(t.priceCents) : "Preço a definir"}</p>
    ${t.description ? `<h2>Como vai ser a viagem</h2><p>${esc(t.description).replace(/\n/g, "<br>")}</p>` : ""}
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
      <h2>Pagamento por Pix</h2>
      <p>Pague com Pix — o pagamento cai direto na conta da SB Turismo. Sua reserva fica como pendente até a dona confirmar o recebimento.</p>
      <p class="price">Total: ${t.priceCents > 0 ? money(t.priceCents) : "Preço a definir"}</p>
      <button type="submit" class="btn">Confirmar reserva</button>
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
    payMethod = "pix";
    try {
      const s = getSession();
      const r = await Api.createBooking({
        token: s.travelerToken, tripId: t.id, seat: selectedSeat, paymentMethod: payMethod,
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
          <p><strong>Assento:</strong> ${r.booking.seat}</p>
          <p><strong>Pagamento:</strong> Pix — ${r.booking.paymentStatus === "pago" ? "Pago" : "Pendente"}</p>
          <p><strong>Valor:</strong> ${amountCents > 0 ? money(amountCents) : "Preço a definir"}</p>
        </div>
        ${pixHtml}
        <p class="muted">Acompanhe o grupo e sua reserva em “Minhas viagens”.</p>
        <button type="button" class="btn" id="goMine">Ver minhas viagens</button>
        <button type="button" class="btn back" id="goHome"><span class="back-arrow" aria-hidden="true">←</span> Voltar para as viagens</button>`;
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
        <p>Código da passagem: <strong>${esc(b.code)}</strong> · Assento ${b.seat} · ${b.paymentMethod === "pix" ? "Pix" : "Cartão"}</p>
        <p><span class="badge ${b.paymentStatus}">${b.paymentStatus === "pago" ? "Pago" : "Pendente"}</span>
        ${b.cancelled ? `<span class="badge cancelada">Cancelada</span>` : ""}</p>
        ${b.trip ? `<div class="progress"><div style="width:${b.trip.progress}%"></div></div>
        <p class="small">${b.trip.confirmedPeople} de ${b.trip.minPeople} confirmados · ${b.trip.groupStatus === "confirmada" ? "viagem confirmada!" : "faltam " + b.trip.peopleNeeded + " pessoas"}</p>` : ""}
        <p class="price">${money(b.amountCents)}</p>
        <div class="live-track-slot" data-booking="${esc(b.id)}"></div>
        ${!b.cancelled ? `<button type="button" class="btn danger small" data-cancel="${esc(b.code)}">Cancelar reserva</button>` : ""}
      </article>`).join("")}
    <button type="button" class="btn secondary" data-go="home">Ver viagens</button>`;
  app.querySelector("[data-go]").addEventListener("click", () => go({ name: "home" }));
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
