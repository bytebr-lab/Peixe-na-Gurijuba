// Peixe na Gurijuba — integração Supabase
const SUPABASE_URL = "https://vuipmvwheqzhlbeoaaiq.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_eeZoJsS-9-4vUDQn8Y2VRg_AHS9z6Qh";
const supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: { autoRefreshToken: true, persistSession: true, detectSessionInUrl: true }
});
const BUCKET = "fish-photos";
const fallbackPhoto = "https://images.unsplash.com/photo-1535399831218-d5bd36d1a6b3?auto=format&fit=crop&w=900&q=80";
let offers = [];
let currentUser = null;

function money(value){ return Number(value).toLocaleString("pt-BR",{style:"currency",currency:"BRL"}); }
function escapeHTML(value=""){ return String(value).replace(/[&<>"']/g, c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c])); }
function toast(message){const el=document.getElementById("toast");el.textContent=message;el.classList.add("show");setTimeout(()=>el.classList.remove("show"),3200);}
function setBusy(busy){const button=document.querySelector('#fishForm button[type="submit"]');button.disabled=busy;button.textContent=busy?"Aguarde...":"Entrar e publicar oferta";}

async function loadOffers(){
  const {data,error}=await supabaseClient.from("fish_listings")
    .select("id, fish_name, description, photo_url, price_per_kg, quantity_kg, status, pickup_location, created_at, profiles(display_name, phone)")
    .in("status",["available","order"]).order("created_at",{ascending:false});
  if(error){console.error(error);toast("Não foi possível carregar o catálogo. Confira se o SQL foi executado no Supabase.");offers=[];render();return;}
  offers=(data||[]).map(row=>({id:row.id,fish:row.fish_name,seller:row.profiles?.display_name||"Pescador",phone:row.profiles?.phone||"",price:Number(row.price_per_kg),quantity:Number(row.quantity_kg)||0,status:row.status,location:row.pickup_location||"A combinar",description:row.description||"",photo:row.photo_url||fallbackPhoto,createdAt:new Date(row.created_at).getTime()}));
  render();
  const hash=decodeURIComponent(location.hash||"");
  if(hash.startsWith("#oferta-")){const id=hash.slice(8);if(offers.some(o=>o.id===id))showDetails(id);}
}
function render(){
  const query=document.getElementById("searchInput").value.trim().toLocaleLowerCase("pt-BR");
  const availability=document.getElementById("availabilityFilter").value;
  const sort=document.getElementById("sortFilter").value;
  let filtered=offers.filter(o=>(o.fish+" "+o.seller+" "+(o.location||"")).toLocaleLowerCase("pt-BR").includes(query));
  if(availability==="available")filtered=filtered.filter(o=>o.status==="available");
  if(availability==="order")filtered=filtered.filter(o=>o.status==="order");
  filtered.sort((a,b)=>sort==="price-asc"?a.price-b.price:sort==="price-desc"?b.price-a.price:(b.createdAt||0)-(a.createdAt||0));
  document.getElementById("resultsCount").textContent=`${filtered.length} ${filtered.length===1?"oferta encontrada":"ofertas encontradas"}`;
  document.getElementById("emptyState").classList.toggle("hidden",filtered.length>0);
  document.getElementById("fishGrid").innerHTML=filtered.map(o=>`
    <article class="fish-card" data-id="${escapeHTML(o.id)}" tabindex="0" role="button" aria-label="Ver ${escapeHTML(o.fish)}">
      <div class="fish-photo"><img src="${escapeHTML(o.photo||fallbackPhoto)}" alt="${escapeHTML(o.fish)}" onerror="this.src='${fallbackPhoto}'"><span class="status-pill ${o.status==="order"?"order":""}">${o.status==="order"?"Aceita encomenda":"Disponível agora"}</span></div>
      <div class="fish-info"><h3>${escapeHTML(o.fish)}</h3><p class="fish-description">${escapeHTML(o.description||"Consulte o vendedor para mais informações.")}</p>
      <div class="fish-meta"><div class="price">${money(o.price)} <small>/ kg</small></div><span class="card-arrow">↗</span></div>
      <div class="seller-line">Vendido por <b>${escapeHTML(o.seller)}</b></div></div>
    </article>`).join("");
  document.querySelectorAll(".fish-card").forEach(card=>{card.addEventListener("click",()=>showDetails(card.dataset.id));card.addEventListener("keydown",e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();showDetails(card.dataset.id);}});});
}
function openSeller(){document.getElementById("sellerModal").classList.remove("hidden");}
function closeModals(){document.querySelectorAll(".modal").forEach(m=>m.classList.add("hidden"));}
function showDetails(id){
  const o=offers.find(item=>item.id===id);if(!o)return;
  const phone=(o.phone||"").replace(/\D/g,"");
  const waMessage=encodeURIComponent(`Olá! Vi sua oferta de ${o.fish} no Peixe na Gurijuba. Ainda está disponível?`);
  const waUrl=`https://wa.me/${phone}?text=${waMessage}`;
  const profileUrl=`${location.origin}${location.pathname}#oferta-${encodeURIComponent(o.id)}`;
  document.getElementById("detailContent").innerHTML=`
    <img class="detail-photo" src="${escapeHTML(o.photo||fallbackPhoto)}" alt="${escapeHTML(o.fish)}">
    <span class="eyebrow">${o.status==="order"?"ACEITA ENCOMENDA":"DISPONÍVEL AGORA"}</span><h2 id="detailName">${escapeHTML(o.fish)}</h2>
    <div class="detail-price">${money(o.price)} <small style="font:500 12px 'DM Sans';color:#718388">/ kg</small></div>
    <p class="detail-copy">${escapeHTML(o.description||"Sem descrição adicional.")}</p>
    <p class="detail-copy"><b>Vendedor:</b> ${escapeHTML(o.seller)}<br><b>Quantidade informada:</b> ${o.quantity?escapeHTML(o.quantity)+" kg":"Consulte o vendedor"}<br><b>Local:</b> ${escapeHTML(o.location||"A combinar")}</p>
    <div class="detail-contact"><a class="btn whatsapp-btn" href="${waUrl}" target="_blank" rel="noopener">Conversar no WhatsApp ↗</a><button class="btn btn-outline" id="copyOffer">Copiar link</button></div>
    <div class="qr-area"><div id="qrcode"></div><p><b>QR Code desta oferta</b><br>Escaneie para abrir esta oferta diretamente no catálogo.</p></div>`;
  document.getElementById("detailModal").classList.remove("hidden");
  document.getElementById("copyOffer").addEventListener("click",async()=>{try{await navigator.clipboard.writeText(profileUrl);toast("Link copiado!");}catch{toast("Não foi possível copiar o link neste navegador.");}});
  const qrTarget=document.getElementById("qrcode");if(window.QRCode)new QRCode(qrTarget,{text:profileUrl,width:94,height:94,colorDark:"#17343a",colorLight:"#ffffff",correctLevel:QRCode.CorrectLevel.M});
}
async function uploadPhoto(file,userId){
  if(!file||!file.size)return null;
  if(!file.type.startsWith("image/"))throw new Error("Selecione um arquivo de imagem.");
  if(file.size>5*1024*1024)throw new Error("A foto deve ter no máximo 5 MB.");
  const ext=(file.name.split(".").pop()||"jpg").toLowerCase().replace(/[^a-z0-9]/g,"");
  const path=`${userId}/${crypto.randomUUID()}.${ext}`;
  const {error}=await supabaseClient.storage.from(BUCKET).upload(path,file,{upsert:false,contentType:file.type});
  if(error)throw error;
  const {data}=supabaseClient.storage.from(BUCKET).getPublicUrl(path);
  return data.publicUrl;
}
async function publishListing(formData,user){
  const seller=formData.get("seller").trim();const phone=formData.get("phone").replace(/\D/g,"");
  if(phone.length<10)throw new Error("Informe um WhatsApp com DDD.");
  const normalizedPhone=phone.startsWith("55")?phone:"55"+phone;
  const {error:profileError}=await supabaseClient.from("profiles").upsert({id:user.id,display_name:seller,phone:normalizedPhone,location:formData.get("location").trim(),stall_name:formData.get("location").trim(),role:"fisher"},{onConflict:"id"});
  if(profileError)throw profileError;
  const file=formData.get("photo");const photoUrl=await uploadPhoto(file,user.id);
  const {error}=await supabaseClient.from("fish_listings").insert({fisher_id:user.id,fish_name:formData.get("fish").trim(),description:formData.get("description").trim(),photo_url:photoUrl,price_per_kg:Number(formData.get("price")),quantity_kg:Number(formData.get("quantity"))||0,status:formData.get("status"),pickup_location:formData.get("location").trim()});
  if(error)throw error;
  sessionStorage.removeItem("peixe-pending-listing");
  await loadOffers();closeModals();document.getElementById("fishForm").reset();toast("Oferta publicada para todos! 🐟");document.getElementById("catalogo").scrollIntoView({behavior:"smooth"});
}
async function restorePendingListing(user){
  const pending=sessionStorage.getItem("peixe-pending-listing");if(!pending||!user)return;
  try{const data=JSON.parse(pending);const fd=new FormData();Object.entries(data).forEach(([k,v])=>fd.set(k,v));await publishListing(fd,user);}catch(e){console.error(e);toast("Conta confirmada. Entre novamente e publique sua oferta.");}
}

document.getElementById("searchInput").addEventListener("input",render);
document.getElementById("availabilityFilter").addEventListener("change",render);
document.getElementById("sortFilter").addEventListener("change",render);
["openLogin","heroSeller","bannerSeller"].forEach(id=>document.getElementById(id).addEventListener("click",openSeller));
document.querySelectorAll("[data-close]").forEach(btn=>btn.addEventListener("click",closeModals));
document.querySelectorAll(".modal").forEach(modal=>modal.addEventListener("click",e=>{if(e.target===modal)closeModals();}));
document.addEventListener("keydown",e=>{if(e.key==="Escape")closeModals();});
document.getElementById("menuBtn").addEventListener("click",()=>document.getElementById("catalogo").scrollIntoView({behavior:"smooth"}));
document.getElementById("fishForm").addEventListener("submit",async e=>{
  e.preventDefault();setBusy(true);
  try{
    const fd=new FormData(e.currentTarget);const email=fd.get("email").trim();const password=fd.get("password");
    let {data:{session}}=await supabaseClient.auth.getSession();let user=session?.user||null;
    if(!user){
      if(fd.get("authAction")==="signup"){
        const {data,error}=await supabaseClient.auth.signUp({email,password,options:{emailRedirectTo:location.href.split("#")[0]}});if(error)throw error;user=data.user;session=data.session;
        if(!session){const pending={};["seller","phone","fish","price","quantity","status","description","location"].forEach(k=>pending[k]=fd.get(k));sessionStorage.setItem("peixe-pending-listing",JSON.stringify(pending));toast("Conta criada! Confirme o e-mail enviado e depois entre para concluir a publicação.");return;}
      }else{const {data,error}=await supabaseClient.auth.signInWithPassword({email,password});if(error)throw error;user=data.user;}
    }
    if(!user)throw new Error("Não foi possível identificar sua conta.");
    await publishListing(fd,user);
  }catch(error){console.error(error);toast(error.message||"Ocorreu um erro ao integrar com o Supabase.");}
  finally{setBusy(false);}
});
(async()=>{const {data:{session}}=await supabaseClient.auth.getSession();currentUser=session?.user||null;await loadOffers();if(currentUser)await restorePendingListing(currentUser);supabaseClient.auth.onAuthStateChange((_event,session)=>{currentUser=session?.user||null;});})();
