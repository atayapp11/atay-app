const $root = document.getElementById('root');
const S = { token: sessionStorage.getItem('atay_admin') || '', tab: 'overview', data: null, q: '', callStatus: '', conv: null, convVia: '', verifyData: null, contestWeek: '' };

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (iso) => iso ? new Date(iso).toLocaleString('tr-TR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '-';

async function api(method, path, body) {
  const res = await fetch(path, { method, headers: { 'Content-Type': 'application/json', ...(S.token ? { Authorization: `Bearer ${S.token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  let j = {}; try { j = await res.json(); } catch {}
  if (!res.ok) { const e = new Error(j.error || 'http'); e.status = res.status; throw e; }
  return j;
}

function toast(msg) {
  const el = document.createElement('div');
  el.className = 'toast'; el.textContent = msg;
  Object.assign(el.style, { position: 'fixed', bottom: '18px', left: '50%', transform: 'translateX(-50%)', background: '#2A1F19', color: '#FBF6EF', padding: '10px 16px', borderRadius: '999px', fontSize: '13.5px', zIndex: 50 });
  document.body.appendChild(el); setTimeout(() => el.remove(), 2500);
}

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]');
  if (!el) return;
  e.preventDefault();
  const fn = actions[el.dataset.act];
  if (fn) fn(el);
});
document.addEventListener('submit', (e) => {
  const f = e.target.closest('[data-form]');
  if (!f) return;
  e.preventDefault();
  const fn = actions['form:' + f.dataset.form];
  if (fn) fn(f);
});

const actions = {};

function login() {
  $root.innerHTML = `
    <div class="card stack" style="max-width:380px;margin:60px auto">
      <h1>Atay · Yönetim</h1>
      <p class="mini">Bu sayfa yalnızca yönetici içindir.</p>
      <form class="stack" data-form="login">
        <div class="field"><label>Kullanıcı adı</label><input name="user" autocomplete="username" required /></div>
        <div class="field"><label>Şifre</label><input name="password" type="password" autocomplete="current-password" required /></div>
        <button class="btn" type="submit">Giriş yap</button>
      </form>
    </div>`;
}
actions['form:login'] = async (f) => {
  try {
    const r = await api('POST', '/api/admin/login', { user: f.user.value, password: f.password.value });
    S.token = r.token; sessionStorage.setItem('atay_admin', r.token); render();
  } catch (e) {
    toast(e.message === 'admin_disabled' ? 'Panel kapalı: ADMIN_PASSWORD ayarlanmamış.' : 'Giriş başarısız.');
  }
};
actions.logout = async () => { try { await api('POST', '/api/admin/logout'); } catch {} S.token = ''; sessionStorage.removeItem('atay_admin'); login(); };
actions.openVerify = async (el) => {
  try {
    const r = await api('GET', `/api/admin/users/${encodeURIComponent(el.dataset.id)}/verify`);
    S.verifyData = r.verify;
    render();
  } catch (e) { toast('Açılamadı: ' + e.message); }
};
actions.contestWeek = (el) => { S.contestWeek = el.dataset.week; render(); };
actions.toggleEarnings = async (el) => {
  const on = el.dataset.on === '1';
  const yes = window.confirm(on
    ? 'Kazanç programı açılsın mı? Kullanıcılar Kazançlarım ekranını görmeye başlar ve haftalık ödül işler.'
    : 'Kazanç programı kapatılsın mı? Kazançlarım ekranı görünmez olur ve ödül işlemez.');
  if (!yes) return;
  try {
    await api('POST', '/api/admin/earnings', { enabled: on });
    toast(on ? 'Kazanç programı açıldı.' : 'Kazanç programı kapatıldı.');
    render();
  } catch (e) { toast('Değiştirilemedi: ' + e.message); }
};
actions.payPrize = async (el) => {
  const week = el.dataset.week, rank = Number(el.dataset.rank);
  const okPay = window.confirm(`${week} haftası · ${rank}. sıra ödülü ödendi olarak işaretlensin mi? Bu işaret geri alınamaz.`);
  if (!okPay) return;
  try {
    await api('POST', '/api/admin/contest/prize', { week, rank });
    toast('Ödendi olarak işaretlendi.');
    render();
  } catch (e) {
    toast(e.message === 'already_paid' ? 'Bu ödül zaten işaretlenmiş.' : 'İşaretlenemedi: ' + e.message);
  }
};
actions.closeVerify = () => { S.verifyData = null; render(); };
actions.verifyOk = async () => {
  if (!S.verifyData) return;
  try {
    await api('POST', `/api/admin/users/${S.verifyData.id}/selfie`, { status: 'approved' });
    S.verifyData = null; toast('Onaylandı.'); render();
  } catch (e) { toast('Onaylanamadı: ' + e.message); }
};
actions.verifyNo = async () => {
  if (!S.verifyData) return;
  const reason = (document.querySelector('[data-verify-reason]')?.value || '').trim();
  if (!reason) return toast('Reddetmek için kısa bir sebep yaz.');
  try {
    await api('POST', `/api/admin/users/${S.verifyData.id}/selfie`, { status: 'rejected', reason });
    S.verifyData = null; toast('Reddedildi.'); render();
  } catch (e) { toast('Reddedilemedi: ' + e.message); }
};
actions.tab = (el) => { S.tab = el.dataset.tab; render(); };
actions.openConv = (el) => { S.conv = el.dataset.id; S.convVia = el.dataset.via || 'chats'; render(); };
actions.closeConv = () => { S.conv = null; S.convVia = ''; render(); };
actions.refresh = () => render(true);
actions.addInterestAdmin = async () => {
  const label = prompt('Listeye eklenecek ilgi alanı:');
  if (!label) return;
  try { await api('POST', '/api/admin/interests', { label }); toast('Eklendi.'); render(true); }
  catch (e) { toast('Eklenemedi: ' + e.message); }
};
actions.toggleInterestAdmin = async (el) => {
  try { await api('POST', `/api/admin/interests/${el.dataset.id}`, { active: el.dataset.active !== '1' }); render(true); }
  catch (e) { toast('Değişmedi: ' + e.message); }
};
actions.removeInterestAdmin = async (el) => {
  if (!confirm('Bu ilgi alanı listeden tamamen silinsin mi?')) return;
  try { await api('POST', `/api/admin/interests/${el.dataset.id}`, { remove: true }); toast('Silindi.'); render(true); }
  catch (e) { toast('Silinemedi: ' + e.message); }
};
actions.promoteCustom = async (el) => {
  try { await api('POST', `/api/admin/interests/custom/${el.dataset.id}`, { action: 'promote' }); toast('Listeye eklendi.'); render(true); }
  catch (e) { toast('Eklenemedi: ' + e.message); }
};
actions.removeCustom = async (el) => {
  if (!confirm('Bu ilgi alanı tüm profillerden silinsin mi?')) return;
  try { await api('POST', `/api/admin/interests/custom/${el.dataset.id}`, { action: 'delete' }); toast('Temizlendi.'); render(true); }
  catch (e) { toast('Silinemedi: ' + e.message); }
};
actions.ban = async (el) => {
  const reason = prompt('Yasaklama gerekçesi:', 'Topluluk kuralları') || 'Topluluk kuralları';
  try { await api('POST', `/api/admin/users/${el.dataset.id}/ban`, { ban: true, reason }); toast('Kullanıcı yasaklandı.'); render(true); }
  catch (e) { toast('Hata: ' + e.message); }
};
actions.grant = async () => {
  const phone = document.querySelector('#grant-phone')?.value.trim();
  const amount = Number(document.querySelector('#grant-amount')?.value);
  const reason = document.querySelector('#grant-reason')?.value.trim();
  if (!phone || !amount || !reason) return toast('Telefon, miktar ve gerekçe gerekli.');
  try {
    const r = await api('POST', '/api/admin/coins', { phone, amount, reason });
    toast(`${r.user.name || r.user.phone}: ${r.coins} altın`);
    render(true);
  } catch (e) { toast('Hata: ' + e.message); }
};
actions.grantRow = (el) => {
  const f = document.querySelector('#grant-phone');
  if (f) { f.value = el.dataset.phone; f.scrollIntoView({ block: 'center' }); f.focus(); }
};
actions.resetDeck = async (el) => {
  if (!confirm('Bu kişinin geçtikleri sıfırlansın mı? Beğeniler ve eşleşmeler silinmez.')) return;
  try { const r = await api('POST', `/api/admin/users/${el.dataset.id}/reset-deck`, {}); toast(`Keşfet sıfırlandı: ${r.cleared} profil geri geldi.`); render(true); }
  catch (e) { toast('Hata: ' + e.message); }
};
actions.unban = async (el) => {
  try { await api('POST', `/api/admin/users/${el.dataset.id}/ban`, { ban: false }); toast('Yasak kaldırıldı.'); render(true); }
  catch (e) { toast('Hata: ' + e.message); }
};
actions.resolve = async (el) => {
  try { await api('POST', `/api/admin/reports/${el.dataset.id}`, { status: 'resolved' }); toast('Rapor kapatıldı.'); render(true); }
  catch (e) { toast('Hata: ' + e.message); }
};
actions.resolveBan = async (el) => {
  try { await api('POST', `/api/admin/reports/${el.dataset.id}`, { status: 'resolved', ban: true }); toast('Rapor kapatıldı, kullanıcı yasaklandı.'); render(true); }
  catch (e) { toast('Hata: ' + e.message); }
};
actions.dismiss = async (el) => {
  try { await api('POST', `/api/admin/reports/${el.dataset.id}`, { status: 'dismissed' }); toast('Rapor reddedildi.'); render(true); }
  catch (e) { toast('Hata: ' + e.message); }
};
document.addEventListener('input', (e) => {
  const el = e.target.closest('[data-act="search"]');
  if (!el) return;
  S.q = el.value;
  clearTimeout(S.t);
  S.t = setTimeout(async () => {
    try {
      const r = await api('GET', `/api/admin/users?q=${encodeURIComponent(S.q)}`);
      const wrap = document.querySelector('#users-table');
      if (wrap) wrap.innerHTML = usersTable(r.users);
    } catch {}
  }, 300);
});


const CAT_LABELS = { insult: 'Hakaret', social: 'Sosyal medya', venue: 'Mekân adı', phone: 'Telefon', link: 'Link', address: 'Adres', street: 'Sokak' };

function filterView(r) {
  const byCat = {};
  for (const t of r.terms) (byCat[t.category] = byCat[t.category] || []).push(t);
  return `
    <div class="card stack">
      <h2 style="font-size:17px;margin:0">Mesaj filtresi</h2>
      <p class="mini">Her mesaj sunucuda kontrol edilir; engellenen mesaj karşı tarafa hiç ulaşmaz. Denemeler reddedilen listesine düşer.</p>
      <div class="row" style="gap:8px">
        <button class="btn sm ${r.mode === 'escalate' ? '' : 'ghost'}" data-act="filterMode" data-mode="escalate">Kademeli: uyar → 24 saat → yasak</button>
        <button class="btn sm ${r.mode === 'ban' ? 'danger' : 'ghost'}" data-act="filterMode" data-mode="ban">İlk hatada yasak</button>
      </div>
      <p class="mini">Rapor eşiği: ${r.reportHide} farklı kişi şikayet ederse hesap incelemeye alınır, ${r.reportBan} kişi ederse yasaklanır. Tekrar penceresi: ${r.windowHours} saat.</p>
      <form class="row" data-form="addTerm" style="gap:8px;flex-wrap:wrap">
        <select name="category" style="width:auto;min-width:130px">${Object.entries(CAT_LABELS).map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select>
        <select name="kind" style="width:auto;min-width:90px"><option value="word">kelime</option><option value="regex">regex</option></select>
        <input name="term" placeholder="yeni kelime veya desen" required style="flex:1;min-width:180px" />
        <button class="btn sm" type="submit">Ekle</button>
      </form>
    </div>
    ${Object.entries(CAT_LABELS).map(([cat, label]) => {
      const list = byCat[cat] || [];
      if (!list.length) return '';
      return `<h3>${label} (${list.length})</h3>
        <div class="wrap"><table><thead><tr><th>Terim</th><th>Tür</th><th>Dil</th><th>Durum</th><th></th></tr></thead><tbody>
        ${list.map(t => `<tr>
          <td class="mini" style="max-width:420px;word-break:break-all">${esc(t.term)}</td>
          <td class="mini">${t.kind === 'regex' ? 'regex' : 'kelime'}</td>
          <td class="mini">${esc(t.lang)}</td>
          <td>${t.active ? '<span class="tag green">açık</span>' : '<span class="tag">kapalı</span>'}</td>
          <td class="row" style="gap:6px">
            <button class="btn sm ghost" data-act="toggleTerm" data-id="${esc(t.id)}" data-active="${t.active ? '1' : '0'}">${t.active ? 'Kapat' : 'Aç'}</button>
            <button class="btn sm danger" data-act="delTerm" data-id="${esc(t.id)}">Sil</button>
          </td></tr>`).join('')}
        </tbody></table></div>`;
    }).join('')}`;
}

actions.filterMode = async (el) => {
  try { await api('POST', '/api/admin/filter/mode', { mode: el.dataset.mode }); toast('Mod değişti.'); render(true); }
  catch (e) { toast('Değişmedi: ' + e.message); }
};
actions['form:addTerm'] = async (form) => {
  try {
    await api('POST', '/api/admin/filter/term', { category: form.category.value, kind: form.kind.value, term: form.term.value.trim(), lang: 'tr' });
    toast('Eklendi.'); render(true);
  } catch (e) { toast('Eklenemedi: ' + e.message); }
};
actions.toggleTerm = async (el) => {
  try { await api('POST', `/api/admin/filter/term/${el.dataset.id}`, { active: el.dataset.active !== '1' }); render(true); }
  catch (e) { toast('Değişmedi: ' + e.message); }
};
actions.delTerm = async (el) => {
  if (!confirm('Bu terim silinsin mi?')) return;
  try { await api('DELETE', `/api/admin/filter/term/${el.dataset.id}`); toast('Silindi.'); render(true); }
  catch (e) { toast('Silinmedi: ' + e.message); }
};

actions.callFilter = (el) => { S.callStatus = el.dataset.status || ''; render(true); };
actions.delCallRecording = async (el) => {
  if (!confirm('Bu aramanın kaydı ve metni silinsin mi?')) return;
  try { await api('POST', `/api/admin/calls/${el.dataset.id}/delete`); toast('Silindi.'); render(true); }
  catch (e) { toast('Silinmedi: ' + e.message); }
};

// Read-only full conversation with timestamps. Opening it is logged in the audit trail.
const conversationView = (r) => {
  const [a, b] = r.users || [];
  const msgs = r.messages || [];
  return `
  <div class="row between">
    <div class="row" style="gap:10px;align-items:center">
      <button class="btn sm ghost" data-act="closeConv">← Geri</button>
      <h2 style="font-size:17px;margin:0">${esc(a?.name || '—')} ↔ ${esc(b?.name || '—')}</h2>
    </div>
    <span class="tag">${msgs.length} mesaj</span>
  </div>
  <div class="wrap stack" style="gap:10px">
    <p class="mini">${esc(a?.name || '')} ${esc(a?.phone || '')} · ${esc(a?.city || '')} &nbsp;↔&nbsp; ${esc(b?.name || '')} ${esc(b?.phone || '')} · ${esc(b?.city || '')}<br>
      Sohbet ${fmt(r.match?.created_at)} tarihinde açıldı${r.match?.accepted ? '' : ' (istek henüz kabul edilmedi)'}${r.match?.closed ? ' · kapatıldı' : ''}.
      Bu ekran yalnızca okuma içindir; her açılış denetim kaydına yazılır.</p>
    <div class="stack" style="gap:6px;max-height:620px;overflow:auto;padding:10px;background:#FBF6EF;border:1px solid #EADCCB;border-radius:14px">
      ${msgs.map(m => `
        <div style="display:flex;flex-direction:column;align-items:${m.from === a?.id ? 'flex-start' : 'flex-end'}">
          <div style="max-width:74%;background:${m.from === a?.id ? '#fff' : '#EFD9C1'};border:1px solid #E7D7C5;border-radius:12px;padding:7px 10px">
            <div class="mini" style="margin-bottom:2px">${esc(m.from_name || '')}</div>
            <div style="font-size:13.5px;line-height:1.35">${m.gift_key ? `<span class="tag">hediye</span> ${esc(String(m.body).replace(/^[^\p{L}\p{N}]+/u, ''))}` : esc(m.body)}</div>
          </div>
          <div class="mini" style="margin:2px 4px 0">${fmt(m.created_at)}${m.read_at ? ' · okundu' : ''}</div>
        </div>`).join('') || '<p class="mini">Bu sohbette mesaj yok.</p>'}
    </div>
  </div>`;
};

const callStatusLabel = (s) => s === 'hit' ? '<span class="tag red">ihlal</span>' : s === 'clean' ? '<span class="tag green">temiz</span>' : '<span class="tag">metin yok</span>';

// Every checked call, one row per side: what the filter heard, and the audio when it is a hit.
const callsView = (r) => `
  <div class="wrap stack" style="gap:14px">
    <div class="row between">
      <h2 style="font-size:17px;margin:0">Aramalar</h2>
      <div class="row" style="gap:6px">
        ${[['', 'Tümü'], ['hit', 'İhlal'], ['clean', 'Temiz'], ['no_transcript', 'Metin yok']].map(([k, l]) =>
          `<button class="btn sm ${S.callStatus === k ? '' : 'ghost'}" data-act="callFilter" data-status="${k}">${l}</button>`).join('')}
      </div>
    </div>
    <p class="mini">Ücretsiz ilk dakika bittiğinde ses kaydı metne çevrilir ve sohbet filtresiyle aynı kontrol yapılır. Temiz çıkan kayıt hemen silinir; ihlalde hesap <strong>filtre_call</strong> gerekçesiyle kapatılır ve kayıt ${r.retention_days} gün saklanır. İhlal: ${r.counts.hit} · Temiz: ${r.counts.clean} · Metin yok: ${r.counts.no_transcript}</p>
    <table><thead><tr><th>Zaman</th><th>Kişi</th><th>Durum</th><th>Arama</th><th>Duyulan metin</th><th>Kayıt</th><th></th></tr></thead><tbody>
      ${(r.checks || []).map(c => `<tr>
        <td class="mini">${fmt(c.created_at)}</td>
        <td>${esc(c.user?.name || '—')}<br><span class="mini">${esc(c.user?.phone || '')}</span>${c.user?.banned ? `<br><span class="tag red">${esc(c.user.banned_reason || 'kapalı')}</span>` : ''}</td>
        <td>${callStatusLabel(c.status)}${c.hit_kind ? `<br><span class="mini">${esc(c.hit_kind)}${c.hit_term ? ': ' + esc(c.hit_term) : ''}</span>` : ''}</td>
        <td class="mini">${c.kind === 'video' ? 'görüntülü' : 'sesli'}<br>${c.seconds || 0}s · ${Math.round((c.bytes || 0) / 1024)} KB<br>${c.transcript_source === 'server' ? 'sunucu metni' : c.transcript_source === 'device' ? 'cihaz metni' : '—'}</td>
        <td class="mini" style="max-width:280px">${esc((c.transcript || '').slice(0, 400)) || '—'}</td>
        <td>${c.has_audio ? `<audio controls preload="none" style="height:32px;max-width:180px" src="/api/admin/calls/${encodeURIComponent(c.id)}/audio?token=${encodeURIComponent(S.token)}"></audio>` : '<span class="mini">silindi</span>'}</td>
        <td>${c.has_audio || c.transcript ? `<button class="btn sm danger" data-act="delCallRecording" data-id="${esc(c.id)}">Sil</button>` : ''}</td>
      </tr>`).join('') || '<tr><td colspan="7" class="mini">Henüz kontrol edilmiş arama yok.</td></tr>'}
    </tbody></table>
  </div>`;

const verdictLabel = (v) => (v === 'good' ? 'iyi' : v === 'bad' ? 'iyi değil' : 'yanıt yok');
const holderLabel = (h) => ({ self: 'Kendi adına', anne: 'Anne adına', baba: 'Baba adına' }[h] || '—');

// One account opened: the three documents side by side, the full number here and nowhere else.
const verifyPanel = (d) => `
  <div class="stack" style="border:1px solid #d9c9b8;border-radius:14px;padding:14px">
    <div class="row" style="justify-content:space-between;align-items:center">
      <h3 style="margin:0">${esc(d.name || '—')} <span class="mini">${esc(d.phone || '')}</span></h3>
      <button class="btn sm ghost" data-act="closeVerify">Kapat</button>
    </div>
    <p class="mini">Durum: ${esc(d.status)} · Gönderim: ${fmt(d.submitted_at)} · Kimlik no: <b>${esc(d.id_no || '—')}</b> · Fatura: ${holderLabel(d.bill_holder)}</p>
    <div class="row" style="gap:12px;flex-wrap:wrap">
      ${['selfie', 'id', 'bill'].map(k => `<figure style="margin:0">
        <figcaption class="mini">${k === 'selfie' ? 'Selfie' : k === 'id' ? 'Kimlik / ehliyet' : 'Fatura'}</figcaption>
        ${d.has?.[k] ? `<img src="/api/admin/users/${encodeURIComponent(d.id)}/verify/photo/${k}?token=${encodeURIComponent(S.token)}" alt="" style="width:230px;max-width:100%;border-radius:10px;border:1px solid #e4d6c6" />` : '<span class="mini">yok</span>'}
      </figure>`).join('')}
    </div>
    <div class="row" style="gap:8px;align-items:flex-start;flex-wrap:wrap">
      <input type="text" data-verify-reason placeholder="Reddetme sebebi (reddederken zorunlu)" style="flex:1;min-width:240px" />
      <button class="btn sm" data-act="verifyOk">Onayla</button>
      <button class="btn sm danger" data-act="verifyNo">Reddet</button>
    </div>
    <p class="mini">Onaylanınca aramalardan kazanabilir. Karar verilir verilmez üç belge ve kimlik numarası silinir; karar, tarih ve sebep kalır. Sebep ona görünür.</p>
  </div>`;

const altin = (cent) => `${(cent / 100).toFixed(2).replace('.', ',')} altın`;

// A weekly prize, not pay for time. The ranking is the coins the video minutes credited; the
// only thing the admin can do here is record that he paid a place, once, for that week.
const contestView = (r) => `
  <div class="stack">
    <h3>Haftalık ödül · ${esc(r.week_label)}</h3>
    <p class="mini">${r.enabled ? '' : 'Program kapalı; aşağıdaki sıralama yalnızca bilgi içindir. '}Hafta pazartesi 00:00 ile pazar 23:59 arasıdır (Türkiye saati). Sıralama, görüntülü arama dakikalarından hesaba yazılan altınla (kuruşu kuruşuna) hesaplanır; başka bir kazanç sayılmaz.${r.enabled ? ` Ödül bir yarışma ödülüdür; ücret, maaş ya da saat başına bir karşılık değildir. Ödül, kazanan ${esc(r.support_email || 'destek@atay.app')} adresine yazdıktan sonra gönderilir: kazanan Kazançlarım ekranının görüntüsünü gönderir, buradaki kazançla karşılaştırıp havaleyi yaparsın, sonra işaretlersin. Uygulama banka bilgisi toplamaz. Parayı gönderdikten sonra "Ödendi işaretle"ye bas: aynı hafta ve sıra için ikinci kez ödeme işaretlenemez.` : ''}</p>
    <div class="row" style="gap:10px;align-items:center;flex-wrap:wrap;margin:8px 0">
      <span>Kazanç programı: <b>${r.enabled ? 'Açık' : 'Kapalı'}</b></span>
      <button class="btn sm ${r.enabled ? 'danger' : ''}" data-act="toggleEarnings" data-on="${r.enabled ? '0' : '1'}">${r.enabled ? 'Kapat' : 'Aç'}</button>
      <span class="mini">${r.enabled
        ? 'Kazançlarım ekranı görünür ve haftalık ödül işler. Kapatınca ikisi birden durur.'
        : 'Kapalıyken kullanıcı Kazançlarım ekranını görmez; ödül doğmaz, kazanan açıklanmaz, ödeme işaretlenemez.'}</span>
    </div>
    <div class="row" style="gap:8px;flex-wrap:wrap">
      ${(r.weeks || []).map(w => `<button class="btn sm ${w.key === r.week ? '' : 'ghost'}" data-act="contestWeek" data-week="${esc(w.key)}">${esc(w.label)}</button>`).join('')}
    </div>
    ${r.enabled ? `<div class="wrap"><table><thead><tr><th>#</th><th>Hesap</th><th>Kazanç</th><th>Ödül</th><th>Durum</th></tr></thead><tbody>
      ${r.prizes.map(p => `<tr>
        <td><span class="tag">${p.rank}</span></td>
        <td>${esc(p.name || '—')}<div class="mini">${esc(p.phone || '')}</div>${p.earned_cent == null ? '' : `<div class="mini">bu hafta ${altin(p.earned_cent)}</div>`}</td>
        <td>${p.earned_cent == null ? '<span class="mini">bu hafta kazanç yok</span>' : altin(p.earned_cent)}</td>
        <td><b>${p.prize_tl} ₺</b></td>
        <td>${p.paid_at
          ? `<span class="tag green">Ödendi</span><div class="mini">${fmt(p.paid_at)}</div>${p.changed_since_paid ? `<div class="mini">sonradan sıralama değişti; ödeme ${esc(p.paid_user_name || '')} hesabına işlendi</div>` : ''}`
          : `<button class="btn sm" data-act="payPrize" data-week="${esc(r.week)}" data-rank="${p.rank}" ${p.user_id ? '' : 'disabled'}>Ödendi işaretle</button><div class="mini">${esc(r.support_email || 'destek@atay.app')} adresine yazınca gönderilir</div>`}</td>
      </tr>`).join('')}
    </tbody></table></div>` : ''}
  </div>
  <div class="stack">
    <h3>Sıralama · ${esc(r.week_label)} (${r.rows.length})</h3>
    ${r.rows.length ? `<div class="wrap"><table><thead><tr><th>#</th><th>Ad</th><th>Telefon</th><th>Kazanç</th></tr></thead><tbody>
      ${r.rows.map(x => `<tr><td class="mini">${x.rank}</td><td>${esc(x.name || '—')}</td><td class="mini">${esc(x.phone || '')}</td><td>${altin(x.earned_cent)}</td></tr>`).join('')}
    </tbody></table></div>` : '<p class="mini">Bu hafta için henüz kazanç yok.</p>'}
  </div>`;

async function render(silent) {
  if (!S.token) return login();
  try {
    if (S.conv) {
      const r = await api('GET', `/api/admin/matches/${encodeURIComponent(S.conv)}/messages?via=${encodeURIComponent(S.convVia || '')}`);
      $root.innerHTML = shell(conversationView(r));
      return;
    }
    if (S.tab === 'overview') {
      const r = await api('GET', '/api/admin/overview');
      $root.innerHTML = shell(overview(r));
    } else if (S.tab === 'users') {
      const r = await api('GET', `/api/admin/users?q=${encodeURIComponent(S.q)}`);
      $root.innerHTML = shell(users(r.users));
    } else if (S.tab === 'reports') {
      const r = await api('GET', '/api/admin/reports?status=all');
      $root.innerHTML = shell(reports(r.reports));
    } else if (S.tab === 'matches') {
      const r = await api('GET', '/api/admin/matches');
      $root.innerHTML = shell(matches(r.matches));
    } else if (S.tab === 'filter') {
      const r = await api('GET', '/api/admin/filter');
      $root.innerHTML = shell(filterView(r));
    } else if (S.tab === 'calls') {
      const r = await api('GET', `/api/admin/calls${S.callStatus ? `?status=${S.callStatus}` : ''}`);
      $root.innerHTML = shell(callsView(r));
    } else if (S.tab === 'contest') {
      const r = await api('GET', `/api/admin/contest${S.contestWeek ? `?week=${encodeURIComponent(S.contestWeek)}` : ''}`);
      $root.innerHTML = shell(contestView(r));
    } else if (S.tab === 'interests') {
      const r = await api('GET', '/api/admin/interests');
      $root.innerHTML = shell(interestsView(r));
    }
  } catch (e) {
    if (e.status === 401 || e.status === 403) { S.token = ''; sessionStorage.removeItem('atay_admin'); return login(); }
    if (!silent) toast('Yüklenemedi: ' + e.message);
  }
}

const shell = (inner) => `
  <div class="row between">
    <h1>Atay · Yönetim</h1>
    <div class="row" style="gap:8px">
      <button class="icon-btn" data-act="refresh" aria-label="Yenile">↻</button>
      <button class="btn sm ghost" data-act="logout">Çıkış</button>
    </div>
  </div>
  <nav class="nav">
    ${[['overview', 'Özet'], ['users', 'Kullanıcılar'], ['reports', 'Şikayetler'], ['matches', 'Sohbetler'], ['filter', 'Filtre'], ['calls', 'Aramalar'], ['contest', 'Haftalık ödül'], ['interests', 'İlgi alanları']].map(([k, l]) => `<button data-act="tab" data-tab="${k}" aria-current="${S.tab === k}">${l}</button>`).join('')}
  </nav>
  ${inner}`;

const overview = (r) => `
  <div class="grid4">
    ${[['Kullanıcı', r.stats.users], ['Profil tamam', r.stats.profiles], ['Yeni (24s)', r.stats.new_24h], ['Yeni (7g)', r.stats.new_7d],
       ['Eşleşme', r.stats.matches], ['Mesaj', r.stats.messages], ['Mesaj (24s)', r.stats.messages_24h], ['Gönderilen hediye', r.stats.gifts_sent]]
      .map(([l, v]) => `<div class="stat"><b>${v}</b><span>${l}</span></div>`).join('')}
  </div>
  <div class="grid2">
    <div class="stat"><b>${r.stats.open_reports}</b><span>Açık şikayet</span></div>
    <div class="stat"><b>${r.stats.contact_blocks_24h}</b><span>Engellenen iletişim denemesi (24s)</span></div>
    <div class="stat"><b>${r.stats.banned}</b><span>Yasaklı hesap</span></div>
    <div class="stat"><b>${r.stats.coins_spent}</b><span>Satılan altın</span></div>
    <div class="stat"><b>${Number(r.stats.revenue_try).toFixed(2)} ₺</b><span>Ciro (Play)</span></div>
  </div>
  <div class="stack">
    <h3>Açık şikayetler</h3>
    ${r.reports.length ? `<div class="wrap"><table><thead><tr><th>Zaman</th><th>Hedef</th><th>Sebep</th><th>Not</th><th></th></tr></thead><tbody>
      ${r.reports.map(x => `<tr><td>${fmt(x.created_at)}</td><td>${esc(x.target_name || x.target)}</td><td><span class="tag red">${esc(x.reason)}</span></td><td class="mini">${esc(x.note || '')}</td>
      <td class="row" style="gap:6px"><button class="btn sm ghost" data-act="resolve" data-id="${esc(x.id)}">Kapat</button><button class="btn sm danger" data-act="resolveBan" data-id="${esc(x.id)}">Yasakla</button></td></tr>`).join('')}
    </tbody></table></div>` : '<p class="mini">Açık şikayet yok.</p>'}
  </div>
  <div class="stack">
    <h3>Doğrulama kuyruğu (${r.selfies.length})</h3>
    ${r.selfies.length ? `<div class="wrap"><table><thead><tr><th>Ad</th><th>Telefon</th><th>Kimlik no</th><th>Fatura</th><th>Belge</th><th>Gönderim</th><th></th></tr></thead><tbody>
      ${r.selfies.map(x => `<tr>
        <td>${esc(x.name || '—')}</td>
        <td class="mini">${esc(x.phone)}</td>
        <td class="mini">${esc(x.id_no_masked || '—')}</td>
        <td class="mini">${holderLabel(x.bill_holder)}</td>
        <td class="mini">${[x.has?.selfie ? 'selfie' : '', x.has?.id ? 'kimlik' : '', x.has?.bill ? 'fatura' : ''].filter(Boolean).join(' · ') || '—'}</td>
        <td class="mini">${fmt(x.submitted_at || x.created_at)}</td>
        <td><button class="btn sm" data-act="openVerify" data-id="${esc(x.id)}">Aç</button></td>
      </tr>`).join('')}
    </tbody></table></div>` : '<p class="mini">Bekleyen doğrulama yok.</p>'}
  </div>
  ${S.verifyData ? verifyPanel(S.verifyData) : ''}
  <div class="stack">
    <h3>Buluşma geri bildirimi — ${r.followup_stats.asked} soruldu · ${r.followup_stats.answered} ikisi de yanıtladı · ${r.followup_stats.both_good} ikisi de iyi dedi · ${r.followup_stats.second} ikinci buluşma</h3>
    ${r.followups?.length ? `<div class="wrap"><table><thead><tr><th>Buluşma</th><th>Yer</th><th>Yanıt</th><th>İkisi de iyi</th><th>İkinci buluşma</th></tr></thead><tbody>
      ${r.followups.map(x => `<tr>
        <td class="mini">${fmt(x.at)}</td>
        <td>${esc(x.place)}</td>
        <td class="mini">${verdictLabel(x.a_verdict)} · ${verdictLabel(x.b_verdict)}</td>
        <td>${x.both_good ? '<span class="tag">Evet</span>' : '<span class="tag red">Hayır</span>'}</td>
        <td>${x.second ? '<span class="tag">Evet</span>' : '<span class="mini">—</span>'}</td>
      </tr>`).join('')}
    </tbody></table></div>` : '<p class="mini">Henüz sorulmuş buluşma yok.</p>'}
  </div>
  <div class="stack">
    <h3>Israrla iletişim bilgisi deneyenler (7 gün)</h3>
    ${r.contact_offenders.length ? `<div class="wrap"><table><thead><tr><th>Ad</th><th>Telefon</th><th>Deneme</th><th>Son</th></tr></thead><tbody>
      ${r.contact_offenders.map(x => `<tr><td>${esc(x.name || '—')}</td><td class="mini">${esc(x.phone)}</td><td><span class="tag red">${x.n}</span></td><td class="mini">${fmt(x.last)}</td></tr>`).join('')}
    </tbody></table></div>` : '<p class="mini">Kayıt yok.</p>'}
  </div>
  <div class="stack">
    <h3>Reddedilen mesajlar (son 40) — kimseye ulaşmadı</h3>
    ${r.contact_log?.length ? `<div class="wrap"><table><thead><tr><th>Zaman</th><th>Gönderen</th><th>Tür</th><th>Mesaj</th><th>Hesap</th></tr></thead><tbody>
      ${r.contact_log.map(x => `<tr><td class="mini">${fmt(x.created_at)}</td><td>${esc(x.name || '—')}<div class="mini">${esc(x.phone)}</div></td>
        <td><span class="tag red">${esc(x.kind)}</span></td><td class="mini">${esc(String(x.body || '').slice(0, 160))}</td>
        <td>${x.banned ? `<span class="tag red">yasaklı</span><div class="mini">${esc(x.banned_reason || '')}</div>` : '<span class="tag">açık</span>'}</td></tr>`).join('')}
    </tbody></table></div>` : '<p class="mini">Reddedilen mesaj yok.</p>'}
  </div>
  <div class="stack">
    <h3>Son katılanlar</h3>
    <div class="wrap"><table><thead><tr><th>Ad</th><th>Telefon</th><th>Şehir</th><th>Kayıt</th><th>Durum</th></tr></thead><tbody>
      ${r.recent_users.map(u => `<tr><td>${esc(u.name || '—')}</td><td class="mini">${esc(u.phone)}</td><td>${esc(u.city || '')}</td><td class="mini">${fmt(u.created_at)}</td><td>${u.banned ? '<span class="tag red">yasaklı</span>' : u.profile_done ? '<span class="tag green">aktif</span>' : '<span class="tag">profil eksik</span>'}</td></tr>`).join('')}
    </tbody></table></div>
  </div>`;

const users = (list) => `
  <div class="card stack">
    <h3>Altın ver</h3>
    <p class="mini">Telefon numarasına altın yükler; gerekçe kayda geçer.</p>
    <input id="grant-phone" placeholder="Telefon (+9055…)" />
    <input id="grant-amount" type="number" inputmode="numeric" placeholder="Altın (örn. 500)" />
    <input id="grant-reason" placeholder="Gerekçe (örn. test)" />
    <button class="btn" data-act="grant">Altın ver</button>
  </div>
  <div class="card stack">
    <input placeholder="İsim, telefon veya şehir ara…" value="${esc(S.q)}" data-act="search" id="q" />
    <div class="wrap" id="users-table">${usersTable(list)}</div>
  </div>`;

const usersTable = (list) => `<table><thead><tr><th>Foto</th><th>Ad</th><th>Telefon</th><th>Şehir</th><th>Altın</th><th>Mesaj</th><th>Şikayet</th><th>Kayıt</th><th>Son görülme</th><th>Durum</th><th></th></tr></thead><tbody>
      ${list.map(u => `<tr>
        <td>${u.photos?.[0] ? `<a href="${esc(u.photos[0])}" target="_blank" rel="noreferrer"><img src="${esc(u.photos[0])}" alt="" style="width:44px;height:44px;object-fit:cover;border-radius:8px" /></a>` : '<span class="mini">—</span>'}</td>
        <td>${esc(u.name || '—')}${u.age ? `, ${u.age}` : ''}</td>
        <td class="mini">${esc(u.phone)}</td>
        <td>${esc(u.city || '')}</td>
        <td>${u.coins ?? 0}</td>
        <td>${u.messages}</td>
        <td>${u.reports ? `<span class="tag red">${u.reports}</span>` : '0'}</td>
        <td class="mini">${fmt(u.created_at)}</td>
        <td class="mini">${u.last_seen ? fmt(u.last_seen) : '—'}</td>
        <td>${u.banned ? `<span class="tag red">yasaklı</span><div class="mini">${esc(u.banned_reason || '')}</div>` : u.hidden ? '<span class="tag red">incelemede</span><div class="mini">3+ şikayet</div>' : u.profile_done ? '<span class="tag green">aktif</span>' : '<span class="tag">profil eksik</span>'}</td>
        <td>${u.banned ? `<button class="btn sm ghost" data-act="unban" data-id="${esc(u.id)}">Aç</button>` : `<button class="btn sm danger" data-act="ban" data-id="${esc(u.id)}">Yasakla</button>`}
          <button class="btn sm ghost" data-act="grantRow" data-phone="${esc(u.phone)}">Altın</button>
          <button class="btn sm ghost" data-act="resetDeck" data-id="${esc(u.id)}" title="Geçtiklerini sıfırla">Keşfet</button></td>
      </tr>`).join('') || '<tr><td colspan="11" class="mini">Sonuç yok.</td></tr>'}
    </tbody></table>`;

const reports = (list) => `
  <div class="wrap"><table><thead><tr><th>Zaman</th><th>Şikayet eden</th><th>Hedef</th><th>Sebep</th><th>Not</th><th>Durum</th><th></th></tr></thead><tbody>
    ${list.map(x => `<tr>
      <td class="mini">${fmt(x.created_at)}</td>
      <td>${esc(x.reporter_name || x.reporter)}</td>
      <td>${esc(x.target_name || x.target)}</td>
      <td><span class="tag">${esc(x.reason)}</span></td>
      <td class="mini">${esc(x.note || '')}</td>
      <td>${x.status === 'open' ? '<span class="tag red">açık</span>' : `<span class="tag green">${esc(x.status)}</span>`}</td>
      <td class="row" style="gap:6px">${x.match_id ? `<button class="btn sm" data-act="openConv" data-via="report" data-id="${esc(x.match_id)}">Sohbeti gör</button>` : '<span class="mini">sohbet yok</span>'}
        ${x.status === 'open' ? `<button class="btn sm ghost" data-act="dismiss" data-id="${esc(x.id)}">Reddet</button><button class="btn sm danger" data-act="resolveBan" data-id="${esc(x.id)}">Yasakla</button>` : ''}</td>
    </tr>`).join('') || '<tr><td colspan="7" class="mini">Şikayet yok.</td></tr>'}
  </tbody></table></div>`;

const matches = (list) => `
  <div class="wrap"><table><thead><tr><th>Zaman</th><th>Kişiler</th><th>Mesaj</th><th></th></tr></thead><tbody>
    ${list.map(m => `<tr><td class="mini">${fmt(m.created_at)}</td><td>${esc(m.a_name)} ↔ ${esc(m.b_name)}</td><td>${m.n}</td>
      <td><button class="btn sm" data-act="openConv" data-via="chats" data-id="${esc(m.id)}">Sohbeti aç</button></td></tr>`).join('') || '<tr><td colspan="4" class="mini">Sohbet yok.</td></tr>'}
  </tbody></table></div>`;

const interestsView = (r) => `
  <div class="wrap stack" style="gap:14px">
    <div class="row between">
      <h2 style="font-size:17px;margin:0">Önerilen ilgi alanları</h2>
      <button class="btn sm" data-act="addInterestAdmin">+ Ekle</button>
    </div>
    <p class="mini">Kullanıcı bu listeyi görür. Kapalı olanlar yeni seçimlerde görünmez, var olan profillerde kalır. En fazla ${r.limits?.maxPerUser ?? 8} seçim, ${r.limits?.maxLength ?? 24} karakter, kartta ${r.limits?.maxOnCard ?? 6} tanesi görünür.</p>
    <table><thead><tr><th>Etiket</th><th>Durum</th><th></th></tr></thead><tbody>
      ${(r.interests || []).map(i => `<tr>
        <td>${esc(i.label)}</td>
        <td>${i.active ? '<span class="tag green">açık</span>' : '<span class="tag">kapalı</span>'}</td>
        <td class="row" style="gap:6px">
          <button class="btn sm ghost" data-act="toggleInterestAdmin" data-id="${esc(i.id)}" data-active="${i.active ? 1 : 0}">${i.active ? 'Kapat' : 'Aç'}</button>
          <button class="btn sm danger" data-act="removeInterestAdmin" data-id="${esc(i.id)}">Sil</button>
        </td></tr>`).join('') || '<tr><td colspan="3" class="mini">Liste boş.</td></tr>'}
    </tbody></table>

    <h2 style="font-size:17px;margin:8px 0 0">Kullanıcıların yazdıkları</h2>
    <p class="mini">Listede olmayıp kullanıcıların kendi yazdığı ilgi alanları. Listeye alabilir ya da herkesten silebilirsin.</p>
    <table><thead><tr><th>Etiket</th><th>Kullanım</th><th>Son görülme</th><th></th></tr></thead><tbody>
      ${(r.custom || []).map(c => `<tr>
        <td>${esc(c.label)}</td>
        <td>${c.uses}</td>
        <td class="mini">${fmt(c.last_seen_at)}</td>
        <td class="row" style="gap:6px">
          <button class="btn sm ghost" data-act="promoteCustom" data-id="${esc(c.id)}">Listeye al</button>
          <button class="btn sm danger" data-act="removeCustom" data-id="${esc(c.id)}">Temizle</button>
        </td></tr>`).join('') || '<tr><td colspan="4" class="mini">Henüz kendi ilgi alanını yazan olmadı.</td></tr>'}
    </tbody></table>
  </div>`;

render();
