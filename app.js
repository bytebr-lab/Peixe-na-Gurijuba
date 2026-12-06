// Peixe na Gurijuba v2 — Supabase (auth, banco e fotos)
const SUPABASE_URL = "https://vuipmvwheqzhlbeoaaiq.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_eeZoJsS-9-4vUDQn8Y2VRg_AHS9z6Qh";
const BUCKET = "fish-photos";
const PLACEHOLDER_PHOTO = "data:image/svg+xml;utf8," + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300"><rect width="400" height="300" fill="#dcefee"/>' +
  '<text x="200" y="175" font-size="90" text-anchor="middle">🐟</text></svg>');

// Lê o que veio na URL ANTES de o Supabase limpar (link de confirmação, recuperação de senha ou erro).
const bootParams = new URLSearchParams((location.hash + "&" + location.search.replace(/^\?/, "")).replace(/^#/, "").replace(/^&/, ""));
const bootType = bootParams.get("type");
const bootError = bootParams.get("error_description");
const cameFromEmail = ["signup", "email", "invite", "magiclink", "email_change"].includes(bootType);
const cameFromRecovery = bootType === "recovery";

const $ = (s, root = document) => root.querySelector(s);
const $$ = (s, root = document) => [...root.querySelectorAll(s)];
const money = (v) => Number(v).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const escapeHTML = (v = "") => String(v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

let sb = null;
let user = null;
let profile = null;
let profileDraft = null;
let offers = [];
let myOffers = [];
let editingId = null;
let offersFailed = false;
let pendingEmail = "";
let resendTimer = null;
let handledEmailReturn = false;

/* ---------- Utilidades ---------- */
function toast(message, type = "") {
  const el = $("#toast");
  el.textContent = message;
  el.className = "toast show " + type;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => el.classList.remove("show"), 4500);
}

function friendlyError(err) {
  const msg = String(err?.message || err || "");
  const code = String(err?.code || "");
  if (/invalid login credentials/i.test(msg)) return "E-mail ou senha incorretos. Confira os dados ou use “Esqueci minha senha”.";
  if (/email not confirmed/i.test(msg)) return "Você ainda não confirmou seu e-mail. Abra a mensagem que enviamos e clique no link.";
  if (/already registered|already been registered/i.test(msg)) return "Este e-mail já tem cadastro. Use “Entrar” ou “Esqueci minha senha”.";
  if (/rate limit|too many requests|over_email_send_rate_limit|security purposes/i.test(msg)) return "Muitos e-mails enviados em pouco tempo. Aguarde alguns minutos e tente de novo.";
  if (/password should be at least|weak.?password/i.test(msg)) return "A senha precisa ter pelo menos 6 caracteres.";
  if (/different from the old password/i.test(msg)) return "A nova senha precisa ser diferente da anterior.";
  if (/unable to validate email|invalid format|invalid email/i.test(msg)) return "Esse e-mail parece inválido. Confira se digitou certo.";
  if (/failed to fetch|networkerror|load failed/i.test(msg)) return "Sem conexão com o servidor. Verifique sua internet e tente de novo.";
  if (/bucket not found/i.test(msg)) return "O espaço de fotos não existe. Crie o bucket público “fish-photos” em Storage no Supabase.";
  if (code === "42P01" || code === "PGRST205" || /does not exist|could not find the table/i.test(msg)) return "Tabela não encontrada no Supabase. Rode o arquivo schema.sql no SQL Editor.";
  if (code === "42501" || /row-level security|permission denied/i.test(msg)) return "O banco bloqueou essa ação (permissão). Rode o schema.sql de novo no Supabase.";
  return msg || "Algo deu errado. Tente de novo.";
}

function digits(v) { return String(v || "").replace(/\D/g, ""); }
// Aceita 91999999999, (91) 99999-9999 ou 5591999999999. Devolve sempre com o 55 do Brasil.
function normalizePhone(v) {
  let d = digits(v).replace(/^0+/, "");
  if (d.length === 10 || d.length === 11) return "55" + d;
  if ((d.length === 12 || d.length === 13) && d.startsWith("55")) return d;
  return null;
}
function isProfileComplete(p) { return !!(p && String(p.display_name || "").trim() && digits(p.phone).length >= 12); }

function showFormError(form, message) {
  const el = $(".form-error", form);
  if (!el) return toast(message, "error");
  el.textContent = message;
  el.classList.toggle("hidden", !message);
}
function setBusy(btn, busy, label) { btn.disabled = busy; btn.textContent = busy ? "Aguarde…" : label; }

/* ---------- Janelas ---------- */
function openModal(id) {
  $("#" + id).classList.remove("hidden");
  document.body.classList.add("modal-open");
  $("#" + id + " .modal-card").focus();
}
function closeModals() {
  $$(".modal").forEach((m) => m.classList.add("hidden"));
  document.body.classList.remove("modal-open");
  if (location.hash.startsWith("#oferta-")) history.replaceState(null, "", location.pathname + location.search);
}
function setMenu(open) {
  $("#mobileMenu").classList.toggle("hidden", !open);
  $("#menuBtn").setAttribute("aria-expanded", String(open));
}
function showView(name) {
  $$(".seller-view").forEach((v) => v.classList.add("hidden"));
  $("#view" + name).classList.remove("hidden");
}
function showAuth(mode = "login") {
  showView("Auth");
  const login = mode === "login";
  $("#loginForm").classList.toggle("hidden", !login);
  $("#signupForm").classList.toggle("hidden", login);
  $("#tabLogin").classList.toggle("active", login);
  $("#tabSignup").classList.toggle("active", !login);
  $("#tabLogin").setAttribute("aria-selected", String(login));
  $("#tabSignup").setAttribute("aria-selected", String(!login));
  $("#authTitle").textContent = login ? "Acesse sua conta" : "Crie sua conta de pescador";
  $("#authIntro").textContent = login ? "Entre para publicar e gerenciar seu pescado." : "Leva menos de um minuto. Depois é só publicar o peixe do dia.";
  $$(".form-error").forEach((e) => e.classList.add("hidden"));
}
function showNotice(email, title, text) {
  pendingEmail = email;
  $("#noticeTitle").textContent = title;
  $("#noticeText").textContent = text;
  showView("Notice");
}

/* ---------- Cabeçalho (mostra se há alguém logado) ---------- */
function refreshHeader() {
  $$(".js-panel-btn").forEach((btn) => {
    if (!btn.dataset.label) btn.dataset.label = btn.textContent.trim();
    if (user) {
      const name = profile?.display_name || user.email || "Pescador";
      btn.innerHTML = `<span class="panel-chip"><span class="avatar">${escapeHTML(name.trim().charAt(0).toUpperCase())}</span>Meu painel</span>`;
    } else btn.textContent = btn.dataset.label;
  });
}

/* ---------- Perfil ---------- */
async function loadProfile() {
  if (!user) return null;
  const { data, error } = await sb.from("profiles").select("id,display_name,phone,location,stall_name,role,created_at").eq("id", user.id).maybeSingle();
  if (error) throw error;
  profile = data;
  return data;
}
async function saveProfile({ seller, phone, location }) {
  seller = String(seller || "").trim();
  location = String(location || "").trim();
  if (!seller) throw new Error("Informe seu nome ou o nome da banca.");
  const normalized = normalizePhone(phone);
  if (!normalized) throw new Error("Informe um WhatsApp válido com DDD. Exemplo: 91 99999-9999.");
  const row = { id: user.id, display_name: seller, phone: normalized, location: location || null, stall_name: location || null, role: "fisher" };
  const { error } = await sb.from("profiles").upsert(row, { onConflict: "id" });
  if (error) throw error;
  profile = { ...(profile || {}), ...row };
  localStorage.removeItem("peixe-pending-profile");
  refreshHeader();
}
function readPending() { try { return JSON.parse(localStorage.getItem("peixe-pending-profile") || "null"); } catch { return null; } }

// Garante que existe um perfil. Se o cadastro foi feito em outro aparelho, usa os dados guardados na conta.
async function ensureProfile() {
  await loadProfile();
  if (isProfileComplete(profile)) return;
  const md = user.user_metadata || {};
  const pending = readPending() || {};
  profileDraft = {
    seller: profile?.display_name || md.display_name || pending.seller || "",
    phone: (isProfileComplete(profile) ? profile.phone : "") || md.phone || pending.phone || "",
    location: profile?.location || md.location || pending.location || ""
  };
  if (profileDraft.seller && normalizePhone(profileDraft.phone)) { await saveProfile(profileDraft); profileDraft = null; }
}
function fillProfileForm(form, data) {
  form.elements.seller.value = data?.seller ?? data?.display_name ?? "";
  form.elements.phone.value = data?.phone ?? "";
  form.elements.location.value = data?.location ?? "";
}

/* ---------- Entrada na área do pescador ---------- */
async function openSeller(mode) {
  openModal("sellerModal");
  setMenu(false);
  if (!user) { showAuth(mode === "signup" ? "signup" : "login"); return; }
  await routeLoggedIn();
}
async function routeLoggedIn() {
  showView("Loading");
  try { await ensureProfile(); }
  catch (e) { console.error(e); showAuth("login"); toast(friendlyError(e), "error"); return; }
  if (isProfileComplete(profile)) openDashboard();
  else { fillProfileForm($("#profileForm"), profileDraft); showView("Profile"); }
}

/* ---------- Painel ---------- */
function openDashboard() {
  showView("Dashboard");
  $("#dashboardGreeting").textContent = `Olá, ${profile.display_name}!`;
  renderAccount();
  showTab("new");
  loadMyOffers();
}
function showTab(which) {
  $$(".dashboard-tab").forEach((t) => { const on = t.dataset.tab === which; t.classList.toggle("active", on); t.setAttribute("aria-selected", String(on)); });
  $("#panelNew").classList.toggle("hidden", which !== "new");
  $("#panelMine").classList.toggle("hidden", which !== "mine");
  $("#panelAccount").classList.toggle("hidden", which !== "account");
  if (which === "mine") loadMyOffers();
  if (which === "account") renderAccount();
}
function renderAccount() {
  const confirmed = !!user.email_confirmed_at;
  const created = user.created_at ? new Date(user.created_at).toLocaleDateString("pt-BR") : "—";
  $("#accountInfo").innerHTML =
    `<dt>Conta</dt><dd><span class="badge">Criada em ${escapeHTML(created)}</span></dd>` +
    `<dt>E-mail</dt><dd>${escapeHTML(user.email || "—")} <span class="badge ${confirmed ? "" : "warn"}">${confirmed ? "confirmado" : "não confirmado"}</span></dd>` +
    `<dt>WhatsApp</dt><dd>${escapeHTML(profile.phone || "—")}</dd>` +
    `<dt>Local</dt><dd>${escapeHTML(profile.location || "Não informado")}</dd>`;
  fillProfileForm($("#accountForm"), profile);
}

const STATUS_LABEL = { available: "Disponível", order: "Aceita encomenda", sold_out: "Esgotada", hidden: "Oculta" };
const STATUS_BADGE = { available: "", order: "warn", sold_out: "off", hidden: "off" };

async function loadMyOffers() {
  const target = $("#myOffersList");
  target.innerHTML = '<p class="form-hint">Carregando suas ofertas…</p>';
  const { data, error } = await sb.from("fish_listings").select("id,fish_name,photo_url,price_per_kg,quantity_kg,status,created_at").eq("fisher_id", user.id).order("created_at", { ascending: false });
  if (error) { console.error(error); target.innerHTML = `<p class="form-error">${escapeHTML(friendlyError(error))}</p>`; return; }
  myOffers = data || [];
  renderMyOffers();
}
function renderMyOffers() {
  const active = myOffers.filter((o) => o.status === "available" || o.status === "order").length;
  $("#myCount").textContent = myOffers.length;
  $("#dashboardSummary").textContent = myOffers.length
    ? `${active} ${active === 1 ? "oferta no ar" : "ofertas no ar"} de ${myOffers.length} publicadas.`
    : "Publique seu primeiro peixe na aba “Nova oferta”.";
  const target = $("#myOffersList");
  if (!myOffers.length) { target.innerHTML = '<p class="form-hint">Você ainda não publicou nenhuma oferta. Use a aba “Nova oferta” para começar.</p>'; return; }
  target.innerHTML = myOffers.map((o) => {
    const editing = editingId === o.id;
    const options = Object.entries(STATUS_LABEL).map(([v, l]) => `<option value="${v}" ${o.status === v ? "selected" : ""}>${l}</option>`).join("");
    return `<article class="my-offer" data-id="${escapeHTML(o.id)}">
      <img class="my-thumb" src="${escapeHTML(o.photo_url || PLACEHOLDER_PHOTO)}" alt="" loading="lazy">
      <div class="my-body"><b>${escapeHTML(o.fish_name)}</b>
        <span class="my-meta">${money(o.price_per_kg)} / kg${o.quantity_kg ? " · " + escapeHTML(o.quantity_kg) + " kg" : ""}</span>
        <span><span class="badge ${STATUS_BADGE[o.status] || ""}">${STATUS_LABEL[o.status] || o.status}</span></span>
        ${editing ? `<div class="edit-row">
          <label>Preço por kg<input data-field="price" type="number" inputmode="decimal" min="0.01" step="0.01" value="${escapeHTML(o.price_per_kg)}"></label>
          <label>Quantidade (kg)<input data-field="quantity" type="number" inputmode="decimal" min="0" step="0.5" value="${escapeHTML(o.quantity_kg ?? "")}"></label></div>` : ""}
      </div>
      <div class="my-actions">
        ${editing
          ? `<button class="btn btn-primary btn-small" data-act="save">Salvar</button><button class="btn btn-outline btn-small" data-act="cancel">Cancelar</button>`
          : `<select data-act="status" aria-label="Situação de ${escapeHTML(o.fish_name)}">${options}</select>
             <button class="btn btn-outline btn-small" data-act="edit">Editar preço</button>
             <button class="btn btn-danger btn-small" data-act="delete">Excluir</button>`}
      </div></article>`;
  }).join("");
}

async function updateListing(id, patch) {
  const { data, error } = await sb.from("fish_listings").update(patch).eq("id", id).eq("fisher_id", user.id).select("id");
  if (error) throw error;
  if (!data?.length) throw new Error("Não foi possível alterar esta oferta. Entre de novo e tente outra vez.");
}
async function handleMyOfferAction(e) {
  const el = e.target.closest("[data-act]");
  if (!el) return;
  if (e.type === "change" && el.dataset.act !== "status") return;
  if (e.type === "click" && el.dataset.act === "status") return;
  const card = el.closest(".my-offer");
  const id = card.dataset.id;
  const offer = myOffers.find((o) => o.id === id);
  try {
    switch (el.dataset.act) {
      case "status":
        await updateListing(id, { status: el.value });
        toast("Situação atualizada.", "ok");
        break;
      case "edit": editingId = id; renderMyOffers(); return;
      case "cancel": editingId = null; renderMyOffers(); return;
      case "save": {
        const price = Number($('[data-field="price"]', card).value);
        const qRaw = $('[data-field="quantity"]', card).value;
        if (!Number.isFinite(price) || price <= 0) throw new Error("Informe um preço válido.");
        await updateListing(id, { price_per_kg: price, quantity_kg: qRaw === "" ? null : Math.max(0, Number(qRaw)) });
        editingId = null;
        toast("Oferta atualizada.", "ok");
        break;
      }
      case "delete":
        if (!confirm(`Excluir a oferta “${offer?.fish_name}”? Isso não pode ser desfeito.`)) return;
        { const { data, error } = await sb.from("fish_listings").delete().eq("id", id).eq("fisher_id", user.id).select("id");
          if (error) throw error;
          if (!data?.length) throw new Error("Não foi possível excluir esta oferta.");
          removePhoto(offer?.photo_url); }
        toast("Oferta excluída.", "ok");
        break;
    }
    await loadMyOffers();
    loadOffers();
  } catch (err) { console.error(err); toast(friendlyError(err), "error"); await loadMyOffers(); }
}
function removePhoto(url) {
  const marker = `/object/public/${BUCKET}/`;
  if (!url || !url.includes(marker)) return;
  sb.storage.from(BUCKET).remove([decodeURIComponent(url.split(marker)[1].split("?")[0])]).catch(() => {});
}

/* ---------- Fotos ---------- */
// Reduz a foto antes de enviar (rápido em internet fraca). Se não der, envia a original.
async function shrinkImage(file) {
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, 1400 / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bmp.width * scale);
    canvas.height = Math.round(bmp.height * scale);
    canvas.getContext("2d").drawImage(bmp, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((r) => canvas.toBlob(r, "image/jpeg", 0.82));
    return blob && blob.size < file.size ? new File([blob], "foto.jpg", { type: "image/jpeg" }) : file;
  } catch { return file; }
}
async function uploadPhoto(file) {
  if (!file || !file.size) return null;
  if (!file.type.startsWith("image/")) throw new Error("Escolha um arquivo de imagem.");
  if (file.size > 15 * 1024 * 1024) throw new Error("A foto é muito grande. Escolha uma de até 15 MB.");
  const ready = await shrinkImage(file);
  if (ready.size > 5 * 1024 * 1024) throw new Error("A foto deve ter no máximo 5 MB.");
  const ext = ({ "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif" })[ready.type] || "jpg";
  const path = `${user.id}/${crypto.randomUUID()}.${ext}`;
  const { error } = await sb.storage.from(BUCKET).upload(path, ready, { upsert: false, contentType: ready.type });
  if (error) throw error;
  return sb.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
}

/* ---------- Catálogo público ---------- */
function showSkeleton() {
  $("#fishGrid").innerHTML = '<article class="fish-card skeleton"><div class="fish-photo"></div><div class="fish-info"><i></i><i></i><i></i></div></article>'.repeat(3);
  $("#emptyState").classList.add("hidden");
  $("#resultsCount").textContent = "Carregando…";
}
async function loadOffers() {
  if (!offers.length) showSkeleton();
  const { data, error } = await sb.from("fish_listings")
    .select("id, fish_name, description, photo_url, price_per_kg, quantity_kg, status, pickup_location, created_at, profiles(display_name, phone)")
    .in("status", ["available", "order"]).order("created_at", { ascending: false });
  if (error) {
    console.error("loadOffers:", error);
    offersFailed = true;
    offers = [];
    render();
    return;
  }
  offersFailed = false;
  offers = (data || []).map((row) => ({
    id: row.id, fish: row.fish_name, seller: row.profiles?.display_name || "Pescador", phone: row.profiles?.phone || "",
    price: Number(row.price_per_kg), quantity: Number(row.quantity_kg) || 0, status: row.status,
    location: row.pickup_location || "A combinar", description: row.description || "", photo: row.photo_url || PLACEHOLDER_PHOTO,
    createdAt: new Date(row.created_at).getTime()
  }));
  render();
  openFromHash();
}
function openFromHash() {
  const hash = decodeURIComponent(location.hash || "");
  if (hash.startsWith("#oferta-")) { const id = hash.slice(8); if (offers.some((o) => o.id === id)) showDetails(id); }
}
function renderBoard() {
  const list = $("#boardList");
  if (offersFailed) { list.innerHTML = '<li class="board-empty">Ofertas indisponíveis no momento.</li>'; return; }
  if (!offers.length) { list.innerHTML = '<li class="board-empty">Ainda não há ofertas. Pescador, seja o primeiro a publicar.</li>'; return; }
  list.innerHTML = offers.slice(0, 4).map((o) => `<li><b>${escapeHTML(o.fish)}</b><span>${money(o.price)}/kg</span></li>`).join("");
}
function render() {
  renderBoard();
  const query = $("#searchInput").value.trim().toLocaleLowerCase("pt-BR");
  const availability = $("#availabilityFilter").value;
  const sort = $("#sortFilter").value;
  let list = offers.filter((o) => (o.fish + " " + o.seller + " " + o.location + " " + o.description).toLocaleLowerCase("pt-BR").includes(query));
  if (availability !== "all") list = list.filter((o) => o.status === availability);
  list.sort((a, b) => sort === "price-asc" ? a.price - b.price : sort === "price-desc" ? b.price - a.price : b.createdAt - a.createdAt);

  const empty = $("#emptyState");
  empty.classList.toggle("hidden", list.length > 0);
  $("#retryOffers").classList.toggle("hidden", !offersFailed);
  if (offersFailed) {
    $("#resultsCount").textContent = "Catálogo indisponível";
    $("#emptyTitle").textContent = "Não foi possível carregar as ofertas";
    $("#emptyText").textContent = "Confira sua internet. Se o problema continuar, o administrador precisa rodar o schema.sql no Supabase.";
  } else if (!offers.length) {
    $("#resultsCount").textContent = "Nenhuma oferta publicada";
    $("#emptyTitle").textContent = "Ainda não há peixe publicado";
    $("#emptyText").textContent = "Assim que um pescador publicar, a oferta aparece aqui.";
  } else {
    $("#resultsCount").textContent = `${list.length} ${list.length === 1 ? "oferta encontrada" : "ofertas encontradas"}`;
    $("#emptyTitle").textContent = "Nenhum peixe encontrado";
    $("#emptyText").textContent = "Tente mudar a busca ou os filtros.";
  }
  $("#fishGrid").innerHTML = list.map((o) => `
    <article class="fish-card" data-id="${escapeHTML(o.id)}" tabindex="0" role="button" aria-label="Ver ${escapeHTML(o.fish)}">
      <div class="fish-photo"><img src="${escapeHTML(o.photo)}" alt="${escapeHTML(o.fish)}" loading="lazy" width="400" height="300"><span class="status-pill ${o.status === "order" ? "order" : ""}">${o.status === "order" ? "Aceita encomenda" : "Disponível agora"}</span></div>
      <div class="fish-info"><h3>${escapeHTML(o.fish)}</h3><p class="fish-description">${escapeHTML(o.description || "Consulte o vendedor para mais informações.")}</p>
      <div class="price">${money(o.price)} <small>/ kg</small></div>
      <div class="seller-line">Vendido por <b>${escapeHTML(o.seller)}</b></div></div>
    </article>`).join("");
}
function showDetails(id) {
  const o = offers.find((item) => item.id === id);
  if (!o) return;
  const phone = normalizePhone(o.phone) || "";
  const waUrl = phone ? `https://wa.me/${phone}?text=${encodeURIComponent(`Olá! Vi sua oferta de ${o.fish} no Peixe na Gurijuba. Ainda está disponível?`)}` : "#";
  const link = `${location.origin}${location.pathname}#oferta-${encodeURIComponent(o.id)}`;
  $("#detailContent").innerHTML = `<img class="detail-photo" src="${escapeHTML(o.photo)}" alt="${escapeHTML(o.fish)}">
    <span class="badge ${o.status === "order" ? "warn" : ""}">${o.status === "order" ? "Aceita encomenda" : "Disponível agora"}</span>
    <h2 id="detailName">${escapeHTML(o.fish)}</h2>
    <div class="detail-price">${money(o.price)} <small>/ kg</small></div>
    <p class="detail-copy">${escapeHTML(o.description || "Sem descrição adicional.")}</p>
    <p class="detail-copy"><b>Vendedor:</b> ${escapeHTML(o.seller)}<br><b>Quantidade informada:</b> ${o.quantity ? escapeHTML(o.quantity) + " kg" : "Consulte o vendedor"}<br><b>Local:</b> ${escapeHTML(o.location)}</p>
    <div class="detail-contact">
      <a class="btn whatsapp-btn ${phone ? "" : "disabled-link"}" href="${waUrl}" ${phone ? 'target="_blank" rel="noopener"' : 'aria-disabled="true"'}>Conversar no WhatsApp</a>
      <button class="btn btn-outline" id="shareOffer" type="button">${navigator.share ? "Compartilhar" : "Copiar link"}</button>
    </div>
    <div class="qr-area"><div id="qrcode"></div><p><b>QR Code desta oferta</b><br>Escaneie para abrir esta oferta direto no catálogo.</p></div>`;
  openModal("detailModal");
  $("#shareOffer").addEventListener("click", async () => {
    try {
      if (navigator.share) await navigator.share({ title: `${o.fish} — Peixe na Gurijuba`, url: link });
      else { await navigator.clipboard.writeText(link); toast("Link copiado!", "ok"); }
    } catch (err) { if (err?.name !== "AbortError") toast("Não foi possível compartilhar neste aparelho.", "error"); }
  });
  if (window.QRCode) new QRCode($("#qrcode"), { text: link, width: 94, height: 94, colorDark: "#0e2a2d", colorLight: "#ffffff", correctLevel: QRCode.CorrectLevel.M });
}

/* ---------- Formulários ---------- */
function bindForms() {
  $("#loginForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const form = e.currentTarget, btn = $("button[type=submit]", form);
    showFormError(form, "");
    setBusy(btn, true, "Entrar no painel");
    const fd = new FormData(form);
    const email = String(fd.get("email") || "").trim();
    try {
      if (!email || !fd.get("password")) throw new Error("Preencha e-mail e senha.");
      const { data, error } = await sb.auth.signInWithPassword({ email, password: fd.get("password") });
      if (error) {
        if (/email not confirmed/i.test(error.message)) {
          showNotice(email, "Falta confirmar seu e-mail", `Sua conta existe, mas o e-mail ${email} ainda não foi confirmado. Abra a mensagem que enviamos e clique no link. Se preferir, peça um novo e-mail abaixo.`);
          return;
        }
        throw error;
      }
      user = data.user;
      form.reset();
      await routeLoggedIn();
      refreshHeader();
      if (isProfileComplete(profile)) toast("Você entrou. Bem-vindo ao painel!", "ok");
    } catch (err) { console.error(err); showFormError(form, friendlyError(err)); }
    finally { setBusy(btn, false, "Entrar no painel"); }
  });

  $("#signupForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const form = e.currentTarget, btn = $("button[type=submit]", form);
    showFormError(form, "");
    setBusy(btn, true, "Criar conta de pescador");
    const fd = new FormData(form);
    const email = String(fd.get("email") || "").trim();
    const seller = String(fd.get("seller") || "").trim();
    const location_ = String(fd.get("location") || "").trim();
    try {
      if (!seller) throw new Error("Informe seu nome ou o nome da banca.");
      const phone = normalizePhone(fd.get("phone"));
      if (!phone) throw new Error("Informe um WhatsApp válido com DDD. Exemplo: 91 99999-9999.");
      if (!email) throw new Error("Informe seu e-mail.");
      const password = String(fd.get("password") || "");
      if (password.length < 6) throw new Error("A senha precisa ter pelo menos 6 caracteres.");
      const draft = { seller, phone, location: location_ };
      localStorage.setItem("peixe-pending-profile", JSON.stringify(draft));
      const { data, error } = await sb.auth.signUp({
        email, password,
        options: { emailRedirectTo: location.href.split("#")[0].split("?")[0], data: { display_name: seller, phone, location: location_ } }
      });
      if (error) throw error;
      // O Supabase não devolve erro quando o e-mail já existe: devolve um usuário sem "identities".
      if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0)
        throw new Error("Este e-mail já tem cadastro. Use “Entrar” ou “Esqueci minha senha”.");
      if (data.session) {
        user = data.user;
        form.reset();
        await ensureProfile();
        refreshHeader();
        toast("Conta criada! Seu painel está pronto.", "ok");
        await routeLoggedIn();
      } else {
        form.reset();
        showNotice(email, "Conta criada. Falta confirmar o e-mail.", `Enviamos uma mensagem para ${email}. Clique no link dela para ativar a conta e depois volte aqui para entrar.`);
      }
    } catch (err) { console.error(err); localStorage.removeItem("peixe-pending-profile"); showFormError(form, friendlyError(err)); }
    finally { setBusy(btn, false, "Criar conta de pescador"); }
  });

  $$(".profile-form").forEach((form) => form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = $("button[type=submit]", form), label = btn.textContent;
    showFormError(form, "");
    setBusy(btn, true, label);
    try {
      const fd = new FormData(form);
      await saveProfile({ seller: fd.get("seller"), phone: fd.get("phone"), location: fd.get("location") });
      toast("Perfil salvo.", "ok");
      openDashboard();
    } catch (err) { console.error(err); showFormError(form, friendlyError(err)); }
    finally { setBusy(btn, false, label); }
  }));

  $("#listingForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const form = e.currentTarget, btn = $("button[type=submit]", form);
    showFormError(form, "");
    if (!user || !isProfileComplete(profile)) { toast("Entre novamente para acessar seu painel.", "error"); showAuth("login"); return; }
    setBusy(btn, true, "Publicar oferta");
    try {
      const fd = new FormData(form);
      const fish = String(fd.get("fish") || "").trim();
      const price = Number(fd.get("price"));
      const qRaw = String(fd.get("quantity") || "");
      if (!fish) throw new Error("Informe o nome do peixe.");
      if (!Number.isFinite(price) || price <= 0) throw new Error("Informe um preço por kg maior que zero.");
      const photoUrl = await uploadPhoto(fd.get("photo"));
      const { error } = await sb.from("fish_listings").insert({
        fisher_id: user.id, fish_name: fish, description: String(fd.get("description") || "").trim() || null,
        photo_url: photoUrl, price_per_kg: price, quantity_kg: qRaw === "" ? null : Math.max(0, Number(qRaw)),
        status: fd.get("status") === "order" ? "order" : "available", pickup_location: profile.location || "A combinar"
      });
      if (error) throw error;
      form.reset();
      $("#photoPreview").classList.add("hidden");
      toast("Oferta publicada para todos!", "ok");
      loadOffers();
      showTab("mine");
    } catch (err) { console.error(err); showFormError(form, friendlyError(err)); }
    finally { setBusy(btn, false, "Publicar oferta"); }
  });

  $("#photoInput").addEventListener("change", (e) => {
    const file = e.target.files[0], img = $("#photoPreview");
    if (file && file.type.startsWith("image/")) { img.src = URL.createObjectURL(file); img.classList.remove("hidden"); } else img.classList.add("hidden");
  });

  $("#recoveryForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const form = e.currentTarget, btn = $("button[type=submit]", form);
    showFormError(form, "");
    const fd = new FormData(form);
    try {
      if (String(fd.get("password")).length < 6) throw new Error("A senha precisa ter pelo menos 6 caracteres.");
      if (fd.get("password") !== fd.get("confirm")) throw new Error("As duas senhas não são iguais.");
      setBusy(btn, true, "Salvar nova senha");
      const { error } = await sb.auth.updateUser({ password: fd.get("password") });
      if (error) throw error;
      form.reset();
      toast("Senha alterada com sucesso.", "ok");
      const { data } = await sb.auth.getSession();
      user = data.session?.user || user;
      await routeLoggedIn();
    } catch (err) { console.error(err); showFormError(form, friendlyError(err)); }
    finally { setBusy(btn, false, "Salvar nova senha"); }
  });

  $("#forgotPassword").addEventListener("click", async () => {
    const email = $("#loginForm [name=email]").value.trim();
    if (!email) { showFormError($("#loginForm"), "Digite seu e-mail acima e clique de novo em “Esqueci minha senha”."); return; }
    const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: location.href.split("#")[0].split("?")[0] });
    if (error) showFormError($("#loginForm"), friendlyError(error));
    else { showFormError($("#loginForm"), ""); toast("Enviamos um link para redefinir a senha. Veja também o spam.", "ok"); }
  });

  $("#resendBtn").addEventListener("click", async () => {
    const btn = $("#resendBtn");
    if (!pendingEmail) return;
    btn.disabled = true;
    const { error } = await sb.auth.resend({ type: "signup", email: pendingEmail, options: { emailRedirectTo: location.href.split("#")[0].split("?")[0] } });
    if (error) { toast(friendlyError(error), "error"); btn.disabled = false; return; }
    toast("Novo e-mail enviado. Pode levar alguns minutos.", "ok");
    let left = 60;
    clearInterval(resendTimer);
    resendTimer = setInterval(() => {
      left -= 1;
      btn.textContent = left > 0 ? `Reenviar em ${left}s` : "Reenviar e-mail";
      if (left <= 0) { clearInterval(resendTimer); btn.disabled = false; }
    }, 1000);
  });
  $("#noticeLogin").addEventListener("click", () => { showAuth("login"); if (pendingEmail) $("#loginForm [name=email]").value = pendingEmail; });

  const logout = async () => {
    await sb.auth.signOut();
    user = null; profile = null; myOffers = [];
    localStorage.removeItem("peixe-pending-profile");
    refreshHeader();
    showAuth("login");
    toast("Você saiu da sua conta.");
  };
  $("#logoutBtn").addEventListener("click", logout);
  $("#profileLogout").addEventListener("click", logout);
  $("#myOffersList").addEventListener("click", handleMyOfferAction);
  $("#myOffersList").addEventListener("change", handleMyOfferAction);
}

function bindPage() {
  $("#searchInput").addEventListener("input", render);
  $("#availabilityFilter").addEventListener("change", render);
  $("#sortFilter").addEventListener("change", render);
  $("#retryOffers").addEventListener("click", loadOffers);
  $$(".js-panel-btn").forEach((b) => b.addEventListener("click", () => openSeller(b.dataset.mode)));
  $("#tabLogin").addEventListener("click", () => showAuth("login"));
  $("#tabSignup").addEventListener("click", () => showAuth("signup"));
  $$(".dashboard-tab").forEach((t) => t.addEventListener("click", () => showTab(t.dataset.tab)));
  $$("[data-close]").forEach((b) => b.addEventListener("click", closeModals));
  $$(".modal").forEach((m) => m.addEventListener("click", (e) => { if (e.target === m) closeModals(); }));
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") { closeModals(); setMenu(false); } });
  $("#menuBtn").addEventListener("click", () => setMenu($("#mobileMenu").classList.contains("hidden")));
  $$("#mobileMenu a").forEach((a) => a.addEventListener("click", () => setMenu(false)));
  window.addEventListener("hashchange", openFromHash);
  $("#fishGrid").addEventListener("click", (e) => { const c = e.target.closest(".fish-card"); if (c) showDetails(c.dataset.id); });
  $("#fishGrid").addEventListener("keydown", (e) => {
    const c = e.target.closest(".fish-card");
    if (c && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); showDetails(c.dataset.id); }
  });
  // Foto que não carrega vira a imagem padrão (sem loop).
  document.addEventListener("error", (e) => {
    const img = e.target;
    if (img.tagName === "IMG" && !img.dataset.fallback && !img.src.startsWith("data:")) { img.dataset.fallback = "1"; img.src = PLACEHOLDER_PHOTO; }
  }, true);
}

/* ---------- Início ---------- */
async function init() {
  bindPage();
  if (!window.supabase) {
    const banner = $("#fatalBanner");
    banner.textContent = "Não foi possível carregar o Supabase. Verifique sua internet e recarregue a página.";
    banner.classList.remove("hidden");
    $("#resultsCount").textContent = "Catálogo indisponível";
    offersFailed = true;
    render();
    return;
  }
  sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, { auth: { autoRefreshToken: true, persistSession: true, detectSessionInUrl: true } });
  bindForms();

  // Não faça chamadas ao Supabase direto dentro deste callback (pode travar); por isso o setTimeout.
  sb.auth.onAuthStateChange((event, session) => {
    user = session?.user || null;
    setTimeout(() => {
      if (event === "SIGNED_OUT") profile = null;
      refreshHeader();
      if (event === "PASSWORD_RECOVERY") { openModal("sellerModal"); showView("Recovery"); }
      else if (event === "SIGNED_IN" && cameFromEmail && !handledEmailReturn) {
        handledEmailReturn = true;
        openModal("sellerModal");
        toast("E-mail confirmado! Sua conta está ativa.", "ok");
        routeLoggedIn();
      }
    }, 0);
  });

  if (bootError) { openModal("sellerModal"); showAuth("login"); toast(/expired|invalid/i.test(bootError) ? "Esse link expirou ou já foi usado. Entre com sua senha ou peça um novo e-mail." : bootError.replace(/\+/g, " "), "error"); }
  else if (cameFromEmail || cameFromRecovery) {
    openModal("sellerModal"); showView("Loading");
    // Se o link não gerar sessão, não deixa a janela travada em "Carregando".
    setTimeout(() => { if (!$("#viewLoading").classList.contains("hidden") && !user) showAuth("login"); }, 7000);
  }

  try {
    const { data: { session } } = await sb.auth.getSession();
    user = session?.user || null;
    if (user) { try { await loadProfile(); } catch (e) { console.warn(e); } }
    refreshHeader();
  } catch (e) { console.error(e); }
  await loadOffers();
}
document.addEventListener("DOMContentLoaded", init);
