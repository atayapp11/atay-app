import { config } from './config.js';

// Sends a real SMS when a provider is configured. In dev mode the code is only logged.
export async function sendSms(phone, text) {
  const p = config.sms.provider;
  if (p === 'netgsm') {
    const body = `<?xml version="1.0" encoding="UTF-8"?>
<mainbody>
  <header>
    <company dil="TR">Netgsm</company>
    <usercode>${esc(config.sms.netgsm.usercode)}</usercode>
    <password>${esc(config.sms.netgsm.password)}</password>
    <type>1:n</type>
    <msgheader>${esc(config.sms.netgsm.msgheader)}</msgheader>
  </header>
  <body>
    <msg><![CDATA[${text}]]></msg>
    <no>${esc(phone.replace(/^\+/, ''))}</no>
  </body>
</mainbody>`;
    const res = await fetch('https://api.netgsm.com.tr/sms/send/xml', {
      method: 'POST', headers: { 'Content-Type': 'text/xml; charset=UTF-8' }, body,
    });
    const out = await res.text();
    if (!/^00|^01|^02/.test(out.trim())) throw new Error(`netgsm: ${out.slice(0, 200)}`);
    return { provider: 'netgsm', ok: true };
  }
  if (p === 'twilio') {
    const t = config.sms.twilio;
    const auth = Buffer.from(`${t.sid}:${t.token}`).toString('base64');
    const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${t.sid}/Messages.json`, {
      method: 'POST',
      headers: { Authorization: `Basic ${auth}`, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ To: phone, From: t.from, Body: text }),
    });
    if (!res.ok) throw new Error(`twilio: ${res.status} ${(await res.text()).slice(0, 200)}`);
    return { provider: 'twilio', ok: true };
  }
  console.log(`[sms:dev] ${String(phone).replace(/\d(?=\d{2})/g, '*')}: ${text}`);
  return { provider: 'dev', ok: true };
}

function esc(s) {
  return String(s).replace(/[<>&]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[c]));
}
