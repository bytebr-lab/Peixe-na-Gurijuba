// Peixe na Gurijuba — Supabase + área do pescador organizada
const SUPABASE_URL = "https://vuipmvwheqzhlbeoaaiq.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_eeZoJsS-9-4vUDQn8Y2VRg_AHS9z6Qh";
const supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: { autoRefreshToken: true, persistSession: true, detectSessionInUrl: true }
});
const BUCKET = "fish-photos";
const fallbackPhoto = "https://images.unsplash.com/photo-1535399831218-d5bd36d1a6b3?auto=format&fit=crop&w=900&q=80";
let offers = [];
let currentUser = null;
let currentProfile = null;

const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];
function money(value){ return Number(value).toLocaleString("pt-BR",{style:"currency",currency:"BRL"}); }
function escapeHTML(value=""){ return String(value).replace(/[&<>"']/g, c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c])); }
function toast(message){const el=$("#toast");el.textContent=message;el.classList.add("show");clearTimeout(toast.timer);toast.timer=setTimeout(()=>el.classList.remove("show"),3800);}
function setButtonBusy(button,busy,label){button.disabled=busy;button.textContent=busy?"Aguarde...":label;}
async function openSeller(){
  $("#sellerModal").classList.remove("hidden");
  if(currentUser){
    try{if(!currentProfile)await loadProfile();if(currentProfile)openDashboard();else showProfileSetup();}
    catch(error){console.error(error);showAuth("login");toast("Não consegui carregar seu perfil. Tente entrar novamente.");}
  } else showAuth("login");
}
function closeModals(){$$(".modal").forEach(m=>m.classList.add("hidden"));}
function showAuth(mode="login"){
  $("#sellerAccess").classList.remove("hidden");$("#profileSetup").classList.add("hidden");$("#sellerDashboard").classList.add("hidden");
  const login=mode==="login";$("#loginForm").classList.toggle("hidden",!login);$("#signupForm").classList.toggle("hidden",login);
  $("#tabLogin").classList.toggle("active",login);$("#tabSignup").classList.toggle("active",!login);
  $("#sellerTitle").textContent=login?"Acesse sua conta":"Cadastro de pescador";
}
function showProfileSetup(){$("#sellerAccess").classList.add("hidden");$("#sellerDashboard").classList.add("hidden");$("#profileSetup").classList.remove("hidden");}
function showDashboardTab(which){
  const isNew=which==="new";$("#newOfferPanel").classList.toggle("hidden",!isNew);$("#myOffersPanel").classList.toggle("hidden",isNew);
  $("#tabNewOffer").classList.toggle("active",isNew);$("#tabMyOffers").classList.toggle("active",!isNew);
  if(!isNew)loadMyOffers();
}
function openDashboard(){
  $("#sellerAccess").classList.add("hidden");$("#profileSetup").classList.add("hidden");$("#sellerDashboard").classList.remove("hidden");
  $("#dashboardGreeting").textContent=`Olá, ${currentProfile?.display_name||"pescador"}!`;
  showDashboardTab("new");
}
async function loadProfile(){
  if(!currentUser)return null;
  const {data,error}=await supabaseClient.from("profiles").select("id,display_name,phone,location,stall_name,role").eq("id",currentUser.id).maybeSingle();
  if(error)throw error;
  currentProfile=data;
  return data;
}
async function saveProfile(formData){
  const seller=String(formData.get("seller")||"").trim();
  const phone=String(formData.get("phone")||"").replace(/\D/g,"");
  const location=String(formData.get("location")||"").trim();
  if(!seller)throw new Error("Informe seu nome ou nome da banca.");
  if(phone.length<10)throw new Error("Informe um WhatsApp com DDD.");
  const normalizedPhone=phone.startsWith("55")?phone:"55"+phone;
  const {error}=await supabaseClient.from("profiles").upsert({id:currentUser.id,display_name:seller,phone:normalizedPhone,location,stall_name:location,role:"fisher"},{onConflict:"id"});
  if(error)throw error;
  currentProfile={id:currentUser.id,display_name:seller,phone:normalizedPhone,location,stall_name:location,role:"fisher"};
}
async function loadOffers(){
  const {data,error}=await supabaseClient.from("fish_listings")
    .select("id, fish_name, description, photo_url, price_per_kg, quantity_kg, status, pickup_location, created_at, profiles(display_name, phone)")
    .in("status",["available","order"]).order("created_at",{ascending:false});
  if(error){console.error("loadOffers:",error);$("#resultsCount").textContent="Catálogo indisponível";toast("Não foi possível carregar as ofertas. Confira as tabelas e políticas do Supabase.");offers=[];render();return;}
  offers=(data||[]).map(row=>({id:row.id,fish:row.fish_name,seller:row.profiles?.display_name||"Pescador",phone:row.profiles?.phone||"",price:Number(row.price_per_kg),quantity:Number(row.quantity_kg)||0,status:row.status,location:row.pickup_location||"A combinar",description:row.description||"",photo:row.photo_url||fallbackPhoto,createdAt:new Date(row.created_at).getTime()}));
  render();
  const hash=decodeURIComponent(location.hash||"");
  if(hash.startsWith("#oferta-")){const id=hash.slice(8);if(offers.some(o=>o.id===id))showDetails(id);}
}
function render(){
  const query=$("#searchInput").value.trim().toLocaleLowerCase("pt-BR");
  const availability=$("#availabilityFilter").value;const sort=$("#sortFilter").value;
  let filtered=offers.filter(o=>(o.fish+" "+o.seller+" "+(o.location||"")).toLocaleLowerCase("pt-BR").includes(query));
  if(availability==="available")filtered=filtered.filter(o=>o.status==="available");
  if(availability==="order")filtered=filtered.filter(o=>o.status==="order");
  filtered.sort((a,b)=>sort==="price-asc"?a.price-b.price:sort==="price-desc"?b.price-a.price:(b.createdAt||0)-(a.createdAt||0));
  $("#resultsCount").textContent=`${filtered.length} ${filtered.length===1?"oferta encontrada":"ofertas encontradas"}`;
  $("#emptyState").classList.toggle("hidden",filtered.length>0);
  $("#fishGrid").innerHTML=filtered.map(o=>`
    <article class="fish-card" data-id="${escapeHTML(o.id)}" tabindex="0" role="button" aria-label="Ver ${escapeHTML(o.fish)}">
      <div class="fish-photo"><img src="${escapeHTML(o.photo||fallbackPhoto)}" alt="${escapeHTML(o.fish)}" onerror="this.src='${fallbackPhoto}'"><span class="status-pill ${o.status==="order"?"order":""}">${o.status==="order"?"Aceita encomenda":"Disponível agora"}</span></div>
      <div class="fish-info"><h3>${escapeHTML(o.fish)}</h3><p class="fish-description">${escapeHTML(o.description||"Consulte o vendedor para mais informações.")}</p>
      <div class="fish-meta"><div class="price">${money(o.price)} <small>/ kg</small></div><span class="card-arrow">↗</span></div>
      <div class="seller-line">Vendido por <b>${escapeHTML(o.seller)}</b></div></div>
    </article>`).join("");
  $$(".fish-card").forEach(card=>{card.addEventListener("click",()=>showDetails(card.dataset.id));card.addEventListener("keydown",e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();showDetails(card.dataset.id);}});});
}
function showDetails(id){
  const o=offers.find(item=>item.id===id);if(!o)return;
  const phone=(o.phone||"").replace(/\D/g,"");const waMessage=encodeURIComponent(`Olá! Vi sua oferta de ${o.fish} no Peixe na Gurijuba. Ainda está disponível?`);
  const waUrl=phone?`https://wa.me/${phone}?text=${waMessage}`:"#";
  const profileUrl=`${location.origin}${location.pathname}#oferta-${encodeURIComponent(o.id)}`;
  $("#detailContent").innerHTML=`<img class="detail-photo" src="${escapeHTML(o.photo||fallbackPhoto)}" alt="${escapeHTML(o.fish)}"><span class="eyebrow">${o.status==="order"?"ACEITA ENCOMENDA":"DISPONÍVEL AGORA"}</span><h2 id="detailName">${escapeHTML(o.fish)}</h2><div class="detail-price">${money(o.price)} <small style="font:500 12px 'DM Sans';color:#718388">/ kg</small></div><p class="detail-copy">${escapeHTML(o.description||"Sem descrição adicional.")}</p><p class="detail-copy"><b>Vendedor:</b> ${escapeHTML(o.seller)}<br><b>Quantidade informada:</b> ${o.quantity?escapeHTML(o.quantity)+" kg":"Consulte o vendedor"}<br><b>Local:</b> ${escapeHTML(o.location||"A combinar")}</p><div class="detail-contact"><a class="btn whatsapp-btn ${phone?"":"disabled-link"}" href="${waUrl}" ${phone?'target="_blank" rel="noopener"':'aria-disabled="true"'}>Conversar no WhatsApp ↗</a><button class="btn btn-outline" id="copyOffer">Copiar link</button></div><div class="qr-area"><div id="qrcode"></div><p><b>QR Code desta oferta</b><br>Escaneie para abrir esta oferta diretamente no catálogo.</p></div>`;
  $("#detailModal").classList.remove("hidden");
  $("#copyOffer").addEventListener("click",async()=>{try{await navigator.clipboard.writeText(profileUrl);toast("Link copiado!");}catch{toast("Não foi possível copiar o link neste navegador.");}});
  const qrTarget=$("#qrcode");if(window.QRCode)new QRCode(qrTarget,{text:profileUrl,width:94,height:94,colorDark:"#17343a",colorLight:"#ffffff",correctLevel:QRCode.CorrectLevel.M});
}
async function uploadPhoto(file,userId){
  if(!file||!file.size)return null;
  if(!file.type.startsWith("image/"))throw new Error("Selecione um arquivo de imagem.");
  if(file.size>5*1024*1024)throw new Error("A foto deve ter no máximo 5 MB.");
  const ext=(file.name.split(".").pop()||"jpg").toLowerCase().replace(/[^a-z0-9]/g,"");
  const path=`${userId}/${crypto.randomUUID()}.${ext}`;
  const {error}=await supabaseClient.storage.from(BUCKET).upload(path,file,{upsert:false,contentType:file.type});
  if(error)throw error;
  return supabaseClient.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
}
async function loadMyOffers(){
  const target=$("#myOffersList");target.innerHTML="<p class='form-hint'>Carregando suas ofertas...</p>";
  const {data,error}=await supabaseClient.from("fish_listings").select("id,fish_name,price_per_kg,quantity_kg,status,created_at").eq("fisher_id",currentUser.id).order("created_at",{ascending:false});
  if(error){target.innerHTML="<p class='form-hint'>Não foi possível carregar suas ofertas.</p>";console.error(error);return;}
  if(!data?.length){target.innerHTML="<p class='form-hint'>Você ainda não publicou nenhuma oferta. Use a aba ‘Nova oferta’ para começar.</p>";return;}
  target.innerHTML=data.map(o=>`<article class="my-offer"><div><b>${escapeHTML(o.fish_name)}</b><small>${money(o.price_per_kg)} / kg · ${Number(o.quantity_kg)||0} kg</small><span class="my-offer-status">${o.status==="hidden"?"Oculta":o.status==="sold_out"?"Esgotada":o.status==="order"?"Aceita encomenda":"Disponível"}</span></div>${o.status==="hidden"?`<button class="btn btn-outline btn-small" data-restore="${o.id}">Reativar</button>`:`<button class="btn btn-outline btn-small" data-hide="${o.id}">Ocultar</button>`}</article>`).join("");
  $$('[data-hide]').forEach(btn=>btn.addEventListener("click",()=>changeListingStatus(btn.dataset.hide,"hidden")));
  $$('[data-restore]').forEach(btn=>btn.addEventListener("click",()=>changeListingStatus(btn.dataset.restore,"available")));
}
async function changeListingStatus(id,status){
  const {error}=await supabaseClient.from("fish_listings").update({status}).eq("id",id).eq("fisher_id",currentUser.id);
  if(error){toast(error.message);return;}toast(status==="hidden"?"Oferta ocultada do catálogo.":"Oferta reativada!");await loadMyOffers();await loadOffers();
}
async function finishLogin(user){
  currentUser=user;
  try{
    const profile=await loadProfile();
    if(profile){openDashboard();toast("Acesso realizado! Bem-vindo ao painel.");return;}
    const pending=localStorage.getItem("peixe-pending-profile");
    if(pending){const p=JSON.parse(pending);$("#profileForm").elements.seller.value=p.seller||"";$("#profileForm").elements.phone.value=p.phone||"";$("#profileForm").elements.location.value=p.location||"";}
    showProfileSetup();
  }catch(error){console.error(error);toast("Não consegui consultar seu perfil. Confira as políticas do Supabase.");}
}

// Navegação e modais
$("#searchInput").addEventListener("input",render);$("#availabilityFilter").addEventListener("change",render);$("#sortFilter").addEventListener("change",render);
["openLogin","heroSeller","bannerSeller"].forEach(id=>$("#"+id).addEventListener("click",openSeller));
$("#tabLogin").addEventListener("click",()=>showAuth("login"));$("#tabSignup").addEventListener("click",()=>showAuth("signup"));
$("#tabNewOffer").addEventListener("click",()=>showDashboardTab("new"));$("#tabMyOffers").addEventListener("click",()=>showDashboardTab("mine"));
$$("[data-close]").forEach(btn=>btn.addEventListener("click",closeModals));
$$(".modal").forEach(modal=>modal.addEventListener("click",e=>{if(e.target===modal)closeModals();}));
document.addEventListener("keydown",e=>{if(e.key==="Escape")closeModals();});
$("#menuBtn").addEventListener("click",()=>$("#catalogo").scrollIntoView({behavior:"smooth"}));

// Login: somente e-mail e senha — não exige dados de anúncio.
$("#loginForm").addEventListener("submit",async e=>{
  e.preventDefault();const btn=e.currentTarget.querySelector("button[type=submit]");setButtonBusy(btn,true,"Entrar no painel");
  try{const fd=new FormData(e.currentTarget);const {data,error}=await supabaseClient.auth.signInWithPassword({email:fd.get("email").trim(),password:fd.get("password")});if(error)throw error;await finishLogin(data.user);}
  catch(error){console.error(error);toast(error.message||"Não foi possível entrar.");}finally{setButtonBusy(btn,false,"Entrar no painel");}
});

// Cadastro: cria apenas a conta e o perfil. A oferta é publicada depois, no painel.
$("#signupForm").addEventListener("submit",async e=>{
  e.preventDefault();const btn=e.currentTarget.querySelector("button[type=submit]");setButtonBusy(btn,true,"Criar conta de pescador");
  try{
    const fd=new FormData(e.currentTarget);const profile={seller:fd.get("seller").trim(),phone:fd.get("phone").trim(),location:fd.get("location").trim()};
    if(profile.phone.replace(/\D/g,"").length<10)throw new Error("Informe um WhatsApp com DDD.");
    localStorage.setItem("peixe-pending-profile",JSON.stringify(profile));
    const {data,error}=await supabaseClient.auth.signUp({email:fd.get("email").trim(),password:fd.get("password"),options:{emailRedirectTo:location.href.split("#")[0]}});if(error)throw error;
    if(data.session){currentUser=data.user;const profileData=new FormData();profileData.set("seller",profile.seller);profileData.set("phone",profile.phone);profileData.set("location",profile.location);await saveProfile(profileData);localStorage.removeItem("peixe-pending-profile");openDashboard();toast("Conta criada! Seu painel está pronto.");}
    else{showAuth("login");toast("Conta criada! Confirme seu e-mail e depois entre para concluir seu perfil.");}
  }catch(error){console.error(error);toast(error.message||"Não foi possível criar a conta.");}finally{setButtonBusy(btn,false,"Criar conta de pescador");}
});

$("#profileForm").addEventListener("submit",async e=>{
  e.preventDefault();const btn=e.currentTarget.querySelector("button[type=submit]");setButtonBusy(btn,true,"Salvar perfil e continuar");
  try{await saveProfile(new FormData(e.currentTarget));localStorage.removeItem("peixe-pending-profile");openDashboard();toast("Perfil salvo! Agora você pode publicar seu pescado.");}
  catch(error){console.error(error);toast(error.message||"Não foi possível salvar o perfil.");}finally{setButtonBusy(btn,false,"Salvar perfil e continuar");}
});

$("#listingForm").addEventListener("submit",async e=>{
  e.preventDefault();if(!currentUser||!currentProfile){toast("Entre novamente para acessar seu painel.");showAuth("login");return;}
  const btn=e.currentTarget.querySelector("button[type=submit]");setButtonBusy(btn,true,"Publicar oferta");
  try{
    const fd=new FormData(e.currentTarget);const fish=String(fd.get("fish")||"").trim();const price=Number(fd.get("price"));const quantity=Number(fd.get("quantity"))||0;
    if(!fish||!Number.isFinite(price)||price<=0)throw new Error("Informe o peixe e um preço válido.");
    const photoUrl=await uploadPhoto(fd.get("photo"),currentUser.id);
    const {error}=await supabaseClient.from("fish_listings").insert({fisher_id:currentUser.id,fish_name:fish,description:String(fd.get("description")||"").trim(),photo_url:photoUrl,price_per_kg:price,quantity_kg:quantity,status:fd.get("status"),pickup_location:currentProfile.location||currentProfile.stall_name||"A combinar"});
    if(error)throw error;e.currentTarget.reset();toast("Oferta publicada para todos! 🐟");await loadOffers();showDashboardTab("mine");
  }catch(error){console.error(error);toast(error.message||"Não foi possível publicar sua oferta.");}finally{setButtonBusy(btn,false,"Publicar oferta");}
});

$("#forgotPassword").addEventListener("click",async()=>{
  const email=$("#loginForm [name=email]").value.trim();if(!email){toast("Digite seu e-mail primeiro.");return;}
  const {error}=await supabaseClient.auth.resetPasswordForEmail(email,{redirectTo:location.href.split("#")[0]});if(error)toast(error.message);else toast("Enviamos um link para redefinir sua senha.");
});
$("#logoutBtn").addEventListener("click",async()=>{await supabaseClient.auth.signOut();currentUser=null;currentProfile=null;showAuth("login");toast("Você saiu da sua conta.");});

(async()=>{
  try{const {data:{session}}=await supabaseClient.auth.getSession();currentUser=session?.user||null;if(currentUser){try{await loadProfile();}catch(e){console.warn(e);}}await loadOffers();}
  catch(error){console.error(error);toast("Falha ao iniciar o site. Verifique sua conexão com o Supabase.");}
})();
